(async function(){
  var box=document.getElementById("ordersBox");
  if(new URLSearchParams(location.search).get("created")){
    box.insertAdjacentHTML("beforebegin",'<div class="ok">Sifarişiniz qəbul olundu. Admin təsdiqləyəndən sonra ödəniş məlumatı burada görünəcək.</div>');
  }
  var r=await DBApi.get("/api/orders");
  if(r.status===401){ box.innerHTML='<div class="empty">Sifarişləri görmək üçün <a href="login.html?next=orders.html">daxil olun</a>.</div>'; return; }
  if(!r.ok){ box.innerHTML='<div class="empty">Sifarişlər yüklənmədi.</div>'; return; }
  var orders=r.data.orders||[];
  if(!orders.length){ box.innerHTML='<div class="empty">Hələ sifarişiniz yoxdur.</div>'; return; }
  var label={pending:"Təsdiq gözləyir",awaiting_payment:"Ödəniş gözlənilir",payment_review:"Çek yoxlanılır",confirmed:"Ödənilib",processing:"Hazırlanır",completed:"Hazırdır",cancelled:"Ləğv edildi"};
  var STEP=5, shown=STEP;
  var stCol={pending:"#facc15",awaiting_payment:"#fb923c",payment_review:"#a78bfa",confirmed:"#60a5fa",processing:"#60a5fa",completed:"#4ade80",cancelled:"#f87171"};
  var st=document.createElement("style");
  st.textContent=".ord{background:var(--card);border:1px solid var(--line);border-radius:14px;margin-bottom:8px;overflow:hidden}"+
    ".ord-h{display:flex;align-items:center;gap:8px;padding:11px 14px;cursor:pointer;-webkit-tap-highlight-color:transparent}"+
    ".ord-m{flex:1;min-width:0}"+
    ".ord-t{display:flex;justify-content:space-between;gap:8px;font-size:14px}"+
    ".ord-s{font-size:13px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px}"+
    ".ord-st{font-size:12px;font-weight:700;margin-top:3px}"+
    ".ord-ar{color:var(--muted);font-size:12px;transition:transform .2s}"+
    ".ord.open .ord-ar{transform:rotate(180deg)}"+
    ".ord-d{display:none;padding:0 14px 12px;border-top:1px solid var(--line)}"+
    ".ord.open .ord-d{display:block}"+
    ".ord-more{display:flex;justify-content:center;gap:8px;margin:12px 0}"+
    ".stp{display:flex;align-items:flex-start;margin:10px 0 4px}"+
    ".stp-i{flex:1;text-align:center;position:relative;font-size:11px;color:var(--muted)}"+
    ".stp-i:not(:first-child):before{content:\"\";position:absolute;top:10px;right:50%;width:100%;height:2px;background:var(--line)}"+
    ".stp-i.done:not(:first-child):before,.stp-i.cur:not(:first-child):before{background:#d4af37}"+
    ".stp-d{position:relative;z-index:1;width:22px;height:22px;border-radius:50%;margin:0 auto 4px;display:flex;align-items:center;justify-content:center;font-size:12px;background:var(--card);border:2px solid var(--line)}"+
    ".stp-i.done .stp-d{background:#d4af37;border-color:#d4af37;color:#000;font-weight:700}"+
    ".stp-i.cur .stp-d{border-color:#d4af37;color:#d4af37}"+
    ".stp-i.cur,.stp-i.done{color:var(--text)}";
  document.head.appendChild(st);
  function card(o,idx){
    var its=o.items||[];
    var items=its.map(function(i){return esc(i.name)+" · "+i.months+" ay × "+i.qty;}).join("<br>");
    var sum=its.length?(esc(its[0].name)+(its.length>1?" +"+(its.length-1):"")):"";
    var dlv=o.delivery_info?'<div style="margin-top:10px;padding:10px 12px;border:1px solid #d4af37;border-radius:12px;background:#111"><b>🔑 Hesab məlumatı</b><pre style="white-space:pre-wrap;word-break:break-all;margin:8px 0;font:inherit">'+esc(o.delivery_info)+'</pre><button type="button" class="btn" data-cp="1">📋 Kopyala</button></div>':'';
    var STEPS=["Sifariş","Təsdiq","Ödəniş","Yoxlama","Hazırdır"];
    var curMap={pending:1,awaiting_payment:2,payment_review:3,confirmed:4,processing:4,completed:5};
    var steps='';
    if(curMap[o.status]!=null){
      var cur=curMap[o.status];
      steps='<div class="stp">'+STEPS.map(function(n,i){
        var cls=i<cur?"done":(i===cur?"cur":"");
        return '<div class="stp-i '+cls+'"><div class="stp-d">'+(i<cur?"✓":(i+1))+'</div>'+n+'</div>';
      }).join("")+'</div>';
    }
    var cancelBtn=(o.status==="pending"||o.status==="awaiting_payment")?
      '<button type="button" class="btn ghost" data-cancel="'+esc(o.id)+'" style="margin-top:10px;color:#f87171;border-color:#f87171">✖ Sifarişi ləğv et</button>':'';
    var cancelWhy=(o.status==="cancelled"&&o.pay_reject_reason)?'<p class="muted" style="font-size:13px;margin:8px 0">Ləğv səbəbi: '+esc(o.pay_reject_reason)+'</p>':'';
    var deadline=(o.status==="awaiting_payment"&&o.pay_deadline)?'<p style="color:#fb923c;font-size:13px;margin:6px 0">⏰ Ödəniş müddəti: '+esc(new Date(o.pay_deadline).toLocaleString("az-AZ"))+'-dək. Bu vaxta qədər ödəməsəniz sifariş avtomatik ləğv olunacaq.</p>':'';
    var pay='';
    if(o.status==="awaiting_payment"||o.status==="payment_review"){
      pay='<div style="margin-top:10px;padding:10px 12px;border:1px solid #fb923c;border-radius:12px;background:#111">';
      if(o.status==="awaiting_payment"){
        pay+='<b>💳 Ödəniş məlumatı</b><pre style="white-space:pre-wrap;word-break:break-all;margin:8px 0;font:inherit">'+esc(o.pay_info||"")+'</pre>'+
          '<button type="button" class="btn" data-cp="1">📋 Kopyala</button>'+
          deadline+'<p class="muted" style="font-size:13px;margin:10px 0 6px">Məbləği ('+Number(o.total).toFixed(2)+' AZN) yuxarıdakı karta köçürün, sonra çekin şəklini yükləyin.</p>';
        if(o.pay_reject_reason) pay+='<p style="color:#f87171;font-size:13px;margin:6px 0">❌ Çek qəbul edilmədi: '+esc(o.pay_reject_reason)+'</p>';
      } else {
        pay+='<b>🧾 Çekiniz göndərildi</b><p class="muted" style="font-size:13px;margin:6px 0">Admin yoxlayır, tezliklə təsdiq olunacaq. Səhv şəkil göndərmisinizsə, yenidən yükləyə bilərsiniz.</p>';
      }
      pay+='<label class="btn gold" style="margin-top:6px;cursor:pointer">📷 '+(o.status==="payment_review"?'Çeki dəyiş':'Çek yüklə')+
        '<input type="file" accept="image/*" data-up="'+esc(o.id)+'" style="display:none"></label>'+
        '<div class="muted" data-upmsg="1" style="font-size:13px;margin-top:6px"></div></div>';
    }
    var d=new Date(o.created_at).toLocaleString("az-AZ");
    return '<div class="ord'+((o.delivery_info||pay)?' open':'')+'" data-i="'+idx+'"><div class="ord-h" data-tg="1"><div class="ord-m">'+
      '<div class="ord-t"><b>#'+esc(String(o.id).slice(0,8))+'</b><span class="price">'+Number(o.total).toFixed(2)+' AZN</span></div>'+
      '<div class="ord-s">'+sum+'</div>'+
      '<div class="ord-st" style="color:'+(stCol[o.status]||"var(--muted)")+'">'+esc(label[o.status]||o.status)+(o.delivery_info?' · 🔑':'')+' <span class="muted" style="font-weight:400">· '+d+'</span></div>'+
      '</div><span class="ord-ar">▼</span></div>'+
      '<div class="ord-d"><p style="margin:8px 0">'+items+'</p>'+
      (Number(o.discount_amount)>0?'<p class="muted" style="font-size:13px">Kupon '+esc(o.coupon_code||'')+': −'+Number(o.discount_amount).toFixed(2)+' AZN</p>':'')+
      (Number(o.balance_used)>0?'<p class="muted" style="font-size:13px">Balansdan: −'+Number(o.balance_used).toFixed(2)+' AZN</p>':'')+steps+cancelWhy+pay+dlv+cancelBtn+'</div></div>';
  }
  function render(){
    var html=orders.slice(0,shown).map(card).join("");
    if(orders.length>STEP){
      html+='<div class="ord-more">'+
        (shown<orders.length?'<button type="button" class="btn" data-more="1">Daha çox göstər ('+(orders.length-shown)+')</button>':'')+
        (shown>STEP?'<button type="button" class="btn ghost" data-less="1">Daha az göstər</button>':'')+'</div>';
    }
    box.innerHTML=html;
  }
  render();
  try{
    var seenNow=orders.filter(function(o){return o.status==="completed";}).map(function(o){return String(o.id);});
    var oldSeen=JSON.parse(localStorage.getItem("digibaku_seen_ready")||"[]");
    localStorage.setItem("digibaku_seen_ready",JSON.stringify(oldSeen.concat(seenNow).slice(-100)));
    if(window.DigiRefreshOrderBadge) window.DigiRefreshOrderBadge();
  }catch(e){}
  function shrink(file){
    return new Promise(function(ok,bad){
      var fr=new FileReader();
      fr.onerror=function(){bad(new Error("read"));};
      fr.onload=function(){
        var im=new Image();
        im.onerror=function(){bad(new Error("img"));};
        im.onload=function(){
          var M=1600,w=im.width,h=im.height,k=Math.min(1,M/Math.max(w,h));
          var c=document.createElement("canvas");c.width=Math.round(w*k);c.height=Math.round(h*k);
          c.getContext("2d").drawImage(im,0,0,c.width,c.height);
          ok(c.toDataURL("image/jpeg",0.85));
        };
        im.src=fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  box.onchange=async function(e){
    var inp=e.target.closest("[data-up]"); if(!inp||!inp.files||!inp.files[0]) return;
    var msg=inp.closest("div").querySelector("[data-upmsg]");
    msg.textContent="Yüklənir...";
    try{
      var img=await shrink(inp.files[0]);
      var r=await DBApi.post("/api/orders",{receipt_for:inp.getAttribute("data-up"),image:img});
      if(!r.ok){ msg.textContent=(r.data&&r.data.error)||"Yüklənmədi. Yenidən cəhd edin."; inp.value=""; return; }
      msg.textContent="✅ Çek göndərildi";
      setTimeout(function(){location.reload();},700);
    }catch(x){ msg.textContent="Şəkil oxunmadı. Başqa şəkil seçin."; inp.value=""; }
  };
  box.onclick=async function(e){
    var cb=e.target.closest("[data-cancel]");
    if(cb){
      if(!confirm("Sifarişi ləğv etmək istədiyinizə əminsiniz? İstifadə etdiyiniz balans və kupon geri qaytarılacaq.")) return;
      cb.disabled=true;
      var rc=await DBApi.post("/api/orders",{cancel_for:cb.getAttribute("data-cancel")});
      if(!rc.ok){ cb.disabled=false; alert((rc.data&&rc.data.error)||"Ləğv alınmadı."); return; }
      location.reload(); return;
    }
    if(e.target.closest("[data-more]")){ shown=Math.min(orders.length,shown+STEP); render(); return; }
    if(e.target.closest("[data-less]")){ shown=STEP; render(); return; }
    var h=e.target.closest("[data-tg]");
    if(h && !e.target.closest("[data-cp]")){ h.parentNode.classList.toggle("open"); return; }
    var b=e.target.closest("[data-cp]"); if(!b) return;
    var t=b.parentNode.querySelector("pre").textContent;
    var p=navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject();
    p.then(function(){b.textContent="✅ Kopyalandı";},function(){b.textContent="Mətni seçib kopyalayın";});
  };
})();
