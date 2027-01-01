// JPM11a
// Local WebAuthn PRF unlock. No server authentication or storage of raw key material.
(() => {
  'use strict';
  const slot = 'jpm.device.v1';
  const enc = new TextEncoder(), dec = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  const rand = n => crypto.getRandomValues(new Uint8Array(n));
  const bytes = v => new Uint8Array(v);
  const pack = v => btoa(String.fromCharCode(...bytes(v)));
  const url64 = v => pack(v).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  const requireOK = ok => { if (!ok) throw Error('端末認証を確認できません。'); };
  function unpack(s,min,max=min) {
    requireOK(typeof s==='string' && s.length<=Math.ceil(max/3)*4);
    const b = Uint8Array.from(atob(s), c=>c.charCodeAt(0));
    requireOK(b.length>=min && b.length<=max && pack(b)===s);
    return b;
  }
  const read = () => localStorage.getItem(slot);
  const active = () => {
    try { return read()!==null; } catch { return false; }
  };
  async function available() {
    try {
      if (!isSecureContext || self!==top || !navigator.locks || !navigator.credentials ||
          !window.PublicKeyCredential || !crypto.subtle) return false;
      read();
      if (!await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()) return false;
      const caps = await PublicKeyCredential.getClientCapabilities?.();
      return caps?.['extension:prf']!==false;
    } catch { return false; }
  }
  async function verify(c,challenge,create) {
    requireOK(c?.type==='public-key' && c.id===url64(c.rawId) && c.rawId.byteLength>0 &&
        c.rawId.byteLength<=1023 && (!c.authenticatorAttachment || c.authenticatorAttachment==='platform'));
    const client = JSON.parse(dec.decode(c.response.clientDataJSON));
    requireOK(client.type===(create?'webauthn.create':'webauthn.get') && !client.crossOrigin &&
      client.origin===location.origin && client.challenge===url64(challenge));
    const auth = bytes(create?c.response.getAuthenticatorData():c.response.authenticatorData);
    const rp = await crypto.subtle.digest('SHA-256',enc.encode(location.hostname));
    requireOK(auth.length>=37 && (auth[32]&5)===5 && pack(auth.slice(0,32))===pack(rp));
  }
  async function keyFor(row,signal) {
    const challenge=rand(32);
    const c=await navigator.credentials.get({signal,publicKey:{
      challenge,timeout:60000,userVerification:'required',
      allowCredentials:[{type:'public-key',id:unpack(row.id,1,1023),transports:['internal']}],
      extensions:{prf:{eval:{first:unpack(row.salt,32)}}}
    }});
    await verify(c,challenge,false);
    requireOK(pack(c.rawId)===row.id);
    const prf=c.getClientExtensionResults().prf?.results?.first;
    requireOK(prf instanceof ArrayBuffer && prf.byteLength===32);
    try {
      return await crypto.subtle.importKey('raw',prf,'AES-GCM',false,['encrypt','decrypt']);
    } finally { bytes(prf).fill(0); }
  }
  function params(row) {
    const aad=JSON.stringify([slot,location.origin,row.id,row.token,row.salt]);
    return {name:'AES-GCM',iv:unpack(row.iv,12),additionalData:enc.encode(aad)};
  }
  async function unwrap(row,key) {
    const raw=await crypto.subtle.decrypt(params(row),key,unpack(row.ct,17,4112));
    try { return dec.decode(raw); } finally { bytes(raw).fill(0); }
  }
  async function create(pass,current,signal) {
    requireOK(current() && read()===null && enc.encode(pass).length<=4096);
    pass='';
    const challenge=rand(32);
    const c=await navigator.credentials.create({signal,publicKey:{
      challenge,timeout:60000,rp:{name:'日本写真マップ'},
      user:{id:rand(32),name:'写真マップ '+url64(rand(5)),displayName:'日本写真マップ'},
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',userVerification:'required'},
      attestation:'none',extensions:{prf:{}}
    }});
    await verify(c,challenge,true);
    requireOK(c.getClientExtensionResults().prf?.enabled===true);
    requireOK(current() && read()===null);
    return pack(c.rawId);
  }
  async function enroll(id,pass,token,current,signal) {
    requireOK(current() && read()===null);
    const row={v:1,id,token,salt:pack(rand(32)),iv:pack(rand(12))};
    const raw=enc.encode(pass);
    pass='';
    const clear=()=>raw.fill(0);
    signal.addEventListener('abort',clear,{once:true});
    try {
      const key=await keyFor(row,signal);
      requireOK(current());
      row.ct=pack(await crypto.subtle.encrypt(params(row),key,raw));
      const check=enc.encode(await unwrap(row,key));
      try { requireOK(current() && check.length===raw.length && check.every((b,i)=>b===raw[i])); }
      finally { check.fill(0); }
    } finally { clear();signal.removeEventListener('abort',clear); }
    const value=JSON.stringify(row);
    await navigator.locks.request(slot,()=>{
      requireOK(current() && read()===null);
      localStorage.setItem(slot,value);
      requireOK(read()===value);
    });
  }
  async function unlock() {
    const value=read();
    requireOK(value && value.length<9000);
    const row=JSON.parse(value);
    requireOK(row?.v===1 && typeof row.token==='string' && row.token.length>0 && row.token.length<=64);
    let pass=await unwrap(row,await keyFor(row));
    const current=()=>read()===value;
    requireOK(current() && pass);
    const result={pass,token:row.token,current};
    pass='';
    return result;
  }
  async function forget() {
    const prev=read();
    if (!prev || !confirm('このブラウザの端末認証設定だけを解除しますか？ 写真・履歴は残ります。次回は合言葉が必要です。端末側のパスキーは別途管理してください。')) return false;
    return navigator.locks.request(slot,()=>{
      requireOK(read()===prev);
      localStorage.removeItem(slot);
      return read()===null;
    });
  }
  window.DeviceUnlock=Object.freeze({available,active,create,enroll,unlock,forget});
})();
