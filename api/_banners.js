const { pool } = require("./_db");

// Banner cədvəlinə "offer" (kampaniya məhsulu məlumatı) sütunu bir dəfə əlavə olunur.
// Məhsullar cədvəlinə heç bir əlaqəsi yoxdur: məlumat yalnız bannerin özündə saxlanır.
let offerReady = null;
async function ensureOffer() {
  if (!offerReady) {
    offerReady = pool.query("alter table banners add column if not exists offer jsonb")
      .catch(function (e) { offerReady = null; throw e; });
  }
  return offerReady;
}

module.exports = { ensureOffer };
