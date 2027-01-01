// JPM13a
(() => {
  'use strict';
  const id=name=>document.getElementById(name);
  const bus=typeof BroadcastChannel==='function'?new BroadcastChannel('jpm-login-status'):null;
  let ending=false,away=false,owner=null,checking=false;
  const live=()=>!ending && !away;
  function closeScreen(){
    ending=true;
    document.documentElement.style.display='none';
    document.body.replaceChildren();
    owner?.close();
    owner=null;
  }
  function restart(){
    if(ending)return;
    closeScreen();
    location.replace('./');
  }
  async function logout(){
    if(ending)return;
    closeScreen();
    async function run(){
      document.documentElement.style.display='none';
      try{
        await PhotoVault.signOut();
        await window.SmartImport?.forget();
      }catch{
        const text=document.createElement('p'),button=document.createElement('button');
        text.textContent='ログアウトを完了できませんでした。次回も認証なしで開く可能性があります。サイトデータは消さずに再試行してください。';
        button.textContent='ログアウトを再試行';
        button.onclick=run;
        document.body.className='';
        document.body.replaceChildren(text,button);
        document.documentElement.style.display='';
        return;
      }
      try{bus?.postMessage('logout')}catch{}
      location.replace('./');
    }
    await run();
  }
  async function verify(mask){
    if(!owner || !live() || (!mask && checking))return;
    checking=true;
    if(mask)document.documentElement.style.visibility='hidden';
    let timer;
    try{
      await Promise.race([owner.verify(),new Promise((_,fail)=>{timer=setTimeout(()=>fail(Error()),6000)})]);
      if(mask && live() && !document.hidden)document.documentElement.style.visibility='';
    }catch{restart()}
    finally{checking=false;clearTimeout(timer)}
  }
  if(bus)bus.onmessage=e=>{if(e.data==='logout')restart()};
  addEventListener('pagehide',()=>{away=true;document.documentElement.style.display='none'});
  addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  document.addEventListener('visibilitychange',()=>{
    if(!owner)return;
    if(document.hidden)document.documentElement.style.visibility='hidden';
    else void verify(true);
  });
  setInterval(()=>{if(owner&&!document.hidden)void verify(false)},3000);
  function bind(vault){
    owner=vault;
    id('btn-lock-app').onclick=logout;
    if(document.hidden)document.documentElement.style.visibility='hidden';
  }
  function show(){
    id('lock-screen').hidden=false;
    id('opening')?.remove();
  }
  window.BrowserLogin=Object.freeze({bind,logout,live,show});
})();
