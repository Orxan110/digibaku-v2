(function () {
  var lang = (window.DB && DB.lang) || "az";
  var KEY = "dbk_banner_v2";

  function pick(b, key) {
    return b[key + "_" + lang] || b[key + "_az"] || "";
  }

  function apply(b) {
    var box = document.querySelector(".banner");
    if (!box || !b) return;
    var h = document.getElementById("heroTitle");
    var s = document.getElementById("heroSub");
    var btn = document.getElementById("heroBtn");
    if (h && pick(b, "title")) h.textContent = pick(b, "title");
    if (s) s.textContent = pick(b, "subtitle");
    if (btn) {
      if (pick(b, "cta_label")) btn.textContent = pick(b, "cta_label");
      if (b.cta_url && /^(\/(?!\/)|#|https:\/\/|[a-z0-9_-]+(\.html)?([?#]|$))/i.test(String(b.cta_url).trim())) btn.setAttribute("href", String(b.cta_url).trim());
    }
    if (b.image_url) {
      var u = String(b.image_url).replace(/'/g, "%27");
      box.style.backgroundImage = "linear-gradient(rgba(0,0,0,.35),rgba(0,0,0,.65)),url('" + u + "')";
      box.classList.add("has-img");
    } else {
      box.style.backgroundImage = "";
      box.classList.remove("has-img");
    }
  }

  function save(v) { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch (e) {} }

  // 1) Əvvəlki banner dərhal göstərilir (gözləmə və titrəmə olmasın)
  try {
    var c = JSON.parse(localStorage.getItem(KEY) || "null");
    if (c) apply(c);
  } catch (e) {}

  // 2) Server-dən həmişə təzə banner (keşsiz) götürülür
  fetch("/api/settings?banners=1&t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var b = (d.banners || [])[0];
      if (!b) { save(null); return; }
      save(b);
      apply(b);
    })
    .catch(function () {});
})();
