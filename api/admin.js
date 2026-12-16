const crypto = require("crypto");
const { pool } = require("./_db");
const AUTH = require("./_auth");
const { ensureDiscountTable } = require("../lib/pricing");
const { ensureCustomerTables, creditCashback, reverseOrder, ensurePaymentSchema, expireUnpaid, logEvent, RECEIPT_DAYS } = require("../lib/customers");
const { expiringSql } = require("../lib/subs");
const SEC = require("../lib/security");

const IMG_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+\/=]+)$/;
const IMG_MAX_BYTES = 2 * 1024 * 1024;
let imagesReady = null;
async function ensureImages() {
  if (!imagesReady) {
    imagesReady = pool.query(
      `create table if not exists product_images (
         id text primary key, mime text not null, data bytea not null,
         created_at timestamptz not null default now())`
    ).catch(function (e) { imagesReady = null; throw e; });
  }
  return imagesReady;
}
let noteColReady = null;
async function ensureNoteCol() {
  if (!noteColReady) {
    noteColReady = pool.query("alter table orders add column if not exists admin_note text")
      .catch(function (e) { noteColReady = null; throw e; });
  }
  return noteColReady;
}
let delColReady = null;
async function ensureDelCol() {
  if (!delColReady) {
    delColReady = pool.query("alter table site_products add column if not exists deleted_at timestamptz")
      .catch(function (e) { delColReady = null; throw e; });
  }
  return delColReady;
}
let dlvColReady = null;
async function ensureDeliveryCol() {
  if (!dlvColReady) {
    dlvColReady = pool.query("alter table orders add column if not exists delivery_info text")
      .catch(function (e) { dlvColReady = null; throw e; });
  }
  return dlvColReady;
}
let couponsReady = null;
async function ensureCouponsTable() {
  if (!couponsReady) {
    couponsReady = pool.query(`create table if not exists coupons (
        code text primary key,
        kind text not null check (kind in ('percent', 'fixed')),
        value numeric(10,2) not null check (value > 0),
        min_total numeric(10,2) not null default 0,
        max_uses integer,
        used_count integer not null default 0,
        expires_at timestamptz,
        active boolean not null default true,
        created_at timestamptz not null default now())`)
      .catch(function (e) { couponsReady = null; throw e; });
  }
  return couponsReady;
}
const STATUSES = ["pending", "awaiting_payment", "payment_review", "confirmed", "processing", "completed", "cancelled"];

// Risk yoxlamasında saxlanılan sifariş (risk_hold) irəli aparıla bilməz. Sütun yoxdursa yoxlama keçilir.
async function riskHeldScore(id) {
  try {
    const h = await pool.query("select risk_hold, risk_score from orders where id = $1", [String(id)]);
    if (h.rows[0] && h.rows[0].risk_hold === true) return h.rows[0].risk_score;
  } catch (e) {}
  return null;
}
const MONTHS = [1, 2, 3, 6, 12];
const CAT_KEY_RE = /^[a-z0-9_]{2,40}$/;
const FAQ_LANGS = ["az", "ru", "en"];

function body(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  return req.body;
}

function sign(payload) {
  const secret = process.env.ADMIN_SECRET || "";
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(data).digest("base64url");
  return data + "." + sig;
}

const verify = AUTH.verify;

function safeEq(x, y) {
  const a = Buffer.from(String(x)), b = Buffer.from(String(y));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- 2FA (TOTP, RFC 6238). Yalnız ADMIN_TOTP_SECRET (base32) təyin olunubsa aktivdir. ----
function b32decode(s) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  s = String(s || "").toUpperCase().replace(/=+$/, "").replace(/[\s-]/g, "");
  let bits = 0, val = 0;
  const out = [];
  for (const ch of s) {
    const i = A.indexOf(ch);
    if (i < 0) return null;
    val = (val << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((val >>> (bits - 8)) & 255);
      bits -= 8;
      val &= (1 << bits) - 1;
    }
  }
  return Buffer.from(out);
}
function hotp(key, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", key).update(buf).digest();
  const o = h[19] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1000000).padStart(6, "0");
}
// Uyğun gələn addımı qaytarır (±1 pəncərə), yoxdursa null
function totpMatch(secretB32, code) {
  const key = b32decode(secretB32);
  if (!key || key.length < 10) return null;
  const c = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const step = Math.floor(Date.now() / 30000);
  for (const d of [-1, 0, 1]) {
    if (safeEq(hotp(key, step + d), c)) return step + d;
  }
  return null;
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return NaN;
  return Math.round(n * 100) / 100;
}

function txt(v) {
  const s = String(v == null ? "" : v).trim();
  return s ? s : null;
}

async function inner(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const action = (req.query && req.query.action) || "";

  if (req.method === "POST" && action === "login") {
    const pass = String(process.env.ADMIN_PASSWORD || "").trim();
    const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    if (!pass || !adminEmail || !process.env.ADMIN_SECRET || String(process.env.ADMIN_SECRET).length < 32) {
      return res.status(500).json({ ok: false, error: "ADMIN_EMAIL, ADMIN_PASSWORD və ya ADMIN_SECRET (32+ simvol) Vercel-də təyin olunmayıb." });
    }
    const ip = AUTH.clientIp(req);
    // fail-closed: baza işləməsə də brute-force limiti keçilmir
    const okIp = await AUTH.rateLimit("login:" + ip, 8, 900, true);
    const okAll = await AUTH.rateLimit("login:all", 120, 900, true);
    if (!okIp || !okAll) {
      await AUTH.audit("login_blocked", null, ip);
      return res.status(429).json({ ok: false, error: "Çox sayda cəhd. Bir az sonra yenidən yoxlayın." });
    }
    const b = body(req);
    // Hər iki sahə həmişə yoxlanır (hansının səhv olduğu bilinməsin)
    const okEmail = safeEq(String(b.email || "").trim().toLowerCase(), adminEmail);
    const okPass = safeEq(String(b.password || "").trim(), pass);
    if (!(okEmail && okPass)) {
      await AUTH.audit("login_failed", null, ip);
      await new Promise(function (r) { setTimeout(r, 700); });
      return res.status(401).json({ ok: false, error: "E-poçt və ya şifrə yanlışdır." });
    }
    const totpSecret = String(process.env.ADMIN_TOTP_SECRET || "").trim();
    if (totpSecret) {
      const b32 = b32decode(totpSecret);
      if (!b32 || b32.length < 10) {
        return res.status(500).json({ ok: false, error: "ADMIN_TOTP_SECRET düzgün base32 deyil (Vercel-də yoxlayın)." });
      }
      const code = String(b.code || "").replace(/\s/g, "");
      if (!code) {
        return res.status(401).json({ ok: false, need_code: true, error: "2FA kodunu daxil edin." });
      }
      const matched = totpMatch(totpSecret, code);
      // eyni kod ikinci dəfə işləməsin (replay qorunması), baza xətasında icazə verilmir
      const fresh = matched !== null && (await AUTH.rateLimit("totp:" + matched, 1, 120, true));
      if (!fresh) {
        await AUTH.audit("login_2fa_failed", null, ip);
        await new Promise(function (r) { setTimeout(r, 700); });
        return res.status(401).json({ ok: false, need_code: true, error: "2FA kodu yanlışdır və ya vaxtı bitib." });
      }
    }
    await AUTH.audit("login_ok", null, ip);
    const token = sign({ role: "admin", iat: Date.now(), exp: Date.now() + 8 * 60 * 60 * 1000 });
    return res.status(200).json({ ok: true, token: token });
  }

  const h = req.headers.authorization || "";
  const p = verify(h.replace(/^Bearer\s+/i, "").trim());
  if (!p || p.role !== "admin") return res.status(401).json({ ok: false, error: "Admin girişi tələb olunur." });

  if (req.method === "GET" && action === "me") {
    return res.status(200).json({ ok: true, isAdmin: true });
  }

  if (req.method === "GET" && action === "orders") {
    const r = await pool.query(
      `select o.id, o.total, o.status, o.items, o.created_at, u.email
       from orders o left join neon_auth."user" u on u.id = o.user_id
       order by o.created_at desc limit 200`);
    return res.status(200).json({ ok: true, orders: r.rows });
  }
  if (req.method === "GET" && action === "customers") {
    const r = await pool.query(
      `select u.id, u.name, u.email,
              count(o.id)::int as order_count,
              coalesce(sum(o.total) filter (where o.status in ('confirmed', 'processing', 'completed')), 0) as total_spent,
              max(o.created_at) as last_order
       from neon_auth."user" u
       left join orders o on o.user_id = u.id
       group by u.id, u.name, u.email
       order by max(o.created_at) desc nulls last, u.email
       limit 500`);
    return res.status(200).json({ ok: true, customers: r.rows });
  }
  if (req.method === "POST" && action === "order_status") {
    const b = body(req);
    if (!STATUSES.includes(b.status)) return res.status(400).json({ ok: false, error: "Status yanlışdır." });
    // Ləğv edilmiş sifariş yenidən açıla bilməz (balans artıq qaytarılıb; açılsa müştəri pulsuz məhsul alar).
    // Yoxlama eyni sorğuda aparılır ki, iki sorğunun yarışı (race) keçid yarada bilməsin.
    // Status dəyişikliyi + keşbek / ləğv (balans, kupon qaytarılması) BİR tranzaksiyadadır:
    // yan əməliyyat xəta versə status da geri qaytarılır (əvvəl status dəyişib keşbek getmirdi).
    // Risk yoxlamasında olan sifariş əvvəl "Təhlükəsizdir" ilə buraxılmalıdır (ləğv həmişə mümkündür).
    // Sütun hələ yoxdursa (heç bir sifariş riskləndirilməyibsə) yoxlama səssizcə keçilir.
    if (b.status === "awaiting_payment" || b.status === "confirmed" || b.status === "processing" || b.status === "completed") {
      let held = null;
      try {
        const h = await pool.query("select risk_hold, risk_score from orders where id = $1", [String(b.id)]);
        if (h.rows[0] && h.rows[0].risk_hold === true) held = h.rows[0].risk_score;
      } catch (e) { held = null; }
      if (held !== null) {
        return res.status(409).json({ ok: false, error: "Bu sifariş risk yoxlamasındadır (risk balı " + held + "). Əvvəl kartdakı «Təhlükəsizdir — burax» düyməsi ilə buraxın." });
      }
    }
    await ensureCustomerTables(pool);
    await ensurePaymentSchema(pool);
    const client = await pool.connect();
    let r, prevStatus = null;
    try {
      await client.query("BEGIN");
      const pv = await client.query("select status from orders where id = $1 for update", [String(b.id)]);
      prevStatus = pv.rows[0] ? pv.rows[0].status : null;
      r = await client.query(
        `update orders set status = $1, updated_at = now()
         where id = $2 and (status <> 'cancelled' or $1 = 'cancelled')
         returning id, status`,
        [b.status, String(b.id)]);
      if (!r.rowCount) {
        await client.query("ROLLBACK");
        const ex = await pool.query("select status from orders where id = $1", [String(b.id)]);
        if (ex.rowCount) {
          return res.status(409).json({ ok: false, error: "Ləğv edilmiş sifarişin statusu dəyişdirilə bilməz. Müştəri üçün yeni sifariş yaradın." });
        }
        return res.status(404).json({ ok: false, error: "Sifariş tapılmadı." });
      }
      // Keşbek yalnız sifariş «Hazırdır» (completed) olanda verilir
      if (b.status === "completed") {
        await creditCashback(client, b.id);
      }
      if (b.status === "cancelled") {
        await reverseOrder(client, b.id);
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(function () {});
      console.error("order_status:", e);
      return res.status(500).json({ ok: false, error: "Status dəyişmədi (balans/keşbek xətası). Yenidən cəhd edin." });
    } finally {
      client.release();
    }
    await logEvent(pool, b.id, "admin", "Status dəyişdi", (prevStatus || "?") + " → " + b.status);
    return res.status(200).json({ ok: true, order: r.rows[0] });
  }

  // ================= ÖDƏNİŞ AXINI (təsdiq → kart məlumatı → çek → ödəniş təsdiqi) =================
  if (req.method === "POST" && action === "order_approve") {
    const b = body(req);
    const payInfo = String(b.pay_info == null ? "" : b.pay_info).trim().slice(0, 1000);
    const held = await riskHeldScore(b.id);
    if (held !== null) {
      return res.status(409).json({ ok: false, error: "Bu sifariş risk yoxlamasındadır (risk balı " + held + "). Əvvəl «Təhlükəsizdir — burax» ilə buraxın." });
    }
    await ensureCustomerTables(pool);
    await ensurePaymentSchema(pool);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const o = await client.query("select status, total from orders where id = $1 for update", [String(b.id)]);
      if (!o.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ ok: false, error: "Sifariş tapılmadı." }); }
      if (o.rows[0].status !== "pending") {
        await client.query("ROLLBACK");
        return res.status(409).json({ ok: false, error: "Bu sifariş artıq təsdiqlənib və ya ləğv edilib." });
      }
      let status;
      if (Number(o.rows[0].total) > 0) {
        if (!payInfo) {
          await client.query("ROLLBACK");
          return res.status(400).json({ ok: false, error: "Ödəniş məlumatını (kart nömrəsi, ad) yazın." });
        }
        status = "awaiting_payment";
        await client.query(
          "update orders set status = $2, pay_info = $3, pay_reject_reason = null, pay_approved_at = now(), updated_at = now() where id = $1",
          [String(b.id), status, payInfo]);
      } else {
        // Tam balansla ödənilib: ödəniş mərhələsi yoxdur
        status = "confirmed";
        await client.query("update orders set status = $2, updated_at = now() where id = $1", [String(b.id), status]);
      }
      await client.query("COMMIT");
      await logEvent(pool, b.id, "admin", "Sifarişi təsdiqlədi", status === "awaiting_payment" ? "ödəniş məlumatı göndərildi" : "0 AZN, ödəniş tələb olunmur");
      return res.status(200).json({ ok: true, status: status });
    } catch (e) {
      await client.query("ROLLBACK").catch(function () {});
      console.error("order_approve:", e);
      return res.status(500).json({ ok: false, error: "Təsdiq alınmadı. Yenidən cəhd edin." });
    } finally {
      client.release();
    }
  }
  if (req.method === "GET" && action === "order_events") {
    await ensurePaymentSchema(pool);
    const r = await pool.query(
      "select actor, action, detail, created_at from order_events where order_id = $1 order by created_at, id",
      [String((req.query && req.query.id) || "")]);
    return res.status(200).json({ ok: true, events: r.rows });
  }
  if (req.method === "GET" && action === "receipt") {
    await ensurePaymentSchema(pool);
    const r = await pool.query("select mime, data from order_receipts where order_id = $1", [String((req.query && req.query.id) || "")]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Çek tapılmadı (təsdiqlənmiş sifarişlərin çekləri " + RECEIPT_DAYS + " gündən sonra silinir)." });
    return res.status(200).json({ ok: true, image: "data:" + r.rows[0].mime + ";base64," + r.rows[0].data.toString("base64") });
  }
  if (req.method === "POST" && action === "payment_confirm") {
    const b = body(req);
    await ensureCustomerTables(pool);
    await ensurePaymentSchema(pool);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const r = await client.query(
        `update orders set status = 'confirmed', pay_reject_reason = null, updated_at = now()
         where id = $1 and status in ('payment_review', 'awaiting_payment') returning id`, [String(b.id)]);
      if (!r.rowCount) {
        await client.query("ROLLBACK");
        return res.status(409).json({ ok: false, error: "Sifariş ödəniş gözləmə mərhələsində deyil." });
      }
      await client.query("COMMIT");
      await logEvent(pool, b.id, "admin", "Ödənişi təsdiqlədi", null);
      return res.status(200).json({ ok: true, status: "confirmed" });
    } catch (e) {
      await client.query("ROLLBACK").catch(function () {});
      console.error("payment_confirm:", e);
      return res.status(500).json({ ok: false, error: "Ödəniş təsdiqlənmədi. Yenidən cəhd edin." });
    } finally {
      client.release();
    }
  }
  if (req.method === "POST" && action === "payment_reject") {
    const b = body(req);
    const reason = String(b.reason == null ? "" : b.reason).trim().slice(0, 300);
    if (!reason) return res.status(400).json({ ok: false, error: "Rədd səbəbini yazın." });
    await ensurePaymentSchema(pool);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const r = await client.query(
        `update orders set status = 'awaiting_payment', pay_reject_reason = $2, pay_approved_at = now(), updated_at = now()
         where id = $1 and status = 'payment_review' returning id`, [String(b.id), reason]);
      if (!r.rowCount) {
        await client.query("ROLLBACK");
        return res.status(409).json({ ok: false, error: "Sifariş çek yoxlama mərhələsində deyil." });
      }
      await client.query("delete from order_receipts where order_id = $1", [String(b.id)]);
      await client.query("COMMIT");
      await logEvent(pool, b.id, "admin", "Çeki rədd etdi", reason);
      return res.status(200).json({ ok: true, status: "awaiting_payment" });
    } catch (e) {
      await client.query("ROLLBACK").catch(function () {});
      console.error("payment_reject:", e);
      return res.status(500).json({ ok: false, error: "Rədd edilmədi. Yenidən cəhd edin." });
    } finally {
      client.release();
    }
  }

  if (req.method === "GET" && action === "products") {
    await ensureDelCol();
    const cats = await pool.query("select key, name_az from categories order by sort_order, name_az");
    const prods = await pool.query(
      `select p.product_key, p.name_az, p.name_ru, p.name_en, p.category_key, p.image_url, p.active, p.sort_order,
              pp.price_1_month, pp.price_2_month, pp.price_3_month, pp.price_6_month, pp.price_12_month,
              pp.sale_1_price, pp.sale_2_price, pp.sale_3_price, pp.sale_6_price, pp.sale_12_price,
              pp.sale_1_active, pp.sale_2_active, pp.sale_3_active, pp.sale_6_active, pp.sale_12_active
       from site_products p
       left join product_prices pp on pp.product_key = p.product_key
       where p.deleted_at is null
       order by p.sort_order, p.name_az`);
    return res.status(200).json({ ok: true, categories: cats.rows, products: prods.rows });
  }

  if (req.method === "POST" && action === "product_save") {
    const b = body(req);
    const key = String(b.product_key || "");
    const nameAz = txt(b.name_az);
    if (!key) return res.status(400).json({ ok: false, error: "Məhsul açarı yoxdur." });
    if (!nameAz) return res.status(400).json({ ok: false, error: "Azərbaycanca ad daxil edin." });
    const r = await pool.query(
      `update site_products
       set name = $2, name_az = $2, name_ru = $3, name_en = $4, category_key = $5,
           image_url = $6, active = $7, sort_order = coalesce($8, sort_order)
       where product_key = $1 returning product_key`,
      [key, nameAz, txt(b.name_ru), txt(b.name_en), txt(b.category_key), txt(b.image_url),
       !!b.active, Number.isFinite(parseInt(b.sort_order, 10)) ? parseInt(b.sort_order, 10) : null]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Məhsul tapılmadı." });
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST" && action === "product_reorder") {
    const b = body(req);
    const order = Array.isArray(b.order) ? b.order.map(String).slice(0, 500) : [];
    if (!order.length) return res.status(400).json({ ok: false, error: "Sıra boşdur." });
    const client = await pool.connect();
    try {
      await client.query("begin");
      for (let i = 0; i < order.length; i++) {
        await client.query("update site_products set sort_order = $2 where product_key = $1", [order[i], (i + 1) * 10]);
      }
      await client.query("commit");
    } catch (e) {
      await client.query("rollback").catch(function () {});
      console.error("product_reorder:", e);
      return res.status(500).json({ ok: false, error: "Sıra yadda saxlanmadı." });
    } finally {
      client.release();
    }
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST" && action === "price_save") {
    const b = body(req);
    const key = String(b.product_key || "");
    const prices = b.prices || {};
    if (!key) return res.status(400).json({ ok: false, error: "Məhsul açarı yoxdur." });
    const exists = await pool.query("select 1 from site_products where product_key = $1", [key]);
    if (!exists.rowCount) return res.status(404).json({ ok: false, error: "Məhsul tapılmadı." });

    const cols = [];
    const vals = [];
    for (const m of MONTHS) {
      const row = prices[m] || {};
      const price = num(row.price);
      const sale = num(row.sale);
      if (Number.isNaN(price) || Number.isNaN(sale)) {
        return res.status(400).json({ ok: false, error: "Qiymət mənfi və ya düzgün olmayan rəqəmdir (" + m + " ay)." });
      }
      const saleOn = !!row.saleActive && sale !== null && sale > 0;
      cols.push("price_" + m + "_month", "sale_" + m + "_price", "sale_" + m + "_active");
      vals.push(price, sale, saleOn);
    }
    const sets = cols.map((c, i) => c + " = $" + (i + 2)).join(", ");
    const upd = await pool.query(
      "update product_prices set " + sets + ", updated_at = now() where product_key = $1 returning product_key",
      [key].concat(vals));
    if (!upd.rowCount) {
      // $1 = product_key, $2... = qiymət dəyərləri (update ilə eyni sıra)
      const ph = cols.map((c, i) => "$" + (i + 2)).join(", ");
      await pool.query(
        "insert into product_prices (product_key, product_name, " + cols.join(", ") + ") " +
        "values ($1, (select name_az from site_products where product_key = $1), " + ph + ")",
        [key].concat(vals));
    }
    return res.status(200).json({ ok: true });
  }

  // ---------- KATEQORİYALAR ----------
  if (req.method === "GET" && action === "categories") {
    const r = await pool.query(
      "select key, name_az, name_ru, name_en, icon, sort_order, active from categories order by sort_order, name_az");
    return res.status(200).json({ ok: true, categories: r.rows });
  }

  if (req.method === "POST" && action === "category_save") {
    const b = body(req);
    const key = String(b.key || "").trim();
    const nameAz = txt(b.name_az);
    if (!nameAz) return res.status(400).json({ ok: false, error: "Azərbaycanca ad daxil edin." });
    const sort = parseInt(b.sort_order, 10) || 0;
    const upd = await pool.query(
      `update categories set name_az = $2, name_ru = $3, name_en = $4, icon = $5, sort_order = $6, active = $7
       where key = $1 returning key`,
      [key, nameAz, txt(b.name_ru), txt(b.name_en), txt(b.icon), sort, !!b.active]);
    if (upd.rowCount) return res.status(200).json({ ok: true });
    if (!CAT_KEY_RE.test(key)) {
      return res.status(400).json({ ok: false, error: "Açar yalnız kiçik latın hərfi, rəqəm və _ ola bilər (2–40 simvol)." });
    }
    await pool.query(
      `insert into categories (key, name_az, name_ru, name_en, icon, sort_order, active)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [key, nameAz, txt(b.name_ru), txt(b.name_en), txt(b.icon), sort, !!b.active]);
    return res.status(200).json({ ok: true });
  }

  // ---------- FAQ ----------
  if (req.method === "GET" && action === "faqs") {
    const r = await pool.query(
      "select id, question, answer, language, sort_order, active from site_faqs order by language, sort_order, created_at");
    return res.status(200).json({ ok: true, faqs: r.rows });
  }

  if (req.method === "POST" && action === "faq_save") {
    const b = body(req);
    const lang = String(b.language || "az");
    const q = txt(b.question);
    const a = txt(b.answer);
    if (!FAQ_LANGS.includes(lang)) return res.status(400).json({ ok: false, error: "Dil yanlışdır." });
    if (!q || !a) return res.status(400).json({ ok: false, error: "Sual və cavab daxil edin." });
    const sort = parseInt(b.sort_order, 10) || 0;
    if (b.id) {
      const r = await pool.query(
        `update site_faqs set question = $2, answer = $3, language = $4, sort_order = $5, active = $6
         where id = $1 returning id`,
        [String(b.id), q, a, lang, sort, !!b.active]);
      if (!r.rowCount) return res.status(404).json({ ok: false, error: "Sual tapılmadı." });
      return res.status(200).json({ ok: true, id: r.rows[0].id });
    }
    const r = await pool.query(
      `insert into site_faqs (question, answer, language, sort_order, active)
       values ($1, $2, $3, $4, $5) returning id`,
      [q, a, lang, sort, !!b.active]);
    return res.status(200).json({ ok: true, id: r.rows[0].id });
  }

  if (req.method === "POST" && action === "faq_delete") {
    const b = body(req);
    const r = await pool.query("delete from site_faqs where id = $1 returning id", [String(b.id || "")]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Sual tapılmadı." });
    return res.status(200).json({ ok: true });
  }

  // ---------- ŞƏKİL YÜKLƏMƏ ----------
  // Link birbaşa API-yə gedir (/api/products?img=ID), yönləndirmədən (rewrite) asılı deyil
  if (req.method === "POST" && action === "image_upload") {
    try {
      const b = body(req);
      const m = IMG_RE.exec(String(b.data || ""));
      if (!m) return res.status(400).json({ ok: false, error: "Yalnız JPG, PNG və ya WEBP şəkil yükləyin." });
      const buf = Buffer.from(m[2], "base64");
      if (!buf.length) return res.status(400).json({ ok: false, error: "Şəkil boşdur." });
      if (buf.length > IMG_MAX_BYTES) return res.status(413).json({ ok: false, error: "Şəkil çox böyükdür (maksimum 2 MB)." });
      const okMagic =
        (m[1] === "image/jpeg" && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ||
        (m[1] === "image/png" && buf.toString("hex", 0, 4) === "89504e47") ||
        (m[1] === "image/webp" && buf.length > 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP");
      if (!okMagic) return res.status(400).json({ ok: false, error: "Fayl şəkil formatına uyğun deyil." });
      await ensureImages();
      const id = crypto.randomBytes(16).toString("hex");
      await pool.query("insert into product_images (id, mime, data) values ($1, $2, $3)", [id, m[1], buf]);
      return res.status(200).json({ ok: true, url: "/api/products?img=" + id });
    } catch (e) {
      console.error("image_upload:", e);
      return res.status(500).json({ ok: false, error: "Şəkil bazaya yazılmadı." });
    }
  }

  // ---------- YENİ MƏHSUL ----------
  if (req.method === "POST" && action === "product_create") {
    const b = body(req);
    const slug = String(b.slug || "").trim().toLowerCase();
    const nameAz = txt(b.name_az);
    if (!/^[a-z0-9][a-z0-9-]{1,79}$/.test(slug)) {
      return res.status(400).json({ ok: false, error: "Link adı yalnız kiçik latın hərfi, rəqəm və - ola bilər (2–80 simvol)." });
    }
    if (!nameAz) return res.status(400).json({ ok: false, error: "Azərbaycanca ad daxil edin." });
    const cat = txt(b.category_key);
    if (cat) {
      const c = await pool.query("select 1 from categories where key = $1", [cat]);
      if (!c.rowCount) return res.status(400).json({ ok: false, error: "Kateqoriya tapılmadı." });
    }
    const img = txt(b.image_url);
    if (img && AUTH.safeUrl(img) === false) {
      return res.status(400).json({ ok: false, error: "Şəkil linki yanlışdır." });
    }
    const dup = await pool.query("select 1 from site_products where product_key = $1 or slug = $1", [slug]);
    if (dup.rowCount) return res.status(409).json({ ok: false, error: "Bu link adı artıq istifadə olunub." });
    const r = await pool.query(
      `insert into site_products
         (product_key, slug, name, name_az, name_ru, name_en, category_key, image_url, active, sort_order)
       values ($1, $1, $2, $2, $3, $4, $5, $6, $7,
               (select coalesce(max(sort_order), 0) + 10 from site_products))
       returning product_key`,
      [slug, nameAz, txt(b.name_ru), txt(b.name_en), cat, img, b.active !== false]);
    return res.status(200).json({ ok: true, product_key: r.rows[0].product_key });
  }
  // ================= ADMIN-EXTRA (başlanğıc) =================
  if (req.method === "GET" && action === "orders2") {
    await ensureNoteCol();
    await ensureDeliveryCol();
    await ensurePaymentSchema(pool);
    await expireUnpaid(pool);
    await SEC.ensure(pool);
    const PAYCOLS = `o.pay_info, o.pay_reject_reason,
                exists (select 1 from order_receipts rc where rc.order_id = o.id::text) as has_receipt,
                (select string_agg(distinct left(h2.order_id, 8), ', ') from receipt_hashes h1
                   join receipt_hashes h2 on h2.hash = h1.hash and h2.order_id <> h1.order_id
                  where h1.order_id = o.id::text) as dup_of,`;
    let r;
    try {
      r = await pool.query(
        `select o.id, o.total, o.status, o.items, o.created_at, o.admin_note, o.delivery_info, ${PAYCOLS} u.email, u.name,
                o.risk_score, o.risk_reasons, o.risk_hold
         from orders o left join neon_auth."user" u on u.id = o.user_id
         order by o.created_at desc limit 500`);
    } catch (e) {
      r = await pool.query(
        `select o.id, o.total, o.status, o.items, o.created_at, o.admin_note, o.delivery_info, ${PAYCOLS} u.email, u.name
         from orders o left join neon_auth."user" u on u.id = o.user_id
         order by o.created_at desc limit 500`);
    }
    return res.status(200).json({ ok: true, orders: r.rows });
  }

  if (req.method === "GET" && action === "new_count") {
    await expireUnpaid(pool);
    const r = await pool.query(
      `select count(*) filter (where status in ('pending', 'payment_review'))::int as pending,
              count(*)::int as total, max(created_at) as last
       from orders`);
    return res.status(200).json({ ok: true, pending: r.rows[0].pending, total: r.rows[0].total, last: r.rows[0].last });
  }

  if (req.method === "POST" && action === "order_note") {
    const b = body(req);
    await ensureNoteCol();
    const r = await pool.query(
      "update orders set admin_note = $2, updated_at = now() where id = $1 returning id",
      [String(b.id), txt(b.note)]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Sifariş tapılmadı." });
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST" && action === "product_toggle") {
    const b = body(req);
    const r = await pool.query(
      "update site_products set active = $2 where product_key = $1 returning product_key",
      [String(b.product_key || ""), !!b.active]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Məhsul tapılmadı." });
    return res.status(200).json({ ok: true });
  }

  if (req.method === "GET" && action === "products_trash") {
    await ensureDelCol();
    const r = await pool.query(
      "select product_key, name_az, deleted_at from site_products where deleted_at is not null order by deleted_at desc");
    return res.status(200).json({ ok: true, products: r.rows });
  }

  if (req.method === "POST" && action === "product_delete") {
    await ensureDelCol();
    const key = String(body(req).product_key || "");
    if (!key) return res.status(400).json({ ok: false, error: "Məhsul açarı yoxdur." });
    const r = await pool.query(
      "update site_products set deleted_at = now(), active = false where product_key = $1 and deleted_at is null returning product_key", [key]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Məhsul tapılmadı." });
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST" && action === "product_restore") {
    await ensureDelCol();
    const key = String(body(req).product_key || "");
    const r = await pool.query(
      "update site_products set deleted_at = null, active = false where product_key = $1 and deleted_at is not null returning product_key", [key]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Məhsul tapılmadı." });
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST" && action === "product_purge") {
    await ensureDelCol();
    const key = String(body(req).product_key || "");
    if (!key) return res.status(400).json({ ok: false, error: "Məhsul açarı yoxdur." });
    const client = await pool.connect();
    try {
      await client.query("begin");
      const chk = await client.query("select 1 from site_products where product_key = $1 and deleted_at is not null", [key]);
      if (!chk.rowCount) { await client.query("rollback"); return res.status(404).json({ ok: false, error: "Silinmişlər arasında tapılmadı." }); }
      await client.query("delete from product_prices where product_key = $1", [key]);
      const t = await client.query("select to_regclass('public.product_content') as t");
      if (t.rows[0].t) await client.query("delete from product_content where product_key = $1", [key]);
      await client.query("delete from site_products where product_key = $1", [key]);
      await client.query("commit");
    } catch (e) {
      await client.query("rollback").catch(function () {});
      console.error("product_purge:", e);
      return res.status(500).json({ ok: false, error: "Silinmədi." });
    } finally {
      client.release();
    }
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST" && action === "product_duplicate") {
    const b = body(req);
    const src = String(b.product_key || "");
    const slug = String(b.slug || "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,79}$/.test(slug)) {
      return res.status(400).json({ ok: false, error: "Link adı yalnız kiçik latın hərfi, rəqəm və - ola bilər (2–80 simvol)." });
    }
    const dup = await pool.query("select 1 from site_products where product_key = $1 or slug = $1", [slug]);
    if (dup.rowCount) return res.status(409).json({ ok: false, error: "Bu link adı artıq istifadə olunub." });
    const client = await pool.connect();
    try {
      await client.query("begin");
      const ins = await client.query(
        `insert into site_products
           (product_key, slug, name, name_az, name_ru, name_en, category_key, image_url, active, sort_order)
         select $2::text, $2::text, name, coalesce(name_az, name) || ' (kopya)', name_ru, name_en,
                category_key, image_url, false,
                (select coalesce(max(sort_order), 0) + 10 from site_products)
         from site_products where product_key = $1`, [src, slug]);
      if (!ins.rowCount) { await client.query("rollback"); return res.status(404).json({ ok: false, error: "Mənbə məhsul tapılmadı." }); }
      const pc = [];
      MONTHS.forEach(function (m) { pc.push("price_" + m + "_month", "sale_" + m + "_price", "sale_" + m + "_active"); });
      await client.query(
        "insert into product_prices (product_key, product_name, " + pc.join(", ") + ") " +
        "select $2::text, (select name_az from site_products where product_key = $2), " + pc.join(", ") +
        " from product_prices where product_key = $1", [src, slug]);
      await client.query("commit");
    } catch (e) {
      await client.query("rollback").catch(function () {});
      console.error("product_duplicate:", e);
      return res.status(500).json({ ok: false, error: "Kopyalanmadı." });
    } finally {
      client.release();
    }
    return res.status(200).json({ ok: true, product_key: slug });
  }

  // Toplu qiymət dəyişmə: percent = +10 (10% bahalaşma) və ya -15 (15% ucuzlaşma); dry=true yalnız sayı qaytarır
  if (req.method === "POST" && action === "price_bulk") {
    const b = body(req);
    const percent = Number(b.percent);
    if (!Number.isFinite(percent) || percent === 0 || percent < -90 || percent > 300) {
      return res.status(400).json({ ok: false, error: "Faiz -90 ilə 300 arasında olmalıdır (0 olmaz)." });
    }
    const cat = txt(b.category_key);
    await ensureDelCol();
    const where = "where product_key in (select product_key from site_products where deleted_at is null and ($2::text is null or category_key = $2::text))";
    const factor = Number((1 + percent / 100).toFixed(4));
    if (b.dry) {
      const c = await pool.query("select count(*)::int as n from product_prices " + where + " and $1::numeric > 0", [factor, cat]);
      return res.status(200).json({ ok: true, count: c.rows[0].n });
    }
    const sets = [];
    MONTHS.forEach(function (m) {
      ["price_" + m + "_month", "sale_" + m + "_price"].forEach(function (col) {
        sets.push(col + " = case when " + col + " is null then null else round(" + col + "::numeric * $1::numeric, 2) end");
      });
    });
    const u = await pool.query(
      "update product_prices set " + sets.join(", ") + ", updated_at = now() " + where, [factor, cat]);
    return res.status(200).json({ ok: true, count: u.rowCount });
  }
  if (req.method === "POST" && action === "order_delivery") {
    const b = body(req);
    await ensureDeliveryCol();
    const r = await pool.query(
      "update orders set delivery_info = $2, updated_at = now() where id = $1 returning id",
      [String(b.id), txt(b.info)]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Sifariş tapılmadı." });
    await logEvent(pool, b.id, "admin", "Hesab məlumatını yenilədi", null);
    return res.status(200).json({ ok: true });
  }
  // ================= KUPONLAR =================
  if (req.method === "GET" && action === "coupons") {
    await ensureCouponsTable();
    const r = await pool.query(
      `select code, kind, value, min_total, max_uses, used_count, expires_at, active, created_at
       from coupons order by created_at desc`);
    return res.status(200).json({ ok: true, coupons: r.rows });
  }

  if (req.method === "POST" && action === "coupon_save") {
    await ensureCouponsTable();
    const b = body(req);
    const code = String(b.code || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
      return res.status(400).json({ ok: false, error: "Kod 3–40 simvol olmalıdır: böyük hərf, rəqəm, - və _." });
    }
    const kind = b.kind === "fixed" ? "fixed" : (b.kind === "percent" ? "percent" : null);
    if (!kind) return res.status(400).json({ ok: false, error: "Tip seçin (faiz və ya sabit AZN)." });
    const value = num(b.value);
    if (!(value > 0)) return res.status(400).json({ ok: false, error: "Dəyər 0-dan böyük olmalıdır." });
    if (kind === "percent" && value > 100) return res.status(400).json({ ok: false, error: "Faiz 100-dən çox ola bilməz." });
    const minTotal = (b.min_total === "" || b.min_total == null) ? 0 : num(b.min_total);
    if (!(minTotal >= 0)) return res.status(400).json({ ok: false, error: "Minimum məbləğ düzgün deyil." });
    let maxUses = null;
    if (b.max_uses !== "" && b.max_uses !== null && b.max_uses !== undefined) {
      maxUses = parseInt(b.max_uses, 10);
      if (!(maxUses >= 1)) return res.status(400).json({ ok: false, error: "Limit ən azı 1 olmalıdır (boş qoysanız limit olmayacaq)." });
    }
    let expires = null;
    if (b.expires_at) {
      // Admin Bakı vaxtı ilə daxil edir (+04:00), əgər saat qurşağı yazılmayıbsa
      const raw = String(b.expires_at);
      const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : raw + "+04:00");
      if (isNaN(d.getTime())) return res.status(400).json({ ok: false, error: "Bitmə tarixi düzgün deyil." });
      expires = d.toISOString();
    }
    const active = !(b.active === false || b.active === "false");
    await pool.query(
      `insert into coupons (code, kind, value, min_total, max_uses, expires_at, active)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (code) do update set kind = excluded.kind, value = excluded.value,
         min_total = excluded.min_total, max_uses = excluded.max_uses,
         expires_at = excluded.expires_at, active = excluded.active`,
      [code, kind, value, minTotal, maxUses, expires, active]);
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST" && action === "coupon_delete") {
    await ensureCouponsTable();
    const code = String(body(req).code || "").trim().toUpperCase();
    const r = await pool.query("select used_count from coupons where code = $1", [code]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Kupon tapılmadı." });
    if (r.rows[0].used_count > 0) {
      return res.status(400).json({ ok: false, error: "İstifadə olunmuş kuponu silmək olmaz. Onu söndürün." });
    }
    await pool.query("delete from coupons where code = $1", [code]);
    return res.status(200).json({ ok: true });
  }

  // ================= MÜŞTƏRİ PROFİLİ =================
  if (req.method === "GET" && action === "customer_detail") {
    await ensureCustomerTables(pool);
    const id = String(req.query.id || "");
    const u = await pool.query('select id, name, email from neon_auth."user" where id = $1', [id]);
    if (!u.rowCount) return res.status(404).json({ ok: false, error: "Müştəri tapılmadı." });
    const p = await pool.query("select note, blocked, balance from customer_profiles where user_id = $1", [id]);
    const o = await pool.query(
      `select id, total, status, items, created_at, coupon_code, discount_amount
       from orders where user_id = $1 order by created_at desc limit 200`, [id]);
    const l = await pool.query(
      "select amount, reason, created_at from customer_ledger where user_id = $1 order by created_at desc limit 50", [id]);
    return res.status(200).json({
      ok: true, user: u.rows[0],
      profile: p.rows[0] || { note: "", blocked: false, balance: 0 },
      orders: o.rows, ledger: l.rows
    });
  }

  if (req.method === "POST" && action === "customer_save") {
    await ensureCustomerTables(pool);
    const b = body(req);
    const id = String(b.id || "");
    if (!id) return res.status(400).json({ ok: false, error: "Müştəri göstərilməyib." });
    const note = String(b.note || "").trim().slice(0, 2000) || null;
    const blocked = b.blocked === true || b.blocked === "true";
    await pool.query(
      `insert into customer_profiles (user_id, note, blocked) values ($1, $2, $3)
       on conflict (user_id) do update set note = excluded.note, blocked = excluded.blocked, updated_at = now()`,
      [id, note, blocked]);
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST" && action === "customer_balance") {
    await ensureCustomerTables(pool);
    const b = body(req);
    const id = String(b.id || "");
    const amount = num(String(b.amount == null ? "" : b.amount).replace(",", "."));
    // num() mənfi rəqəmi NaN edir, ona görə mənfi məbləğ üçün ayrıca yoxlayırıq
    const raw = Number(String(b.amount == null ? "" : b.amount).replace(",", "."));
    if (!id || !Number.isFinite(raw) || raw === 0 || Math.abs(raw) > 100000) {
      return res.status(400).json({ ok: false, error: "Məbləğ düzgün deyil (0-dan fərqli, maksimum 100000 AZN)." });
    }
    const delta = Math.round(raw * 100) / 100;
    const reason = String(b.reason || "").trim().slice(0, 200) || null;
    const u = await pool.query('select id from neon_auth."user" where id = $1', [id]);
    if (!u.rowCount) return res.status(404).json({ ok: false, error: "Müştəri tapılmadı." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "insert into customer_profiles (user_id, balance) values ($1, 0) on conflict (user_id) do nothing", [id]);
      const r = await client.query(
        `update customer_profiles set balance = balance + $2, updated_at = now()
         where user_id = $1 and balance + $2 >= 0 returning balance`, [id, delta]);
      if (!r.rowCount) {
        await client.query("ROLLBACK");
        return res.status(400).json({ ok: false, error: "Balans mənfi ola bilməz." });
      }
      await client.query(
        "insert into customer_ledger (user_id, amount, reason) values ($1, $2, $3)", [id, delta, reason]);
      await client.query("COMMIT");
      return res.status(200).json({ ok: true, balance: r.rows[0].balance });
    } catch (e) {
      await client.query("ROLLBACK").catch(function () {});
      throw e;
    } finally {
      client.release();
    }
  }

  // ================= ABUNƏ XATIRLATMASI =================
  if (req.method === "GET" && action === "expiring") {
    await ensureCustomerTables(pool);
    const r = await pool.query(expiringSql(false));
    return res.status(200).json({ ok: true, items: r.rows });
  }

  if (req.method === "POST" && action === "customer_phone") {
    await ensureCustomerTables(pool);
    const b = body(req);
    const id = String(b.id || "");
    const phone = String(b.phone || "").replace(/[\s\-()]/g, "");
    if (!id) return res.status(400).json({ ok: false, error: "Müştəri göstərilməyib." });
    if (phone && !/^\+?\d{9,15}$/.test(phone)) {
      return res.status(400).json({ ok: false, error: "Telefon düzgün deyil (məs: +994501234567)." });
    }
    await pool.query(
      `insert into customer_profiles (user_id, phone) values ($1, $2)
       on conflict (user_id) do update set phone = excluded.phone, updated_at = now()`,
      [id, phone || null]);
    return res.status(200).json({ ok: true });
  }

  // ================= ZİYARƏTÇİLƏR (tam tarixçə) =================
  if (req.method === "GET" && action === "visits") {
    await pool.query(`create table if not exists site_visitors (
        day date not null,
        visitor_id text not null,
        primary key (day, visitor_id))`);
    await pool.query("alter table site_visitors add column if not exists user_id text");
    const total = await pool.query(
      "select count(distinct visitor_id)::int as uniq, count(*)::int as visits from site_visitors");
    const today = await pool.query(
      "select count(*)::int as n from site_visitors where day = (now() at time zone 'Asia/Baku')::date");
    const month = await pool.query(
      "select count(distinct visitor_id)::int as n from site_visitors where day >= date_trunc('month', now() at time zone 'Asia/Baku')::date");
    const months = await pool.query(
      `select to_char(date_trunc('month', day), 'YYYY-MM') as month,
              count(distinct visitor_id)::int as uniq, count(*)::int as visits
       from site_visitors group by 1 order by 1 desc`);
    const dailyV = await pool.query(
      `select to_char(day, 'YYYY-MM-DD') as day, count(*)::int as visits,
              count(user_id)::int as registered, (count(*) - count(user_id))::int as guests
       from site_visitors group by day`);
    const users = await pool.query(
      `select s.user_id, u.name, u.email, count(*)::int as days,
              to_char(min(s.day), 'YYYY-MM-DD') as first_day, to_char(max(s.day), 'YYYY-MM-DD') as last_day
       from site_visitors s left join neon_auth."user" u on u.id::text = s.user_id
       where s.user_id is not null
       group by s.user_id, u.name, u.email order by days desc limit 500`);
    const regTotal = await pool.query('select count(*)::int as n from neon_auth."user"');

    // Qeydiyyat tarixləri ayrı sorğudur: xəta olsa belə statistikanın qalanı göstərilir
    let regDaily = {}, regByUser = {};
    try {
      const regDay = "to_char((coalesce(to_jsonb(u)->>'createdAt', to_jsonb(u)->>'created_at'))::timestamptz at time zone 'Asia/Baku', 'YYYY-MM-DD')";
      const rd = await pool.query(`select ${regDay} as day, count(*)::int as n from neon_auth."user" u group by 1`);
      rd.rows.forEach(function (r) { if (r.day) regDaily[r.day] = r.n; });
      const ru = await pool.query(`select u.id::text as user_id, ${regDay} as reg from neon_auth."user" u`);
      ru.rows.forEach(function (r) { regByUser[r.user_id] = r.reg; });
    } catch (e) {
      console.error("visits reg:", e);
    }

    const dayMap = {};
    dailyV.rows.forEach(function (r) {
      dayMap[r.day] = { day: r.day, visits: r.visits, registered: r.registered, guests: r.guests, registrations: 0 };
    });
    Object.keys(regDaily).forEach(function (d) {
      if (!dayMap[d]) dayMap[d] = { day: d, visits: 0, registered: 0, guests: 0, registrations: 0 };
      dayMap[d].registrations = regDaily[d];
    });
    const daily = Object.keys(dayMap).sort().reverse().map(function (k) { return dayMap[k]; });
    const userRows = users.rows.map(function (u) {
      return Object.assign({}, u, { registered_at: regByUser[u.user_id] || null });
    });
    return res.status(200).json({
      ok: true, total_unique: total.rows[0].uniq, total_visits: total.rows[0].visits,
      total_registered: regTotal.rows[0].n, today: today.rows[0].n, month: month.rows[0].n,
      months: months.rows, daily: daily, users: userRows
    });
  }

  // ================= IP BANLARI =================
  if (req.method === "GET" && action === "bans") {
    await ensureCustomerTables(pool);
    const ips = await pool.query("select ip, reason, created_at from banned_ips order by created_at desc");
    const users = await pool.query(
      `select cp.user_id, u.name, u.email, cp.last_ip, cp.blocked
       from customer_profiles cp left join neon_auth."user" u on u.id::text = cp.user_id
       where cp.last_ip is not null order by cp.updated_at desc limit 200`);
    return res.status(200).json({ ok: true, ips: ips.rows, users: users.rows });
  }

  if (req.method === "POST" && action === "ban_add") {
    await ensureCustomerTables(pool);
    const b = body(req);
    const ip = String(b.ip || "").trim();
    if (!/^[0-9a-fA-F:.]{3,64}$/.test(ip)) return res.status(400).json({ ok: false, error: "IP düzgün deyil (məs: 185.12.34.56)." });
    const reason = String(b.reason || "").trim().slice(0, 200) || null;
    await pool.query(
      `insert into banned_ips (ip, reason) values ($1, $2)
       on conflict (ip) do update set reason = excluded.reason`, [ip, reason]);
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST" && action === "ban_remove") {
    await ensureCustomerTables(pool);
    const ip = String(body(req).ip || "").trim();
    await pool.query("delete from banned_ips where ip = $1", [ip]);
    return res.status(200).json({ ok: true });
  }

  // Hesab banı + həmin hesabın son IP-si də banlanır
  if (req.method === "POST" && action === "ban_user") {
    await ensureCustomerTables(pool);
    const b = body(req);
    const id = String(b.id || "");
    const on = b.ban === true || b.ban === "true";
    if (!id) return res.status(400).json({ ok: false, error: "Müştəri göstərilməyib." });
    const r = await pool.query(
      `insert into customer_profiles (user_id, blocked) values ($1, $2)
       on conflict (user_id) do update set blocked = excluded.blocked, updated_at = now()
       returning last_ip`, [id, on]);
    const lastIp = r.rows[0] && r.rows[0].last_ip;
    if (on && lastIp) {
      await pool.query(
        "insert into banned_ips (ip, reason) values ($1, 'hesab banı') on conflict (ip) do nothing", [lastIp]);
    }
    return res.status(200).json({ ok: true });
  }

  // ================= KEŞBEK =================
  if (req.method === "GET" && action === "cashback") {
    await ensureCustomerTables(pool);
    const r = await pool.query(
      "select percent, rules, rules_ru, rules_en, topup_az, topup_ru, topup_en from cashback_config where id = 1");
    const x = r.rows[0] || {};
    return res.status(200).json({
      ok: true,
      percent: x.percent != null ? Number(x.percent) : 0,
      rules: String(x.rules || ""), rules_ru: String(x.rules_ru || ""), rules_en: String(x.rules_en || ""),
      topup_az: String(x.topup_az || ""), topup_ru: String(x.topup_ru || ""), topup_en: String(x.topup_en || "")
    });
  }

  if (req.method === "POST" && action === "cashback_set") {
    await ensureCustomerTables(pool);
    const b = body(req);
    const pct = Number(b.percent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 50) {
      return res.status(400).json({ ok: false, error: "Keşbek faizi 0 ilə 50 arasında olmalıdır." });
    }
    // göndərilməyən mətn sahəsi köhnə qiymətini saxlayır
    const f = function (k) { return typeof b[k] === "string" ? b[k].slice(0, 3000) : null; };
    await pool.query(
      `insert into cashback_config (id, percent, rules, rules_ru, rules_en, topup_az, topup_ru, topup_en)
       values (1, $1, coalesce($2, ''), coalesce($3, ''), coalesce($4, ''), coalesce($5, ''), coalesce($6, ''), coalesce($7, ''))
       on conflict (id) do update set percent = excluded.percent,
         rules = case when $2::text is null then cashback_config.rules else excluded.rules end,
         rules_ru = case when $3::text is null then cashback_config.rules_ru else excluded.rules_ru end,
         rules_en = case when $4::text is null then cashback_config.rules_en else excluded.rules_en end,
         topup_az = case when $5::text is null then cashback_config.topup_az else excluded.topup_az end,
         topup_ru = case when $6::text is null then cashback_config.topup_ru else excluded.topup_ru end,
         topup_en = case when $7::text is null then cashback_config.topup_en else excluded.topup_en end`,
      [Math.round(pct * 100) / 100, f("rules"), f("rules_ru"), f("rules_en"), f("topup_az"), f("topup_ru"), f("topup_en")]);
    return res.status(200).json({ ok: true });
  }

  // ================= PLANLI ENDİRİM =================
  if (req.method === "GET" && action === "discounts") {
    await ensureDiscountTable(pool);
    const r = await pool.query(
      `select id, name, percent, product_keys, months, starts_at, ends_at, active
       from scheduled_discounts order by starts_at desc limit 200`);
    return res.status(200).json({ ok: true, discounts: r.rows });
  }

  if (req.method === "POST" && action === "discount_save") {
    await ensureDiscountTable(pool);
    const b = body(req);
    const name = txt(b.name);
    if (!name) return res.status(400).json({ ok: false, error: "Endirimə ad verin." });
    const percent = num(b.percent);
    if (!(percent > 0 && percent < 100)) return res.status(400).json({ ok: false, error: "Faiz 0 ilə 100 arasında olmalıdır." });
    const parseDate = function (v) {
      if (!v) return null;
      const raw = String(v);
      // Admin Bakı vaxtı ilə daxil edir (+04:00), saat qurşağı yazılmayıbsa
      const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : raw + "+04:00");
      return isNaN(d.getTime()) ? null : d.toISOString();
    };
    const starts = parseDate(b.starts_at), ends = parseDate(b.ends_at);
    if (!starts || !ends) return res.status(400).json({ ok: false, error: "Başlama və bitmə tarixi düzgün deyil." });
    if (new Date(ends) <= new Date(starts)) return res.status(400).json({ ok: false, error: "Bitmə tarixi başlama tarixindən sonra olmalıdır." });
    // Məhsul açarları: vergüllə ayrılmış siyahı. Boş = bütün məhsullar
    const keys = String(Array.isArray(b.product_keys) ? b.product_keys.join(",") : (b.product_keys || ""))
      .split(",").map(x => x.trim()).filter(Boolean).slice(0, 200);
    // Müddətlər: 1,2,3,6,12-dən. Boş = bütün müddətlər
    const months = (Array.isArray(b.months) ? b.months : []).map(x => parseInt(x, 10)).filter(x => [1, 2, 3, 6, 12].includes(x));
    const active = !(b.active === false || b.active === "false");
    const id = b.id ? parseInt(b.id, 10) : null;
    if (id) {
      const r = await pool.query(
        `update scheduled_discounts set name = $2, percent = $3, product_keys = $4, months = $5,
           starts_at = $6, ends_at = $7, active = $8 where id = $1 returning id`,
        [id, name, percent, keys.length ? keys : null, months.length ? months : null, starts, ends, active]);
      if (!r.rowCount) return res.status(404).json({ ok: false, error: "Endirim tapılmadı." });
      return res.status(200).json({ ok: true, id: r.rows[0].id });
    }
    const r = await pool.query(
      `insert into scheduled_discounts (name, percent, product_keys, months, starts_at, ends_at, active)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [name, percent, keys.length ? keys : null, months.length ? months : null, starts, ends, active]);
    return res.status(200).json({ ok: true, id: r.rows[0].id });
  }

  if (req.method === "POST" && action === "discount_delete") {
    await ensureDiscountTable(pool);
    const r = await pool.query("delete from scheduled_discounts where id = $1 returning id", [parseInt(body(req).id, 10) || 0]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Endirim tapılmadı." });
    return res.status(200).json({ ok: true });
  }

  // ================= TƏHLÜKƏSİZLİK MƏRKƏZİ =================
  if (SEC.isAdminAction(action)) {
    const handled = await SEC.adminHandle(pool, action, req, res, body(req), { audit: AUTH.audit, ip: AUTH.clientIp(req) });
    if (handled) return;
  }

  // ================= ADMIN-EXTRA (son) =================
  return res.status(400).json({ ok: false, error: "Naməlum əməliyyat." });
}
module.exports = async function handler(req, res) {
  const action = (req.query && req.query.action) || "";
  try {
    if (req.method === "POST" && action !== "login") {
      const b = body(req);
      if (action === "product_save") {
        const img = String(b.image_url || "").trim();
        if (img && AUTH.safeUrl(img) === false) {
          res.setHeader("Cache-Control", "no-store");
          return res.status(400).json({ ok: false, error: "Şəkil linki / və ya https:// ilə başlamalıdır." });
        }
      }
      const adm = verify(String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim());
      if (adm && adm.role === "admin" && action !== "image_upload") {
        const d = [b.id, b.product_key, b.key, b.slug, b.status, b.percent, b.category_key, b.thread]
          .filter(function (x) { return x !== undefined && x !== null && x !== ""; }).join(" | ");
        await AUTH.audit(action, d, AUTH.clientIp(req));
      }
    }
    await inner(req, res);
  } catch (e) {
    console.error("admin:", e);
    if (!res.headersSent) return res.status(500).json({ ok: false, error: "Server xətası." });
  }
};
