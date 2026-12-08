const { pool } = require("./_db");
const { requireAdmin, audit, clientIp, safeUrl } = require("./_auth");
const { ensureOffer } = require("./_banners");

function body(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  return req.body;
}
function txt(v) {
  const s = String(v == null ? "" : v).trim();
  return s ? s : null;
}

// Admin əl ilə yazdığı linkləri təhlükəsiz formaya gətirir (javascript:, data: və s. yenə də rədd olunur).
function normImg(v) {
  if (!v) return v;
  let s = v;
  if (/^http:\/\//i.test(s)) s = "https://" + s.slice(7);      // http -> https (qarışıq məzmun olmasın)
  else if (/^\/\//.test(s)) s = "https:" + s;                    // //cdn.site/a.jpg
  else if (/^(www\.)/i.test(s)) s = "https://" + s;              // www.site.com/a.jpg
  else if (/^(assets|api)\//i.test(s)) s = "/" + s;              // assets/img/a.webp
  return s;
}
function normCta(v) {
  if (!v) return v;
  let s = v;
  if (/^http:\/\//i.test(s)) s = "https://" + s.slice(7);
  else if (/^\/\//.test(s)) s = "https:" + s;
  else if (/^www\./i.test(s)) s = "https://" + s;
  return s;
}
function okCta(s) {
  if (safeUrl(s) !== false) return true;                         // /yol və ya https://...
  if (/[\s"'<>\\]/.test(s) || s.length > 500) return false;
  // products.html, products.html?cat=x#y, product?slug=x, #bolme
  return /^(#[A-Za-z0-9_-]+|[a-z0-9_-]+(\.html)?(\?[A-Za-z0-9=&%_.,-]*)?(#[A-Za-z0-9_-]*)?)$/i.test(s);
}

async function inner(req, res) {
  res.setHeader("Cache-Control", "no-store");

  const action = (req.query && req.query.action) || "";

  let colOk = true;
  try { await ensureOffer(); } catch (e) { colOk = false; console.error("banners cols:", e); }

  if (req.method === "GET" && action === "list") {
    const r = await pool.query(
      `select id, title_az, title_ru, title_en, subtitle_az, subtitle_ru, subtitle_en,
              cta_label_az, cta_label_ru, cta_label_en, cta_url, image_url, sort_order, active${colOk ? ", image_mobile_url" : ""}
       from banners order by coalesce(sort_order::int, 0) asc, created_at desc`);
    return res.status(200).json({ ok: true, banners: r.rows });
  }

  if (req.method === "POST" && action === "save") {
    const b = body(req);
    const titleAz = txt(b.title_az);
    if (!titleAz) return res.status(400).json({ ok: false, error: "Azərbaycanca başlıq daxil edin." });
    const ctaUrl = normCta(txt(b.cta_url)), imgUrl = normImg(txt(b.image_url));
    if (ctaUrl && !okCta(ctaUrl)) {
      return res.status(400).json({ ok: false, error: "Düymə linki yanlışdır. Nümunə: products.html, /products.html?cat=x, #bolme və ya https://... (boşluq və dırnaq olmamalıdır)." });
    }
    if (imgUrl && safeUrl(imgUrl) === false) {
      return res.status(400).json({ ok: false, error: "Şəkil linki yanlışdır. Şəkli “Şəkil seç” düyməsi ilə yükləyin və ya / ya da https:// ilə başlayan link yazın (boşluq olmamalıdır)." });
    }
    const mobUrl = normImg(txt(b.image_mobile_url));
    if (mobUrl && safeUrl(mobUrl) === false) {
      return res.status(400).json({ ok: false, error: "Telefon şəkli linki yanlışdır." });
    }
    const vals = [
      titleAz, txt(b.title_ru), txt(b.title_en),
      txt(b.subtitle_az), txt(b.subtitle_ru), txt(b.subtitle_en),
      txt(b.cta_label_az), txt(b.cta_label_ru), txt(b.cta_label_en),
      ctaUrl, imgUrl,
      parseInt(b.sort_order, 10) || 0, !!b.active
    ];
    if (colOk) vals.push(mobUrl);
    if (b.id) {
      const r = await pool.query(
        `update banners set title_az=$2, title_ru=$3, title_en=$4, subtitle_az=$5, subtitle_ru=$6, subtitle_en=$7,
           cta_label_az=$8, cta_label_ru=$9, cta_label_en=$10, cta_url=$11, image_url=$12, sort_order=$13, active=$14${colOk ? ", image_mobile_url=$15" : ""}
         where id = $1 returning id`,
        [String(b.id)].concat(vals));
      if (!r.rowCount) return res.status(404).json({ ok: false, error: "Banner tapılmadı." });
      return res.status(200).json({ ok: true, id: r.rows[0].id });
    }
    const r = await pool.query(
      `insert into banners (title_az, title_ru, title_en, subtitle_az, subtitle_ru, subtitle_en,
         cta_label_az, cta_label_ru, cta_label_en, cta_url, image_url, sort_order, active${colOk ? ", image_mobile_url" : ""})
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13${colOk ? ",$14" : ""}) returning id`, vals);
    return res.status(200).json({ ok: true, id: r.rows[0].id });
  }

  if (req.method === "POST" && action === "delete") {
    const b = body(req);
    const r = await pool.query("delete from banners where id = $1 returning id", [String(b.id || "")]);
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "Banner tapılmadı." });
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ ok: false, error: "Naməlum əməliyyat." });
}

module.exports = async function handler(req, res) {
  try {
    if (!requireAdmin(req, res)) return;
    if (req.method === "POST") {
      await audit("banners:" + ((req.query && req.query.action) || ""), null, clientIp(req));
    }
    return await inner(req, res);
  } catch (e) {
    console.error("banners:", e);
    if (!res.headersSent) return res.status(500).json({ ok: false, error: "Server xətası." });
  }
};
