const { pool } = require("./_db");

// Banner cədvəlinə telefon üçün ayrıca şəkil sütunu (image_mobile_url) bir dəfə əlavə olunur.
// Köhnə "offer" (kampaniya məhsulu) sütunu bazada qalır, amma artıq istifadə olunmur.
let colsReady = null;
async function ensureOffer() {
  if (!colsReady) {
    colsReady = pool.query("alter table banners add column if not exists image_mobile_url text")
      .catch(function (e) { colsReady = null; throw e; });
  }
  return colsReady;
}

module.exports = { ensureOffer };
