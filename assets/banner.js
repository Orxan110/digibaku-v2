(function () {
  var lang = (window.DB && DB.lang) || "az";
  var KEY = "dbk_banners_v3";
  var DELAY = 5000;
  var box = document.querySelector(".banner");
  if (!box) return;

  var h = document.getElementById("heroTitle");
  var s = document.getElementById("heroSub");
  var btn = document.getElementById("heroBtn");
  var defBtnText = btn ? btn.textContent : "", defBtnHref = btn ? btn.getAttribute("href") : "";
  var offerEl = document.createElement("div");
  offerEl.className = "bn-offer";
  offerEl.style.display = "none";
  if (s && s.parentNode) s.parentNode.insertBefore(offerEl, s.nextSibling);
  var list = [], idx = 0, timer = null, dotsEl = null, sig = "";

  function pick(b, key) {
    return b[key + "_" + lang] || b[key + "_az"] || "";
  }

  function fmt(n) { n = Number(n); return (Math.round(n * 100) % 100 === 0 ? String(Math.round(n)) : n.toFixed(2)) + " AZN"; }

  function applyOffer(b) {
    var o = b.offer;
    offerEl.textContent = "";
    if (!o || typeof o !== "object") { offerEl.style.display = "none"; return; }
    var name = o.name, oldP = Number(o.old), newP = Number(o.new);
    var note = o["note_" + lang] || o.note_az || "";
    var hasOld = o.old !== null && o.old !== undefined && o.old !== "" && isFinite(oldP);
    var hasNew = o.new !== null && o.new !== undefined && o.new !== "" && isFinite(newP);
    if (!name && !hasOld && !hasNew && !note) { offerEl.style.display = "none"; return; }
    function add(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; offerEl.appendChild(e); }
    if (name) add("span", "bn-name", name);
    if (hasOld && hasNew && oldP > newP && newP >= 0) {
      add("s", "bn-old", fmt(oldP));
      add("b", "bn-new", fmt(newP));
      add("span", "bn-pct", "-" + Math.round((1 - newP / oldP) * 100) + "%");
    } else if (hasNew) {
      add("b", "bn-new", fmt(newP));
    } else if (hasOld) {
      add("b", "bn-new", fmt(oldP));
    }
    if (note) add("span", "bn-note", note);
    offerEl.style.display = "";
  }

  function apply(b) {
    if (!b) return;
    applyOffer(b);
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
    if (b.image_url) {
      var u = String(b.image_url).replace(/'/g, "%27");
      box.style.backgroundImage = "linear-gradient(rgba(0,0,0,.35),rgba(0,0,0,.65)),url('" + u + "')";
      box.classList.add("has-img");
    } else {
      box.style.backgroundImage = "";
      box.classList.remove("has-img");
    }
  }

  function markDots() {
    if (!dotsEl) return;
    var d = dotsEl.children;
    for (var i = 0; i < d.length; i++) d[i].className = i === idx ? "on" : "";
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
    box.appendChild(dotsEl);
  }

  function preload() {
    list.forEach(function (b) { if (b.image_url) { var im = new Image(); im.src = b.image_url; } });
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
