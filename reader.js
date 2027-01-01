// JPM8a
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const home=$('local-home'),filter=$('filter'),dialog=$('local-view'),stage=$('local-stage');
  if(self!==top)return;
  if(new URLSearchParams(location.search).get('shared')==='1'){
    location.replace('./manage.html?shared=1');return;
  }
  let rows=[],visible=[],rev=null,epoch=0,pos=0,drag=null,checking=false;
  const urls=new Set();
  function clear(){
    epoch++;rev=null;drag=null;home.hidden=true;
    if(dialog.open)dialog.close();
    for(const key of ['local-gallery','local-stage','local-place','local-date','local-count','filter','local-map'])$(key).replaceChildren();
    for(const url of urls)URL.revokeObjectURL(url);
    urls.clear();rows=[];visible=[];
    $('status').hidden=false;
    $('controls').hidden=true;
    $('empty').hidden=true;
    $('local-play').disabled=true;
    $('local-play').textContent='写真を見る';
  }
  function drawable(p){
    return p && p.image instanceof Blob && p.image.type==='image/jpeg' && p.image.size>0 &&
      ['id','pref','city','date','timeStr'].every(k=>typeof p[k]==='string');
  }
  function drawMap(places){
    const geo=window.EMBEDDED_JAPAN_GEO;
    if(!geo?.features){$('local-map').hidden=true;return;}
    for(const {geometry:g,properties:props} of geo.features){
      const project=([x,y])=>props.nam_ja==='沖縄県'?[(x-122)*13+15,(28-y)*14+65]:
        y<30 && x>138?[(x-138)*8+255,(30-y)*10+305]:[(x-127)*15+10,(46-y)*18+12];
      const polys=g.type==='Polygon'?[g.coordinates]:g.coordinates;
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d',polys.flatMap(poly=>poly.map(ring=>'M'+ring.map(project).join('L')+'Z')).join(''));
      path.setAttribute('fill-rule','evenodd');
      const pref=props.nam_ja;
      if(places.has(pref)){
        path.dataset.place=pref;
        path.onclick=()=>{filter.value=pref;render()};
      }
      $('local-map').append(path);
    }
  }
  function render(){
    visible=rows.filter(p=>!filter.value||p.pref===filter.value);
    $('local-play').textContent='写真を見る（'+visible.length+'枚）';
    for(const el of $('local-map').querySelectorAll('[data-place]'))el.classList.toggle('selected',el.dataset.place===filter.value);
    const grid=$('local-gallery');grid.replaceChildren();
    visible.forEach((p,i)=>{
      const b=document.createElement('button'),img=new Image(),title=document.createElement('span'),date=document.createElement('small');
      img.alt='';img.src=p.url;img.loading='lazy';
      title.textContent=p.city||p.pref;date.textContent=p.date||'日付不明';
      b.append(img,title,date);b.onclick=()=>open(i);grid.append(b);
    });
  }
  function show(i){
    const p=visible[i];
    if(!p || home.hidden)return;
    pos=i;drag=null;
    $('local-place').textContent=[...new Set([p.pref,p.city].filter(Boolean))].join(' ・ ');
    $('local-place').scrollLeft=0;
    $('local-date').textContent=[p.date||'日付不明',p.timeStr].join(' ');
    $('local-count').textContent=(i+1)+' / '+visible.length;
    $('local-prev').disabled=!i;$('local-next').disabled=i===visible.length-1;
    const img=new Image();img.alt='写真';img.draggable=false;
    img.onerror=()=>{if(img.isConnected)stage.textContent='画像を表示できません。'};
    stage.replaceChildren(img);img.src=p.url;
    if(!dialog.open)dialog.showModal();
  }
  async function open(i){
    const ticket=epoch;
    if(await check() && ticket===epoch)show(i);
  }
  $('local-play').onclick=()=>open(0);
  $('local-close').onclick=()=>dialog.close();
  dialog.onclose=()=>{if(!dialog.open){drag=null;stage.replaceChildren()}};
  $('local-prev').onclick=()=>show(pos-1);$('local-next').onclick=()=>show(pos+1);
  filter.onchange=render;
  dialog.onkeydown=e=>{if(e.key==='ArrowLeft')show(pos-1);if(e.key==='ArrowRight')show(pos+1)};
  dialog.addEventListener('pointerdown',e=>{if(!e.isPrimary)drag=null},true);
  stage.onpointerdown=e=>{
    if(e.isPrimary && !e.button){drag=[e.pointerId,e.clientX,e.clientY];stage.setPointerCapture(e.pointerId)}
  };
  stage.onpointerup=e=>{
    if(!drag||drag[0]!==e.pointerId)return;
    const dx=e.clientX-drag[1],dy=e.clientY-drag[2];drag=null;
    if(Math.abs(dx)>38 && Math.abs(dx)>Math.abs(dy)*1.4)show(pos+(dx<0?1:-1));
  };
  stage.onlostpointercapture=stage.onpointercancel=()=>{drag=null};
  async function timed(read){
    let timer;
    try{
      return await Promise.race([read(),new Promise((_,fail)=>{timer=setTimeout(()=>fail(Error()),7000)})]);
    }finally{clearTimeout(timer)}
  }
  function blank(mode){
    clear();
    if(document.hidden)return;
    try{drawMap(new Map())}catch{$('local-map').hidden=true}
    const error=mode==='error',busy=mode==='loading';
    $('empty-title').textContent=busy?'写真を確認しています…':error?'閲覧用の写真を読み込めませんでした':'閲覧用コピーがありません';
    $('empty-detail').textContent=busy?'':error?'元の写真や記録は変更していません。サイトデータは消さずに、再度お試しください。':'元の写真や記録はそのままです。既存の写真を表示するには、右上の「管理」から一度認証して「この端末で見る」を選んでください。';
    $('retry').hidden=!error;
    $('empty').hidden=false;
    $('status').hidden=true;
    home.hidden=false;
  }
  async function load(){
    blank('loading');
    const ticket=epoch;
    if(document.hidden)return;
    try{
      const data=await timed(LocalAlbum.read);
      if(ticket!==epoch)return;
      if(!Array.isArray(data.items))throw Error();
      if(!data.items.length){blank('empty');return;}
      if(!data.rev||!data.items.every(drawable))throw Error();
      if(await timed(LocalAlbum.revision)!==data.rev)throw Error();
      if(ticket!==epoch || document.hidden)return;
      $('local-map').replaceChildren();
      $('empty').hidden=true;
      $('controls').hidden=false;
      $('local-play').disabled=false;
      rev=data.rev;
      const counts=new Map();
      rows=data.items.map(p=>{
        const pref=p.pref||'場所不明',url=URL.createObjectURL(p.image);
        urls.add(url);counts.set(pref,(counts.get(pref)||0)+1);
        return {...p,pref,url};
      });
      filter.add(new Option('すべて',''));
      for(const [place,n] of counts)filter.add(new Option(place+'（'+n+'）',place));
      drawMap(counts);render();$('status').hidden=true;home.hidden=false;
    }catch{if(ticket===epoch)blank('error')}
  }
  async function check(){
    if(home.hidden||rev===null)return false;
    const ticket=epoch;
    try{
      const current=await timed(LocalAlbum.revision);
      if(ticket!==epoch)return false;
      if(current===rev)return true;
      void load();
    }catch{if(ticket===epoch)blank('error')}
    return false;
  }
  addEventListener('pagehide',clear);
  addEventListener('pageshow',e=>{if(e.persisted)void load()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();else void load()});
  $('retry').onclick=()=>void load();
  const sw=navigator.serviceWorker;
  const ready=sw?.register('./sw.js',{updateViaCache:'none'}).then(()=>sw.ready).catch(()=>{});
  $('local-manage').onclick=async e=>{
    if(!ready || sw.controller || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)return;
    e.preventDefault();
    const href=e.currentTarget.href;
    await Promise.race([ready,new Promise(done=>setTimeout(done,1500))]);
    if(!document.hidden)location.assign(href);
  };
  if(window.LocalAlbum?.channel)LocalAlbum.channel.onmessage=()=>void load();
  setInterval(async()=>{if(checking||home.hidden)return;checking=true;try{await check()}finally{checking=false}},3000);
  void load();
})();
