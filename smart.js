// JPM13a
(()=>{
  'use strict';
  const $=key=>document.getElementById('smart-'+key);
  const MiB=1048576, cap=20000;
  const dialog=$('dialog'), status=$('status'), save=$('save'), list=$('list');
  let ctx, running=false, generation=0, items=[], saved=null, link=null, areas;
  const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
  function fail(message){throw new Error(message)}
  async function borders(){
    if(areas)return areas;
    const parts=await Promise.all(["./areas13-0.json", "./areas13-1.json", "./areas13-2.json", "./areas13-3.json", "./areas13-4.json", "./areas13-5.json", "./areas13-6.json", "./areas13-7.json"].map(async path=>{
      const r=await fetch(path,{credentials:'omit'});
      if(!r.ok)fail('市区町村データを取得できません。');
      return r.json();
    }));
    const bytes=Uint8Array.from(atob(parts.join('')),c=>c.charCodeAt(0));
    if(await digest(bytes)!=='053219849a9d12c0858b9881a130a391f3675ca37e58861d35399a3daf4a8c3c')fail('市区町村データの版が一致しません。');
    const records=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
    const grid=new Map();
    for(const [pref,city,polygons] of records){
      for(const rings of polygons){
        let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
        const lines=rings.map(r=>{
          let x=0,y=0;
          const line=new Int32Array(r.length*2);
          for(let i=0;i<r.length;i++){
            x+=r[i][0];y+=r[i][1];line[i*2]=x;line[i*2+1]=y;
            left=Math.min(x,left);right=Math.max(x,right);bottom=Math.min(y,bottom);top=Math.max(y,top);
          }
          return line;
        });
        const area={pref,city,lines,left,right,bottom,top};
        for(let x=Math.floor(left/2500);x<=right/2500;x++)for(let y=Math.floor(bottom/2500);y<=top/2500;y++){
          const key=x*1000+y;
          if(!grid.has(key))grid.set(key,[]);
          grid.get(key).push(area);
        }
      }
    }
    return areas=grid;
  }
  function locate(grid,lat,lon){
    const x=lon*10000,y=lat*10000;
    function inside(r){
      let hit=false;
      for(let i=2;i<r.length;i+=2){
        const ax=r[i-2],ay=r[i-1],bx=r[i],by=r[i+1];
        if((ay>y)!==(by>y) && x<ax+(bx-ax)*(y-ay)/(by-ay))hit=!hit;
      }
      return hit;
    }
    let result=null;
    for(const a of grid.get(Math.floor(x/2500)*1000+Math.floor(y/2500))||[]){
      if(x<a.left||x>a.right||y<a.bottom||y>a.top||!inside(a.lines[0])||a.lines.slice(1).some(inside))continue;
      if(result&&(result.pref!==a.pref||result.city!==a.city))return null;
      result=a;
    }
    return result;
  }
  function sizeCheck(b){
    const v=new DataView(b.buffer,b.byteOffset,b.length);
    const ok=(w,h)=>w>0&&h>0&&w<=32000&&h<=32000&&w*h<=64000000;
    if(v.getUint32(0)===0x89504e47&&v.getUint32(12)===0x49484452)return ok(v.getUint32(16),v.getUint32(20));
    if(v.getUint32(0)===0x52494646&&v.getUint32(8)===0x57454250){
      const t=v.getUint32(12);
      if(t===0x56503858)return !(b[20]&2)&&ok(1+(v.getUint32(24,true)&0xffffff),1+(v.getUint32(26,true)>>>8));
      if(t===0x56503820)return ok(v.getUint16(26,true)&16383,v.getUint16(28,true)&16383);
      if(t===0x5650384c)return ok(1+(v.getUint16(21,true)&16383),1+((v.getUint32(21,true)>>>14)&16383));
    }
    if(v.getUint16(0)===65496){
      for(let i=2;i+9<b.length;){
        if(b[i++]!==255)return false;
        while(b[i]===255)i++;
        const tag=b[i++],n=v.getUint16(i);
        if(n<2||i+n>b.length||tag===218)return false;
        if([192,193,194].includes(tag))return ok(v.getUint16(i+5),v.getUint16(i+3));
        i+=n;
      }
    }
    return false;
  }
  // A scan may finish after another tab unlinks or replaces a folder.
  function folderStore(value,expected){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('jpm-folder-v1',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('selected');
      req.onerror=req.onblocked=()=>reject(Error('連携情報を開けません。'));
      req.onsuccess=()=>{
        const db=req.result;
        try{
          const read=value===undefined;
          const tx=db.transaction('selected',read?'readonly':'readwrite');
          const store=tx.objectStore('selected');
          let matched=!expected;
          const q=read||expected?store.get(1):store.put(value,1);
          if(expected)q.onsuccess=()=>{
            if(q.result?.id!==expected)return;
            store.put(value,1);
            matched=true;
          };
          tx.oncomplete=()=>resolve(read?q.result:matched?value:null);
          tx.onabort=()=>reject(Error('連携情報を保存できません。'));
        }catch(e){reject(e)}finally{db.close()}
      };
    });
  }
  async function forget(){
    await folderStore(null);
    saved=link=null;
    if($('linked'))$('linked').hidden=true;
    if($('remember'))$('remember').checked=false;
  }
  const fileEntry=(f,path)=>({path,size:f.size,mtime:f.lastModified,read:async()=>new Uint8Array(await f.arrayBuffer())});
  function live(token){if(token!==generation||!BrowserLogin.live())fail('中止しました。')}
  async function source(files,folder,token){
    const out=[];
    let count=0;
    async function collect(dir,path,level){
      if(level>16)fail('フォルダが深すぎます。');
      for await(const child of dir.values()){
        live(token);
        if(++count>cap)fail('項目が2万件を超えました。小さいフォルダを選んでください。');
        const name=path+child.name;
        if(child.kind==='directory')await collect(child,name+'/',level+1);
        else if(/\.(jpe?g|png|webp|json)$/i.test(name))out.push(fileEntry(await child.getFile(),name));
        else out.push({path:name});
      }
    }
    if(folder)await collect(folder,'',0);
    else for(const [part,f] of files.entries()){
      live(token);
      if(f.webkitRelativePath)out.push(fileEntry(f,f.webkitRelativePath));
      else if(/\.zip$/i.test(f.name))out.push(...(await PhotoArchive.entries(f)).map(e=>({...e,part})));
      else out.push(fileEntry(f,f.name));
      if(out.length>cap)fail('ファイルが2万件を超えました。分けてお試しください。');
    }
    return out;
  }
  function info(exif,m){
    const ts=m?.photoTakenTime?.timestamp;
    let {date,timeStr}=exif;
    if(/^-?\d{1,11}$/.test(String(ts))){
      const t=new Date(Number(ts)*1000+32400000).toISOString();
      date=t.slice(0,10);timeStr=t.slice(11,16);
    }
    if(!/^[1-9]\d{3}-\d\d-\d\d$/.test(date))return null;
    const gps=[m?.geoDataExif,{latitude:exif.lat,longitude:exif.lon},m?.geoData].find(g=>
      Number.isFinite(g?.latitude)&&Number.isFinite(g?.longitude)&&Math.abs(g.latitude)<=90&&Math.abs(g.longitude)<=180&&(g.latitude||g.longitude));
    return {date,timeStr:timeStr||'',gps};
  }
  function assign(rows,date,timeStr,area,fallback,groups){
    const pref=area?.pref||fallback,city=area?.city||'';
    if(!pref||!ctx.prefs.includes(pref))return;
    const same=rows.filter(p=>p.date===date&&p.pref===pref);
    const matches=same.filter(p=>city && (p.city===city||(!p.city&&p.spot===city)));
    const exact=(city?matches:same).filter(p=>timeStr&&p.timeStr===timeStr);
    const collections=city?matches.filter(p=>p.spot===city):same.filter(p=>!p.city&&p.spot===pref);
    const target=exact.length===1?exact[0]:collections.length===1?collections[0]:null;
    const key=target?'id/'+target.id:'new/'+[pref,city,date].join('/');
    if(!groups.has(key))groups.set(key,{id:target?.id||crypto.randomUUID(),fresh:!target,pref,date,city:target?target.city:city,
      spot:target?.spot||city||pref});
    return groups.get(key);
  }
  async function scan(files,dir,token,force){
    const fallback=$('pref').value;
    if(files.length>cap)fail('選択が2万件を超えました。分けてお試しください。');
    const rows=ctx.records(),known=new Set(),legacy=new Set(),groups=new Map(),meta=new Map(),counts={};
    const skip=reason=>counts[reason]=(counts[reason]||0)+1;
    let space=0,total=0,added=0,metaBytes=0;
    for(const p of rows){
      if(p.thumb)legacy.add(p.thumb);
      for(const f of p.frames||[]){known.add(f.hash);space+=f.thumb.length}
    }
    const all=await source(files,dir,token);
    const photos=all.filter(f=>/\.(jpe?g|png|webp)$/i.test(f.path));
    const key=(f,path=f.path)=>(f.part??0)+'/'+path;
    const names=new Set(photos.map(f=>key(f))),byName=new Map();
    const paths=new Set(),ambiguous=new Set();
    for(const f of photos){
      const k=key(f);
      if(paths.has(k))ambiguous.add(k);
      paths.add(k);
      byName.set(f.path,byName.has(f.path)?null:k);
    }
    for(const f of all){
      live(token);
      if(!/\.json$/i.test(f.path)){
        if(!names.has(key(f)))skip('対象外');
        continue;
      }
      if(f.size>MiB||(metaBytes+=f.size)>64*MiB){skip('補足情報制限');continue}
      try{
        const m=JSON.parse(new TextDecoder().decode(await f.read()));
        if(!m?.photoTakenTime&&!m?.geoData&&!m?.geoDataExif)continue;
        const stem=f.path.replace(/\.json$/i,'');
        const prefix=stem.slice(0,stem.lastIndexOf('/')+1),leaf=stem.slice(prefix.length);
        const title=typeof m.title==='string'&&!/[\\/]/.test(m.title)?m.title:'';
        const suffix=leaf.match(/\((\d+)\)$/);
        const base=(suffix?leaf.slice(0,-suffix[0].length):leaf).replace(/\.supplemental-metadata$/i,'');
        let choices;
        if(suffix){
          // The sidecar's title may be the original, unnumbered name.
          const ext=base.match(/\.(?:jpe?g|png|webp)$/i);
          if(!ext){skip('対応不明');continue}
          choices=[base.slice(0,-ext[0].length)+suffix[0]+ext[0],base+suffix[0]];
        }else if(/\.(?:jpe?g|png|webp)$/i.test(base)){
          choices=[base];
        }else if(title && (title.startsWith(base)||base.startsWith(title+'.'))&&!/\(\d+\)/.test(base+title)){
          choices=[title];
        }else{skip('対応不明');continue}
        const candidates=choices.map(c=>prefix+c);
        const nearby=candidates.map(c=>key(f,c)).filter(k=>names.has(k));
        const remote=candidates.filter(c=>byName.has(c));
        const path=nearby.length===1?nearby[0]:!nearby.length&&remote.length===1?byName.get(remote[0]):null;
        if(!path){skip('対応不明');continue}
        if(meta.has(path)||ambiguous.has(path)){meta.set(path,null);skip('補足情報競合')}
        else meta.set(path,{photoTakenTime:m.photoTakenTime,geoDataExif:m.geoDataExif,geoData:m.geoData});
      }catch{skip('補足情報エラー')}
    }
    const grid=photos.length?await borders():null;
    const linked=dir&&dir===saved?link:null;
    const pending=[],index=new Map(),enc=new TextEncoder();
    const marker=value=>digest(enc.encode(JSON.stringify([linked.id,value])));
    const registered=new Set();
    if(linked){
      for(const h of known)registered.add(await marker(h));
      photos.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
    }
    const startAt=photos.length&&linked?linked.cursor%photos.length:0;
    for(let i=0;i<photos.length;i++){
      live(token);
      const ordinal=(startAt+i)%photos.length,f=photos[ordinal];
      if(f.size>32*MiB){skip('32 MiB超');continue}
      const stamp=linked&&f.mtime?await marker([f.path,f.size,f.mtime]):null;
      const prior=stamp&&linked.index.get(stamp);
      if(!force&&prior&&registered.has(prior)){index.set(stamp,prior);skip('重複');continue}
      pending.push({f,stamp,ordinal});
    }
    let cursor=0;
    for(const [i,{f,stamp,ordinal}] of pending.entries()){
      live(token);
      status.textContent='写真を確認中　'+(i+1)+' / '+pending.length+'　新規 '+items.length+'枚';
      if(total+f.size>8192*MiB){cursor=ordinal;counts['読込上限']=pending.length-i;break}
      total+=f.size;
      try{
        const b=await f.read(),hash=await digest(b);
        live(token);
        if(stamp)index.set(stamp,await marker(hash));
        if(known.has(hash)){skip('重複');continue}
        if(!sizeCheck(b)){skip('形式・画素数');continue}
        const exif=PhotoExifGeo.extractExifFromArrayBuffer(b.byteOffset||b.byteLength!==b.buffer.byteLength?b.slice().buffer:b.buffer,true);
        const details=info(exif,meta.get(key(f)));
        if(!details){skip('日付不明');continue}
        const {date,timeStr,gps}=details;
        const place=gps?locate(grid,gps.latitude,gps.longitude):null;
        if(gps&&!place){skip('区域外・境界');continue}
        const group=assign(rows,date,timeStr,place,fallback,groups);
        if(!group){skip('場所不明');continue}
        if(items.length>=500||known.size>=5000){
          if(linked&&items.length){cursor=ordinal;counts['枚数上限・次回確認']=pending.length-i;break}
          skip('枚数上限');continue;
        }
        const blob=new Blob([b],{type:b[0]===255?'image/jpeg':b[0]===137?'image/png':'image/webp'});
        let thumb=await ctx.resize(blob,1280,.82);
        if(legacy.size&&(legacy.has(thumb)||legacy.has(await ctx.resize(blob,480,.76))||legacy.has(await ctx.resize(blob,480,.78))||
            (thumb.length>480000&&legacy.has(await ctx.resize(blob,960,.74))))){skip('重複');continue}
        if(thumb.length>126000)thumb=await ctx.resize(blob,960,.74);
        if(thumb.length>126000)thumb=await ctx.resize(blob,720,.70);
        if(!thumb.startsWith('data:image/jpeg;base64,')||thumb.length>240000){skip('縮小不可');continue}
        if(added+thumb.length>20000000||space+added+thumb.length>40000000){
          if(linked&&items.length){cursor=ordinal;counts['保存上限・次回確認']=pending.length-i;break}
          // No candidate fits yet. Keep looking for a smaller image instead of stalling on this file.
          skip('保存上限');continue;
        }
        live(token);
        added+=thumb.length;known.add(hash);
        items.push({group,frame:{hash,date,timeStr,thumb},manual:!place});
      }catch{live(token);skip('読込不可')}
    }
    live(token);
    if(linked && linked===link){
      const updated={...linked,index,cursor};
      try{
        if(await folderStore(updated,linked.id)&&linked===link)link=updated;
        else fail('連携先が変わりました。開き直してください。');
      }catch{fail('連携先の情報を更新できません。開き直すか今回だけのフォルダ選択でお試しください。')}
      live(token);
    }
    status.textContent='新規 '+items.length+'枚　'+Object.entries(counts).map(([k,n])=>k+' '+n).join(' ・ ')+
      (items.length?'\n保存先とチェックを確認してください。':'\n新しく保存できる写真はありません。');
    for(const it of items){
      const {group:g,frame:f}=it;
      const label=document.createElement('label'),box=document.createElement('input'),image=new Image();
      box.type='checkbox';box.checked=!it.manual||g.fresh;it.box=box;box.onchange=update;
      image.src=f.thumb;image.alt='';image.loading='lazy';
      const title=[...new Set([g.pref,g.city,g.spot].filter(Boolean))].join(' ');
      label.append(box,image,(g.fresh?'新規 ・ ':'既存 ・ ')+title+'\n'+f.date+' '+(f.timeStr||'時刻不明')+(it.manual?' 県指定':' GPS推定'));
      list.append(label);
    }
    status.scrollIntoView({block:'nearest'});
  }
  function update(){
    const n=items.filter(it=>it.box?.checked).length;
    save.disabled=!n||running;
    save.textContent=n?n+'枚を保存して見る':'保存して見る';
    $('options').querySelector('fieldset').disabled=running;
    $('linked').hidden=!saved;
    $('close').textContent=running?'中止':'閉じる';
  }
  function reset(){
    items=[];list.replaceChildren();
    $('zip').value=$('folder').value='';
    status.textContent='';
  }
  function close(){
    generation++;running=false;reset();dialog.close();
  }
  function open(){
    if(dialog.open||!ctx.ready())return false;
    reset();update();
    $('pref').value='';
    $('folder-options').open=false;
    dialog.showModal();
    dialog.querySelector('section').scrollTop=0;
    return true;
  }
  async function start(files,dir,choose=false,force=false){
    if(running||!dialog.open||!ctx.ready())return;
    const token=++generation;
    reset();running=true;update();
    status.textContent='写真を調べています…';
    try{
      if(choose){
        dir=await window.showDirectoryPicker({mode:'read'});
        live(token);
        if($('remember').checked){
          if(await dir.queryPermission({mode:'read'})!=='granted')fail('読み取りの許可が必要です。');
          live(token);
          link=await folderStore({dir,id:crypto.randomUUID(),cursor:0,index:new Map()});
          saved=dir;
          live(token);
        }
      }
      if(dir&&await dir.queryPermission({mode:'read'})!=='granted'){
        live(token);
        status.textContent='読み取りの許可が必要です。「連携先を再確認」またはフォルダ選択から再度許可してください。';
        return;
      }
      live(token);
      await scan(files,dir,token,force);
    }catch(e){
      if(token!==generation)return;
      reset();
      status.textContent=e.name==='AbortError'?'選択を中止しました。':e.name==='Error'?e.message:'読み込めませんでした。権限・ファイル形式・空き容量を確認してください。';
    }finally{
      if(token===generation){running=false;update()}
    }
  }
  function bind(api){
    ctx=api;
    for(const pref of ctx.prefs)$('pref').add(new Option(pref+' にまとめる',pref));
    $('native').hidden=typeof window.showDirectoryPicker!=='function';
    document.addEventListener('click',e=>{
      if(!e.target.closest('[data-smart-import]')||!ctx.ready())return;
      if(e.target.closest('#smart-batch')){
        if(document.querySelector('#batch-import-list > *'))return alert('選択中の写真を先に保存するか、取り込みを閉じてください。');
        ctx.closeBatch();
      }
      open();
    });
    $('close').onclick=close;
    dialog.oncancel=e=>{e.preventDefault();if(!document.body.inert)close()};
    for(const key of ['zip','folder'])$(key).onchange=e=>{
      const files=Array.from(e.target.files);
      if(files.length)start(files,null);
    };
    $('link').onclick=()=>start([],null,true);
    $('retry').onclick=async()=>{
      const dir=saved,token=generation;
      try{
        if(await dir.requestPermission({mode:'read'})==='granted'&&saved===dir&&generation===token)return start([],dir,false,true);
      }catch{}
      status.textContent='読み取りが許可されていません。フォルダを選び直してください。';
    };
    $('forget').onclick=async()=>{
      try{await forget();status.textContent='連携を解除しました。保存した写真は残ります。'}
      catch{status.textContent='解除できません。ブラウザの保存設定を確認してください。'}
    };
    save.onclick=()=>{
      if(save.disabled||!ctx.ready())return;
      const groups=new Map();
      for(const {box,frame,group} of items)if(box.checked){
        if(!groups.has(group))groups.set(group,{...group,frames:[]});
        groups.get(group).frames.push(frame);
      }
      if(groups.size)ctx.save([...groups.values()],close);
    };
  }
  async function resume(){
    if(typeof window.showDirectoryPicker!=='function')return;
    try{
      const token=generation,entry=await folderStore(),dir=entry?.dir;
      if(!dir||!BrowserLogin.live()||saved)return;
      link=entry;saved=dir;$('linked').hidden=false;
      if(await dir.queryPermission({mode:'read'})!=='granted'){
        if(saved===dir&&ctx.ready())ctx.toast('写真の一括取込から連携先を再確認してください');
        return;
      }
      if(saved!==dir||token!==generation||dialog.open||
         document.hidden||document.querySelector('dialog[open],#batch-import-modal:not(.hidden),#photo-modal:not(.hidden),#album-modal:not(.hidden)')||!open())return;
      await start([],dir);
      if(!items.length&&dialog.open&&generation===token+1&&/^新規 0枚/.test(status.textContent)){
        if(!/^新規 0枚\s+重複 \d+\n/.test(status.textContent))ctx.toast(status.textContent.split('\n')[0]);
        close();
      }
    }catch{}
  }
  window.SmartImport=Object.freeze({active:()=>running||dialog.open,bind,resume,forget});
})();
