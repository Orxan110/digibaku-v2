// Təhlükəsizlik Mərkəzi: risk balı, cihaz izi, təcili dondurma, balans bütövlüyü.
// Bütün funksiyalar "zərərsiz"dir: xəta olarsa sayt/sifariş işləməyə davam edir (yalnız həmin yoxlama keçilir).
const { ensureCustomerTables } = require("./customers");

const FREEZE_KEYS = ["signup", "orders", "balance"];
// Risk parametrləri (lazım olsa buradan dəyişin)
const RISK = {
  holdAt: 60,        // bu baldan yuxarı sifariş "yoxlamada" saxlanılır
  bigOrder: 150,     // AZN
  hugeOrder: 400     // AZN
};

function cleanFp(v) {
  const s = String(v == null ? "" : v).trim().toLowerCase();
  return /^[a-f0-9]{16,64}$/.test(s) ? s : "";
}

// ---------------------------------------------------------------- cədvəllər
let freezeReady = null;
function ensureFreezeTable(pool) {
  if (!freezeReady) {
    freezeReady = pool.query(`create table if not exists site_freeze (
      k text primary key, on_flag boolean not null default false, updated_at timestamptz not null default now())`)
      .catch(function (e) { freezeReady = null; throw e; });
  }
  return freezeReady;
}

// Hər balans yazısına (customer_ledger) əvvəlki yazıya bağlı hash əlavə edən trigger.
// Trigger xəta versə də yazı BLOKLANMIR (hash boş qalır) — sifariş/balans işləməyə davam edir.
const FUNC_SQL = `
create or replace function digibaku_ledger_hash() returns trigger as $$
declare prev text;
begin
  begin
    perform pg_advisory_xact_lock(hashtext('ledger:' || NEW.user_id));
    select row_hash into prev from customer_ledger
      where user_id = NEW.user_id and row_hash is not null order by id desc limit 1;
    NEW.prev_hash := coalesce(prev, 'GENESIS');
    NEW.row_hash := encode(sha256(convert_to(
      NEW.user_id || '|' || NEW.id::text || '|' || round(NEW.amount, 2)::text || '|' || coalesce(NEW.reason, '') || '|' || NEW.prev_hash,
      'UTF8')), 'hex');
  exception when others then
    NEW.prev_hash := null;
    NEW.row_hash := null;
  end;
  return NEW;
end
$$ language plpgsql`;

async function installLedgerTrigger(pool) {
  try {
    const m = await pool.query("select v from security_meta where k = 'ledger_trigger'");
    if (m.rows[0] && m.rows[0].v === "1") return;
    await pool.query(FUNC_SQL);
    await pool.query("drop trigger if exists digibaku_ledger_hash_trg on customer_ledger");
    await pool.query(
      "create trigger digibaku_ledger_hash_trg before insert on customer_ledger for each row execute procedure digibaku_ledger_hash()");
    await pool.query(
      "insert into security_meta (k, v) values ('ledger_trigger', '1') on conflict (k) do update set v = '1', updated_at = now()");
  } catch (e) {
    console.error("ledger trigger:", e && e.message);
  }
}

let secReady = null;
// Heç vaxt xəta atmır. Uğursuz olarsa növbəti çağırışda yenidən cəhd edilir.
function ensure(pool) {
  if (!secReady) {
    secReady = (async function () {
      await ensureCustomerTables(pool);
      await ensureFreezeTable(pool);
      await pool.query(`create table if not exists security_meta (
        k text primary key, v text, updated_at timestamptz not null default now())`);
      await pool.query(`create table if not exists device_marks (
        user_id text not null, fp text not null, ip text,
        first_seen timestamptz not null default now(), last_seen timestamptz not null default now(),
        primary key (user_id, fp))`);
      await pool.query("create index if not exists device_marks_fp_idx on device_marks (fp)");
      await pool.query(`create table if not exists integrity_baseline (
        user_id text primary key, drift numeric(12,2) not null default 0)`);
      await pool.query("alter table orders add column if not exists risk_score integer");
      await pool.query("alter table orders add column if not exists risk_reasons text");
      await pool.query("alter table orders add column if not exists risk_hold boolean not null default false");
      await pool.query("alter table customer_ledger add column if not exists prev_hash text");
      await pool.query("alter table customer_ledger add column if not exists row_hash text");
      await installLedgerTrigger(pool);
    })().catch(function (e) { secReady = null; console.error("security ensure:", e && e.message); });
  }
  return secReady;
}

// ---------------------------------------------------------------- təcili dondurma
// Qısa müddət yaddaşda saxlanır (hər sorğuda baza yükü olmasın). Baza xətasında dondurma "yoxdur" sayılır.
async function freezeMap(pool, fresh) {
  const g = globalThis;
  const now = Date.now();
  if (!fresh && g.digibakuFreeze && now - g.digibakuFreeze.t < 10000) return g.digibakuFreeze.m;
  try {
    await ensureFreezeTable(pool);
    const r = await pool.query("select k from site_freeze where on_flag = true");
    const m = {};
    r.rows.forEach(function (x) { m[x.k] = true; });
    g.digibakuFreeze = { t: now, m: m };
    return m;
  } catch (e) {
    return {};
  }
}
async function isFrozen(pool, key) {
  const m = await freezeMap(pool, false);
  return !!m[key];
}

// ---------------------------------------------------------------- cihaz izi
async function recordDevice(pool, userId, fp, ip) {
  if (!fp || !userId) return;
  try {
    await ensure(pool);
    await pool.query(
      `insert into device_marks (user_id, fp, ip) values ($1, $2, $3)
       on conflict (user_id, fp) do update set last_seen = now(), ip = excluded.ip`,
      [String(userId), fp, ip ? String(ip).slice(0, 64) : null]);
  } catch (e) {
    console.error("recordDevice:", e && e.message);
  }
}

// ---------------------------------------------------------------- risk balı
async function safe(fn) { try { return await fn(); } catch (e) { return null; } }

// Sifarişdən ƏVVƏL (baza qoşulmasından əvvəl) hesablanan hissə. Heç vaxt xəta atmır.
async function riskPrecheck(pool, o) {
  const out = { score: 0, reasons: [], ageDays: null };
  try {
    await ensure(pool);
    const uid = String(o.userId);
    const add = function (pts, why) { out.score += pts; out.reasons.push(why); };

    await recordDevice(pool, uid, o.fp, o.ip);

    const age = await safe(async function () {
      const r = await pool.query('select "createdAt" as c from neon_auth."user" where id::text = $1 limit 1', [uid]);
      return r.rows[0] && r.rows[0].c ? (Date.now() - new Date(r.rows[0].c).getTime()) / 86400000 : null;
    });
    if (age != null && isFinite(age)) {
      out.ageDays = age;
      if (age < 1) add(20, "Yeni hesab (1 gündən az)");
      else if (age < 7) add(10, "Yeni hesab (7 gündən az)");
    }

    const cancels = await safe(async function () {
      const r = await pool.query(
        "select count(*)::int as n from orders where user_id::text = $1 and status = 'cancelled' and created_at > now() - interval '30 days'", [uid]);
      return r.rows[0].n;
    });
    if (cancels >= 4) add(30, "30 gündə " + cancels + " ləğv olunmuş sifariş");
    else if (cancels >= 2) add(15, "30 gündə " + cancels + " ləğv olunmuş sifariş");

    const recent = await safe(async function () {
      const r = await pool.query(
        "select count(*)::int as n from orders where user_id::text = $1 and created_at > now() - interval '1 hour'", [uid]);
      return r.rows[0].n;
    });
    if (recent >= 3) add(10, "1 saatda " + (recent + 1) + " sifariş");

    if (o.fp) {
      const same = await safe(async function () {
        const r = await pool.query(
          "select count(distinct user_id)::int as n from device_marks where fp = $1 and user_id <> $2", [o.fp, uid]);
        return r.rows[0].n;
      });
      if (same >= 2) add(35, "Eyni cihazdan " + same + " başqa hesab");
      else if (same === 1) add(25, "Eyni cihazdan 1 başqa hesab");

      const banned = await safe(async function () {
        const r = await pool.query(
          `select count(*)::int as n from device_marks d join customer_profiles p on p.user_id = d.user_id
           where d.fp = $1 and d.user_id <> $2 and p.blocked = true`, [o.fp, uid]);
        return r.rows[0].n;
      });
      if (banned > 0) add(40, "Bloklanmış hesabla eyni cihaz");
    }

    const phone = await safe(async function () {
      const r = await pool.query(
        `select count(*)::int as n from customer_profiles
         where user_id <> $1 and phone is not null and phone <> ''
           and phone = (select phone from customer_profiles where user_id = $1)`, [uid]);
      return r.rows[0].n;
    });
    if (phone > 0) add(25, "Eyni WhatsApp nömrəsi başqa hesabda var");

    if (o.ip) {
      const ipn = await safe(async function () {
        const r = await pool.query(
          `select count(distinct user_id)::int as n from device_marks
           where ip = $1 and user_id <> $2 and last_seen > now() - interval '7 days'`, [String(o.ip).slice(0, 64), uid]);
        return r.rows[0].n;
      });
      if (ipn >= 2) add(10, "Eyni IP-dən " + ipn + " başqa hesab");
    }

    const sub = Number(o.subtotal) || 0;
    if (sub >= RISK.hugeOrder) add(20, "Çox böyük məbləğ (" + sub.toFixed(2) + " AZN)");
    else if (sub >= RISK.bigOrder) add(10, "Böyük məbləğ (" + sub.toFixed(2) + " AZN)");

    if (o.hasCoupon && out.ageDays != null && out.ageDays < 7) add(10, "Yeni hesab + kupon");
  } catch (e) {
    console.error("riskPrecheck:", e && e.message);
  }
  return out;
}

// Balans məlumatı məlum olandan sonra yekun bal (saf hesablama, bazaya toxunmur).
function riskFinish(pre, o) {
  let score = pre && pre.score ? pre.score : 0;
  const reasons = pre && pre.reasons ? pre.reasons.slice() : [];
  const sub = Number(o && o.subtotal) || 0;
  const used = Number(o && o.balUsed) || 0;
  if (used >= 20 && sub > 0 && used / sub >= 0.5) {
    score += 10;
    reasons.push("Balansla ödəniş (" + Math.round(used / sub * 100) + "%)");
  }
  if (score > 100) score = 100;
  return { score: score, reasons: reasons.join("; ").slice(0, 500), hold: score >= RISK.holdAt };
}

// ---------------------------------------------------------------- admin əməliyyatları
function isAdminAction(action) { return /^sec_[a-z_]+$/.test(String(action || "")); }

async function adminHandle(pool, action, req, res, b, ctx) {
  const get = req.method === "GET", post = req.method === "POST";
  await ensure(pool);

  if (get && action === "sec_overview") {
    const fr = await freezeMap(pool, true);
    const held = await pool.query(
      `select o.id, o.total, o.created_at, o.risk_score, o.risk_reasons, u.email, u.name
       from orders o left join neon_auth."user" u on u.id::text = o.user_id::text
       where o.risk_hold = true and o.status = 'pending'
       order by o.created_at desc limit 100`);
    res.status(200).json({
      ok: true,
      freeze: { signup: !!fr.signup, orders: !!fr.orders, balance: !!fr.balance },
      held: held.rows
    });
    return true;
  }

  if (get && action === "sec_devices") {
    const r = await pool.query(
      `select d.fp, d.user_id, d.ip, d.last_seen, u.email, u.name,
              coalesce(p.blocked, false) as blocked, p.phone
       from device_marks d
       left join neon_auth."user" u on u.id::text = d.user_id
       left join customer_profiles p on p.user_id = d.user_id
       where d.fp in (select fp from device_marks group by fp having count(distinct user_id) >= 2)
       order by d.fp, d.last_seen desc limit 600`);
    const map = new Map();
    r.rows.forEach(function (x) {
      if (!map.has(x.fp)) map.set(x.fp, []);
      map.get(x.fp).push({
        user_id: x.user_id, email: x.email, name: x.name, blocked: x.blocked,
        phone: x.phone, ip: x.ip, last_seen: x.last_seen
      });
    });
    const groups = [];
    map.forEach(function (users, fp) { groups.push({ fp: fp, users: users }); });
    res.status(200).json({ ok: true, groups: groups.slice(0, 100) });
    return true;
  }

  if (post && action === "sec_device_ban") {
    const fp = cleanFp(b.fp);
    if (!fp) { res.status(400).json({ ok: false, error: "Cihaz izi yanlışdır." }); return true; }
    const r = await pool.query(
      `insert into customer_profiles (user_id, blocked)
       select distinct user_id, true from device_marks where fp = $1
       on conflict (user_id) do update set blocked = true, updated_at = now()
       returning user_id`, [fp]);
    if (ctx && ctx.audit) await ctx.audit("sec_device_ban", fp.slice(0, 12) + " | " + r.rowCount + " hesab", ctx.ip);
    res.status(200).json({ ok: true, blocked: r.rowCount });
    return true;
  }

  if (post && action === "sec_user_block") {
    const id = String(b.id || "");
    if (!id) { res.status(400).json({ ok: false, error: "Hesab yoxdur." }); return true; }
    const on = b.on !== false && b.on !== 0 && b.on !== "0";
    await pool.query(
      `insert into customer_profiles (user_id, blocked) values ($1, $2)
       on conflict (user_id) do update set blocked = excluded.blocked, updated_at = now()`, [id, on]);
    res.status(200).json({ ok: true });
    return true;
  }

  if (post && action === "sec_release") {
    const r = await pool.query(
      "update orders set risk_hold = false where id::text = $1 and risk_hold = true returning id", [String(b.id || "")]);
    if (!r.rowCount) { res.status(404).json({ ok: false, error: "Yoxlamada olan sifariş tapılmadı." }); return true; }
    res.status(200).json({ ok: true });
    return true;
  }

  if (post && action === "sec_freeze") {
    const key = String(b.key || "");
    const on = b.on === true || b.on === 1 || b.on === "1";
    const keys = key === "all" ? FREEZE_KEYS : (FREEZE_KEYS.indexOf(key) >= 0 ? [key] : null);
    if (!keys) { res.status(400).json({ ok: false, error: "Yanlış açar." }); return true; }
    for (const k of keys) {
      await pool.query(
        `insert into site_freeze (k, on_flag) values ($1, $2)
         on conflict (k) do update set on_flag = excluded.on_flag, updated_at = now()`, [k, on]);
    }
    globalThis.digibakuFreeze = null;
    if (ctx && ctx.audit) await ctx.audit("sec_freeze", keys.join(",") + " = " + (on ? "DONDURULUB" : "açıq"), ctx.ip);
    res.status(200).json({ ok: true });
    return true;
  }

  if (get && action === "sec_integrity") {
    const drift = await pool.query(
      `select p.user_id, p.balance, coalesce(s.total, 0) as ledger_sum,
              round(p.balance - coalesce(s.total, 0) - coalesce(b.drift, 0), 2) as diff,
              u.email
       from customer_profiles p
       left join (select user_id, sum(amount) as total from customer_ledger group by user_id) s on s.user_id = p.user_id
       left join integrity_baseline b on b.user_id = p.user_id
       left join neon_auth."user" u on u.id::text = p.user_id
       where round(p.balance - coalesce(s.total, 0) - coalesce(b.drift, 0), 2) <> 0
       order by abs(p.balance - coalesce(s.total, 0) - coalesce(b.drift, 0)) desc limit 100`);
    const neg = await pool.query(
      `select p.user_id, p.balance, u.email from customer_profiles p
       left join neon_auth."user" u on u.id::text = p.user_id
       where p.balance < 0 order by p.balance limit 50`);
    const cnt = await pool.query(
      `select count(*) filter (where row_hash is not null)::int as hashed,
              count(*) filter (where row_hash is null)::int as unhashed from customer_ledger`);
    const broken = await pool.query(
      `with c as (
         select id, user_id, amount, reason, prev_hash, row_hash,
                lag(row_hash) over (partition by user_id order by id) as prev_row_hash
         from customer_ledger where row_hash is not null)
       select c.id, c.user_id, c.amount, u.email,
              case when c.row_hash <> encode(sha256(convert_to(
                     c.user_id || '|' || c.id::text || '|' || round(c.amount, 2)::text || '|' || coalesce(c.reason, '') || '|' || c.prev_hash,
                     'UTF8')), 'hex') then 'Yazı dəyişdirilib'
                   else 'Əvvəlki yazı silinib / sıra pozulub' end as why
       from c left join neon_auth."user" u on u.id::text = c.user_id
       where c.row_hash <> encode(sha256(convert_to(
               c.user_id || '|' || c.id::text || '|' || round(c.amount, 2)::text || '|' || coalesce(c.reason, '') || '|' || c.prev_hash,
               'UTF8')), 'hex')
          or c.prev_hash <> coalesce(c.prev_row_hash, 'GENESIS')
       order by c.id desc limit 50`);
    const meta = await pool.query("select updated_at from security_meta where k = 'baseline'");
    const trg = await pool.query("select v from security_meta where k = 'ledger_trigger'");
    res.status(200).json({
      ok: true,
      drift: drift.rows,
      negative: neg.rows,
      hashed: cnt.rows[0].hashed,
      unhashed: cnt.rows[0].unhashed,
      broken: broken.rows,
      trigger: !!(trg.rows[0] && trg.rows[0].v === "1"),
      baseline_at: meta.rows[0] ? meta.rows[0].updated_at : null
    });
    return true;
  }

  if (post && action === "sec_baseline") {
    await pool.query(
      `insert into integrity_baseline (user_id, drift)
       select p.user_id, round(p.balance - coalesce(s.total, 0), 2)
       from customer_profiles p
       left join (select user_id, sum(amount) as total from customer_ledger group by user_id) s on s.user_id = p.user_id
       on conflict (user_id) do update set drift = excluded.drift`);
    await pool.query(
      "insert into security_meta (k, v) values ('baseline', '1') on conflict (k) do update set v = '1', updated_at = now()");
    if (ctx && ctx.audit) await ctx.audit("sec_baseline", "balans bazası təyin edildi", ctx.ip);
    res.status(200).json({ ok: true });
    return true;
  }

  return false;
}

module.exports = {
  cleanFp, ensure, isFrozen, freezeMap, recordDevice,
  riskPrecheck, riskFinish, isAdminAction, adminHandle, RISK
};
