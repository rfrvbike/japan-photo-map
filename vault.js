// JPM13a
(() => {
  'use strict';
  const fields = ['japan_photo_box_v5','japan_photo_box_albums_v1','japan_photo_map_pass_v1'];
  const bad = '形式・日付・重複・URLを確認してください。';
  const clash = '別の画面で更新されました。再読み込みしてください。';
  const moved = '旧データが変化しました。全画面を閉じ、旧データを保全して再確認してください。';
  const storageError = '保存領域を確認できません。空き容量とブラウザの保存設定を確認してください。';
  const enc = new TextEncoder(), dec = new TextDecoder('utf-8', {fatal:true});
  class Notice extends Error {}
  function check(ok, msg=bad) { if (!ok) throw new Notice(msg); }
  const guarded = fn => async (...args) => {
    try { return await fn(...args); }
    catch (e) { throw e instanceof Notice ? e : new Notice(storageError); }
  };
  const object = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const text = x => typeof x === 'string';
  const cleanId = x => text(x) && x.length > 0 && x.trim() === x && !/[\x00-\x1f]/.test(x);
  const only = (x, allowed) => check(object(x) && Object.keys(x).every(k=>allowed.includes(k)));
  function url(s) {
    check(text(s) && /^https?:\/\//i.test(s) && !/[\s\\\x00-\x1f]/.test(s));
    try { const u = new URL(s); check(!u.username && !u.password && u.hostname); }
    catch { throw new Notice(bad); }
  }
  function album(x, extra=false) {
    only(x,extra ? ['label','url','count'] : ['title','url','count','extras']);
    url(x.url);
    const label = extra ? x.label : x.title;
    check((label === undefined || text(label)) && Number.isSafeInteger(x.count) && x.count >= 0);
    if (x.extras !== undefined) {
      check(Array.isArray(x.extras));
      for (const item of x.extras) album(item,true);
    }
  }
  function validate(v, prefs) {
    only(v,['photos','customAlbums','receipts']);
    check(Array.isArray(v.photos) && object(v.customAlbums) && Array.isArray(v.receipts));
    const hashes = new Set(), ids = new Set();
    let frameBytes=0;
    for (const p of v.photos) {
      only(p,['id','pref','date','city','spot','rawLoc','memo','thumb','timeStr','url','frames']);
      if ('frames' in p) {
        check(Array.isArray(p.frames) && p.frames.length<=5000);
        for (const f of p.frames) {
          only(f,['date','timeStr','thumb','hash']);
          check(text(f.hash) && /^[0-9a-f]{64}$/.test(f.hash) && !hashes.has(f.hash));
          hashes.add(f.hash);
          check(hashes.size<=5000 && text(f.thumb) && f.thumb.length<=240000 &&
            (frameBytes+=f.thumb.length)<=40000000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(f.thumb));
          check(text(f.date) && /^[1-9]\d{3}-\d\d-\d\d$/.test(f.date) && Number.isFinite(Date.parse(f.date)) &&
            new Date(f.date).toISOString().slice(0,10)===f.date && text(f.timeStr) && (!f.timeStr || /^([01]\d|2[0-3]):[0-5]\d$/.test(f.timeStr)));
        }
      }
      check(Object.entries(p).every(([k,v])=>k==='frames'||text(v)) && cleanId(p.id) && !ids.has(p.id));
      ids.add(p.id);
      check(prefs.has(p.pref) || ['場所不明','海外','不明','海外・不明','海外・場所不明'].includes(p.pref));
      check(/^\d{4}-\d\d-\d\d$/.test(p.date) && !p.date.startsWith('0000') &&
        Number.isFinite(Date.parse(p.date)) && new Date(p.date).toISOString().slice(0,10) === p.date);
      if (p.timeStr) check(/^([01]\d|2[0-3]):[0-5]\d$/.test(p.timeStr));
      if (p.url) url(p.url);
      if (p.thumb) check(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(p.thumb));
    }
    for (const [pref,a] of Object.entries(v.customAlbums)) {
      check(prefs.has(pref));
      if (a !== null) album(a);
    }
    check(new Set(v.receipts).size === v.receipts.length);
    for (const id of v.receipts) check(cleanId(id));
    return v;
  }
  // Old HTTP values are inert text in the UI. Bind their preservation to
  // their original field, so a normal edit cannot add or redirect one.
  function historicalLinks(v) {
    const links=new Set();
    const save=(field,key,link)=>{
      if(/^http:/i.test(link)) links.add(JSON.stringify([field,key,link]));
    };
    for(const photo of v.photos)save('photo',photo.id,photo.url);
    for(const [pref,a] of Object.entries(v.customAlbums)){
      save('album',pref,a?.url);
      // Preserve a multiset per prefecture, independent of ordering.
      const occurrences=new Map();
      for(const ex of (a?.extras || [])){
        const n=occurrences.get(ex.url)||0;
        save('extra'+n,pref,ex.url);
        occurrences.set(ex.url,n+1);
      }
    }
    return links;
  }
  function json(s) {
    try { return JSON.parse(s); } catch { throw new Notice(bad); }
  }
  const random = size => crypto.getRandomValues(new Uint8Array(size));
  function encode(b) {
    let s = '';
    for (let i=0; i<b.length; i+=16384) s += String.fromCharCode(...b.subarray(i,i+16384));
    return btoa(s);
  }
  const decode = s => Uint8Array.from(atob(s), c=>c.charCodeAt(0));
  const format = {version:3,kdf:'PBKDF2-SHA256',iterations:600000,cipher:'AES-256-GCM'};
  function codec(secret) {
    const key = salt => crypto.subtle.deriveKey(
      {name:'PBKDF2',hash:'SHA-256',salt,iterations:format.iterations},secret,
      {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const params = (kind,iv) => ({name:'AES-GCM',iv,additionalData:enc.encode('JPM3/'+kind)});
    async function seal(kind, body) {
      const salt=random(16), iv=random(12);
      const bytes=await crypto.subtle.encrypt(params(kind,iv),await key(salt),enc.encode(JSON.stringify(body)));
      return {...format,kind,salt:encode(salt),iv:encode(iv),payload:encode(new Uint8Array(bytes))};
    }
    async function unseal(box,kind) {
      check(object(box) && box.kind===kind && Object.entries(format).every(([k,v])=>box[k]===v));
      try {
        const salt=decode(box.salt), iv=decode(box.iv);
        check(salt.length===16 && iv.length===12);
        const bytes=await crypto.subtle.decrypt(params(kind,iv),await key(salt),decode(box.payload));
        return json(dec.decode(bytes));
      } catch { throw new Notice('暗号化ファイルを開けません。合言葉とファイルを確認してください。'); }
    }
    return {seal,unseal};
  }

  function database(existingOnly=false,inspectOnly=false) {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('jpm-photo-vault',1);
      let missing=false;
      req.onupgradeneeded=()=>{
        if(existingOnly){missing=inspectOnly;req.transaction.abort()}
        else req.result.createObjectStore('vault');
      };
      req.onerror=req.onblocked=()=>missing?resolve(null):reject(new Notice(storageError));
      req.onsuccess=()=>{
        const db=req.result;
        db.onversionchange=()=>db.close();
        resolve(db);
      };
    });
  }
  // Read the head and apply a synchronous CAS in one transaction. No crypto awaits inside.
  function transact(db,write,act) {
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('vault',write?'readwrite':'readonly',write?{durability:'strict'}:{});
      const store=tx.objectStore('vault');
      let value,reason;
      tx.oncomplete=()=>resolve(value);
      tx.onabort=()=>reject(reason || new Notice(storageError));
      const req=store.get('head');
      req.onsuccess=()=>{
        try { act(req.result,store,x=>{value=x;},e=>{reason=e;tx.abort()}); }
        catch(e){ reason=e; tx.abort(); }
      };
    });
  }
  const get = (db,k) => transact(db,false,(h,s,done)=>{
    const req=s.get(k); req.onsuccess=()=>done(req.result);
  });
  function change(db,prev,next,record,preflight) {
    return transact(db,true,(head,s)=>{
      check(head?.rev===prev?.rev && head?.step===prev?.step && head?.token===prev?.token,clash);
      preflight();
      if (record) s.add(record,next.rev);
      s.put(next,'head');
    });
  }
  const legacy = () => fields.map(k=>localStorage.getItem(k));
  const absent = () => check(legacy().every(x=>x===null),moved);
  function consent(box,verify,resume=false) {
    return new Promise((resolve,reject)=>{
      const d=document.createElement('dialog');
      d.style.cssText='width:min(92vw,28rem);max-height:90dvh;overflow:auto;padding:1.2rem;border-radius:1rem;margin:auto;line-height:1.6';
      d.innerHTML=`<h2><b>旧記録を暗号化して移行</b></h2>
        <p>端末認証を別途設定しない限り、合言葉を保存しません。忘れると復元できません。合言葉を別に安全に控えてください。</p>
        <p>① 他のタブと旧アプリを閉じ、下の控えを保存します。</p>
        <a style="color:#174baf;text-decoration:underline" download="写真マップ_移行控え.json">暗号化した控えをダウンロード</a>
        <p>② 保存したファイルを選び、元の写真・アルバムと照合します。</p>
        <input type="file" accept=".json,application/json" disabled style="max-width:100%">
        <p role="status" aria-live="polite"></p>
        <label><input type="checkbox"> 他の画面を全て閉じました</label><br>
        <label><input type="checkbox"> 照合後に旧写真・アルバムの平文と保存済み合言葉を端末の旧保存領域から削除することに同意します</label>
        <div style="display:flex;gap:1rem;margin-top:1rem"><button type="button" style="padding:.5rem">中止</button>
        <button type="button" disabled style="padding:.5rem;background:#174baf;color:white">移行する</button></div>`;
      if(resume)d.querySelector('h2').textContent='移行が中断され、旧記録が残っています。再開には原本との再照合と同意が必要です。';
      const a=d.querySelector('a'), [file,tabs,agree]=d.querySelectorAll('input');
      const status=d.querySelector('[role=status]'), [cancel,go]=d.querySelectorAll('button');
      const href=URL.createObjectURL(new Blob([JSON.stringify(box)],{type:'application/json'}));
      a.href=href;
      let ok=false, seq=0;
      function update(){go.disabled=!(ok && tabs.checked && agree.checked);}
      a.onclick=()=>{file.disabled=false;};
      file.onchange=async()=>{
        const n=++seq;
        ok=false; update(); status.textContent='照合中…';
        try {
          await verify(json(await file.files[0].text()));
          if(n!==seq)return;
          ok=true;status.textContent='控えと旧記録が一致しました。'; update();
        } catch {if(n===seq)status.textContent='一致しません。保存した控えを選び直してください。';}
      };
      tabs.onchange=agree.onchange=update;
      function finish(yes) {
        d.close(); d.remove(); URL.revokeObjectURL(href);
        if(yes) resolve(); else reject(new Notice('移行を中止しました。残っている旧記録は保持されます。'));
      }
      cancel.onclick=()=>finish(false);
      d.oncancel=e=>{e.preventDefault();finish(false);};
      go.onclick=()=>{if(ok && tabs.checked && agree.checked)finish(true);};
      document.body.append(d);
      d.showModal();
    });
  }
  async function prepare(db,c,prefs,initial,pass) {
    let head=await get(db,'head');
    if(head?.step==='ready'){ absent(); return head; }
    const old=legacy();
    check(old[2]===null || old[2]===pass,'保存済みの旧合言葉が異なります。旧記録を保全してください。');
    if(!head) {
      const data=validate({photos:old[0]===null?initial:json(old[0]),
        customAlbums:old[1]===null?{}:json(old[1]),receipts:[]},prefs);
      const token=encode(random(16));
      const same=()=>check(legacy().every((x,i)=>x===old[i]),moved);
      if(old[0]===null && old[1]===null) {
        // A password-only upgrade still requires a successful manual unlock.
        if (old[2]!==null) {
          check(window.confirm('端末認証を別途設定しない限り、合言葉を保存しません。忘れると復元できません。合言葉を安全に控え、他の画面をすべて閉じ、端末に残る旧合言葉の削除に同意しますか？'),
             '移行を中止しました。旧合言葉は削除していません。');
        }
        head={token,rev:1,step:old[2]===null?'ready':'password',hadPassword:old[2]!==null};
        await change(db,undefined,head,await c.seal('revision:1',data),same);
      } else {
        const backup=await c.seal('migration',{raw:old.slice(0,2),data});
        head={token,rev:0,step:'confirm',backup,hadPassword:old[2]!==null};
        await change(db,undefined,head,null,same);
      }
    }
    if(head.step==='removing-password' && old[2]===null){
      // Finish only if all legacy keys stayed absent.
      absent();
      const next={rev:1,step:'ready',token:head.token};
      await change(db,head,next,null,absent);
      return next;
    }
    check(head.hadPassword===(old[2]!==null),moved);
    let raw=[null,null], data;
    if(head.backup){
      const saved=await c.unseal(head.backup,'migration');
      raw=saved.raw; data=validate(saved.data,prefs);
    }
    // Until the first consent, an old tab may have changed the source.
    // Preserve the previous sealed draft, never refresh after migration begins.
    if(head.step==='confirm' && raw.some((x,i)=>x!==old[i])){
      check(raw.every((x,i)=>x===null || old[i]!==null),moved);
      check(window.confirm('控え作成後に旧データが変わりました。旧画面をすべて閉じましたか？ 前の控えを保持し、現在の旧記録で新しい控えを作成します。'),moved);
      const fresh=validate({photos:old[0]===null?initial:json(old[0]),
        customAlbums:old[1]===null?{}:json(old[1]),receipts:[]},prefs);
      const backup=await c.seal('migration',{raw:old.slice(0,2),data:fresh});
      const next={...head,token:encode(random(16)),backup};
      await transact(db,true,(live,s)=>{
        check(live?.step==='confirm' && live.token===head.token && live.rev===0,clash);
        check(legacy().every((v,i)=>v===old[i]),moved);
        s.add(live.backup,'draft:'+live.token);
        s.put(next,'head');
      });
      return prepare(db,c,prefs,initial,pass);
    }
    const match = done=>{
      const current=legacy();
      for(let i=0;i<2;i++){
        const expected=i<done?null:raw[i];
        check(current[i]===expected,moved);
      }
      check(current[2]===old[2],moved);
    };
    async function verifyBackup(done,resume=false){
      match(done);
      await consent(head.backup,async file=>{
        const saved=await c.unseal(file,'migration');
        check(saved.raw[0]===raw[0] && saved.raw[1]===raw[1] &&
          JSON.stringify(saved.data)===JSON.stringify(data),moved);
        match(done);
      },resume);
      match(done);
    }
    if(head.step==='confirm'){
      await verifyBackup(0);
      const record=await c.seal('revision:1',data);
      const next={...head,step:'photos',rev:1};
      await change(db,head,next,record,()=>match(0));
      head=next;
    }
    // Durable intent first. A crash can leave just the in-flight key absent.
    if(head.step!=='ready') {
      const copy=validate(await c.unseal(await get(db,1),'revision:1'),prefs);
      if(data)check(JSON.stringify(copy)===JSON.stringify(data),moved);
    }
    // The next delete may have been interrupted or the same value reintroduced.
    // Reconcile the remainder and require fresh consent before retrying.
    const steps=['photos','albums','password'];
    const index=steps.findIndex(s=>head.step==='removing-'+s);
    if(index>=0 && old[index]!==null){
      match(index);
      if(head.backup) await verifyBackup(index,true);
      else check(window.confirm('旧合言葉の削除が中断されました。手入力した合言葉と一致します。合言葉を忘れると復元できません。他の画面を閉じ、安全に控えた上で旧合言葉の削除に再度同意しますか？'),
        '旧合言葉の削除を中止しました。');
      const next={...head,step:steps[index],token:encode(random(16))};
      await change(db,head,next,null,()=>match(index));
      head=next;
    }
    for (const [i,step] of ['photos','albums'].entries()) {
      const deleting='removing-'+step;
      if(head.step===step){
        match(i);
        if(raw[i]!==null){
          const intent={...head,step:deleting};
          await change(db,head,intent,null,()=>match(i));
          head=intent;
          match(i);
          localStorage.removeItem(fields[i]);
        }
      } else if(head.step!==deleting)continue;
      // Never retry an ambiguous deletion silently.
      match(i+1);
      const next={...head,step:i===0?'albums':'password'};
      await change(db,head,next,null,()=>match(i+1));
      head=next;
    }
    if(head.step==='password') {
      match(2);
      if(old[2]!==null){
        const intent={...head,step:'removing-password'};
        await change(db,head,intent,null,()=>match(2));
        head=intent;
        match(2);
        localStorage.removeItem(fields[2]);
      }
      absent();
      const next={rev:1,step:'ready',token:head.token};
      await change(db,head,next,null,absent);
      head=next;
    }
    check(head.step==='ready',moved);
    return head;
  }

  // Sign-in metadata is independent of photo revisions. Compare inside the same transaction.
  const slot='browser-session-v1';
  const expired='ログイン状態が変わりました。もう一度開いてください。';
  const generation=row=>row?.generation??null;
  function sessionTx(db,write,fn){
    return transact(db,write,(h,s,done,stop)=>{
      const q=s.get(slot);
      q.onsuccess=()=>{try{done(fn(h,q.result,s))}catch(e){stop(e)}};
    });
  }
  const usable=k=>k instanceof CryptoKey && k.type==='secret' && !k.extractable &&
    k.algorithm.name==='PBKDF2' && k.usages.length===1 && k.usages[0]==='deriveKey';
  async function inspect(){
    const db=await database(true,true);
    if(!db)return {generation:null,token:null};
    try{
      return await sessionTx(db,false,(h,row)=>{
        const result={generation:generation(row),token:h?.step==='ready'?h.token:null,stored:!!row?.key};
        if(row?.version===1 && cleanId(row.generation) && h?.step==='ready' &&
           cleanId(h.token) && row.token===h.token && usable(row.key)){
          if(legacy().some(x=>x!==null))return result;
          result.key=row.key;
          result.source=row.source;
        }
        return result;
      });
    }finally{db.close()}
  }
  const nextState=()=>({version:1,generation:encode(random(18))});
  async function signOut(){
    const db=await database(true);
    try{await sessionTx(db,true,(_h,_row,s)=>{s.put(nextState(),slot)})}
    finally{db.close()}
  }

  async function open(pass,initialPhotos,allPrefs,device=null,request=null){
    const resume=request?.resume===true;
    if(resume)check(device!==null && usable(request.before.key) && request.before.source===request.source,expired);
    else check(text(pass) && pass.length>0);
    const secret=resume?request.before.key:await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
    if(request?.remember)check(legacy().every(x=>x===null),'旧版の未移行記録があります。継続を外して合言葉で開き、移行の説明をご確認ください。');
    const c=codec(secret), prefs=new Set(allPrefs), db=await database(device!==null);
    let head, data;
    async function init(){
      if(device!==null){
        head=await get(db,'head');
        check(head?.step==='ready' && text(device.token) && device.token.length>0 &&
          head.token===device.token && device.current(),moved);
        absent();
      } else head=await prepare(db,c,prefs,initialPhotos,pass);
      data=await read(head.rev);
      if(device!==null){ absent(); check(device.current(),moved); }
    }
    try {
      if(globalThis.navigator?.locks)await navigator.locks.request('jpm-vault-upgrade',init);
      else { check(device===null); await init(); }
    } catch(e){db.close();throw e;}
    finally {pass=null;device=null;}
    async function read(rev) {
      check(Number.isSafeInteger(rev) && rev>=1 && rev<=head.rev);
      return validate(await c.unseal(await get(db,rev),'revision:'+rev),prefs);
    }

    let loginGen=null,initialized=false;
    function confirmState(h,row,strict=false){
      absent();
      check(h?.step==='ready' && h.token===head.token && (!strict || h.rev===head.rev),clash);
      check(generation(row)===loginGen,expired);
    }
    async function begin(request,valid){
      const {before,resume,remember,source}=request;
      loginGen=before.generation;
      const changeLogin=!resume && (remember || before.stored);
      const state=changeLogin?nextState():null;
      if(remember){
        check(navigator.locks && usable(secret) && cleanId(source));
        Object.assign(state,{key:secret,source,token:head.token});
      }
      const checkStart=(h,row)=>{
        confirmState(h,row,true);
        check(valid() && (before.token===null || h.token===before.token),expired);
        if(resume)check(usable(row?.key) && row.token===h.token && row.source===source &&
          row.version===1 && cleanId(row.generation),expired);
      };
      try{
        await sessionTx(db,changeLogin,(h,row,s)=>{
          checkStart(h,row);
          if(changeLogin)s.put(state,slot);
        });
        if(changeLogin)loginGen=state.generation;
        initialized=true;
        return true;
      }catch(err){
        if(!remember || before.stored)throw err;
        // A browser can support the encrypted store but reject persistence of CryptoKey.
        await sessionTx(db,false,checkStart);
        initialized=true;
        return false;
      }
    }
    async function verify(strict=false){
      check(initialized,expired);
      await sessionTx(db,false,(h,row)=>confirmState(h,row,strict));
    }
    const imported=new WeakMap();
    function allowRestore(v){
      const original=historicalLinks(v);
      imported.set(v.photos,original);
      imported.set(v.customAlbums,original);
      return v;
    }
    async function commit(input) {
      const prev=head;
      const next=validate(structuredClone(input),prefs);
      const known=historicalLinks(data);
      for(const link of historicalLinks(next)){
        const source=JSON.parse(link)[0]==='photo'?input.photos:input.customAlbums;
        check(known.has(link) || imported.get(source)?.has(link),'新しいリンクは HTTPS で入力してください。');
      }
      const after={...prev,rev:prev.rev+1};
      const record=await c.seal('revision:'+after.rev,next);
      await sessionTx(db,true,(h,row,s)=>{
        check(initialized,expired);
        confirmState(h,row);
        check(h.rev===prev.rev,clash);
        s.add(record,after.rev);
        s.put(after,'head');
      });
      head=after;
      data=next;
    }
    async function parse(input) {
      const file=json(input);
      const legacy=Array.isArray(file);
      let value;
      if(legacy)value={photos:file,customAlbums:structuredClone(data.customAlbums),receipts:[]};
      else if(file?.version===2){
        only(file,['version','photos','customAlbums','exportedAt']);
        value={photos:file.photos,customAlbums:file.customAlbums,receipts:[]};
      } else if(file?.version===3 && file.kind==='migration'){
        value=(await c.unseal(file,'migration')).data;
      } else value=await c.unseal(file,'backup');
      const {photos,customAlbums}=validate(value,prefs);
      return allowRestore({photos,customAlbums,legacy});
    }
    return Object.freeze({
      get data(){return structuredClone(data);},
      get rev(){return head.rev;},
      get token(){return head.token;},
      begin:guarded(begin),verify:guarded(verify),commit:guarded(commit),parse:guarded(parse),
      exportFile:guarded(async()=>JSON.stringify(await c.seal('backup',data))),
      history:guarded(async()=>Array.from({length:head.rev-1},(_,i)=>head.rev-i-1)),
      read:guarded(async rev=>{const {photos,customAlbums}=await read(rev);return allowRestore({photos,customAlbums});}),
      close:()=>db.close()
    });
  }
  window.PhotoVault=Object.freeze({open:guarded(open),inspect:guarded(inspect),signOut:guarded(signOut)});
})();
