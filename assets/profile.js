/* DigiBaku — profil: ad, e-poçt və şifrəni dəyişmək */
(async function () {
  var box = document.getElementById("profileBox");
  var lang = (window.DB && DB.lang) || "az";
  var TX = {
    az: { login: "Profilə baxmaq üçün", loginLink: "daxil olun", name: "Ad və soyad", email: "E-poçt", save: "Yadda saxla",
      nameH: "Ad və soyad", emailH: "E-poçt ünvanı", passH: "Şifrəni dəyiş", newEmail: "Yeni e-poçt", cur: "Cari şifrə", nw: "Yeni şifrə (ən azı 8 simvol)",
      rep: "Yeni şifrə (təkrar)", bal: "Balans", more: "Balans haqqında", more2: "Keşbek haqqında", change: "Şifrəni dəyiş", orders: "Sifarişlərim", logout: "Çıxış", saving: "Yadda saxlanır...", phone: "WhatsApp nömrəsi", phoneH: "WhatsApp nömrəsi", phonePh: "+994 50 000 00 00" },
    ru: { login: "Чтобы посмотреть профиль,", loginLink: "войдите", name: "Имя и фамилия", email: "E-mail", save: "Сохранить",
      nameH: "Имя и фамилия", emailH: "Адрес e-mail", passH: "Сменить пароль", newEmail: "Новый e-mail", cur: "Текущий пароль", nw: "Новый пароль (минимум 8 символов)",
      rep: "Новый пароль (повтор)", bal: "Баланс", more: "О балансе", more2: "О кешбэке", change: "Сменить пароль", orders: "Мои заказы", logout: "Выйти", saving: "Сохранение...", phone: "Номер WhatsApp", phoneH: "Номер WhatsApp", phonePh: "+994 50 000 00 00" },
    en: { login: "To view your profile,", loginLink: "sign in", name: "Full name", email: "Email", save: "Save",
      nameH: "Full name", emailH: "Email address", passH: "Change password", newEmail: "New email", cur: "Current password", nw: "New password (at least 8 characters)",
      rep: "New password (repeat)", bal: "Balance", more: "About balance", more2: "About cashback", change: "Change password", orders: "My orders", logout: "Sign out", saving: "Saving...", phone: "WhatsApp number", phoneH: "WhatsApp number", phonePh: "+994 50 000 00 00" }
  };
  var t = TX[lang] || TX.az;

  var r = await DigiAuth.getSession();
  if (!r.session) {
    box.innerHTML = '<div class="empty">' + esc(t.login) + ' <a href="login.html?next=profile.html">' + esc(t.loginLink) + "</a>.</div>";
    return;
  }
  var u = r.session.user;
  var cur = { name: u.name || "", email: u.email || "" };

  function msgBox(id) { return '<div class="err" id="' + id + 'E"></div><div class="ok" id="' + id + 'O"></div>'; }
  function section(h, inner) {
    return '<div style="border-top:1px solid var(--line);padding-top:16px;margin-top:16px"><h2 style="font-size:17px;margin-bottom:12px">' + esc(h) + "</h2>" + inner + "</div>";
  }

  function draw() {
    box.innerHTML =
      '<p><b>' + esc(t.name) + ':</b> <span id="curName">' + esc(cur.name || "-") + '</span></p>' +
      '<p><b>' + esc(t.email) + ':</b> <span id="curEmail">' + esc(cur.email || "-") + "</span></p>" +
      '<p><b>' + esc(t.phone) + ':</b> <span id="curPhone">…</span></p>' +
      '<p><b>' + esc(t.bal) + ':</b> <span id="curBal" class="price">…</span> <a href="profile.html#balans" style="font-size:13px;margin-left:6px">' + esc(t.more) + '</a> <a href="profile.html#kesbek" style="font-size:13px;margin-left:6px">' + esc(t.more2) + "</a></p>" +
      section(t.nameH,
        '<form id="fName" autocomplete="off"><div class="field"><label for="pName">' + esc(t.name) + '</label><input id="pName" type="text" maxlength="80" value="' + esc(cur.name) + '"></div>' +
        msgBox("n") + '<button class="btn gold" type="submit">' + esc(t.save) + "</button></form>") +
      section(t.phoneH,
        '<form id="fPhone" autocomplete="off"><div class="field"><label for="pPhone">' + esc(t.phone) + '</label><input id="pPhone" type="tel" maxlength="20" autocomplete="tel" placeholder="' + esc(t.phonePh) + '" value=""></div>' +
        msgBox("ph") + '<button class="btn gold" type="submit">' + esc(t.save) + "</button></form>") +
      section(t.emailH,
        '<form id="fEmail" autocomplete="off"><div class="field"><label for="pEmail">' + esc(t.newEmail) + '</label><input id="pEmail" type="email" value="' + esc(cur.email) + '" autocomplete="email"></div>' +
        msgBox("e") + '<button class="btn gold" type="submit">' + esc(t.save) + "</button></form>") +
      section(t.passH,
        '<form id="fPass"><div class="field"><label for="pCur">' + esc(t.cur) + '</label><input id="pCur" type="password" autocomplete="current-password"></div>' +
        '<div class="field"><label for="pNew">' + esc(t.nw) + '</label><input id="pNew" type="password" autocomplete="new-password"></div>' +
        '<div class="field"><label for="pRep">' + esc(t.rep) + '</label><input id="pRep" type="password" autocomplete="new-password"></div>' +
        msgBox("p") + '<button class="btn gold" type="submit">' + esc(t.change) + "</button></form>") +
      '<p style="margin:20px 0 12px"><a class="btn" href="orders.html">' + esc(t.orders) + "</a></p>" +
      '<button class="btn" id="logoutBtn">' + esc(t.logout) + "</button>";

    function show(id, res) {
      document.getElementById(id + "E").textContent = res.ok ? "" : res.error;
      document.getElementById(id + "O").textContent = res.ok ? res.message : "";
    }
    function busy(form, on) {
      var b = form.querySelector("button[type=submit]");
      if (b) { b.disabled = on; }
    }

    document.getElementById("fName").onsubmit = async function (e) {
      e.preventDefault();
      busy(this, true);
      var v = document.getElementById("pName").value;
      var res = await DigiAuth.updateName(v);
      busy(this, false);
      show("n", res);
      if (res.ok) { cur.name = v.trim(); document.getElementById("curName").textContent = cur.name; }
    };
    document.getElementById("fPhone").onsubmit = async function (e) {
      e.preventDefault();
      var v = document.getElementById("pPhone").value;
      if (!DigiAuth.validatePhone(v)) { show("ph", { ok: false, error: DigiAuth.msg("phoneRequired") }); return; }
      busy(this, true);
      var pr = await DBApi.post("/api/shop?action=phone", { phone: v });
      busy(this, false);
      if (pr.ok) {
        var ph = DigiAuth.cleanPhone(v);
        document.getElementById("curPhone").textContent = ph;
        document.getElementById("pPhone").value = ph;
        show("ph", { ok: true, message: DigiAuth.msg("phoneUpdated") });
      } else {
        show("ph", { ok: false, error: (pr.data && pr.data.error) || DigiAuth.msg("genericError") });
      }
    };
    document.getElementById("fEmail").onsubmit = async function (e) {
      e.preventDefault();
      busy(this, true);
      var res = await DigiAuth.changeEmail({ newEmail: document.getElementById("pEmail").value, currentEmail: cur.email });
      busy(this, false);
      show("e", res);
    };
    document.getElementById("fPass").onsubmit = async function (e) {
      e.preventDefault();
      busy(this, true);
      var res = await DigiAuth.changePassword({
        currentPassword: document.getElementById("pCur").value,
        newPassword: document.getElementById("pNew").value,
        confirm: document.getElementById("pRep").value
      });
      busy(this, false);
      show("p", res);
      if (res.ok) { ["pCur", "pNew", "pRep"].forEach(function (id) { document.getElementById(id).value = ""; }); }
    };
    document.getElementById("logoutBtn").onclick = async function () { if (window.DigiBalance) DigiBalance.clear(); await DigiAuth.logout(); location.replace("index.html"); };
  }
  draw();

  // WhatsApp nömrəsi serverdən yüklənir
  DBApi.get("/api/shop?action=me").then(function (pr) {
    var ph = (pr.ok && pr.data && pr.data.phone) || "";
    var cp = document.getElementById("curPhone"), inp = document.getElementById("pPhone");
    if (cp) cp.textContent = ph || "-";
    if (inp && !inp.value) inp.value = ph;
  });

  // Balans: əvvəlcə keşdən, sonra serverdən (səhifədə həmişə görünür)
  function setBal(n) {
    var el = document.getElementById("curBal");
    if (el && n !== null && n !== undefined && !isNaN(n)) el.textContent = Number(n).toFixed(2) + " AZN";
  }
  if (window.DigiBalance) {
    setBal(DigiBalance.cached());
    DigiBalance.on(function (d) { if (d) setBal(d.balance); });
    DigiBalance.refresh().then(function (d) {
      if (d) setBal(d.balance);
      else { var el = document.getElementById("curBal"); if (el && el.textContent === "…") el.textContent = "—"; }
    });
  }
})();
