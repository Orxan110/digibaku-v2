(function () {
  var box = document.getElementById("pdBox");
  var bar = document.getElementById("stickyBar");

  // Hər hansı skript xətası ekranda görünsün
  window.addEventListener("error", function (e) {
    if (box && box.getAttribute("data-ready") !== "1") {
      box.innerHTML = '<div class="empty">Skript xətası:<br><small>' +
        String(e.message || e).replace(/</g, "&lt;") + "</small></div>";
    }
  });

  // Server tərəfdən hazır məzmun (robotlar üçün) varsa, "yüklənir" yazısı ilə əvəz edilmir
  if (box && !box.firstElementChild) box.innerHTML = '<div class="empty">Məhsul yüklənir...</div>';

  var TX = {
    az: { back: "← Məhsullara qayıt", notFound: "Məhsul tapılmadı.", loadErr: "Məhsul yüklənmədi.",
      plans: "Müddət seçin", month: "ay", nameLbl: "Adınız", namePh: "Ad və soyad",
      phoneLbl: "WhatsApp nömrəniz", phonePh: "+994 50 000 00 00", orderBtn: "WhatsApp-la sifariş et",
      errName: "Ad daxil edin.", errPhone: "Düzgün WhatsApp nömrəsi daxil edin.", noImg: "Şəkil yoxdur",
      sale: "Endirim", waIntro: "Salam, sifariş vermək istəyirəm.", waProduct: "Məhsul", waPlan: "Müddət",
      waPrice: "Qiymət", waName: "Ad", waPhone: "Nömrə", stickyTo: "Ümumi", noWa: "WhatsApp nömrəsi hələ təyin olunmayıb.",
      addCart: "Səbətə at", added: "Səbətə əlavə olundu", goCart: "Səbətə keç",
      siteOrder: "Sayt üzərindən sifariş ver", cpLbl: "Promo kod", cpPh: "Məs: YENI10", cpBtn: "Tətbiq et", cpClear: "Kuponu ləğv et",
      cpDisc: "Endirim", cpPay: "Ödəniləcək", cpEmpty: "Promo kodu daxil edin.", cpLogin: "Kuponu tətbiq etmək üçün daxil olun.", cpBad: "Kupon etibarsızdır.", cpOk: "Kupon tətbiq olundu", fail: "Sifariş yaradılmadı.",
      notify: "Sifariş statusu, rəy və abunəliyin yenilənmə xatırlatmalarını WhatsApp ilə almağa razıyam.", waNotify: "WhatsApp ilə yenilənmə xatırlatmaları: razıyam",
      dLbl: "Təqdimat müddəti", dDef: "5–30 dəqiqə", sLbl: "Sifarişdən sonra dəstək", sVal: "WhatsApp", sWa: "Salam, sifarişimlə bağlı yazıram.", aLbl: "Sifariş aktivdir",
      terms: "İstifadə və qaytarma şərtləri", close: "Bağla" },
    ru: { back: "← Назад к товарам", notFound: "Товар не найден.", loadErr: "Не удалось загрузить товар.",
      plans: "Выберите срок", month: "мес.", nameLbl: "Ваше имя", namePh: "Имя и фамилия",
      phoneLbl: "Ваш номер WhatsApp", phonePh: "+994 50 000 00 00", orderBtn: "Заказать в WhatsApp",
      errName: "Введите имя.", errPhone: "Введите правильный номер WhatsApp.", noImg: "Нет изображения",
      sale: "Скидка", waIntro: "Здравствуйте, хочу оформить заказ.", waProduct: "Товар", waPlan: "Срок",
      waPrice: "Цена", waName: "Имя", waPhone: "Номер", stickyTo: "Итого", noWa: "Номер WhatsApp ещё не задан.",
      addCart: "В корзину", added: "Добавлено в корзину", goCart: "Перейти в корзину",
      siteOrder: "Заказать через сайт", cpLbl: "Промокод", cpPh: "Напр: YENI10", cpBtn: "Применить", cpClear: "Убрать купон",
      cpDisc: "Скидка", cpPay: "К оплате", cpEmpty: "Введите промокод.", cpLogin: "Войдите, чтобы применить купон.", cpBad: "Промокод недействителен.", cpOk: "Купон применён", fail: "Не удалось оформить заказ.",
      notify: "Согласен получать через WhatsApp статус заказа, запросы отзыва и напоминания о продлении подписки.", waNotify: "Напоминания в WhatsApp: согласен",
      dLbl: "Срок выдачи", dDef: "5–30 минут", sLbl: "Поддержка после заказа", sVal: "WhatsApp", sWa: "Здравствуйте, пишу по поводу заказа.", aLbl: "Заказ активен",
      terms: "Условия использования и возврата", close: "Закрыть" },
    en: { back: "← Back to products", notFound: "Product not found.", loadErr: "Product could not be loaded.",
      plans: "Choose duration", month: "mo", nameLbl: "Your name", namePh: "Full name",
      phoneLbl: "Your WhatsApp number", phonePh: "+994 50 000 00 00", orderBtn: "Order via WhatsApp",
      errName: "Please enter your name.", errPhone: "Please enter a valid WhatsApp number.", noImg: "No image",
      sale: "Sale", waIntro: "Hello, I would like to place an order.", waProduct: "Product", waPlan: "Duration",
      waPrice: "Price", waName: "Name", waPhone: "Number", stickyTo: "Total", noWa: "WhatsApp number is not set yet.",
      addCart: "Add to cart", added: "Added to cart", goCart: "Go to cart",
      siteOrder: "Order through website", cpLbl: "Promo code", cpPh: "e.g. YENI10", cpBtn: "Apply", cpClear: "Remove coupon",
      cpDisc: "Discount", cpPay: "To pay", cpEmpty: "Enter a promo code.", cpLogin: "Log in to apply a coupon.", cpBad: "Invalid coupon.", cpOk: "Coupon applied", fail: "Order could not be created.",
      notify: "I agree to receive order status, review and subscription renewal reminders via WhatsApp.", waNotify: "WhatsApp renewal reminders: agreed",
      dLbl: "Delivery time", dDef: "5–30 minutes", sLbl: "Support after order", sVal: "WhatsApp", sWa: "Hello, I am writing about my order.", aLbl: "Order is active",
      terms: "Usage and return terms", close: "Close" }
  };

  var lang = (window.DB && DB.lang) || "az";
  var t = TX[lang] || TX.az;
  var slug = new URLSearchParams(location.search).get("slug") || "";
  var state = { product: null, months: null, name: "", phone: "", couponCode: "", coupon: null, cpErr: "", notify: false };

  var css = ".pd-grid{display:grid;gap:18px;margin:18px 0}" +
    "@media(min-width:900px){.pd-grid{grid-template-columns:1fr 1fr;align-items:start}}" +
    ".pd-img{aspect-ratio:1/1;width:100%;max-width:460px;border-radius:22px;background:var(--card2);border:1px solid var(--line);overflow:hidden;display:flex;align-items:center;justify-content:center;color:var(--muted);text-align:center;padding:0}" +
    ".pd-img img{width:100%;height:100%;object-fit:cover}" +
    ".pd-title{font-size:clamp(22px,4vw,28px);line-height:1.25;margin:4px 0 8px}" +
    ".pd-label{font-size:14px;color:var(--muted);margin:16px 0 10px}" +
    ".plans{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;max-width:420px}" +
    ".plan{border:1px solid var(--line);background:var(--card);color:var(--text);border-radius:16px;padding:14px;text-align:left;cursor:pointer}" +
    ".plan.on{border-color:var(--gold);background:var(--card2)}" +
    ".plan .m{font-size:16px;font-weight:600}" +
    ".plan .p{color:var(--gold);font-size:16px;margin-top:4px}" +
    ".old{color:var(--muted);text-decoration:line-through;font-size:13px;margin-right:6px}" +
    ".sale{display:inline-block;background:var(--gold);color:#000;font-size:11px;font-weight:700;border-radius:999px;padding:3px 8px;margin-left:8px;vertical-align:middle}" +
    ".sumline{display:flex;align-items:baseline;gap:10px;margin:18px 0 12px;flex-wrap:wrap}" +
    ".sumline .big{color:var(--gold);font-size:30px;font-weight:800}" +
    ".sumline .mo{color:var(--muted)}" +
    ".order-box{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:18px;margin-top:18px;max-width:520px}" +
    ".fld{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}" +
    ".fld label{font-size:14px;color:var(--muted)}" +
    ".fld input{background:var(--card2);border:1px solid var(--line);color:var(--text);border-radius:12px;padding:13px;font-size:16px;outline:none}" +
    ".err-txt{color:#f87171;font-size:14px;min-height:20px;margin-bottom:8px}" +
    ".btn-block{width:100%;padding:14px}" +
    ".sticky-bar{position:fixed;left:0;right:0;bottom:calc(64px + env(safe-area-inset-bottom));z-index:65;background:rgba(0,0,0,.96);border-top:1px solid var(--gold);padding:10px 14px}" +
    "@media(min-width:900px){.sticky-bar{bottom:0}}" +
    ".sticky-inner{max-width:1100px;margin:0 auto;display:flex;gap:10px;align-items:center;justify-content:space-between}" +
    ".sticky-inner .lbl{font-size:12px;color:var(--muted)}" +
    ".sticky-inner .amt{color:var(--gold);font-weight:800;font-size:18px}" +
    ".sticky-btns{display:flex;gap:8px;align-items:center}" +
    ".btn-out{background:transparent;border:1px solid var(--gold);color:var(--gold);font-weight:700}" +
    ".btn-out:hover{background:rgba(212,175,55,.12)}" +
    ".cart-ico{width:46px;height:44px;padding:0;font-size:20px;flex:0 0 auto}" +
    ".cart-msg{min-height:20px;margin:10px 0 0;font-size:14px;color:#86efac}" +
    ".cart-msg a{color:var(--gold);text-decoration:underline;margin-left:6px}" +
    ".pd-gap{height:10px}" +
    ".cp-row{display:flex;gap:8px}.cp-row input{flex:1;min-width:0;text-transform:uppercase}" +
    ".cp-info{font-size:14px;color:#86efac;margin:6px 0 0}" +
    ".notify{display:flex;gap:12px;align-items:flex-start;font-size:14px;color:var(--muted);margin:4px 0 14px;cursor:pointer;line-height:1.45}" +
    ".notify input{width:22px;height:22px;flex:0 0 auto;margin-top:1px;accent-color:var(--gold);cursor:pointer}" +
    ".pd-info{display:grid;gap:10px;margin:8px 0 6px;max-width:520px}" +
    "@media(min-width:900px){.pd-info{max-width:none;grid-template-columns:repeat(3,1fr)}}" +
    ".pd-ic{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px 16px}" +
    ".pd-ic .l{font-size:13px;color:var(--muted);margin-bottom:6px}" +
    ".pd-ic .v{font-size:17px;font-weight:700;display:flex;align-items:center;gap:8px}" +
    ".pd-ic a.v{color:var(--text);text-decoration:none}" +
    ".pd-dot{width:12px;height:12px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 4px rgba(34,197,94,.22);flex:0 0 auto}" +
    ".pd-terms{display:inline-block;margin:6px 0 0;color:var(--gold);text-decoration:underline;font-size:15px;cursor:pointer;background:none;border:0;padding:0}" +
    ".pd-modal{position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;padding:16px}" +
    ".pd-modal-in{background:var(--card);border:1px solid var(--line);border-radius:18px;max-width:560px;width:100%;max-height:80vh;overflow:auto;padding:20px}" +
    ".pd-modal-in h3{font-size:18px;margin-bottom:12px}" +
    ".pd-modal-in .tx{white-space:pre-line;line-height:1.6;color:var(--text);font-size:15px}" +
    ".pd-modal-in .btn{margin-top:16px;width:100%}" +
    ".fabs{z-index:70!important}";
  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // Ağır statik PNG-lər üçün yüngül WEBP variantı (assets/img/*.webp) mövcuddur
  var STATIC_PNG = /^(?:https?:\/\/(?:www\.)?digibaku\.com)?\/?assets\/img\/(?:amazon|avast|duolingo|grammarly|hbomax)\.png(?=\?|$)/i;
  function stat(u) { return typeof u === "string" && STATIC_PNG.test(u) ? u.replace(/\.png(?=\?|$)/i, ".webp") : u; }
  function nameOf(p) { return (p.name && (p.name[lang] || p.name.az)) || ""; }
  function sorted(p) { return p.prices.slice().sort(function (a, b) { return a.months - b.months; }); }
  function pick(p, months) {
    return p.prices.filter(function (x) { return x.months === months; })[0] || null;
  }
  function priceHtml(x) {
    return (x.old ? '<span class="old">' + x.old.toFixed(2) + "</span>" : "") +
      "<span>" + x.price.toFixed(2) + " AZN</span>";
  }
  function validPhone(v) {
    return /^\+?\d{9,15}$/.test(String(v || "").replace(/[\s\-()]/g, ""));
  }
  function showErr(e) {
    box.innerHTML = '<div class="empty">' + esc(t.loadErr) + "<br><small>" +
      esc(String((e && e.message) || e)) + "</small></div>";
  }

  function waText(p, cur) {
    return [
      t.waIntro,
      t.waProduct + ": " + nameOf(p),
      t.waPlan + ": " + cur.months + " " + t.month,
      t.waPrice + ": " + cur.price.toFixed(2) + " AZN",
      state.coupon ? (t.cpDisc + " (" + state.coupon.code + "): −" + state.coupon.discount.toFixed(2) + " AZN\n" + t.cpPay + ": " + state.coupon.total.toFixed(2) + " AZN") : null,
      t.waName + ": " + state.name.trim(),
      t.waPhone + ": " + state.phone.trim(),
      state.notify ? t.waNotify : null
    ].filter(function (x) { return x !== null; }).join("\n");
  }

  function orderViaWhatsApp() {
    var p = state.product, cur = pick(p, state.months);
    var err = document.getElementById("orderErr");
    if (!state.name.trim()) { err.textContent = t.errName; return; }
    if (!validPhone(state.phone)) { err.textContent = t.errPhone; return; }
    err.textContent = "";
    var link = (window.DB && DB.waLink) ? DB.waLink(waText(p, cur)) : "#";
    if (link === "#") { err.textContent = t.noWa; return; }
    window.open(link, "_blank", "noopener");
  }

  function itemsPayload() {
    return [{ product_key: state.product.product_key, months: state.months, qty: 1 }];
  }
  function applyCoupon() {
    var code = String(state.couponCode || "").trim().toUpperCase();
    state.couponCode = code;
    if (!code) { state.cpErr = t.cpEmpty; state.coupon = null; updateCoupon(); return; }
    var btn = document.getElementById("cpBtn"); if (btn) btn.disabled = true;
    DBApi.post("/api/orders", { preview: true, items: itemsPayload(), coupon: code }).then(function (res) {
      if (res.status === 401) { state.coupon = null; state.cpErr = t.cpLogin; }
      else if (!res.ok) { state.coupon = null; state.cpErr = (res.data && res.data.error) || t.cpBad; }
      else {
        state.coupon = { code: res.data.coupon || code, discount: Number(res.data.discount) || 0, total: Number(res.data.total) };
        state.cpErr = "";
      }
      updateCoupon();
    }).catch(function () { state.coupon = null; state.cpErr = t.cpBad; updateCoupon(); });
  }
  function clearCoupon() { state.coupon = null; state.couponCode = ""; state.cpErr = ""; draw(); }
  function updateCoupon() {
    var btn = document.getElementById("cpBtn"); if (btn) btn.disabled = false;
    draw();
  }
  function orderViaSite() {
    var p = state.product; if (!p) return;
    var err = document.getElementById("orderErr");
    var btn = document.getElementById("siteOrderBtn"); if (btn) btn.disabled = true;
    DBApi.post("/api/orders", { items: itemsPayload(), coupon: state.coupon ? state.coupon.code : "" }).then(function (res) {
      if (btn) btn.disabled = false;
      if (res.status === 401) { location.href = "login.html?next=" + encodeURIComponent(location.pathname + location.search); return; }
      if (!res.ok) {
        if (state.coupon) { state.coupon = null; state.cpErr = (res.data && res.data.error) || t.cpBad; draw(); }
        var e2 = document.getElementById("orderErr"); if (e2) e2.textContent = (res.data && res.data.error) || t.fail;
        return;
      }
      location.href = "orders.html?created=1";
    }).catch(function () { if (btn) btn.disabled = false; if (err) err.textContent = t.fail; });
  }

  function addToCart() {
    var p = state.product, cur = pick(p, state.months);
    if (!p || !cur || !window.DB || !DB.cart) return;
    DB.cart.add(p.product_key, state.months);
    var m = document.getElementById("cartMsg");
    if (m) m.innerHTML = "✓ " + esc(t.added) + ' <a href="cart.html">' + esc(t.goCart) + "</a>";
    var ico = document.getElementById("stickyCart");
    if (ico) { ico.textContent = "✓"; setTimeout(function () { var i2 = document.getElementById("stickyCart"); if (i2) i2.textContent = "🛒"; }, 1500); }
  }

  function setMeta(attr, name, content) {
    if (!content) return;
    var el = document.head.querySelector("meta[" + attr + '="' + name + '"]');
    if (!el) { el = document.createElement("meta"); el.setAttribute(attr, name); document.head.appendChild(el); }
    el.setAttribute("content", content);
  }
  // Paylaşım/canonical üçün həmişə www-suz domen
  var SITE_ORIGIN = location.origin.replace(/^(https?:\/\/)www\./i, "$1");
  function absUrl(u) {
    if (!u) return "";
    if (/^https?:\/\//i.test(u)) return u;
    return SITE_ORIGIN + (u.charAt(0) === "/" ? "" : "/") + u;
  }
  function applySeo(p) {
    if (lang === "az" && document.getElementById("ssrSeo")) return; // server tərəfdən hazır SEO var
    var name = nameOf(p);
    var desc = ((p.description && (p.description[lang] || p.description.az)) || "").replace(/\s+/g, " ").trim();
    if (!desc) desc = name + " — DigiBaku. Sərfəli qiymət, sürətli çatdırılma.";
    if (desc.length > 160) desc = desc.slice(0, 157).replace(/\s+\S*$/, "") + "...";
    var url = SITE_ORIGIN + "/product?slug=" + encodeURIComponent(slug);
    var link = document.head.querySelector('link[rel="canonical"]');
    if (!link) { link = document.createElement("link"); link.setAttribute("rel", "canonical"); document.head.appendChild(link); }
    link.setAttribute("href", url);
    setMeta("name", "description", desc);
    setMeta("property", "og:title", name + " — DigiBaku");
    setMeta("property", "og:description", desc);
    setMeta("property", "og:type", "product");
    setMeta("property", "og:url", url);
    if (p.image_url) setMeta("property", "og:image", absUrl(p.image_url));
    setMeta("name", "twitter:card", p.image_url ? "summary_large_image" : "summary");
    var low = p.prices.reduce(function (a, b) { return b.price < a.price ? b : a; }, p.prices[0]);
    var high = p.prices.reduce(function (a, b) { return b.price > a.price ? b : a; }, p.prices[0]);
    var ld = {
      "@context": "https://schema.org", "@type": "Product", name: name, description: desc,
      image: p.image_url ? [absUrl(p.image_url)] : undefined, url: url, brand: { "@type": "Brand", name: "DigiBaku" },
      offers: { "@type": "AggregateOffer", priceCurrency: "AZN", lowPrice: low.price.toFixed(2), highPrice: high.price.toFixed(2),
        offerCount: p.prices.length, availability: "https://schema.org/InStock", url: url }
    };
    var tag = document.getElementById("pdLd");
    if (!tag) { tag = document.createElement("script"); tag.type = "application/ld+json"; tag.id = "pdLd"; document.head.appendChild(tag); }
    tag.textContent = JSON.stringify(ld);
  }

  // ---- Təqdimat müddəti / dəstək / status kartları + şərtlər ----
  function setting(key) { return (window.DB && DB.sv) ? String(DB.sv(key) || "").trim() : ""; }
  function infoHtml() {
    var wa = (window.DB && DB.waLink) ? DB.waLink(t.sWa) : "#";
    var del = setting("delivery_time") || t.dDef;
    var terms = setting("usage_terms");
    return '<div class="pd-ic"><div class="l">' + esc(t.dLbl) + '</div><div class="v">' + esc(del) + "</div></div>" +
      '<div class="pd-ic"><div class="l">' + esc(t.sLbl) + "</div>" +
        (wa !== "#" ? '<a class="v" href="' + esc(wa) + '" target="_blank" rel="noopener">' + esc(t.sVal) + "</a>" : '<div class="v">' + esc(t.sVal) + "</div>") + "</div>" +
      '<div class="pd-ic"><div class="l">' + esc(t.aLbl) + '</div><div class="v"><span class="pd-dot"></span></div></div>' +
      '<div style="grid-column:1/-1">' +
        (terms ? '<button type="button" class="pd-terms" id="pdTerms">' + esc(t.terms) + "</button>"
               : '<a class="pd-terms" href="rules.html">' + esc(t.terms) + "</a>") + "</div>";
  }
  function openTerms() {
    var txt = setting("usage_terms");
    if (!txt) return;
    var m = document.createElement("div");
    m.className = "pd-modal";
    m.innerHTML = '<div class="pd-modal-in"><h3>' + esc(t.terms) + '</h3><div class="tx">' + esc(txt) + '</div><button type="button" class="btn gold">' + esc(t.close) + "</button></div>";
    function close() { if (m.parentNode) m.parentNode.removeChild(m); }
    m.addEventListener("click", function (e) { if (e.target === m || e.target.tagName === "BUTTON") close(); });
    document.body.appendChild(m);
  }
  var infoSig = "";
  function paintInfo(force) {
    var el = document.getElementById("pdInfo");
    if (!el) { infoSig = ""; return; }
    var h = infoHtml();
    if (!force && h === infoSig) return;
    infoSig = h;
    el.innerHTML = h;
    var tb = document.getElementById("pdTerms");
    if (tb) tb.onclick = openTerms;
  }

  function draw() {
    var p = state.product;
    var cur = pick(p, state.months);
    var name = nameOf(p);
    var img = p.image_url
      ? '<img src="' + esc(stat(p.image_url)) + '" alt="' + esc(name) + '" width="460" height="460" decoding="async" data-img>'
      : esc(t.noImg);

    var plans = sorted(p).map(function (x) {
      return '<button type="button" class="plan' + (x.months === state.months ? " on" : "") + '" data-m="' + x.months + '">' +
        '<div class="m">' + x.months + " " + esc(t.month) + "</div>" +
        '<div class="p">' + priceHtml(x) + "</div></button>";
    }).join("");

    box.setAttribute("data-ready", "1");
    box.innerHTML =
      '<p style="margin:12px 0"><a class="muted" href="products.html">' + esc(t.back) + "</a></p>" +
      '<div class="pd-grid">' +
        '<div><div class="pd-img">' + img + "</div></div>" +
        "<div>" +
          '<h1 class="pd-title">' + esc(name) + (cur && cur.old ? '<span class="sale">' + esc(t.sale) + "</span>" : "") + "</h1>" +
          '<div class="pd-label">' + esc(t.plans) + "</div>" +
          '<div class="plans">' + plans + "</div>" +
          '<div class="sumline"><span class="big">' + (cur ? priceHtml(cur) : "") +
          '</span><span class="mo">· ' + state.months + " " + esc(t.month) + "</span></div>" +
          '<div class="order-box" id="orderBox">' +
            '<div class="fld"><label for="fName">' + esc(t.nameLbl) + '</label><input id="fName" type="text" placeholder="' + esc(t.namePh) + '" value="' + esc(state.name) + '"></div>' +
            '<div class="fld"><label for="fPhone">' + esc(t.phoneLbl) + '</label><input id="fPhone" type="tel" placeholder="' + esc(t.phonePh) + '" value="' + esc(state.phone) + '"></div>' +
            '<div class="fld"><label for="cpCode">' + esc(t.cpLbl) + '</label><div class="cp-row"><input id="cpCode" type="text" autocomplete="off" placeholder="' + esc(t.cpPh) + '" value="' + esc(state.couponCode) + '">' +
              '<button type="button" class="btn" id="cpBtn">' + esc(t.cpBtn) + '</button></div>' +
              (state.coupon ? '<div class="cp-info">✓ ' + esc(t.cpOk) + ' (' + esc(state.coupon.code) + '): −' + state.coupon.discount.toFixed(2) + ' AZN · ' + esc(t.cpPay) + ': <b>' + state.coupon.total.toFixed(2) + ' AZN</b> <a href="#" id="cpClear" style="color:var(--gold);margin-left:6px">' + esc(t.cpClear) + '</a></div>' : '') +
              '<div class="err-txt" id="cpErr" style="margin:6px 0 0">' + esc(state.cpErr) + '</div></div>' +
            '<label class="notify"><input type="checkbox" id="fNotify"' + (state.notify ? " checked" : "") + '><span>' + esc(t.notify) + "</span></label>" +
            '<div class="err-txt" id="orderErr"></div>' +
            '<button type="button" class="btn btn-out btn-block" id="addCartBtn">🛒 ' + esc(t.addCart) + "</button>" +
            '<div class="pd-gap"></div>' +
            '<button type="button" class="btn gold btn-block" id="orderBtn">' + esc(t.orderBtn) + "</button>" +
            '<div class="pd-gap"></div>' +
            '<button type="button" class="btn gold btn-block" id="siteOrderBtn">' + esc(t.siteOrder) + "</button>" +
            '<div class="cart-msg" id="cartMsg"></div>' +
          "</div>" +
        "</div>" +
      "</div>" +
      '<div class="pd-info" id="pdInfo"></div>';

    box.querySelectorAll("img[data-img]").forEach(function (im) {
      im.addEventListener("error", function () { im.replaceWith(document.createTextNode(im.alt)); });
    });
    box.querySelectorAll("[data-m]").forEach(function (b) {
      b.onclick = function () { state.months = Number(b.getAttribute("data-m")); state.coupon = null; state.cpErr = ""; draw(); };
    });
    document.getElementById("fName").oninput = function (e) { state.name = e.target.value; };
    document.getElementById("fPhone").oninput = function (e) { state.phone = e.target.value; };
    document.getElementById("fNotify").onchange = function (e) { state.notify = !!e.target.checked; };
    paintInfo(true);
    document.getElementById("orderBtn").onclick = orderViaWhatsApp;
    document.getElementById("addCartBtn").onclick = addToCart;
    document.getElementById("siteOrderBtn").onclick = orderViaSite;
    var cpIn = document.getElementById("cpCode");
    cpIn.oninput = function (e) { state.couponCode = e.target.value; };
    cpIn.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); applyCoupon(); } };
    document.getElementById("cpBtn").onclick = applyCoupon;
    var cpc = document.getElementById("cpClear");
    if (cpc) cpc.onclick = function (e) { e.preventDefault(); clearCoupon(); };

    bar.style.display = "";
    bar.className = "sticky-bar";
    bar.innerHTML =
      '<div class="sticky-inner">' +
        '<div><div class="lbl">' + esc(t.stickyTo) + " · " + state.months + " " + esc(t.month) + "</div>" +
        '<div class="amt">' + (cur ? priceHtml(cur) : "") + "</div></div>" +
        '<div class="sticky-btns">' +
        '<button type="button" class="btn btn-out cart-ico" id="stickyCart" aria-label="' + esc(t.addCart) + '" title="' + esc(t.addCart) + '">🛒</button>' +
        '<button type="button" class="btn gold" id="stickyOrder">' + esc(t.orderBtn) + "</button></div>" +
      "</div>";
    document.getElementById("stickyCart").onclick = addToCart;
    document.getElementById("stickyOrder").onclick = function () {
      document.getElementById("orderBox").scrollIntoView({ behavior: "smooth", block: "center" });
      orderViaWhatsApp();
    };
  }

  function init() {
    var drawn = false;
    // Nömrə dərhal, məhsulun yüklənməsini gözləmədən paralel gətirilir
    DBApi.get("/api/shop?action=me").then(function (pr) {
      var ph = pr && pr.ok && pr.data && pr.data.phone;
      if (!ph || state.phone) return;
      state.phone = ph;
      var pin = document.getElementById("fPhone");
      if (pin && !pin.value) pin.value = ph;
    }).catch(function () {});
    DBApi.swr("/api/products", function (data, fromCache) {
      try {
        if (!data) { showErr("API cavabı alınmadı"); return; }
        var p = (data.products || []).filter(function (x) { return x.slug === slug; })[0];
        if (!p) {
          if (fromCache) return; // təzə cavabı gözləyirik
          box.setAttribute("data-ready", "1");
          box.innerHTML = '<div class="empty">' + esc(t.notFound) + ' <a href="products.html">' + esc(t.back) + "</a></div>";
          bar.style.display = "none";
          return;
        }
        if (lang !== "az" || !document.getElementById("ssrSeo")) document.title = nameOf(p) + " — DigiBaku";
        state.product = p;
        if (window.DB) DB.currentProduct = p;
        if (!pick(p, state.months)) state.months = sorted(p)[0].months;
        applySeo(p);
        draw();
        if (!drawn) {
          drawn = true;
          // Giriş edibsə, qeydiyyatdakı ad avtomatik doldurulur (məcburi deyil)
          if (window.DigiAuth) {
            DigiAuth.getSession().then(function (r) {
              var nm = r && r.session && r.session.user && r.session.user.name;
              var inp = document.getElementById("fName");
              if (nm && inp && !inp.value) { inp.value = nm; state.name = nm; }
            }).catch(function () {});
          }
        }
      } catch (e) { showErr(e); }
    });
  }

  // Üzən çat/WhatsApp düymələri alt panelin üstündə qalsın (hər iki ikon görünsün)
  function placeFabs() {
    var fabs = document.querySelector(".fabs");
    var b = document.querySelector(".sticky-bar");
    if (!fabs) return;
    if (!b || b.style.display === "none") { fabs.style.removeProperty("bottom"); return; }
    var base = window.innerWidth < 900 ? 64 : 0;
    var h = b.getBoundingClientRect().height || 0;
    fabs.style.setProperty("bottom", "calc(" + (base + h + 14) + "px + env(safe-area-inset-bottom))", "important");
  }
  setInterval(function () { placeFabs(); paintInfo(false); }, 300);
  window.addEventListener("resize", placeFabs);

  init();
})();
