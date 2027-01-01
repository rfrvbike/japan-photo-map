// JPM13a
(()=>{
  'use strict';
  const target='JPM13a', sw=navigator.serviceWorker;
  const line=document.getElementById('progress'),retry=document.getElementById('retry');
  let finished=false, probe=0,registered=false;
  retry.onclick=()=>location.reload();
  const timeout=setTimeout(fail,35000);
  function fail(){
    if(finished)return;
    finished=true;clearTimeout(timeout);
    line.textContent='更新を確認できませんでした。通信が安定した場所でもう一度お試しください。';
    retry.hidden=false;
  }
  function inspect(){
    const worker=sw?.controller, seq=++probe;
    if(!worker || finished || !registered)return;
    const pipe=new MessageChannel();
    const timer=setTimeout(()=>{pipe.port1.close();if(!finished && seq===probe)inspect()},3000);
    pipe.port1.onmessage=e=>{
      clearTimeout(timer);pipe.port1.close();
      if(finished || worker!==sw.controller || seq!==probe)return;
      if(e.data!==target){
        line.textContent='新しい画面を準備しています…';
        return;
      }
      finished=true;clearTimeout(timeout);
      location.replace('./');
    };
    try{worker.postMessage({type:'JPM_VERSION'},[pipe.port2])}catch{fail()}
  }
  async function start(){
    if(!sw || !navigator.onLine)return fail();
    sw.addEventListener('controllerchange',inspect);
    const r=await sw.register('./sw.js',{scope:'./',updateViaCache:'none'});
    if(r.scope!==new URL('./',location.href).href)return fail();
    registered=true;inspect();
    if(!finished && !r.installing)await r.update();
    inspect();
  }
  start().catch(fail);
})();
