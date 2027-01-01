// JPM7a
(() => {
  'use strict';
  const id = name => document.getElementById(name);
  const channel = typeof BroadcastChannel==='function' ? new BroadcastChannel('jpm-view-events') : null;
  const conflict='別の画面で閲覧設定が変わりました。閉じて選び直してください。';
  const aborted='処理を中止しました。画面を確認してください。';
  const failure='コピーを保存できませんでした。空き容量とブラウザの保存設定を確認してください。';
  function transaction(action, write=false, signal){
    return new Promise((resolve,reject)=>{
      let failed=false;
      const fail=msg=>{failed=true;reject(Error(msg));};
      const req=indexedDB.open('jpm-view-album',1);
      req.onerror=req.onblocked=()=>fail(failure);
      req.onupgradeneeded=()=>req.result.createObjectStore('album');
      req.onsuccess=()=>{
        const db=req.result;
        if(failed || signal?.aborted){db.close();fail(aborted);return;}
        let value,reason=failure,tx;
        try {
          tx=db.transaction('album',write?'readwrite':'readonly');
          const cancel=()=>{reason=aborted;try{tx.abort()}catch{}};
          signal?.addEventListener('abort',cancel,{once:true});
          function finish(){signal?.removeEventListener('abort',cancel);db.close();}
          tx.oncomplete=()=>{finish();resolve(value)};
          tx.onabort=()=>{finish();fail(reason)};
          const s=tx.objectStore('album'),r=s.get('rev');
          r.onsuccess=()=>{
            try{
              const rev=r.result??0;
              if(!Number.isSafeInteger(rev)||rev<0||rev===Number.MAX_SAFE_INTEGER)throw Error();
              action(s,rev,v=>{value=v},msg=>{reason=msg;tx.abort()});
            }catch{try{tx.abort()}catch{fail(failure)}}
          };
        }catch{db.close();fail(failure)}
      };
    });
  }
  const revision=()=>transaction((s,rev,done)=>done(rev));
  const read=()=>transaction((s,rev,done)=>{
    const r=s.get('items');
    r.onsuccess=()=>done({rev,items:r.result??[]});
  });
  function save(expected,items,valid,signal){
    return transaction((s,rev,done,stop)=>{
      if(!valid())return stop(aborted);
      if(rev!==expected)return stop(conflict);
      s.put(items,'items');
      s.put(rev+1,'rev');
      done(rev+1);
    },true,signal);
  }
  async function copyImage(photo){
    if(!/^data:image\/(jpeg|png|webp);base64,/.test(photo.thumb))throw Error('この形式はコピーできません。');
    const img=new Image();
    img.src=photo.thumb;
    await img.decode();
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    const image=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',.86));
    if(!image?.size || image.type!=='image/jpeg')throw Error('画像の変換に失敗しました。');
    return {id:crypto.randomUUID(),image,pref:photo.pref||'',city:photo.city||'',date:photo.date||'',timeStr:photo.timeStr||''};
  }
  function setup(getPhotos,active){
    const dialog=id('local-settings'),list=id('local-list'),consent=id('local-consent');
    const saveBtn=id('local-save'),disable=id('local-disable'),all=id('local-all'),message=id('local-message');
    let session=null;
    function finish(){
      session?.control.abort();
      session=null;
      list.replaceChildren();
      consent.checked=false;
      if(dialog.open)dialog.close();
    }
    const live=s=>session===s && !s.control.signal.aborted && dialog.open && dialog.isConnected && active();
    const selected=s=>s.rows.filter((_,i)=>s.boxes[i].checked);
    function update(){
      const s=session;
      if(!s)return;
      const n=selected(s).length;
      saveBtn.textContent=s.busy?'処理中…':'選んだ'+n+'枚を保存して見る';
      saveBtn.disabled=s.busy||s.rev==null||!n||!consent.checked;
      disable.disabled=s.busy||s.rev==null;
      all.disabled=s.busy||!s.rows.length;
      all.textContent=n && n===s.rows.length?'選択を外す':'すべて選択';
      consent.disabled=s.busy||!n;
      for(const box of s.boxes)box.disabled=s.busy;
    }
    function changed(){consent.checked=false;update()}
    consent.onchange=update;
    list.onchange=changed;
    all.onclick=()=>{
      const s=session;if(!s || s.busy)return;
      const on=selected(s).length!==s.rows.length;
      for(const box of s.boxes)box.checked=on;
      changed();
    };
    dialog.oncancel=e=>{e.preventDefault();finish()};
    id('local-cancel').onclick=finish;
    addEventListener('pagehide',finish);
    id('btn-lock-app')?.addEventListener('click',finish,true);
    id('local-setup').onclick=async()=>{
      if(dialog.open||self!==top)return;
      if(!active()){alert('処理が終わるのを待ち、版が異なる場合は再読み込みしてください。');return;}
      const photos=getPhotos(),rows=photos.filter(p=>/^data:image\/(jpeg|png|webp);base64,/.test(p.thumb));
      const s={control:new AbortController(),rows,boxes:[],rev:null,busy:false};
      session=s;consent.checked=false;list.replaceChildren();disable.hidden=true;
      message.textContent='この端末の設定を確認しています。';
      id('local-info').textContent='選べる写真 '+rows.length+'枚。画像のない記録 '+(photos.length-rows.length)+'件は対象外です。先に県の「写真をまとめて選ぶ」から取り込めます。';
      for(const p of rows){
        const label=document.createElement('label'),box=document.createElement('input'),img=new Image();
        box.type='checkbox';box.autocomplete='off';box.dataset.copyItem='';
        img.alt='';img.loading='lazy';img.src=p.thumb;
        label.append(box,img,document.createTextNode([p.pref,p.city,p.date,p.timeStr].filter(Boolean).join(' ')));
        list.append(label);s.boxes.push(box);
      }
      update();dialog.showModal();
      try{
        const {rev,items}=await read();
        if(!live(s))return;
        s.rev=rev;disable.hidden=!items.length;
        message.textContent=items.length?'現在の閲覧用コピー '+items.length+'枚は、保存すると選んだ写真に入れ替わります。':'';
        update();
      }catch{if(live(s))message.textContent='端末の保存領域を確認できませんでした。'}
    };
    async function commit(turnOff){
      const s=session;
      if(!s||!live(s)||s.busy||s.rev==null)return;
      const photos=selected(s);
      if(turnOff){
        if(disable.hidden||!confirm('このブラウザの閲覧用コピーだけを消して自動表示を停止しますか？ 元の写真・記録は残ります。'))return;
      }else if(!photos.length || !consent.checked)return;
      s.busy=true;update();
      const valid=()=>live(s) && (turnOff || (consent.checked && selected(s).length===photos.length && selected(s).every((p,i)=>photos[i]===p)));
      const items=[];
      try{
        for(const photo of turnOff?[]:photos){
          if(!valid())throw Error(aborted);
          items.push(await copyImage(photo));
        }
        if(!valid())throw Error(aborted);
        await save(s.rev,items,valid,s.control.signal);
      }catch(err){
        if(s===session){
          message.textContent=([conflict,aborted].includes(err.message)?err.message:failure)+(turnOff?' 閲覧用コピーが残っている可能性があります。':'');
          s.busy=false;changed();
        }
        return;
      }
      try{channel?.postMessage('changed')}catch{}
      if(session!==s)return;
      finish();
      if(turnOff)alert('このブラウザでの自動表示を停止しました。');
      else location.replace('./');
    }
    saveBtn.onclick=()=>commit(false);
    disable.onclick=()=>commit(true);
  }
  window.LocalAlbum=Object.freeze({setup,revision,read,channel});
})();
