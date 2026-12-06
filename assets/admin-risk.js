/* DigiBaku admin — Təhlükəsizlik Mərkəzi: təcili dondurma, risk yoxlamasındakı sifarişlər,
   eyni cihazdan çoxlu hesablar, balans bütövlüyü. */
(function () {
  var AD = window.AD;
  if (!AD) return;
  var esc = AD.esc, api = AD.api, showMsg = AD.showMsg;
  var fetchErr = AD.fetchErr, expired = AD.expired, list = AD.list;
  var BOX = 'border-top:1px solid #262626;padding:8px 0';
  var FR = [
    { k: "signup", t: "Yeni qeydiyyat" },
    { k: "orders", t: "Yeni sifariş" },
    { k: "balance", t: "Balansla ödəniş" }
  ];

  function dt(v) { return v ? new Date(v).toLocaleString("az-AZ") : "—"; }
  function money(v) { return Number(v || 0).toFixed(2); }

  function freezeHtml(f) {
    var anyOn = FR.some(function (x) { return f[x.k]; });
    var rows = FR.map(function (x) {
      var on = !!f[x.k];
      return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;' + BOX + '">' +
        "<div><b>" + esc(x.t) + "</b> " +
        (on ? '<span style="color:#f87171;font-size:12px">· DONDURULUB</span>' : '<span style="color:#4ade80;font-size:12px">· açıq</span>') +
        "</div>" +
        '<button class="btn" type="button" data-frz="' + x.k + '" data-on="' + (on ? "0" : "1") + '"' +
        (on ? "" : ' style="color:#f87171"') + ">" + (on ? "Aç" : "Dondur") + "</button></div>";
    }).join("");
    return '<div class="card-box" style="margin-bottom:12px"><b>🚨 Təcili dondurma</b>' +
      '<p class="muted" style="font-size:12px;margin:4px 0 6px">Hücum və ya şübhə olanda saytın yalnız həssas hissəsini dayandırır. Baxmaq, giriş və çat işləməyə davam edir. Dəyişiklik təxminən 10 saniyə ərzində qüvvəyə minir.</p>' +
      rows +
      '<div style="margin-top:8px"><button class="btn gold" type="button" data-frz="all" data-on="' + (anyOn ? "0" : "1") + '">' +
      (anyOn ? "Hamısını aç" : "Hamısını dondur") + "</button></div></div>";
  }

  function heldHtml(held) {
    var rows = held.map(function (o) {
      return '<div style="' + BOX + '"><div style="display:flex;justify-content:space-between;gap:8px">' +
        "<b>#" + esc(String(o.id).slice(0, 8)) + "</b><span>" + money(o.total) + " AZN</span></div>" +
        '<div class="muted" style="font-size:12px;word-break:break-all">' + esc(o.name || "") + " " + esc(o.email || "—") + " · " + esc(dt(o.created_at)) + "</div>" +
        '<div style="color:#f87171;font-size:13px;margin:4px 0">Risk ' + esc(o.risk_score) + " · " + esc(o.risk_reasons || "") + "</div>" +
        '<button class="btn gold" type="button" data-rel="' + esc(o.id) + '">✅ Təhlükəsizdir — burax</button> ' +
        '<button class="btn" type="button" data-cancel="' + esc(o.id) + '" style="color:#f87171">Ləğv et</button></div>';
    }).join("") || '<p class="muted" style="margin-top:6px">Yoxlamada sifariş yoxdur.</p>';
    return '<div class="card-box" style="margin-bottom:12px"><b>⚠️ Risk yoxlamasındakı sifarişlər (' + held.length + ")</b>" +
      '<p class="muted" style="font-size:12px;margin:4px 0">Müştəri bunu görmür, sifariş ona "cavab gözləyir" kimi görünür. Buraxmadan təsdiqləmək olmur.</p>' + rows + "</div>";
  }

  function devicesHtml(groups) {
    var rows = groups.map(function (g) {
      var users = g.users.map(function (u) {
        return '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:4px 0">' +
          '<div style="min-width:0"><span style="word-break:break-all">' + esc(u.email || u.user_id) + "</span>" +
          (u.blocked ? ' <span style="color:#f87171;font-size:12px">· bloklanıb</span>' : "") +
          '<div class="muted" style="font-size:12px">' + esc(u.phone || "nömrə yoxdur") + " · " + esc(dt(u.last_seen)) + "</div></div>" +
          '<button class="btn" type="button" data-ublock="' + esc(u.user_id) + '" data-on="' + (u.blocked ? "0" : "1") + '">' +
          (u.blocked ? "Aç" : "Blokla") + "</button></div>";
      }).join("");
      return '<div style="' + BOX + '"><b>Cihaz ' + esc(g.fp.slice(0, 8)) + "… · " + g.users.length + " hesab</b>" + users +
        '<button class="btn" type="button" data-dban="' + esc(g.fp) + '" style="color:#f87171;margin-top:4px">Bu cihazdakı hamısını blokla</button></div>';
    }).join("") || '<p class="muted" style="margin-top:6px">Eyni cihazdan birdən çox hesab hələ tapılmayıb.</p>';
    return '<div class="card-box" style="margin-bottom:12px"><b>🖥 Eyni cihazdan çoxlu hesablar (' + groups.length + ")</b>" +
      '<p class="muted" style="font-size:12px;margin:4px 0">Ailə və ya ortaq kompüter də ola bilər — bloklamadan əvvəl hesabları yoxlayın. Cihaz izi yalnız giriş etmiş istifadəçilər üçün toplanır.</p>' + rows + "</div>";
  }

  function integrityShell() {
    return '<div class="card-box"><b>🔒 Balans bütövlüyü</b>' +
      '<p class="muted" style="font-size:12px;margin:4px 0 8px">Hər müştərinin balansı ilə əməliyyat jurnalının cəmini tutuşdurur və jurnalın hash zəncirini yoxlayır (bazada əllə dəyişiklik olubsa tapılır).</p>' +
      '<button class="btn gold" type="button" data-integ="1">Yoxla</button> ' +
      '<button class="btn" type="button" data-base="1">Mövcud vəziyyəti etibarlı say</button>' +
      '<div id="rcInteg" style="margin-top:10px"></div></div>';
  }

  function integrityHtml(d) {
    var out = "";
    out += '<p class="muted" style="font-size:12px">Hash zənciri: ' + (d.trigger ? "aktivdir" : '<span style="color:#f59e0b">hələ qurulmayıb</span>') +
      " · qorunan yazı: " + d.hashed + " · köhnə (hash-siz): " + d.unhashed +
      " · baza nöqtəsi: " + (d.baseline_at ? esc(dt(d.baseline_at)) : '<span style="color:#f59e0b">təyin edilməyib</span>') + "</p>";
    if (d.drift.length) {
      out += '<p style="color:#f87171;margin:8px 0 4px"><b>Balans ≠ jurnal (' + d.drift.length + ")</b></p>" + d.drift.map(function (x) {
        return '<div style="' + BOX + ';word-break:break-all">' + esc(x.email || x.user_id) + ": balans " + money(x.balance) +
          ", jurnal " + money(x.ledger_sum) + ', fərq <b style="color:#f87171">' + money(x.diff) + "</b></div>";
      }).join("");
      if (!d.baseline_at) out += '<p class="muted" style="font-size:12px;margin-top:6px">Baza nöqtəsi təyin edilməyib: köhnə (jurnal başlamazdan əvvəlki) balanslar da burada çıxa bilər. Yoxlayıb hər şeyin normal olduğuna əminsinizsə «Mövcud vəziyyəti etibarlı say» düyməsini basın.</p>';
    } else {
      out += '<p style="color:#4ade80;margin:8px 0">✔ Balans və jurnal uyğundur.</p>';
    }
    if (d.broken.length) {
      out += '<p style="color:#f87171;margin:8px 0 4px"><b>Qırılmış zəncir (' + d.broken.length + ")</b></p>" + d.broken.map(function (x) {
        return '<div style="' + BOX + ';word-break:break-all">#' + esc(x.id) + " · " + esc(x.email || x.user_id) + " · " + money(x.amount) + " AZN · <b>" + esc(x.why) + "</b></div>";
      }).join("");
    } else {
      out += '<p style="color:#4ade80;margin:8px 0">✔ Jurnal zənciri sağlamdır.</p>';
    }
    if (d.negative.length) {
      out += '<p class="muted" style="margin:8px 0 4px;font-size:12px">Mənfi balans (keşbek geri alınanda normal ola bilər): ' + d.negative.map(function (x) {
        return esc(x.email || x.user_id) + " " + money(x.balance);
      }).join(", ") + "</p>";
    }
    return out;
  }

  async function load() {
    list.innerHTML = '<div class="empty">Yüklənir...</div>';
    var r = await api("/api/admin?action=sec_overview");
    if (r.status === 401) { expired(); return; }
    if (!r.ok) { showMsg(fetchErr(r, "Yüklənmədi.")); list.innerHTML = ""; return; }
    var v = await api("/api/admin?action=sec_devices");
    var groups = v.ok && v.data.groups ? v.data.groups : [];
    list.innerHTML = freezeHtml(r.data.freeze) + heldHtml(r.data.held || []) + devicesHtml(groups) + integrityShell();
  }

  async function post(action, body, okMsg) {
    showMsg("");
    var r = await api("/api/admin?action=" + action, { method: "POST", body: body });
    if (r.status === 401) { expired(); return false; }
    if (!r.ok) { showMsg(fetchErr(r, "Əməliyyat alınmadı.")); return false; }
    if (okMsg) showMsg(okMsg);
    return true;
  }

  list.addEventListener("click", async function (e) {
    var t = e.target.closest("button");
    if (!t || !document.getElementById("rcInteg")) return;
    var v;
    if ((v = t.getAttribute("data-frz"))) {
      var on = t.getAttribute("data-on") === "1";
      if (on && !confirm("Dondurulsun? Müştərilər bu əməliyyatı edə bilməyəcək.")) return;
      if (await post("sec_freeze", { key: v, on: on }, on ? "Dondurma aktivdir." : "Açıldı.")) load();
    } else if ((v = t.getAttribute("data-rel"))) {
      if (await post("sec_release", { id: v }, "Sifariş buraxıldı. İndi statusunu dəyişə bilərsiniz.")) load();
    } else if ((v = t.getAttribute("data-cancel"))) {
      if (!confirm("Sifariş ləğv edilsin? (balans/kupon qaytarılacaq)")) return;
      if (await post("order_status", { id: v, status: "cancelled" }, "Sifariş ləğv edildi.")) load();
    } else if ((v = t.getAttribute("data-dban"))) {
      if (!confirm("Bu cihazdakı BÜTÜN hesablar bloklansın?")) return;
      if (await post("sec_device_ban", { fp: v }, "Hesablar bloklandı.")) load();
    } else if ((v = t.getAttribute("data-ublock"))) {
      var bl = t.getAttribute("data-on") === "1";
      if (await post("sec_user_block", { id: v, on: bl }, bl ? "Hesab bloklandı." : "Blok açıldı.")) load();
    } else if (t.getAttribute("data-integ")) {
      var box = document.getElementById("rcInteg");
      box.innerHTML = '<div class="empty">Yoxlanılır...</div>';
      var r = await api("/api/admin?action=sec_integrity");
      if (r.status === 401) { expired(); return; }
      if (!r.ok) { box.innerHTML = ""; showMsg(fetchErr(r, "Yoxlama alınmadı.")); return; }
      box.innerHTML = integrityHtml(r.data);
    } else if (t.getAttribute("data-base")) {
      if (!confirm("Hazırkı balans fərqləri normal qəbul edilsin? Bundan sonra yalnız YENİ uyğunsuzluqlar göstəriləcək.")) return;
      if (await post("sec_baseline", {}, "Baza nöqtəsi təyin edildi.")) {
        var b2 = document.querySelector('#rcInteg'); if (b2) b2.innerHTML = "";
      }
    }
  });

  document.getElementById("nav").addEventListener("click", function (e) {
    var b = e.target.closest('[data-sec="riskc"]');
    if (!b) return;
    document.getElementById("secTitle").textContent = "Risk mərkəzi";
    showMsg("");
    load();
  });
})();
