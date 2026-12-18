(function () {
  var AD = window.AD;
  if (!AD) return;
  var esc = AD.esc, api = AD.api, showMsg = AD.showMsg;
  var fetchErr = AD.fetchErr, expired = AD.expired, INP = AD.INP, list = AD.list;
  var TOKEN_KEY = "digibaku_admin";
  var LABELS = { pending: "Təsdiq gözləyir", awaiting_payment: "Ödəniş gözlənilir", payment_review: "Çek yoxlanılır",
    confirmed: "Ödənilib", processing: "Hazırlanır", completed: "Hazırdır", cancelled: "Ləğv edildi" };
  var COLORS = { pending: "#f59e0b", awaiting_payment: "#fb923c", payment_review: "#e879f9", confirmed: "#38bdf8", processing: "#a78bfa",
    completed: "#4ade80", cancelled: "#f87171" };
  var STATUSES = Object.keys(LABELS);
  var NEXT = { confirmed: "processing", processing: "completed" };
  var NEXT_LABEL = { confirmed: "✔ Təsdiqlə", processing: "⚙ Hazırlanır", completed: "✅ Hazırdır" };

  var ORDERS = [];
  var F = { status: "all", period: "all", q: "", page: 1 };
  var PAGE_SIZE = 10;

  // ---------- kiçik köməkçilər ----------
  function fmt(n) { return Number(n || 0).toFixed(2); }
  function shortId(id) { return String(id).slice(0, 8); }
  function startOfToday() { var d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }

  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(t).catch(function () { return legacyCopy(t); });
    }
    return Promise.resolve(legacyCopy(t));
  }
  function legacyCopy(t) {
    var ta = document.createElement("textarea");
    ta.value = t;
    ta.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
  }

  function itemsText(o) {
    return (o.items || []).map(function (i) { return i.name + " · " + i.months + " ay × " + i.qty; }).join("\n");
  }
  function orderSummary(o) {
    return "Sifariş #" + shortId(o.id) + "\n" +
      "Müştəri: " + (o.name ? o.name + " · " : "") + (o.email || "—") + "\n" +
      "Tarix: " + new Date(o.created_at).toLocaleString("az-AZ") + "\n" +
      "Məhsullar:\n" + (o.items || []).map(function (i) {
        return "- " + i.name + " · " + i.months + " ay × " + i.qty + " (" + fmt(i.unit_price) + " AZN)";
      }).join("\n") + "\n" +
      "Cəmi: " + fmt(o.total) + " AZN\n" +
      "Status: " + (LABELS[o.status] || o.status);
  }

  function csvCell(v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""').replace(/\r?\n/g, " | ") + '"'; }
  function downloadCsv(name, rows) {
    var text = "\ufeff" + rows.map(function (r) { return r.map(csvCell).join(";"); }).join("\r\n");
    var blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); document.body.removeChild(a); }, 500);
  }

  // ---------- SİFARİŞLƏR (təkmil) ----------
  function inPeriod(o) {
    if (F.period === "all") return true;
    var t = new Date(o.created_at).getTime();
    if (F.period === "today") return t >= startOfToday();
    var days = F.period === "7" ? 7 : 30;
    return t >= Date.now() - days * 86400000;
  }
  function matches(o) {
    if (F.status === "attention") { if (o.status !== "pending" && o.status !== "payment_review") return false; }
    else if (F.status !== "all" && o.status !== F.status) return false;
    if (!inPeriod(o)) return false;
    var q = F.q.trim().toLowerCase();
    if (!q) return true;
    var hay = [o.id, o.email, o.name, o.admin_note, itemsText(o)].join(" ").toLowerCase();
    return hay.indexOf(q) !== -1;
  }

  function stat(label, value, color) {
    return '<div class="card-box" style="flex:1;min-width:120px;padding:10px 12px">' +
      '<span class="muted" style="font-size:12px">' + esc(label) + "</span>" +
      '<div style="font-size:19px;font-weight:800;color:' + (color || "#d4af37") + ';margin-top:2px">' + value + "</div></div>";
  }

  function summaryHtml() {
    var t0 = startOfToday();
    var today = ORDERS.filter(function (o) { return new Date(o.created_at).getTime() >= t0; });
    var rev = today.filter(function (o) { return o.status === "confirmed" || o.status === "processing" || o.status === "completed"; })
      .reduce(function (s, o) { return s + Number(o.total); }, 0);
    var pending = ORDERS.filter(function (o) { return o.status === "pending" || o.status === "payment_review"; }).length;
    return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">' +
      stat("Bu gün sifariş", today.length) +
      stat("Bu gün gəlir (ödənilmiş)", fmt(rev) + " AZN") +
      stat("Diqqət tələb edən", pending, pending ? "#f59e0b" : "#4ade80") + "</div>";
  }

  function chipsHtml() {
    var counts = { all: ORDERS.length };
    STATUSES.forEach(function (s) { counts[s] = 0; });
    ORDERS.forEach(function (o) { if (counts[o.status] != null) counts[o.status]++; });
    counts.attention = (counts.pending || 0) + (counts.payment_review || 0);
    var all = ["all", "attention"].concat(STATUSES);
    return all.map(function (s) {
      var on = F.status === s;
      return '<button type="button" data-chip="' + s + '" style="border:1px solid ' + (on ? "#d4af37" : "#262626") +
        ';background:' + (on ? "#d4af37" : "#111") + ';color:' + (on ? "#000" : "#f5f5f5") +
        ';border-radius:999px;padding:7px 12px;font-size:13px;cursor:pointer;font-weight:' + (on ? "700" : "400") + '">' +
        (s === "all" ? "Hamısı" : (s === "attention" ? "⚡ Diqqət tələb edən" : LABELS[s])) + " (" + counts[s] + ")</button>";
    }).join("");
  }

  function cardHtml(o) {
    var color = COLORS[o.status] || "#a3a3a3";
    var opts = STATUSES.map(function (s) {
      return '<option value="' + s + '"' + (s === o.status ? " selected" : "") + ">" + LABELS[s] + "</option>";
    }).join("");
    var next = NEXT[o.status]
      ? '<button type="button" class="btn gold" data-next="' + esc(o.id) + '" style="flex:1">' + NEXT_LABEL[NEXT[o.status]] + "</button>" : "";
    var flow = "";
    var BOX = "margin:8px 0;padding:10px;border:1px solid " + color + ";border-radius:12px;background:#111";
    if (o.status === "pending") {
      flow = '<div style="' + BOX + '">' + (Number(o.total) > 0
        ? '<label class="muted" style="font-size:12px">Müştəriyə göndəriləcək ödəniş məlumatı (kart nömrəsi, ad, məbləğ...)</label>' +
          '<textarea data-pay="' + esc(o.id) + '" rows="3" placeholder="Məs: 4169 XXXX XXXX XXXX · Ad Soyad (məbləği müştəri özü görür: ' + fmt(o.total) + ' AZN)" style="' + INP + ';resize:vertical;margin:6px 0"></textarea>' +
          (lastPayInfo() ? '<button type="button" class="btn" data-lastcard="' + esc(o.id) + '" style="margin-bottom:8px">↺ Son kartı doldur</button>' : "")
        : '<p class="muted" style="font-size:13px;margin:0 0 6px">Məbləğ 0 AZN (balansla ödənilib): ödəniş mərhələsi yoxdur.</p>') +
        '<button type="button" class="btn gold" data-approve="' + esc(o.id) + '" style="width:100%">✔ Sifarişi təsdiqlə' +
        (Number(o.total) > 0 ? " və ödəniş məlumatını göndər" : "") + "</button></div>";
    } else if (o.status === "awaiting_payment") {
      flow = '<div style="' + BOX + '"><b style="font-size:13px">Müştəriyə göndərilən ödəniş məlumatı:</b>' +
        '<pre style="white-space:pre-wrap;word-break:break-all;margin:6px 0;font:inherit;font-size:13px">' + esc(o.pay_info || "") + "</pre>" +
        (o.pay_reject_reason ? '<p style="color:#f87171;font-size:13px;margin:4px 0">Rədd səbəbi: ' + esc(o.pay_reject_reason) + "</p>" : "") +
        '<p class="muted" style="font-size:13px;margin:4px 0">Müştərinin çek yükləməsi gözlənilir.</p>' +
        '<button type="button" class="btn" data-payok="' + esc(o.id) + '">✅ Çeksiz ödənişi təsdiqlə</button></div>';
    } else if (o.status === "payment_review") {
      flow = '<div style="' + BOX + '"><b style="font-size:13px">🧾 Müştəri çek göndərib · ' + fmt(o.total) + " AZN</b>" +
        '<div data-rcbox="' + esc(o.id) + '" style="margin:8px 0"></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button type="button" class="btn" data-receipt="' + esc(o.id) + '">🧾 Çeki göstər</button>' +
        '<button type="button" class="btn gold" data-payok="' + esc(o.id) + '">✅ Ödənişi təsdiqlə</button>' +
        '<button type="button" class="btn" data-payno="' + esc(o.id) + '" style="color:#f87171">❌ Rədd et</button></div></div>';
    }
    if (o.dup_of) {
      flow = '<p style="margin:6px 0;padding:8px 10px;border:1px solid #f87171;border-radius:10px;color:#f87171;font-size:13px">⚠️ Bu çek şəkli başqa sifarişdə də göndərilib: #' + esc(o.dup_of) + '. Diqqətlə yoxlayın.</p>' + flow;
    }
    if (o.has_receipt && o.status !== "payment_review") {
      flow += '<div style="margin:6px 0"><button type="button" class="btn" data-receipt="' + esc(o.id) + '">🧾 Çeki göstər</button>' +
        '<div data-rcbox="' + esc(o.id) + '" style="margin:8px 0"></div></div>';
    }
    return '<div class="card-box" data-oid="' + esc(o.id) + '" style="margin-bottom:10px;border-left:4px solid ' + color + '">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center">' +
      "<b>#" + esc(shortId(o.id)) + '</b><span class="price">' + fmt(o.total) + " AZN</span></div>" +
      '<p style="margin:4px 0"><span style="background:' + color + ';color:#000;border-radius:6px;padding:2px 8px;font-size:12px;font-weight:700">' +
      esc(LABELS[o.status] || o.status) + "</span></p>" +
      (o.risk_hold
        ? '<p style="margin:4px 0;color:#f87171;font-size:13px">⚠️ Risk yoxlamasında · bal ' + esc(o.risk_score) + " · " + esc(o.risk_reasons || "") + "</p>" +
          '<button type="button" class="btn gold" data-release="' + esc(o.id) + '" style="margin-bottom:8px">✅ Təhlükəsizdir — burax</button>'
        : (o.risk_score >= 30
          ? '<p style="margin:4px 0;color:#f59e0b;font-size:12px">Risk ' + esc(o.risk_score) + " · " + esc(o.risk_reasons || "") + "</p>" : "")) +
      '<p class="muted" style="font-size:13px;word-break:break-all">' + (o.name ? esc(o.name) + " · " : "") +
      esc(o.email || "—") + " · " + esc(new Date(o.created_at).toLocaleString("az-AZ")) + "</p>" +
      '<p style="margin:6px 0">' + (o.items || []).map(function (i) {
        return esc(i.name) + " · " + esc(i.months) + " ay × " + esc(i.qty);
      }).join("<br>") + "</p>" +
      flow +
      '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">' +
      '<select data-sel="' + esc(o.id) + '" style="' + INP + ';flex:1">' + opts + "</select>" +
      '<button type="button" class="btn gold" data-save="' + esc(o.id) + '">Saxla</button></div>' +
      '<div style="display:flex;gap:8px;margin-bottom:8px">' + next +
      '<button type="button" class="btn" data-copy="' + esc(o.id) + '" style="flex:1">📋 Kopyala</button></div>' +
      '<div style="margin-bottom:8px"><button type="button" class="btn" data-hist="' + esc(o.id) + '">📜 Tarixçə</button>' +
      '<div data-histbox="' + esc(o.id) + '" style="margin-top:8px"></div></div>' +
      '<textarea data-note="' + esc(o.id) + '" rows="2" placeholder="Daxili qeyd (yalnız sizə görünür)..." style="' + INP +
      ';resize:vertical">' + esc(o.admin_note || "") + "</textarea>" +
      '<button type="button" class="btn" data-savenote="' + esc(o.id) + '" style="margin-top:6px">💾 Qeydi saxla</button>' +
      '<textarea data-dlv="' + esc(o.id) + '" rows="3" placeholder="Müştəriyə görünəcək hesab məlumatı (login / parol). «Hazırdır» olanda orders səhifəsində çıxır..." style="' + INP + ';resize:vertical;margin-top:12px">' + esc(o.delivery_info || "") + "</textarea>" +
      '<button type="button" class="btn gold" data-savedlv="' + esc(o.id) + '" style="margin-top:6px">🔑 Hesab məlumatını saxla</button></div>';
  }

  // Ən son göndərilmiş ödəniş məlumatı (siyahı yeni-dən köhnəyə sıralanıb)
  function lastPayInfo() {
    for (var i = 0; i < ORDERS.length; i++) if (ORDERS[i].pay_info) return ORDERS[i].pay_info;
    return "";
  }

  function findOrder(id) {
    for (var i = 0; i < ORDERS.length; i++) if (String(ORDERS[i].id) === String(id)) return ORDERS[i];
    return null;
  }

  async function setStatus(id, status) {
    var r = await api("/api/admin?action=order_status", { method: "POST", body: { id: id, status: status } });
    if (r.status === 401) { expired(); return false; }
    if (!r.ok) { showMsg(fetchErr(r, "Xəta baş verdi.")); return false; }
    var o = findOrder(id);
    if (o) o.status = status;
    showMsg("Yadda saxlandı: #" + shortId(id) + " → " + LABELS[status]);
    return true;
  }

  function drawOrders() {
    var box = document.getElementById("opList");
    if (!box) return;
    var rows = ORDERS.filter(matches);
    var chips = document.getElementById("opChips");
    if (chips) chips.innerHTML = chipsHtml();
    var sum = document.getElementById("opSummary");
    if (sum) sum.innerHTML = summaryHtml();
    var cnt = document.getElementById("opCount");
    if (cnt) {
      var total = rows.filter(function (o) { return o.status === "confirmed" || o.status === "processing" || o.status === "completed"; })
        .reduce(function (s, o) { return s + Number(o.total); }, 0);
      cnt.textContent = "Tapıldı: " + rows.length + " sifariş · " + fmt(total) + " AZN (yalnız ödənilmişlər)";
    }
    var pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (F.page > pages) F.page = pages;
    if (F.page < 1) F.page = 1;
    var slice = rows.slice((F.page - 1) * PAGE_SIZE, F.page * PAGE_SIZE);
    box.innerHTML = rows.length ? slice.map(cardHtml).join("") : '<div class="empty">Sifariş tapılmadı.</div>';
    var pg = pagerHtml(F.page, pages);
    ["opPagerTop", "opPager"].forEach(function (pid) {
      var pe = document.getElementById(pid);
      if (pe) pe.innerHTML = pg;
    });
  }

  function pagerHtml(cur, pages) {
    if (pages <= 1) return "";
    var nums = [], last = 0;
    for (var i = 1; i <= pages; i++) {
      if (i === 1 || i === pages || Math.abs(i - cur) <= 1) nums.push(i);
    }
    var btn = function (n, label, on, dis) {
      return '<button type="button" data-pg="' + n + '"' + (dis ? " disabled" : "") + ' style="min-width:38px;border:1px solid ' + (on ? "#d4af37" : "#262626") +
        ';background:' + (on ? "#d4af37" : "#111") + ';color:' + (on ? "#000" : "#f5f5f5") +
        ';border-radius:10px;padding:8px 10px;font-size:14px;cursor:pointer;font-weight:' + (on ? "700" : "400") + (dis ? ";opacity:.4" : "") + '">' + label + "</button>";
    };
    var out = btn(cur - 1, "‹", false, cur <= 1);
    nums.forEach(function (n) {
      if (last && n - last > 1) out += '<span class="muted" style="align-self:center">…</span>';
      out += btn(n, n, n === cur, false);
      last = n;
    });
    out += btn(cur + 1, "›", false, cur >= pages);
    return '<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:10px 0">' + out + "</div>";
  }

  function bindOrders() {
    var box = document.getElementById("opList");
    box.onclick = async function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var id;
      if ((id = b.getAttribute("data-save"))) {
        var sel = box.querySelector('select[data-sel="' + id + '"]');
        b.disabled = true;
        if (await setStatus(id, sel.value)) drawOrders();
        b.disabled = false;
      } else if ((id = b.getAttribute("data-next"))) {
        var o = findOrder(id);
        if (!o || !NEXT[o.status]) return;
        b.disabled = true;
        if (await setStatus(id, NEXT[o.status])) drawOrders();
        else b.disabled = false;
      } else if ((id = b.getAttribute("data-hist"))) {
        var hb = box.querySelector('[data-histbox="' + id + '"]');
        if (hb.getAttribute("data-open") === "1") { hb.innerHTML = ""; hb.setAttribute("data-open", "0"); return; }
        hb.textContent = "Yüklənir...";
        var rh = await api("/api/admin?action=order_events&id=" + encodeURIComponent(id));
        if (rh.status === 401) { expired(); return; }
        if (!rh.ok) { hb.textContent = ""; showMsg(fetchErr(rh, "Tarixçə yüklənmədi.")); return; }
        var evs = rh.data.events || [];
        hb.setAttribute("data-open", "1");
        hb.innerHTML = evs.length ? '<div style="border:1px solid #262626;border-radius:10px;padding:8px 10px;font-size:13px">' +
          evs.map(function (ev) {
            return '<div style="padding:4px 0;border-bottom:1px solid #1a1a1a"><span class="muted">' + esc(new Date(ev.created_at).toLocaleString("az-AZ")) +
              "</span> · <b>" + esc(ev.actor) + "</b>: " + esc(ev.action) + (ev.detail ? ' <span class="muted">(' + esc(ev.detail) + ")</span>" : "") + "</div>";
          }).join("") + "</div>" : '<span class="muted" style="font-size:13px">Tarixçə yoxdur (bu sifariş yeni sistemdən əvvəl yaranıb).</span>';
      } else if ((id = b.getAttribute("data-lastcard"))) {
        var lt = box.querySelector('textarea[data-pay="' + id + '"]');
        if (lt) { lt.value = lastPayInfo(); lt.focus(); }
      } else if ((id = b.getAttribute("data-approve"))) {
        var ot = findOrder(id);
        var pt = box.querySelector('textarea[data-pay="' + id + '"]');
        var info = pt ? pt.value.trim() : "";
        if (ot && Number(ot.total) > 0 && !info) { showMsg("Ödəniş məlumatını (kart nömrəsi, ad) yazın."); return; }
        b.disabled = true;
        var ra = await api("/api/admin?action=order_approve", { method: "POST", body: { id: id, pay_info: info } });
        if (ra.status === 401) { expired(); return; }
        if (!ra.ok) { b.disabled = false; showMsg(fetchErr(ra, "Təsdiq alınmadı.")); return; }
        if (ot) { ot.status = ra.data.status; ot.pay_info = info || null; }
        showMsg("✔ Təsdiqləndi: #" + shortId(id) + " → " + LABELS[ra.data.status]);
        drawOrders();
      } else if ((id = b.getAttribute("data-receipt"))) {
        var rb = box.querySelector('[data-rcbox="' + id + '"]');
        b.disabled = true; rb.textContent = "Yüklənir...";
        var rr2 = await api("/api/admin?action=receipt&id=" + encodeURIComponent(id));
        b.disabled = false;
        if (rr2.status === 401) { expired(); return; }
        if (!rr2.ok) { rb.textContent = ""; showMsg(fetchErr(rr2, "Çek yüklənmədi.")); return; }
        rb.innerHTML = '<a href="' + rr2.data.image + '" target="_blank" rel="noopener"><img src="' + rr2.data.image +
          '" alt="Çek" style="max-width:100%;max-height:420px;border-radius:10px;border:1px solid #262626"></a>';
      } else if ((id = b.getAttribute("data-payok"))) {
        if (!confirm("Ödəniş alındığını təsdiqləyirsiniz? Keşbek sifariş «Hazırdır» olanda hesablanacaq.")) return;
        b.disabled = true;
        var rp = await api("/api/admin?action=payment_confirm", { method: "POST", body: { id: id } });
        if (rp.status === 401) { expired(); return; }
        if (!rp.ok) { b.disabled = false; showMsg(fetchErr(rp, "Təsdiq alınmadı.")); return; }
        var op = findOrder(id); if (op) op.status = "confirmed";
        showMsg("✅ Ödəniş təsdiqləndi: #" + shortId(id));
        drawOrders();
      } else if ((id = b.getAttribute("data-payno"))) {
        var why = prompt("Rədd səbəbi (müştəri görəcək):", "Çek oxunmur / məbləğ uyğun deyil");
        if (why === null) return;
        why = why.trim();
        if (!why) { showMsg("Rədd səbəbini yazın."); return; }
        b.disabled = true;
        var rn = await api("/api/admin?action=payment_reject", { method: "POST", body: { id: id, reason: why } });
        if (rn.status === 401) { expired(); return; }
        if (!rn.ok) { b.disabled = false; showMsg(fetchErr(rn, "Rədd edilmədi.")); return; }
        var on2 = findOrder(id);
        if (on2) { on2.status = "awaiting_payment"; on2.pay_reject_reason = why; on2.has_receipt = false; }
        showMsg("❌ Çek rədd edildi: #" + shortId(id));
        drawOrders();
      } else if ((id = b.getAttribute("data-release"))) {
        var rr = await api("/api/admin?action=sec_release", { method: "POST", body: { id: id } });
        if (rr.status === 401) { expired(); return; }
        if (!rr.ok) { showMsg(fetchErr(rr, "Buraxılmadı.")); return; }
        var orl = findOrder(id);
        if (orl) orl.risk_hold = false;
        showMsg("✅ Sifariş buraxıldı: #" + shortId(id));
        drawOrders();
      } else if ((id = b.getAttribute("data-copy"))) {
        var oc = findOrder(id);
        if (oc) { await copyText(orderSummary(oc)); showMsg("📋 Sifariş məlumatı kopyalandı: #" + shortId(id)); }
      } else if ((id = b.getAttribute("data-savenote"))) {
        var ta = box.querySelector('textarea[data-note="' + id + '"]');
        var r = await api("/api/admin?action=order_note", { method: "POST", body: { id: id, note: ta.value } });
        if (r.status === 401) { expired(); return; }
        if (!r.ok) { showMsg(fetchErr(r, "Qeyd saxlanmadı.")); return; }
        var on = findOrder(id);
        if (on) on.admin_note = ta.value.trim() || null;
        showMsg("💾 Qeyd saxlandı: #" + shortId(id));
      } else if ((id = b.getAttribute("data-savedlv"))) {
        var tdl = box.querySelector('textarea[data-dlv="' + id + '"]');
        var rd = await api("/api/admin?action=order_delivery", { method: "POST", body: { id: id, info: tdl.value } });
        if (rd.status === 401) { expired(); return; }
        if (!rd.ok) { showMsg(fetchErr(rd, "Saxlanmadı.")); return; }
        var od = findOrder(id);
        if (od) od.delivery_info = tdl.value.trim() || null;
        showMsg("🔑 Hesab məlumatı saxlandı: #" + shortId(id));
      }
    };
    document.getElementById("opChips").onclick = function (e) {
      var b = e.target.closest("[data-chip]");
      if (!b) return;
      F.status = b.getAttribute("data-chip");
      F.page = 1;
      drawOrders();
    };
    document.getElementById("opSearch").oninput = function () { F.q = this.value; F.page = 1; drawOrders(); };
    document.getElementById("opPeriod").onchange = function () { F.period = this.value; F.page = 1; drawOrders(); };
    var goPage = function (e) {
      var pb = e.target.closest("[data-pg]");
      if (!pb || pb.disabled) return;
      F.page = parseInt(pb.getAttribute("data-pg"), 10) || 1;
      drawOrders();
      var top = document.getElementById("opSearch");
      if (top && top.scrollIntoView) top.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    document.getElementById("opPagerTop").onclick = goPage;
    document.getElementById("opPager").onclick = goPage;
    document.getElementById("opRefresh").onclick = loadOrdersPro;
    document.getElementById("opCsv").onclick = function () {
      var rows = ORDERS.filter(matches);
      if (!rows.length) { showMsg("Export üçün sifariş yoxdur."); return; }
      var out = [["ID", "Tarix", "E-poçt", "Ad", "Status", "Cəmi (AZN)", "Məhsullar", "Qeyd"]];
      rows.forEach(function (o) {
        out.push([o.id, new Date(o.created_at).toLocaleString("az-AZ"), o.email || "", o.name || "",
          LABELS[o.status] || o.status, fmt(o.total), itemsText(o), o.admin_note || ""]);
      });
      downloadCsv("sifarisler-" + new Date().toISOString().slice(0, 10) + ".csv", out);
    };
  }

  async function loadOrdersPro() {
    list.innerHTML = '<div class="empty">Yüklənir...</div>';
    var r = await api("/api/admin?action=orders2");
    if (r.status === 401) { expired(); return; }
    if (!r.ok) { showMsg(fetchErr(r, "Sifarişlər yüklənmədi.")); list.innerHTML = ""; return; }
    ORDERS = r.data.orders || [];
    var sel = function (v, t) { return '<option value="' + v + '"' + (F.period === v ? " selected" : "") + ">" + t + "</option>"; };
    list.innerHTML =
      '<div id="opSummary"></div>' +
      '<input id="opSearch" placeholder="Axtar: e-poçt, ad, məhsul, sifariş nömrəsi, qeyd..." value="' + esc(F.q) + '" style="' + INP + ';margin-bottom:8px">' +
      '<div style="display:flex;gap:8px;margin-bottom:8px">' +
      '<select id="opPeriod" style="' + INP + ';flex:1">' + sel("all", "Bütün tarixlər") + sel("today", "Bu gün") +
      sel("7", "Son 7 gün") + sel("30", "Son 30 gün") + "</select>" +
      '<button type="button" class="btn" id="opRefresh">🔄 Yenilə</button>' +
      '<button type="button" class="btn" id="opCsv">⬇ CSV</button></div>' +
      '<div id="opChips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px"></div>' +
      '<p class="muted" id="opCount" style="font-size:13px;margin-bottom:10px"></p>' +
      '<div id="opPagerTop"></div><div id="opList"></div><div id="opPager"></div>';
    bindOrders();
    drawOrders();
    pollNow(true);
  }
  AD.loadOrdersPro = loadOrdersPro;

  // ---------- BİLDİRİŞ SƏSİ + QIRMIZI XƏBƏRDARLIQ (sifariş və çat üçün ortaq) ----------
  // Brauzerlər (xüsusən telefon/Safari) səsi yalnız istifadəçi toxunandan sonra buraxır və fonda söndürə bilir.
  // Ona görə bir ortaq səs konteksti saxlanır, hər toxunuşda "oyadılır"; səs bağlıdırsa qırmızı «Səsi aktiv et» düyməsi çıxır.
  window.ADSound = (function () {
    var ctx = null, pill = null, toastEl = null;
    function Ctor() { return window.AudioContext || window.webkitAudioContext; }
    function ensure() {
      try {
        var K = Ctor();
        if (!K) return null;
        if (!ctx) ctx = new K();
        if (ctx.state === "suspended" || ctx.state === "interrupted") { var pr = ctx.resume(); if (pr && pr.catch) pr.catch(function () {}); }
      } catch (e) {}
      return ctx;
    }
    function running() { return !!ctx && ctx.state === "running"; }
    function loggedIn() { try { return !!localStorage.getItem(TOKEN_KEY); } catch (e) { return false; } }
    function tones(list) {
      var c = ensure();
      if (!c || c.state !== "running") { refreshPill(); return false; }
      var now = c.currentTime;
      list.forEach(function (n) {
        var o = c.createOscillator(), g = c.createGain();
        o.type = "sine"; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, now + n[1]);
        g.gain.exponentialRampToValueAtTime(0.25, now + n[1] + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + n[1] + 0.3);
        o.connect(g); g.connect(c.destination);
        o.start(now + n[1]); o.stop(now + n[1] + 0.35);
      });
      return true;
    }
    function chime() { return tones([[880, 0], [1175, 0.14], [880, 0.5], [1175, 0.64]]); }
    function order() { return tones([[988, 0], [1319, 0.15], [988, 0.5], [1319, 0.65], [1568, 1.0]]); }

    function refreshPill() {
      if (!document.body) return;
      var need = loggedIn() && !running();
      if (need && !pill) {
        pill = document.createElement("button");
        pill.type = "button";
        pill.textContent = "🔔 Səs bağlıdır, aktiv etmək üçün toxun";
        pill.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:99999;background:#ef4444;color:#fff;border:0;border-radius:999px;padding:9px 14px;font-size:13px;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,.4);cursor:pointer";
        pill.onclick = function () { ensure(); setTimeout(function () { if (running()) chime(); refreshPill(); }, 150); };
        document.body.appendChild(pill);
      } else if (!need && pill) {
        pill.remove(); pill = null;
      }
    }
    function toast(text, onClick) {
      if (!document.body) return;
      if (toastEl) toastEl.remove();
      toastEl = document.createElement("div");
      toastEl.textContent = text + "  ✕";
      toastEl.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;background:#ef4444;color:#fff;border-radius:12px;padding:12px 18px;font-size:15px;font-weight:700;box-shadow:0 6px 22px rgba(0,0,0,.5);cursor:pointer;max-width:92vw;text-align:center";
      toastEl.onclick = function () { toastEl.remove(); toastEl = null; if (onClick) onClick(); };
      document.body.appendChild(toastEl);
    }
    function clearToast() { if (toastEl) { toastEl.remove(); toastEl = null; } }
    function desktopNotify(title, body) {
      try { if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body: body }); } catch (e) {}
    }
    ["click", "touchstart", "keydown"].forEach(function (ev) {
      document.addEventListener(ev, function () { ensure(); setTimeout(refreshPill, 200); }, true);
    });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { ensure(); refreshPill(); } });
    setInterval(refreshPill, 4000);
    // Bölməyə keçəndə qırmızı xəbərdarlıq bağlanır
    document.addEventListener("click", function (e) {
      if (e.target && e.target.closest && e.target.closest("#nav [data-sec]")) clearToast();
    }, true);
    return { ensure: ensure, chime: chime, order: order, toast: toast, clearToast: clearToast, desktopNotify: desktopNotify };
  })();

  // ---------- YENİ SİFARİŞ BİLDİRİŞİ ----------
  var baseTitle = "Admin";
  var lastTotal = null, lastSeen = null;
  var badge = null;
  var titleT = null, titleOn = false;

  function ensureBadge() {
    if (badge && document.body.contains(badge)) return badge;
    var btn = document.querySelector('#nav [data-sec="orders"]');
    if (!btn) return null;
    badge = document.createElement("span");
    badge.style.cssText = "float:right;background:#ef4444;color:#fff;border-radius:999px;font-size:12px;font-weight:700;padding:1px 8px;display:none";
    btn.appendChild(badge);
    return badge;
  }
  // Gözləyən sifariş varkən başlıq yanıb-sönür
  function orderTitle(n) {
    if (n > 0) {
      if (titleT) return;
      titleT = setInterval(function () {
        titleOn = !titleOn;
        document.title = titleOn ? "🔔 (" + n + ") Yeni sifariş" : "(" + n + ") " + baseTitle;
      }, 1500);
    } else if (titleT) {
      clearInterval(titleT); titleT = null; titleOn = false;
      document.title = baseTitle;
    }
  }

  async function pollNow(silent) {
    var tk = "";
    try { tk = localStorage.getItem(TOKEN_KEY) || ""; } catch (e) {}
    if (!tk) return;
    var r;
    try { r = await api("/api/admin?action=new_count"); } catch (e) { return; }
    if (!r || !r.ok) return;
    var d = r.data;
    var pend = Number(d.pending) || 0;
    var b = ensureBadge();
    if (b) { b.textContent = pend; b.style.display = pend ? "" : "none"; }
    if (!pend) document.title = baseTitle;
    orderTitle(pend);
    // Yeni sifariş: ümumi say artıb VƏ YA ən son sifarişin tarixi yeniləşib (silinmə/ləğv sayı azaltsa belə qaçmasın)
    var newest = d.last ? new Date(d.last).getTime() : 0;
    var isNew = lastTotal !== null && !silent &&
      (Number(d.total) > lastTotal || (newest && lastSeen !== null && newest > lastSeen));
    if (isNew) {
      window.ADSound.order();
      window.ADSound.toast("🔔 Yeni sifariş gəldi! (" + pend + " gözləyir) – baxmaq üçün toxun", function () {
        var nb = document.querySelector('#nav [data-sec="orders"]');
        if (nb) nb.click();
      });
      window.ADSound.desktopNotify("DigiBaku sifariş", "Yeni sifariş gəldi (" + pend + " gözləyir)");
      showMsg("🔔 Yeni sifariş gəldi! Siyahını yeniləmək üçün «Sifarişlər» düyməsinə basın.");
    }
    lastTotal = Number(d.total);
    if (newest) lastSeen = newest;
  }
  setInterval(pollNow, 20000);
  setTimeout(pollNow, 2500);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) pollNow(); });
  window.addEventListener("focus", function () { pollNow(); });

  // ---------- ALƏTLƏR: toplu qiymət + məhsul idarəsi ----------
  var PRODS = [];
  var CATS = [];
  var pq = "";

  function prodRowsHtml() {
    var q = pq.trim().toLowerCase();
    var rows = PRODS.filter(function (p) {
      return !q || (String(p.name_az || "") + " " + p.product_key).toLowerCase().indexOf(q) !== -1;
    });
    if (!rows.length) return '<div class="empty">Məhsul tapılmadı.</div>';
    return rows.map(function (p) {
      return '<div class="card-box" style="margin-bottom:8px;padding:10px 12px">' +
        '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center">' +
        '<div style="min-width:0"><b style="word-break:break-word">' + esc(p.name_az || p.product_key) + "</b>" +
        '<div class="muted" style="font-size:12px">' + esc(p.product_key) + " · " +
        (p.active ? '<span style="color:#4ade80">görünür</span>' : '<span style="color:#f87171">gizli</span>') + "</div></div></div>" +
        '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">' +
        '<button type="button" class="btn" data-tg="' + esc(p.product_key) + '" data-to="' + (p.active ? "0" : "1") + '">' +
        (p.active ? "👁 Gizlət" : "👁 Göstər") + "</button>" +
        '<button type="button" class="btn" data-dup="' + esc(p.product_key) + '">📄 Kopyala</button>' +
        '<button type="button" class="btn" data-del="' + esc(p.product_key) + '" style="color:#f87171">🗑 Sil</button></div></div>';
    }).join("");
  }

  async function loadTools() {
    list.innerHTML = '<div class="empty">Yüklənir...</div>';
    var r = await api("/api/admin?action=products");
    if (r.status === 401) { expired(); return; }
    if (!r.ok) { showMsg(fetchErr(r, "Yüklənmədi.")); list.innerHTML = ""; return; }
    PRODS = r.data.products || [];
    CATS = r.data.categories || [];
    var catOpts = '<option value="">Bütün məhsullar</option>' + CATS.map(function (c) {
      return '<option value="' + esc(c.key) + '">' + esc(c.name_az) + "</option>";
    }).join("");
    list.innerHTML =
      '<div class="card-box" style="margin-bottom:14px"><b>💰 Toplu qiymət dəyişmə</b>' +
      '<p class="muted" style="font-size:13px;margin:6px 0 10px">Bütün müddətlərin qiymətini və endirim qiymətlərini faizlə dəyişir. ' +
      'Bahalaşma üçün <b>10</b>, ucuzlaşma üçün <b>-10</b> yazın.</p>' +
      '<select id="bkCat" style="' + INP + ';margin-bottom:8px">' + catOpts + "</select>" +
      '<input id="bkPct" type="number" step="0.1" placeholder="Faiz (məs: 10 və ya -10)" style="' + INP + ';margin-bottom:8px">' +
      '<button type="button" class="btn gold" id="bkGo" style="width:100%">Tətbiq et</button></div>' +
      '<div class="card-box" style="margin-bottom:10px"><b>📦 Məhsul idarəsi</b>' +
      '<input id="pqIn" placeholder="Məhsul axtar..." value="' + esc(pq) + '" style="' + INP + ';margin-top:8px"></div>' +
      '<div id="pqList">' + prodRowsHtml() + "</div>" +
      '<button type="button" class="btn" id="trashBtn" style="width:100%;margin-top:12px">♻️ Silinənlər</button><div id="trashBox" style="margin-top:8px"></div>';

    document.getElementById("pqIn").oninput = function () {
      pq = this.value;
      document.getElementById("pqList").innerHTML = prodRowsHtml();
    };

    document.getElementById("bkGo").onclick = async function () {
      var pct = Number(document.getElementById("bkPct").value);
      var cat = document.getElementById("bkCat").value;
      if (!pct) { showMsg("Faiz daxil edin (0 olmaz)."); return; }
      var btn = this;
      btn.disabled = true;
      var d = await api("/api/admin?action=price_bulk", { method: "POST", body: { percent: pct, category_key: cat || null, dry: true } });
      if (d.status === 401) { expired(); return; }
      if (!d.ok) { showMsg(fetchErr(d, "Xəta.")); btn.disabled = false; return; }
      var catName = cat ? (CATS.filter(function (c) { return c.key === cat; })[0] || {}).name_az : "bütün məhsullar";
      if (!d.data.count) { showMsg("Bu seçim üçün qiyməti olan məhsul yoxdur."); btn.disabled = false; return; }
      if (!confirm(d.data.count + " məhsulun (" + catName + ") bütün qiymətləri " + (pct > 0 ? "+" : "") + pct +
        "% dəyişəcək. Geri qaytarmaq üçün əks faiz lazımdır və yuvarlaqlaşdırma səbəbindən dəqiq geri dönməyə bilər. Davam edək?")) {
        btn.disabled = false; return;
      }
      var r = await api("/api/admin?action=price_bulk", { method: "POST", body: { percent: pct, category_key: cat || null } });
      btn.disabled = false;
      if (!r.ok) { showMsg(fetchErr(r, "Qiymətlər dəyişmədi.")); return; }
      showMsg("✅ " + r.data.count + " məhsulun qiyməti dəyişdi (" + (pct > 0 ? "+" : "") + pct + "%).");
      document.getElementById("bkPct").value = "";
    };

    async function loadTrash() {
      var box = document.getElementById("trashBox");
      var rt = await api("/api/admin?action=products_trash");
      if (rt.status === 401) { expired(); return; }
      if (!rt.ok) { showMsg(fetchErr(rt, "Yüklənmədi.")); return; }
      var rows = rt.data.products || [];
      box.innerHTML = rows.length ? rows.map(function (p) {
        return '<div class="card-box" style="margin-bottom:8px;padding:10px 12px"><b>' + esc(p.name_az || p.product_key) + "</b>" +
          '<div class="muted" style="font-size:12px">' + esc(p.product_key) + " · " + esc(new Date(p.deleted_at).toLocaleString("az-AZ")) + "</div>" +
          '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">' +
          '<button type="button" class="btn gold" data-rs="' + esc(p.product_key) + '">♻️ Bərpa et</button>' +
          '<button type="button" class="btn" data-pg="' + esc(p.product_key) + '" style="color:#f87171">❌ Həmişəlik sil</button></div></div>';
      }).join("") : '<div class="empty">Silinmiş məhsul yoxdur.</div>';
    }
    document.getElementById("trashBtn").onclick = loadTrash;
    document.getElementById("trashBox").onclick = async function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var k;
      if ((k = b.getAttribute("data-rs"))) {
        var ra = await api("/api/admin?action=product_restore", { method: "POST", body: { product_key: k } });
        if (ra.status === 401) { expired(); return; }
        if (!ra.ok) { showMsg(fetchErr(ra, "Bərpa olunmadı.")); return; }
        showMsg("♻️ Bərpa olundu (gizli rejimdə): " + k + ". «Göstər» ilə aktiv edin.");
        loadTools();
      } else if ((k = b.getAttribute("data-pg"))) {
        if (!confirm("Həmişəlik silinsin? Bunu geri qaytarmaq olmaz.")) return;
        var rb = await api("/api/admin?action=product_purge", { method: "POST", body: { product_key: k } });
        if (rb.status === 401) { expired(); return; }
        if (!rb.ok) { showMsg(fetchErr(rb, "Silinmədi.")); return; }
        showMsg("❌ Həmişəlik silindi: " + k);
        loadTrash();
      }
    };

    document.getElementById("pqList").onclick = async function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var key;
      if ((key = b.getAttribute("data-tg"))) {
        var on = b.getAttribute("data-to") === "1";
        var r1 = await api("/api/admin?action=product_toggle", { method: "POST", body: { product_key: key, active: on } });
        if (r1.status === 401) { expired(); return; }
        if (!r1.ok) { showMsg(fetchErr(r1, "Xəta.")); return; }
        PRODS.forEach(function (p) { if (p.product_key === key) p.active = on; });
        document.getElementById("pqList").innerHTML = prodRowsHtml();
        showMsg(on ? "Məhsul göstərilir: " + key : "Məhsul gizlədildi: " + key);
      } else if ((key = b.getAttribute("data-dup"))) {
        var slug = prompt("Yeni məhsulun link adı (kiçik latın hərfi, rəqəm, tire):", key + "-2");
        if (!slug) return;
        var r2 = await api("/api/admin?action=product_duplicate", { method: "POST", body: { product_key: key, slug: slug } });
        if (r2.status === 401) { expired(); return; }
        if (!r2.ok) { showMsg(fetchErr(r2, "Kopyalanmadı.")); return; }
        showMsg("✅ Kopyalandı (gizli rejimdə): " + r2.data.product_key + ". «Məhsullar» bölməsində redaktə edib göstərin.");
        loadTools();
      } else if ((key = b.getAttribute("data-del"))) {
        var p = PRODS.filter(function (x) { return x.product_key === key; })[0] || {};
        if (!confirm("«" + (p.name_az || key) + "» silinsin? «Silinənlər» bölməsindən geri qaytara bilərsiniz.")) return;
        var r3 = await api("/api/admin?action=product_delete", { method: "POST", body: { product_key: key } });
        if (r3.status === 401) { expired(); return; }
        if (!r3.ok) { showMsg(fetchErr(r3, "Silinmədi.")); return; }
        showMsg("🗑 Silindi: " + key);
        loadTools();
      }
    };
  }

  document.getElementById("nav").addEventListener("click", function (e) {
    var b = e.target.closest('[data-sec="tools"]');
    if (!b) return;
    document.getElementById("secTitle").textContent = "Alətlər";
    showMsg("");
    loadTools();
  });
})();
