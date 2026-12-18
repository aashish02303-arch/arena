(() => {
  const host=document.querySelector('#alerts');
  if(!host)return;
  const shadow=host.attachShadow({mode:'open'});
  shadow.innerHTML=`<style>
  *{box-sizing:border-box;font:14px/1.4 system-ui;color:#f6f6f8}button{cursor:pointer;background:transparent;border:0}
  #bell{width:40px;height:40px;border:1px solid #484049;border-radius:50%;background:#211f26;display:grid;place-items:center;position:relative}
  #bell:hover{border-color:#ff894b}b{position:absolute;right:-6px;top:-6px;background:#ff713b;color:#160c09;min-width:19px;border-radius:12px;font:bold 11px/19px Arial}
  dialog{margin:0;position:fixed;inset:12px 12px auto auto;background:#191a22;border:1px solid #41414b;border-radius:18px;width:min(390px,94vw);padding:0;max-height:80dvh;box-shadow:0 20px 70px #0009}
  dialog::backdrop{background:#03050b88}header{display:flex;align-items:center;gap:8px;padding:15px;position:sticky;top:0;background:#191a22}
  strong{font-weight:700;font-size:17px;margin-right:auto}#all{color:#ff9864;font-size:12px}#close{font-size:24px}
  a,p{display:block;padding:16px 20px;border-top:1px solid #35353e;text-decoration:none;overflow-wrap:anywhere}
  a:hover{background:#292935}a.new{box-shadow:inset 3px 0 #ff753c;background:#322529}small{display:block;color:#b6b7c1;font-size:12px;margin-top:6px}
  </style><button id="bell" aria-label="Notifications" title="Notifications"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 10a7 7 0 0 1 14 0c0 4 2 5 2 7H3c0-2 2-3 2-7ZM10 20q2 3 4 0M12 2v1"/></svg><b hidden></b></button>
  <dialog aria-label="Notifications"><header><strong>Notifications</strong><button id="all">Mark all read</button><button id="close" aria-label="Close">×</button></header><div></div></dialog>`;
  const get=q=>shadow.querySelector(q),box=get('dialog'),list=get('div');
  let items=[],seq=0;
  async function refresh(){
    if(document.hidden||host.hidden)return;
    const ticket=++seq;
    try{
      const r=await fetch('/api/auth/inbox',{cache:'no-store'});
      if(!r.ok)throw Error();
      const rows=await r.json();
      if(ticket!==seq)return;
      items=rows;render();
    }catch{if(ticket===seq)list.textContent='Unable to load alerts. Reopen to retry.'}
  }
  function render(){
    const n=items.filter(a=>!a.read).length;
    get('b').hidden=!n;get('b').textContent=n;get('#all').hidden=!n;
    list.replaceChildren();
    if(!items.length)list.append(Object.assign(document.createElement('p'),{textContent:'No notifications yet.'}));
    for(const a of items){
      const link=document.createElement('a'),time=document.createElement('small');
      link.href=a.link;link.textContent=a.text;link.className=a.read?'':'new';
      time.textContent=new Date(a.at).toLocaleString('en-IN');link.append(time);
      link.onclick=async e=>{
        e.preventDefault();if(!a.read)await mark([a._id]);
        box.close();if(location.href===link.href)location.reload();else location.assign(link.href);
      };
      list.append(link);
    }
  }
  async function mark(ids){
    ++seq;
    try{
      const r=await fetch('/api/auth/inbox',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});
      if(!r.ok)throw Error();
      items.forEach(a=>{if(ids.includes(a._id))a.read=true});render();
    }catch{list.textContent='Unable to mark as read. Reopen to retry.'}
  }
  get('#bell').onclick=()=>{box.showModal();refresh()};
  get('#close').onclick=()=>box.close();
  get('#all').onclick=()=>mark(items.filter(a=>!a.read).map(a=>a._id));
  box.onclick=e=>{if(e.target===box)box.close()};
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('inbox-refresh',refresh);
  refresh();setInterval(refresh,30000);
})();