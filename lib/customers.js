// Müştəri profili, ban, balans, keşbek cədvəlləri və keşbek hesablaması
let customersReady = null;
function ensureCustomerTables(pool) {
  if (!customersReady) {
    customersReady = (async function () {
      await pool.query(`create table if not exists customer_profiles (
        user_id text primary key,
        note text,
        blocked boolean not null default false,
        balance numeric(10,2) not null default 0,
        updated_at timestamptz not null default now())`);
      await pool.query("alter table customer_profiles add column if not exists phone text");
      await pool.query("alter table customer_profiles add column if not exists last_ip text");
      await pool.query(`create table if not exists customer_ledger (
        id bigserial primary key,
        user_id text not null,
        amount numeric(10,2) not null,
        reason text,
        created_at timestamptz not null default now())`);
      await pool.query(`create table if not exists banned_ips (
        ip text primary key,
        reason text,
        created_at timestamptz not null default now())`);
      await pool.query(`create table if not exists cashback_config (
        id integer primary key default 1,
        percent numeric(5,2) not null default 10 check (percent >= 0 and percent <= 50))`);
      await pool.query("insert into cashback_config (id, percent) values (1, 10) on conflict (id) do nothing");
      await pool.query("alter table cashback_config add column if not exists rules text not null default ''");
      for (const col of ["rules_ru", "rules_en", "topup_az", "topup_ru", "topup_en"]) {
        await pool.query("alter table cashback_config add column if not exists " + col + " text not null default ''");
      }
      // orders cədvəli hələ yaranmayıbsa balans xətası verməsin (sifariş cədvəli öz modulunda yaranır)
      try {
        // Mövcud sifarişlər üçün keşbek artıq hesablanmış sayılır (default true); yeni sifarişlər false ilə yaranır
        await pool.query("alter table orders add column if not exists cashback_done boolean not null default true");
        await pool.query("alter table orders add column if not exists cashback_amount numeric(10,2) not null default 0");
        await pool.query("alter table orders add column if not exists balance_reverted boolean not null default true");
      } catch (e) {
        console.error("customers: orders alter keçildi:", e && e.message);
      }
    })().catch(function (e) { customersReady = null; throw e; });
  }
  return customersReady;
}

// Sifariş «Hazırdır» (completed) olduqda keşbeki bir dəfə balansa yazır
async function creditCashback(db, orderId) {
  const r = await db.query(
    "update orders set cashback_done = true where id = $1 and cashback_done = false returning user_id, total",
    [String(orderId)]);
  if (!r.rowCount) return 0;
  const cfg = await db.query("select percent from cashback_config where id = 1");
  const pct = cfg.rows[0] ? Number(cfg.rows[0].percent) : 0;
  const amount = Math.round(Number(r.rows[0].total) * pct) / 100;
  if (!(amount > 0)) return 0;
  const userId = r.rows[0].user_id;
  await db.query(
    "insert into customer_profiles (user_id, balance) values ($1, 0) on conflict (user_id) do nothing", [userId]);
  await db.query(
    "update customer_profiles set balance = balance + $2, updated_at = now() where user_id = $1", [userId, amount]);
  await db.query("update orders set cashback_amount = $2 where id = $1", [String(orderId), amount]);
  await db.query(
    "insert into customer_ledger (user_id, amount, reason) values ($1, $2, $3)",
    [userId, amount, "Keşbek (" + pct + "%) · Sifariş #" + String(orderId).slice(0, 8)]);
  return amount;
}

// Sifariş ləğv olunduqda: işlədilən balans qaytarılır, alınmış keşbek geri götürülür (bir dəfə)
async function reverseOrder(db, orderId) {
  const r = await db.query(
    `update orders set balance_reverted = true where id = $1 and balance_reverted = false
     returning user_id, balance_used, cashback_amount, coupon_code`, [String(orderId)]);
  if (!r.rowCount) return;
  const o = r.rows[0];
  const uid = o.user_id;
  const tag = "Sifariş #" + String(orderId).slice(0, 8);
  await db.query(
    "insert into customer_profiles (user_id, balance) values ($1, 0) on conflict (user_id) do nothing", [uid]);
  const used = Number(o.balance_used || 0);
  if (used > 0) {
    await db.query(
      "update customer_profiles set balance = balance + $2, updated_at = now() where user_id = $1", [uid, used]);
    await db.query(
      "insert into customer_ledger (user_id, amount, reason) values ($1, $2, $3)",
      [uid, used, "Ləğv: balans qaytarıldı · " + tag]);
  }
  // Kupon istifadəsi geri qaytarılır (müştəri kuponu yenidən işlədə bilsin, limit sayğacı düzəlsin)
  if (o.coupon_code) {
    const t = await db.query("select to_regclass('public.coupon_uses') as u, to_regclass('public.coupons') as c");
    if (t.rows[0].u && t.rows[0].c) {
      const del = await db.query(
        "delete from coupon_uses where code = $1 and user_id = $2 and order_id = $3",
        [o.coupon_code, uid, String(orderId)]);
      if (del.rowCount) {
        await db.query("update coupons set used_count = greatest(used_count - 1, 0) where code = $1", [o.coupon_code]);
      }
    }
  }
  const cb = Number(o.cashback_amount || 0);
  if (cb > 0) {
    // Keşbek tam geri alınır. Müştəri onu artıq xərcləyibsə balans mənfiyə düşür
    // (sonrakı keşbeklə örtülür; sifarişdə mənfi balans işlədilmir).
    const take = cb;
    if (take > 0) {
      await db.query(
        "update customer_profiles set balance = balance - $2, updated_at = now() where user_id = $1", [uid, take]);
      await db.query(
        "insert into customer_ledger (user_id, amount, reason) values ($1, $2, $3)",
        [uid, -take, "Ləğv: keşbek geri alındı · " + tag]);
    }
  }
}


// Ödəniş mərhələsi: yeni statuslar (awaiting_payment, payment_review), kart məlumatı və çek cədvəli
let paymentReady = null;
function ensurePaymentSchema(pool) {
  if (!paymentReady) {
    paymentReady = (async function () {
      await pool.query("alter table orders add column if not exists pay_info text");
      await pool.query("alter table orders add column if not exists pay_reject_reason text");
      await pool.query("alter table orders add column if not exists pay_approved_at timestamptz");
      // Çek şəklinin barmaq izi (təkrar çekin aşkarlanması üçün; şəkil silinsə də izi qalır)
      await pool.query(`create table if not exists receipt_hashes (
        hash text not null,
        order_id text not null,
        created_at timestamptz not null default now(),
        primary key (hash, order_id))`);
      // Sifariş tarixçəsi (kim, nə vaxt, nə etdi)
      await pool.query(`create table if not exists order_events (
        id bigserial primary key,
        order_id text not null,
        actor text not null,
        action text not null,
        detail text,
        created_at timestamptz not null default now())`);
      await pool.query("create index if not exists order_events_order_idx on order_events (order_id, created_at)");
      await pool.query(`create table if not exists order_receipts (
        order_id text primary key,
        user_id text not null,
        mime text not null,
        data bytea not null,
        created_at timestamptz not null default now())`);
      // Status sütununda CHECK məhdudiyyəti və ya enum varsa, yeni statuslar bloklanmasın
      try {
        const c = await pool.query(
          `select data_type, udt_name from information_schema.columns
           where table_schema = 'public' and table_name = 'orders' and column_name = 'status'`);
        if (c.rows[0] && c.rows[0].data_type === "USER-DEFINED") {
          const t = String(c.rows[0].udt_name).replace(/[^a-zA-Z0-9_]/g, "");
          for (const v of ["awaiting_payment", "payment_review"]) {
            await pool.query("alter type " + t + " add value if not exists '" + v + "'");
          }
        } else {
          await pool.query(`do $$ declare c record; begin
            for c in select conname from pg_constraint
              where conrelid = 'public.orders'::regclass and contype = 'c'
                and pg_get_constraintdef(oid) ilike '%status%' loop
              execute format('alter table public.orders drop constraint %I', c.conname);
            end loop; end $$`);
        }
      } catch (e) {
        console.error("payment schema: status məhdudiyyəti keçildi:", e && e.message);
      }
    })().catch(function (e) { paymentReady = null; throw e; });
  }
  return paymentReady;
}

// Tarixçəyə yazı. Xəta olsa əsas əməliyyata mane olmur.
async function logEvent(db, orderId, actor, action, detail) {
  try {
    await db.query(
      "insert into order_events (order_id, actor, action, detail) values ($1, $2, $3, $4)",
      [String(orderId), String(actor), String(action).slice(0, 200), detail == null ? null : String(detail).slice(0, 500)]);
  } catch (e) {
    console.error("logEvent:", e && e.message);
  }
}

// Təsdiqlənmiş / bağlanmış sifarişlərin çek şəkilləri bu qədər gündən sonra silinir (barmaq izi qalır)
const RECEIPT_DAYS = 60;
let lastCleanup = 0;
async function cleanupReceipts(pool) {
  if (Date.now() - lastCleanup < 3600000) return 0;
  lastCleanup = Date.now();
  try {
    const r = await pool.query(
      `delete from order_receipts rc using orders o
       where o.id::text = rc.order_id
         and o.status in ('confirmed', 'processing', 'completed', 'cancelled')
         and rc.created_at < now() - interval '${RECEIPT_DAYS} days'`);
    return r.rowCount;
  } catch (e) {
    console.error("cleanupReceipts:", e && e.message);
    return 0;
  }
}

// Ödəniş müddəti (saat): admin təsdiqləyəndən sonra müştəri bu vaxt ərzində ödəməsə sifariş ləğv olunur
const PAY_HOURS = 24;
let lastExpire = 0;
// Müddəti bitmiş "ödəniş gözlənilir" sifarişləri ləğv edir (balans və kupon qaytarılır). Ən çox dəqiqədə bir dəfə işləyir.
async function expireUnpaid(pool) {
  if (Date.now() - lastExpire < 60000) return 0;
  lastExpire = Date.now();
  let n = 0;
  try {
    await ensureCustomerTables(pool);
    await ensurePaymentSchema(pool);
    await cleanupReceipts(pool);
    const r = await pool.query(
      `select id from orders where status = 'awaiting_payment'
         and coalesce(pay_approved_at, updated_at) < now() - interval '${PAY_HOURS} hours' limit 50`);
    for (const row of r.rows) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const u = await client.query(
          `update orders set status = 'cancelled', pay_reject_reason = $2, updated_at = now()
           where id = $1 and status = 'awaiting_payment' returning id`,
          [row.id, "Ödəniş müddəti (" + PAY_HOURS + " saat) bitdi"]);
        if (u.rowCount) { await reverseOrder(client, row.id); n++; }
        await client.query("COMMIT");
        if (u.rowCount) await logEvent(pool, row.id, "sistem", "Avtomatik ləğv", "Ödəniş müddəti (" + PAY_HOURS + " saat) bitdi");
      } catch (e) {
        await client.query("ROLLBACK").catch(function () {});
        console.error("expireUnpaid:", e && e.message);
      } finally {
        client.release();
      }
    }
  } catch (e) {
    console.error("expireUnpaid:", e && e.message);
  }
  return n;
}

module.exports = { ensureCustomerTables, creditCashback, reverseOrder, ensurePaymentSchema, expireUnpaid, logEvent, PAY_HOURS, RECEIPT_DAYS };
