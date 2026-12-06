/* DigiBaku — cihaz izi (saxtakarlığa qarşı): brauzer xüsusiyyətlərindən birtərəfli hash.
   Şəxsi məlumat göndərilmir; yalnız hash serverə yazılır. Eyni cihazdan çoxlu hesab açılmasını tapmaq üçündür. */
(function () {
  try {
    if (window.__dbDevice) return;
    window.__dbDevice = 1;
    var KEY = "digibaku_fp";

    function fallbackHash(str) {
      var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
      for (var i = 0; i < str.length; i++) {
        var ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      var a = (h2 >>> 0).toString(16), b = (h1 >>> 0).toString(16);
      return ("00000000" + a).slice(-8) + ("00000000" + b).slice(-8);
    }

    function sha(str) {
      try {
        if (window.crypto && crypto.subtle && window.TextEncoder) {
          return crypto.subtle.digest("SHA-256", new TextEncoder().encode(str)).then(function (buf) {
            var hex = "", v = new Uint8Array(buf);
            for (var i = 0; i < v.length; i++) hex += ("0" + v[i].toString(16)).slice(-2);
            return hex.slice(0, 32);
          });
        }
      } catch (e) {}
      return Promise.resolve(fallbackHash(str) + fallbackHash(str.split("").reverse().join("")));
    }

    function canvasPart() {
      try {
        var c = document.createElement("canvas");
        c.width = 220; c.height = 40;
        var x = c.getContext("2d");
        x.textBaseline = "top";
        x.font = "14px Arial";
        x.fillStyle = "#f60"; x.fillRect(10, 5, 80, 22);
        x.fillStyle = "#069"; x.fillText("DigiBaku \u2603 fp 123", 4, 12);
        return c.toDataURL();
      } catch (e) { return ""; }
    }

    function glPart() {
      try {
        var c = document.createElement("canvas");
        var g = c.getContext("webgl") || c.getContext("experimental-webgl");
        if (!g) return "";
        var ext = g.getExtension("WEBGL_debug_renderer_info");
        return ext ? g.getParameter(ext.UNMASKED_VENDOR_WEBGL) + "~" + g.getParameter(ext.UNMASKED_RENDERER_WEBGL)
                   : String(g.getParameter(g.VERSION));
      } catch (e) { return ""; }
    }

    var tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    var sw = screen.width || 0, sh = screen.height || 0;
    var parts = [
      Math.max(sw, sh), Math.min(sw, sh), screen.colorDepth || 0, tz,
      navigator.language || "", (navigator.languages || []).join(","),
      navigator.hardwareConcurrency || 0, navigator.deviceMemory || 0,
      navigator.platform || "", navigator.maxTouchPoints || 0,
      canvasPart(), glPart()
    ];

    sha(parts.join("|")).then(function (fp) {
      if (!/^[a-f0-9]{16,64}$/.test(fp)) return;
      try { localStorage.setItem(KEY, fp); } catch (e) {}
      var getTok = (window.DigiAuth && DigiAuth.getToken) ? DigiAuth.getToken() : Promise.resolve(null);
      return Promise.resolve(getTok).then(function (tk) {
        if (!tk) return;                       // giriş yoxdursa göndərilmir
        var flag = "digibaku_fpsent";
        try { if (sessionStorage.getItem(flag) === fp) return; } catch (e) {}
        return fetch("/api/shop?action=device", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk },
          credentials: "include",
          body: JSON.stringify({ fp: fp }),
          keepalive: true
        }).then(function (r) {
          if (r.ok) { try { sessionStorage.setItem(flag, fp); } catch (e) {} }
        });
      });
    }).catch(function () {});
  } catch (e) {}
})();
