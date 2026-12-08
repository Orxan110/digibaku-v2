(function () {
  var lang = (window.DB && DB.lang) || "az";
  var KEY = "dbk_banners_v4";
  var DELAY = 5000;
  var box = document.querySelector(".banner");
  if (!box) return;

  var h = document.getElementById("heroTitle");
  var s = document.getElementById("heroSub");
  var btn = document.getElementById("heroBtn");
  var defBtnText = btn ? btn.textContent : "", defBtnHref = btn ? btn.getAttribute("href") : "";
  var mediaEl = document.createElement("a");
  mediaEl.className = "bn-media";
  var stageEl = document.createElement("div");
  stageEl.className = "bn-stage";
  stageEl.appendChild(mediaEl);
  box.insertBefore(stageEl, box.firstChild);
  var countEl = document.createElement("span");
  countEl.className = "bn-count";
  stageEl.appendChild(countEl);
  var list = [], idx = 0, timer = null, dotsEl = null, sig = "";

  function pick(b, key) {
    return b[key + "_" + lang] || b[key + "_az"] || "";
  }

  function apply(b) {
    if (!b) return;
    if (h && pick(b, "title")) h.textContent = pick(b, "title");
    if (s) s.textContent = pick(b, "subtitle");
    if (btn) {
      var lbl = pick(b, "cta_label"), url = b.cta_url ? String(b.cta_url).trim() : "";
      if (!lbl && !url) {
        btn.style.display = "none";            // düymə yazısı və linki boşdursa, düymə göstərilmir
      } else {
        btn.style.display = "";
        btn.textContent = lbl || defBtnText;
        btn.setAttribute("href", (url && /^(\/(?!\/)|#|https:\/\/|[a-z0-9_-]+(\.html)?([?#]|$))/i.test(url)) ? url : defBtnHref);
      }
    }
    var okUrl = function (u) { return u && /^(\/(?!\/)|#|https:\/\/|[a-z0-9_-]+(\.html)?([?#]|$))/i.test(u); };
    var link = b.cta_url ? String(b.cta_url).trim() : "";
    if (b.image_url) {
      mediaEl.textContent = "";
      var pic = document.createElement("picture");
      if (b.image_mobile_url) {
        var src = document.createElement("source");
        src.media = "(max-width:640px)";
        src.srcset = b.image_mobile_url;
        pic.appendChild(src);
      }
      var im = document.createElement("img");
      im.src = b.image_url;
      im.alt = pick(b, "title");
      im.decoding = "async";
      pic.appendChild(im);
      mediaEl.appendChild(pic);
      if (okUrl(link)) mediaEl.setAttribute("href", link); else mediaEl.removeAttribute("href");
      box.classList.add("has-img");
    } else {
      mediaEl.textContent = "";
      mediaEl.removeAttribute("href");
      box.classList.remove("has-img");
    }
  }

  function markDots() {
    if (!dotsEl) return;
    var d = dotsEl.children;
    for (var i = 0; i < d.length; i++) d[i].className = i === idx ? "on" : "";
    countEl.textContent = (idx + 1) + "/" + list.length;
  }

  function show(i, instant) {
    idx = (i + list.length) % list.length;
    markDots();
    if (instant) { apply(list[idx]); return; }
    box.classList.add("bn-out");
    setTimeout(function () { apply(list[idx]); box.classList.remove("bn-out"); }, 250);
  }

  function stop() { if (timer) { clearInterval(timer); timer = null; } }
  function start() {
    stop();
    if (list.length > 1) timer = setInterval(function () { show(idx + 1); }, DELAY);
  }

  function buildDots() {
    if (dotsEl) { dotsEl.remove(); dotsEl = null; }
    countEl.textContent = "";
    if (list.length < 2) return;
    dotsEl = document.createElement("div");
    dotsEl.className = "bn-dots";
    list.forEach(function (_, i) {
      var d = document.createElement("button");
      d.type = "button";
      d.setAttribute("aria-label", "Banner " + (i + 1));
      d.onclick = function () { show(i); start(); };
      dotsEl.appendChild(d);
    });
    stageEl.appendChild(dotsEl);
  }

  function preload() {
    list.forEach(function (b) { if (b.image_url) { var im = new Image(); im.src = b.image_url; } if (b.image_mobile_url) { var m = new Image(); m.src = b.image_mobile_url; } });
  }

  function setList(arr, instant) {
    var ns = JSON.stringify(arr);
    if (ns === sig) return;
    sig = ns;
    list = arr;
    idx = 0;
    stop();
    buildDots();
    if (list.length) { preload(); show(0, true); start(); }
  }

  function save(v) {
    try { if (v && v.length) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch (e) {}
  }

  // Əl ilə keçid: sürüşdürmə (telefon)
  var x0 = null;
  box.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; stop(); }, { passive: true });
  box.addEventListener("touchend", function (e) {
    if (x0 !== null && list.length > 1) {
      var dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 40) show(idx + (dx < 0 ? 1 : -1));
    }
    x0 = null; start();
  }, { passive: true });
  box.addEventListener("mouseenter", stop);
  box.addEventListener("mouseleave", start);

  // 1) Əvvəlki bannerlər dərhal göstərilir
  try {
    var c = JSON.parse(localStorage.getItem(KEY) || "null");
    if (c && c.length) setList(c);
  } catch (e) {}

  // 2) Server-dən həmişə təzə siyahı (keşsiz)
  fetch("/api/settings?banners=1&t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var arr = d.banners || [];
      save(arr);
      if (arr.length) setList(arr);
    })
    .catch(function () {});
})();
