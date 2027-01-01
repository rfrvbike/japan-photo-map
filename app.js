// JPM13a
(function () {
  const byId = id => document.getElementById(id);
  let deferredInstallPrompt = null;

  // An old controller must never be allowed to migrate a newer page.
  const sw = navigator.serviceWorker;
  const swStatus = byId('worker-version');
  let verified = null;
  const sharedLaunch=new URLSearchParams(location.search).get('shared')==='1';
  window.mapReady=true;
  byId('local-reload').onclick=()=>location.reload();
  const build=document.body.dataset.version;
  const notice=byId('update-notice');
  let pending=null, timer=0, checking=false, again=false, moving=false, serial=0;
  let warm=false, operations=0, activeJobs=()=>false, picker=false;
  let idleSince=0, probing=false, manualOnly=false;
  function order(v){
    const m=typeof v==='string' && /^JPM([1-9][0-9]{0,6})([a-z])$/.exec(v);
    return m ? Number(m[1])*32+m[2].charCodeAt(0) : 0;
  }
  function ask(target){
    return new Promise(resolve=>{
      const ch=new MessageChannel();
      const finish=value=>{clearTimeout(limit);ch.port1.close();resolve(value)};
      const limit=setTimeout(()=>finish(null),4500);
      ch.port1.onmessage=e=>finish(e.data);
      try{target.postMessage({type:'JPM_VERSION'},[ch.port2])}catch{finish(null)}
    });
  }
  function quiet(offlineOK=false){
    if(!warm || operations || picker || activeJobs() || document.body.inert ||
       !window.BrowserLogin?.live() || document.hidden || (!offlineOK && !navigator.onLine) ||
       document.documentElement.style.visibility==='hidden' || document.querySelector('dialog[open]'))return false;
    if(['photo-modal','batch-import-modal','album-modal','more-menu-dropdown']
      .some(id=>!byId(id).classList.contains('hidden')))return false;
    if(byId('search-input').value || document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))return false;
    if(document.body.classList.contains('locked') &&
      (byId('unlock-pass').value || byId('remember-session').checked || byId('device-opt').checked))return false;
    return true;
  }
  function resetIdle(){idleSince=0}
  function cancelUpdate(){
    clearInterval(timer);timer=0;pending=null;resetIdle();notice.hidden=true;
    manualOnly=false;byId('update-action').hidden=true;
  }
  function say(text){
    if(notice.textContent!==text)notice.textContent=text;
    notice.hidden=false;
  }
  const updateAction=byId('update-action');
  updateAction.onclick=async()=>{
    const job=pending;
    if(!job || moving || !quiet(true))return;
    if(await ask(job.worker)!==job.version || pending!==job || sw.controller!==job.worker ||
       moving || !quiet(true))return;
    moving=true;
    location.reload();
  };
  async function reconsider(){
    const job=pending;
    if(!job || moving || job.worker!==sw.controller)return;
    updateAction.hidden=!(manualOnly || !navigator.onLine) || !quiet(true);
    if(manualOnly || !navigator.onLine){
      resetIdle();
      say(manualOnly?'自動更新を停止しました。操作を終えて更新してください。':'オフラインです。準備済みの版を開くか、再接続をお待ちください。');
      return;
    }
    if(!quiet()){
      resetIdle();
      say('新版を準備しました。操作が終わると自動で切り替わります。');
      return;
    }
    say('最新版に切り替えています…');
    if(!idleSince)idleSince=performance.now();
    if(probing || performance.now()-idleSince<1200)return;
    const started=idleSince;
    probing=true;
    const reply=await ask(job.worker);
    probing=false;
    if(job!==pending || job.worker!==sw.controller || moving)return;
    if(reply!==job.version){cancelUpdate();return}
    if(!quiet() || started!==idleSince){resetIdle();return}
    try{
      const key='jpm:autoupdate:'+job.version;
      if(sessionStorage.getItem(key)!==null)throw Error();
      sessionStorage.setItem(key,'1');
      if(sessionStorage.getItem(key)!=='1')throw Error();
      moving=true;
      location.reload();
    }catch{
      moving=false;manualOnly=true;updateAction.hidden=false;
      say('自動更新を停止しました。保存後に画面を再読み込みしてください。');
    }
  }
  async function verifyWorker(){
    const target=sw?.controller, seq=++serial;
    if(pending && pending.worker!==target){cancelUpdate();manualOnly=false}
    if(!target)return;
    if(target!==verified)swStatus.textContent='共有機能の版を確認中';
    const v=await ask(target);
    if(seq!==serial || sw.controller!==target)return;
    if(v===build){
      cancelUpdate();
      verified=target;
      byId('local-reload').hidden=true;
      swStatus.textContent='共有機能 '+build+' 確認済み';
      return;
    }
    if(!v && verified===target)return;
    verified=null;
    if(order(build)>0 && order(v)>order(build)){
      swStatus.textContent='新版を準備しました';
      if(!pending || pending.version!==v){
        manualOnly=false;
        pending={worker:target,version:v};
        resetIdle();
        if(!timer)timer=setInterval(reconsider,300);
      }
      void reconsider();
    }else{
      cancelUpdate();
      byId('local-reload').hidden=false;
      swStatus.textContent='版が異なります。再読み込みしてください。';
    }
  }
  let registration;
  async function checkUpdate(){
    if(document.hidden || !navigator.onLine || moving)return;
    if(checking){again=true;return}
    checking=true;
    try{
      if(!registration)registration=await sw.register('./sw.js',{updateViaCache:'none'});
      else await registration.update();
    }catch{
      if(!verified && !pending)swStatus.textContent='共有機能の更新を確認できません。オンラインで開き直してください。';
    }finally{
      checking=false;
      void verifyWorker();
      if(again){again=false;setTimeout(checkUpdate,500)}
    }
  }
  if(sw){
    sw.addEventListener('controllerchange',verifyWorker);
    for(const event of ['input','keydown','pointerdown','pointerup','change','focusin','wheel','scroll','compositionstart','compositionend']){
      document.addEventListener(event,resetIdle,{capture:true,passive:true});
    }
    document.addEventListener('click',e=>{
      resetIdle();
      if(e.target.matches?.('input[type=file]'))picker=true;
    },true);
    for(const event of ['change','cancel'])document.addEventListener(event,e=>{
      if(e.target.matches?.('input[type=file]')){picker=false;resetIdle()}
    },true);
    addEventListener('offline',resetIdle);
    addEventListener('online',checkUpdate);
    addEventListener('pageshow',e=>{if(e.persisted)void checkUpdate()});
    document.addEventListener('visibilitychange',()=>{resetIdle();if(!document.hidden)void checkUpdate()});
    setInterval(checkUpdate,5*60*1000);
    void verifyWorker();
    void checkUpdate();
  }
  // Handle Android Chrome "Add to Home Screen" install prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btn = document.getElementById('btn-pwa-install');
    if (btn) btn.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    const btn = document.getElementById('btn-pwa-install');
    if (btn) btn.classList.add('hidden');
  });

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function decryptPayload(encObj, passphrase) {
    const enc = new TextEncoder();
    const keyMaterial = passphrase instanceof CryptoKey ? passphrase : await crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    const key = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: b64ToBytes(encObj.salt),
        iterations: encObj.iter || 200000,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(encObj.iv) },
      key,
      b64ToBytes(encObj.ct)
    );
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  let appBooted = false;
  async function bootApp(PAYLOAD, pass, device, register, sameVersion, request) {
    if (appBooted) throw Error('再読み込みしてください。');
    const lockScreen = byId('lock-screen');

    const installBtn = document.getElementById('btn-pwa-install');
    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        try { await deferredInstallPrompt.userChoice; } catch (e) {}
        deferredInstallPrompt = null;
        installBtn.classList.add('hidden');
      });
    }

      const PHOTO_BASE_URL = 'https://photos.google.com/link/photo?key=';
      const PHOTO_URL_SUFFIX = PAYLOAD.photoUrlSuffix || '';

      const ALL_PREFECTURES = [
        '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
        '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
        '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県',
        '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県',
        '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県',
        '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県',
        '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'
      ];

      const REGION_ORDER = ['北海道', '東北', '関東', '中部', '近畿', '中国', '四国', '九州・沖縄'];

      const REGION_MAP = {
        '北海道': '北海道',
        '青森県': '東北', '岩手県': '東北', '宮城県': '東北', '秋田県': '東北', '山形県': '東北', '福島県': '東北',
        '茨城県': '関東', '栃木県': '関東', '群馬県': '関東', '埼玉県': '関東', '千葉県': '関東', '東京都': '関東', '神奈川県': '関東',
        '新潟県': '中部', '富山県': '中部', '石川県': '中部', '福井県': '中部', '山梨県': '中部', '長野県': '中部', '岐阜県': '中部', '静岡県': '中部', '愛知県': '中部',
        '三重県': '近畿', '滋賀県': '近畿', '京都府': '近畿', '大阪府': '近畿', '兵庫県': '近畿', '奈良県': '近畿', '和歌山県': '近畿',
        '鳥取県': '中国', '島根県': '中国', '岡山県': '中国', '広島県': '中国', '山口県': '中国',
        '徳島県': '四国', '香川県': '四国', '愛媛県': '四国', '高知県': '四国',
        '福岡県': '九州・沖縄', '佐賀県': '九州・沖縄', '長崎県': '九州・沖縄', '熊本県': '九州・沖縄', '大分県': '九州・沖縄', '宮崎県': '九州・沖縄', '鹿児島県': '九州・沖縄', '沖縄県': '九州・沖縄'
      };

      const UNKNOWN_AND_OVERSEAS_ALBUMS = PAYLOAD.unknownAndOverseasAlbums || [];

      const BASE_PREF_ALBUMS = PAYLOAD.prefAlbums || {};
      const manual = device === null;
      const vault = await PhotoVault.open(pass, buildInitialPhotos(), ALL_PREFECTURES,device,request);
      if (!sameVersion() || (!manual && !device.current())) {
        vault.close();
        throw Error('版または設定が変わりました。再読み込みしてください。');
      }
      try{
        const ok=await vault.begin(request,()=>sameVersion() && (manual || device.current()));
        if(!ok)alert('ログイン状態を保存できませんでした。今回は開けますが、次回は認証が必要です。');
      }catch(error){vault.close();throw error}
      request=null;
      device = null;
      const setup=register && manual ? offerDevice(pass,vault.token,sameVersion) : null;
      pass='';
      if(setup)await setup;
      if (!sameVersion()) {
        vault.close();
        throw Error('版が変わりました。再読み込みしてください。');
      }
      const forget = byId('device-forget');
      if (manual && window.DeviceUnlock) {
        const sync=()=>{forget.hidden=!DeviceUnlock.active();};
        sync();
        window.addEventListener('storage',sync);
        forget.onclick=async()=>{
          try {
            operations++;resetIdle();
            if(await DeviceUnlock.forget()){
              forget.hidden=true;
              await BrowserLogin.logout();
            }
          } catch {alert('設定を確認できません。再読み込みしてください。');}finally{operations--;resetIdle()}
        };
      }
      appBooted = true;
      let customPrefAlbums = vault.data.customAlbums;
      let busy = false;
      let photoToken = 0, batchToken = 0, photoPending = false, batchPending = false;
      let photoShare = null, batchShare = null;
      activeJobs=()=>busy || photoPending || batchPending || SmartImport.active();

      // Keep drafts separate from the active view until the transaction completes.
      async function transact(action) {
        if (busy) return;
        busy = true;resetIdle();
        document.body.inert = true;
        try { await action(); }
        catch (err) { alert(err.message || '処理を中止しました。記録をご確認ください。'); }
        finally { document.body.inert = false; busy = false;resetIdle(); }
      }

      async function persist(next, message, onSuccess, share = null) {
        if (share) {
          if (next.receipts.includes(share)) throw Error('この共有は登録済みです。');
          next.receipts.push(share);
        }
        await vault.commit(next);
        try {
          const data = vault.data;
          state.photos = data.photos;
          customPrefAlbums = data.customAlbums;
          rebuildPrefAlbums();
          onSuccess();
          populateYearFilter();
          renderAll();
          showToast(message);
        } catch {
          alert('保存は完了しました。表示を更新できないため、再読み込みしてください。');
          location.reload();
          return;
        }
        if (share) {
          try { await Inbox.done(share); }
          catch { alert('登録済みです。端末に共有の一時データが残っています。共有一覧で再確認してください。'); }
        }
      }

      let PREF_ALBUMS = {};
      function rebuildPrefAlbums() {
        PREF_ALBUMS = { ...BASE_PREF_ALBUMS };
        for (const [pref, entry] of Object.entries(customPrefAlbums)) {
          if (entry && entry.url) {
            PREF_ALBUMS[pref] = entry;
          } else {
            delete PREF_ALBUMS[pref];
          }
        }
      }

      rebuildPrefAlbums();

      function getAlbumTotalCount(pref) {
        const a = PREF_ALBUMS[pref];
        if (!a) return 0;
        let total = Number(a.count) || 0;
        if (Array.isArray(a.extras)) {
          for (const ex of a.extras) total += (Number(ex.count) || 0);
        }
        return total;
      }

      function getTotalDomesticAlbumPhotos() {
        return ALL_PREFECTURES.reduce((sum, p) => sum + getAlbumTotalCount(p), 0);
      }

      function initialRows() { return PAYLOAD.rawInitialPhotos || []; }

      function todayStr() {
        const now = new Date();
        const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
        return jst.toISOString().slice(0, 10);
      }

      function toJstParts(isoString) {
        const d = new Date(isoString);
        if (isNaN(d.getTime())) {
          return { dateStr: String(isoString || '').slice(0, 10), timeStr: '', year: String(isoString || '').slice(0, 4) };
        }
        const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
        const y = jst.getUTCFullYear();
        const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
        const day = String(jst.getUTCDate()).padStart(2, '0');
        const hh = String(jst.getUTCHours()).padStart(2, '0');
        const mm = String(jst.getUTCMinutes()).padStart(2, '0');
        return { dateStr: `${y}-${m}-${day}`, timeStr: `${hh}:${mm}`, year: String(y) };
      }

      function buildInitialPhotos() {
        return initialRows().map((item) => {
          const { dateStr, timeStr } = toJstParts(item.time);
          return {
            id: String(item.id),
            pref: item.pref || '場所不明',
            city: item.city || '',
            spot: item.spot || '',
            rawLoc: item.rawLoc || '',

            date: dateStr,
            timeStr: timeStr,
            url: PHOTO_BASE_URL + item.id + PHOTO_URL_SUFFIX,
            memo: '',
            thumb: ''
          };
        });
      }

      const state = {
        photos: vault.data.photos,
        activeTab: 'map',
        selectedPref: '東京都',
        selectedDateFilter: null,
        selectedCityFilter: null,
        searchQuery: '',
        yearFilter: 'all',
        repeatOnly: false,
        colorMode: 'album', // 'album' | 'visits'
        boxSort: 'album',
        showEmptyBoxes: false,
        topoData: null,
        mapZoom: null,
        svgSelection: null,
        mainPathGen: null,
        okinawaPathGen: null,
        latestPrefStats: null,
        viewerList: [],
        viewerIndex: 0
      };

      // Legacy HTTP URLs remain available for editing, never for navigation.
      function linkAttribute(value) {
        try {
          const url = new URL(value);
          if (url.protocol === 'https:' && !url.username && !url.password)
            return 'href="' + escapeHtml(url.href) + '"';
        } catch {}
        return 'aria-disabled="true" title="旧リンクを編集してHTTPSに変更してください"';
      }

      function escapeHtml(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function formatJpDate(dateStr) {
        if (!dateStr) return '日付不明';
        const parts = dateStr.split('-');
        if (parts.length !== 3) return dateStr;
        return `${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日`;
      }

      function formatShortDate(dateStr) {
        if (!dateStr) return '';
        const parts = dateStr.split('-');
        if (parts.length !== 3) return dateStr;
        return `${parts[0]}/${Number(parts[1])}/${Number(parts[2])}`;
      }

      function showToast(msg) {
        const el = document.getElementById('toast');
        el.textContent = msg;
        el.classList.remove('hidden');
        clearTimeout(showToast._timer);
        showToast._timer = setTimeout(() => {
          el.classList.add('hidden');
        }, 3000);
      }

      function isFilterActive() {
        return Boolean(state.searchQuery.trim() || state.yearFilter !== 'all' || state.repeatOnly);
      }

      function getFilteredPhotos() {
        const q = state.searchQuery.trim().toLowerCase();
        return state.photos.filter((p) => {
          if (state.yearFilter !== 'all' && (!p.date || !p.date.startsWith(state.yearFilter))) {
            return false;
          }
          if (q) {
            const hay = `${p.pref} ${p.city} ${p.spot} ${p.memo} ${p.date}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
      }

      function buildPrefStats(photos) {
        const map = {};
        for (const pref of ALL_PREFECTURES) {
          map[pref] = {
            pref,
            photos: [],
            datesSet: new Set(),
            cities: Object.create(null),
            albumCount: getAlbumTotalCount(pref)
          };
        }
        const unknown = [];
        for (const p of photos) {
          if (!p.pref || p.pref === '場所不明' || !map[p.pref]) {
            unknown.push(p);
            continue;
          }
          const entry = map[p.pref];
          entry.photos.push(p);
          if (p.date) entry.datesSet.add(p.date);
          const cityKey = p.city || p.spot || 'その他';
          if (!entry.cities[cityKey]) {
            entry.cities[cityKey] = { name: cityKey, count: 0, datesSet: new Set() };
          }
          entry.cities[cityKey].count += 1;
          if (p.date) entry.cities[cityKey].datesSet.add(p.date);
        }

        for (const pref of ALL_PREFECTURES) {
          const entry = map[pref];
          entry.photos.sort((a, b) => (b.date + (b.timeStr || '')).localeCompare(a.date + (a.timeStr || '')));
          entry.dates = Array.from(entry.datesSet).sort((a, b) => b.localeCompare(a));
          entry.visitCount = entry.dates.length;
          entry.isRepeat = entry.visitCount >= 2;
          entry.displayCount = isFilterActive() ? entry.photos.length : Math.max(entry.albumCount, entry.photos.length);
          entry.repeatCities = Object.values(entry.cities)
            .map((c) => ({ name: c.name, count: c.count, dates: Array.from(c.datesSet).sort((a, b) => b.localeCompare(a)) }))
            .filter((c) => c.dates.length >= 2)
            .sort((a, b) => b.dates.length - a.dates.length);
        }

        return { prefStats: map, unknownPhotos: unknown };
      }

      function populateYearFilter() {
        const select = document.getElementById('year-filter');
        const current = select.value || 'all';
        const years = Array.from(new Set(state.photos.map((p) => (p.date || '').slice(0, 4)).filter(Boolean)))
          .sort((a, b) => b.localeCompare(a));
        select.innerHTML = '<option value="all">すべての年</option>' +
          years.map((y) => `<option value="${y}">${y}年</option>`).join('');
        select.value = years.includes(current) ? current : 'all';
        state.yearFilter = select.value;
      }

      function populatePrefSelect() {
        const select = document.getElementById('field-pref');
        select.innerHTML = '<option value="場所不明">場所不明（未整理ボックス）</option>' +
          ALL_PREFECTURES.map((p) => `<option value="${p}">${p}</option>`).join('');
      }

      function getPrefColor(stat) {
        if (!stat || stat.photos.length === 0) return '#e2e8f0';
        if (state.repeatOnly && !stat.isRepeat) return '#e2e8f0';

        if (state.colorMode === 'visits') {
          const v = stat.visitCount;
          if (v >= 5) return '#c2410c';
          if (v >= 3) return '#ea580c';
          if (v >= 2) return '#fb923c';
          return '#fed7aa';
        }

        // 'album' mode: use real album count when unfiltered, or filtered record count when filtering
        const n = stat.displayCount;
        if (isFilterActive()) {
          if (n >= 10) return '#3730a3';
          if (n >= 4) return '#6366f1';
          return '#a5b4fc';
        }
        if (n >= 50) return '#3730a3';
        if (n >= 20) return '#6366f1';
        return '#a5b4fc';
      }

      function renderLegend() {
        const el = document.getElementById('map-legend');
        if (state.colorMode === 'visits') {
          el.innerHTML = `
            <span class="font-semibold text-slate-700">訪問回数:</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm bg-slate-200 border border-slate-300"></span>未訪問</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm" style="background:#fed7aa"></span>1回</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm" style="background:#fb923c"></span>2回</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm" style="background:#ea580c"></span>3〜4回</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm" style="background:#c2410c"></span>5回以上</span>
          `;
        } else {
          const labels = isFilterActive() ? ['1〜3件', '4〜9件', '10件以上'] : ['1〜19枚', '20〜49枚', '50枚以上'];
          el.innerHTML = `
            <span class="font-semibold text-slate-700">${isFilterActive() ? '一致件数:' : 'アルバム枚数:'}</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm bg-slate-200 border border-slate-300"></span>未訪問</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm" style="background:#a5b4fc"></span>${labels[0]}</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm" style="background:#6366f1"></span>${labels[1]}</span>
            <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-sm" style="background:#3730a3"></span>${labels[2]}</span>
            <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-orange-500"></span>リピート</span>
          `;
        }

        document.querySelectorAll('.color-mode-btn').forEach((btn) => {
          const active = btn.dataset.colorMode === state.colorMode;
          btn.className = 'color-mode-btn px-2.5 py-1 rounded-lg transition ' +
            (active ? 'bg-indigo-600 text-white font-semibold shadow-sm' : 'text-slate-600 hover:text-slate-900 font-medium');
        });
      }

      const EMBEDDED_JAPAN_GEO = window.EMBEDDED_JAPAN_GEO;

      function initMap() {
        const loading = document.getElementById('map-loading');
        const errBox = document.getElementById('map-error');
        try {
          state.topoData = EMBEDDED_JAPAN_GEO;
          loading.classList.add('hidden');
          errBox.classList.add('hidden');
          drawJapanMap(state.latestPrefStats);
        } catch (e) {
          loading.classList.add('hidden');
          errBox.classList.remove('hidden');
          if (window.lucide) lucide.createIcons({ nodes: [errBox] });
        }
      }

      function selectPrefecture(pref, shouldScrollOnMobile = false) {
        state.selectedPref = pref;
        state.selectedDateFilter = null;
        state.selectedCityFilter = null;
        renderAll();
        if (shouldScrollOnMobile && window.innerWidth < 1024) {
          const panel = document.getElementById('pref-box-panel');
          if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }

      function attachPrefInteraction(selection, container, tooltip) {
        selection
          .on('mouseenter', function (event, d) {
            const name = d.properties.nam_ja;
            const prefStats = state.latestPrefStats || {};
            const st = prefStats[name];
            const albumCount = st ? st.albumCount : 0;
            const recCount = st ? st.photos.length : 0;
            const visits = st ? st.visitCount : 0;
            const latest = st && st.dates.length ? formatJpDate(st.dates[0]) : '未訪問';
            tooltip.innerHTML = `
              <div class="font-bold text-sm mb-0.5">${escapeHtml(name)}</div>
              <div class="text-slate-200">${albumCount > 0 ? `アルバム <span class="font-semibold text-white">${albumCount}枚</span> / ` : ''}記録 <span class="font-semibold text-white">${recCount}件</span></div>
              <div class="text-slate-300 text-[11px] mt-0.5">訪問: ${visits}回 ・ 最新: ${escapeHtml(latest)}</div>
              ${st && st.isRepeat ? '<div class="mt-1 inline-block px-1.5 py-0.5 rounded bg-orange-500 text-white text-[10px] font-bold">リピート訪問</div>' : ''}
            `;
            tooltip.classList.remove('hidden');
          })
          .on('mousemove', function (event) {
            const rect = container.getBoundingClientRect();
            const x = event.clientX - rect.left + 14;
            const y = event.clientY - rect.top - 10;
            tooltip.style.left = Math.min(Math.max(8, x), rect.width - 235) + 'px';
            tooltip.style.top = Math.max(8, y) + 'px';
          })
          .on('mouseleave', function () {
            tooltip.classList.add('hidden');
          })
          .on('click', function (event, d) {
            event.stopPropagation();
            selectPrefecture(d.properties.nam_ja, true);
          });
      }

      function getMainPolygonCentroid(feature, pathGen) {
        if (feature && feature.geometry && feature.geometry.type === 'MultiPolygon') {
          let bestCoords = null;
          let bestArea = -1;
          for (const polyCoords of feature.geometry.coordinates) {
            const polyFeature = { type: 'Feature', geometry: { type: 'Polygon', coordinates: polyCoords } };
            const area = pathGen.area(polyFeature);
            if (area > bestArea) {
              bestArea = area;
              bestCoords = polyCoords;
            }
          }
          if (bestCoords) {
            return pathGen.centroid({ type: 'Feature', geometry: { type: 'Polygon', coordinates: bestCoords } });
          }
        }
        return pathGen.centroid(feature);
      }

      function drawJapanMap(prefStatsInput) {
        if (!state.topoData) return;
        const prefStats = prefStatsInput || state.latestPrefStats || buildPrefStats(getFilteredPhotos()).prefStats;
        const container = document.getElementById('map-wrapper');
        const width = container.clientWidth || 640;
        const height = container.clientHeight || 500;
        const svg = d3.select('#japan-map-svg');
        svg.selectAll('*').remove();
        svg.attr('viewBox', `0 0 ${width} ${height}`);

        const geo = state.topoData;
        const mainFeatures = geo.features.filter((f) => f.properties.nam_ja !== '沖縄県');
        const okinawaFeature = geo.features.find((f) => f.properties.nam_ja === '沖縄県');

        // Fit camera to main Japanese archipelago (Kyushu to Hokkaido), excluding remote Pacific islands
        const mainFitBounds = {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [[128.8, 30.8], [145.9, 45.6]]
          }
        };
        const padTop = 42;
        const padBottom = 46;
        const padSide = width < 500 ? 12 : 24;
        const mainProjection = d3.geoMercator().fitExtent([[padSide, padTop], [width - padSide, height - padBottom]], mainFitBounds);
        const mainPath = d3.geoPath().projection(mainProjection);
        state.mainPathGen = mainPath;

        const g = svg.append('g').attr('class', 'map-group');
        const tooltip = document.getElementById('map-tooltip');

        const mainPaths = g.selectAll('path.pref-path')
          .data(mainFeatures)
          .enter()
          .append('path')
          .attr('class', (d) => 'pref-path' + (d.properties.nam_ja === state.selectedPref ? ' pref-selected' : ''))
          .attr('d', mainPath)
          .attr('fill', (d) => getPrefColor(prefStats[d.properties.nam_ja]))
          .attr('stroke', '#ffffff')
          .attr('stroke-width', 0.85);

        attachPrefInteraction(mainPaths, container, tooltip);

        // Okinawa Inset Box (Top-Left open Sea of Japan area)
        if (okinawaFeature) {
          const insetW = width < 480 ? 86 : 114;
          const insetH = width < 480 ? 70 : 88;
          const insetX = 12;
          const insetY = 46;

          const okinawaFitBounds = {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [[123.5, 24.1], [128.5, 27.1]]
            }
          };
          const okinawaProj = d3.geoMercator().fitExtent(
            [[insetX + 8, insetY + 18], [insetX + insetW - 8, insetY + insetH - 8]],
            okinawaFitBounds
          );
          const okinawaPath = d3.geoPath().projection(okinawaProj);
          state.okinawaPathGen = okinawaPath;

          const insetG = svg.append('g').attr('class', 'okinawa-inset');
          insetG.append('rect')
            .attr('x', insetX)
            .attr('y', insetY)
            .attr('width', insetW)
            .attr('height', insetH)
            .attr('rx', 12)
            .attr('fill', 'rgba(255,255,255,0.82)')
            .attr('stroke', '#cbd5e1')
            .attr('stroke-width', 1)
            .attr('stroke-dasharray', '3,2')
            .style('cursor', 'pointer')
            .on('click', () => selectPrefecture('沖縄県', true));

          insetG.append('text')
            .attr('x', insetX + 8)
            .attr('y', insetY + 14)
            .attr('font-size', '10px')
            .attr('font-weight', '600')
            .attr('fill', '#64748b')
            .style('pointer-events', 'none')
            .text('沖縄県');

          const okPath = insetG.selectAll('path.pref-path')
            .data([okinawaFeature])
            .enter()
            .append('path')
            .attr('class', (d) => 'pref-path' + (d.properties.nam_ja === state.selectedPref ? ' pref-selected' : ''))
            .attr('d', okinawaPath)
            .attr('fill', (d) => getPrefColor(prefStats[d.properties.nam_ja]))
            .attr('stroke', '#ffffff')
            .attr('stroke-width', 0.8);

          attachPrefInteraction(okPath, container, tooltip);
        }

        const zoom = d3.zoom()
          .scaleExtent([1, 7])
          .filter((event) => {
            // Preserve 1-finger vertical page scroll on touch devices when not zoomed in
            if (event.type === 'touchstart' && event.touches && event.touches.length < 2) {
              const t = d3.zoomTransform(svg.node());
              return t.k > 1.05;
            }
            return !event.ctrlKey && !event.button;
          })
          .on('zoom', (event) => {
            g.attr('transform', event.transform);
          });

        svg.call(zoom);
        state.mapZoom = zoom;
        state.svgSelection = svg;

        updateMapDots(prefStats);
      }

      function updateMapDots(prefStats) {
        if (!state.svgSelection || !state.topoData || !state.mainPathGen) return;
        const svg = state.svgSelection;
        const g = svg.select('g.map-group');
        g.selectAll('circle.visit-dot').remove();

        const mainFeatures = state.topoData.features.filter((f) => f.properties.nam_ja !== '沖縄県');
        const visitedMain = mainFeatures.filter((f) => {
          const st = prefStats[f.properties.nam_ja];
          if (!st || st.photos.length === 0) return false;
          if (state.repeatOnly && !st.isRepeat) return false;
          return true;
        });

        g.selectAll('circle.visit-dot')
          .data(visitedMain)
          .enter()
          .append('circle')
          .attr('class', 'visit-dot pointer-events-none')
          .attr('cx', (d) => getMainPolygonCentroid(d, state.mainPathGen)[0])
          .attr('cy', (d) => getMainPolygonCentroid(d, state.mainPathGen)[1])
          .attr('r', (d) => (prefStats[d.properties.nam_ja].isRepeat ? 4.8 : 3))
          .attr('fill', (d) => (prefStats[d.properties.nam_ja].isRepeat ? '#f97316' : '#ffffff'))
          .attr('stroke', (d) => (prefStats[d.properties.nam_ja].isRepeat ? '#ffffff' : '#312e81'))
          .attr('stroke-width', 1.4);

        const insetG = svg.select('g.okinawa-inset');
        if (!insetG.empty() && state.okinawaPathGen) {
          insetG.selectAll('circle.visit-dot').remove();
          const okFeat = state.topoData.features.find((f) => f.properties.nam_ja === '沖縄県');
          const st = okFeat ? prefStats['沖縄県'] : null;
          if (okFeat && st && st.photos.length > 0 && (!state.repeatOnly || st.isRepeat)) {
            const [cx, cy] = getMainPolygonCentroid(okFeat, state.okinawaPathGen);
            insetG.append('circle')
              .attr('class', 'visit-dot pointer-events-none')
              .attr('cx', cx)
              .attr('cy', cy)
              .attr('r', st.isRepeat ? 4.5 : 3)
              .attr('fill', st.isRepeat ? '#f97316' : '#ffffff')
              .attr('stroke', st.isRepeat ? '#ffffff' : '#312e81')
              .attr('stroke-width', 1.4);
          }
        }
      }

      function updateMapColors(prefStats) {
        if (!state.svgSelection || !state.topoData) return;
        const svg = state.svgSelection;
        svg.selectAll('path.pref-path')
          .attr('class', (d) => 'pref-path' + (d.properties.nam_ja === state.selectedPref ? ' pref-selected' : ''))
          .attr('fill', (d) => getPrefColor(prefStats[d.properties.nam_ja]));
        updateMapDots(prefStats);
      }

      function renderQuickPills(prefStats) {
        const container = document.getElementById('quick-pref-pills');
        const visited = ALL_PREFECTURES
          .map((p) => prefStats[p])
          .filter((st) => st.photos.length > 0 && (!state.repeatOnly || st.isRepeat))
          .sort((a, b) => b.displayCount - a.displayCount);

        if (visited.length === 0) {
          container.innerHTML = '<span class="text-xs text-slate-400">条件に一致する都道府県がありません</span>';
          return;
        }
        container.innerHTML = visited.map((st) => {
          const active = st.pref === state.selectedPref;
          const shortPref = st.pref.replace(/[都府県]$/, '');
          return `
            <button type="button" data-jump-pref="${escapeHtml(st.pref)}" class="shrink-0 px-2.5 py-1 rounded-full text-xs font-medium transition inline-flex items-center gap-1 border ${
              active
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
            }">
              ${st.isRepeat ? `<span class="w-1.5 h-1.5 rounded-full ${active ? 'bg-orange-300' : 'bg-orange-500'}"></span>` : ''}
              <span>${escapeHtml(shortPref)}</span>
              <span class="${active ? 'text-indigo-200' : 'text-slate-400'} text-[11px]">${st.displayCount}</span>
            </button>
          `;
        }).join('');

        const activePill = container.querySelector(`[data-jump-pref="${CSS.escape ? CSS.escape(state.selectedPref) : state.selectedPref}"]`);
        if (activePill && activePill.scrollIntoView) {
          activePill.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
      }

      function renderSelectedBox(prefStats) {
        const st = prefStats[state.selectedPref] || {
          pref: state.selectedPref, photos: [], dates: [], visitCount: 0,
          isRepeat: false, repeatCities: [], albumCount: getAlbumTotalCount(state.selectedPref)
        };
        const headerEl = document.getElementById('box-header');
        const timelineWrap = document.getElementById('box-timeline-wrap');
        const listEl = document.getElementById('box-photos-list');
        const prefAlbum = PREF_ALBUMS[st.pref];
        const albumTotal = st.albumCount;
        const visiblePhotos=getCurrentAlbumList('pref');
        const savedCount=pictures(visiblePhotos).length;

        headerEl.innerHTML = `
          <div class="space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-semibold">${escapeHtml(REGION_MAP[st.pref] || '日本')}</span>
                  <h2 class="text-lg font-bold text-slate-900">${escapeHtml(st.pref)}</h2>
                  ${st.isRepeat ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 text-[11px] font-bold"><i data-lucide="repeat" class="w-3 h-3"></i>${st.visitCount}回訪問</span>` : (st.visitCount === 1 ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">1回訪問</span>` : '')}
                </div>
                <p class="text-xs text-slate-500 mt-1">
                  ${albumTotal > 0 ? `県アルバム登録枚数 <strong class="text-slate-700 mx-0.5">${albumTotal}</strong>枚 ・ ` : ''}記録スポット <strong class="text-slate-700">${st.photos.length}</strong>件${st.dates.length ? ` ・ 最新 ${escapeHtml(formatShortDate(st.dates[0]))}` : ''}
                </p>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" data-edit-album="${escapeHtml(st.pref)}" class="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-indigo-700 transition" title="${escapeHtml(st.pref)}のGoogleフォトアルバム設定">
                  <i data-lucide="link" class="w-3.5 h-3.5"></i>
                  <span class="hidden sm:inline">アルバム設定</span>
                </button>
                <button type="button" data-add-to-pref="${escapeHtml(st.pref)}" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-indigo-700 transition" title="${escapeHtml(st.pref)}に写真を追加">
                  <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                  追加
                </button>
              </div>
            </div>

            <button type="button" data-smart-import class="smart-launch">一括取込・フォルダ連携</button>
            <p class="record-counts" data-record-counts>${recordCounts(visiblePhotos)}</p>
            ${state.photos.some(p=>canLink(p,st.pref))?`
              <div class="pv-tools"><button type="button" data-link-setup>地名に写真をつなぐ</button></div>
              <p class="text-xs text-slate-600 mt-2">初回は写真をまとめて選択。つないだ地名から、絞り込みに関係なく${escapeHtml(st.pref)}内の保存写真をスワイプできます。リンクだけの地名は原本を開きます。</p>`:''}
            <div class="pv-tools">
              ${savedCount ? '<button type="button" data-gallery-play>写真を見る（'+savedCount+'枚）</button>':''}
              <button type="button" data-gallery-import>写真をまとめて選ぶ</button>
            </div>
            ${prefAlbum ? `
            <div class="flex flex-wrap gap-3 text-xs text-indigo-600 font-semibold">
              <a ${linkAttribute(prefAlbum.url)} target="_blank" rel="noopener noreferrer">Googleフォトでアルバムを開く（${prefAlbum.count}枚）↗</a>
              ${(prefAlbum.extras||[]).map(ex=>`<a ${linkAttribute(ex.url)} target="_blank" rel="noopener noreferrer">${escapeHtml(ex.label)}（${ex.count}枚）↗</a>`).join('')}
            </div>` : ''}
          </div>
        `;

        // Compact Horizontal Timeline + Clickable Repeat City Filter
        if (st.dates.length > 0) {
          timelineWrap.classList.remove('hidden');
          const dateChips = `
            <button type="button" data-date-chip="" class="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition border ${
              !state.selectedDateFilter
                ? 'bg-slate-800 text-white border-slate-800'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
            }">すべて (${st.photos.length})</button>
          ` + st.dates.map((d) => {
            const cnt = st.photos.filter((p) => p.date === d).length;
            const active = state.selectedDateFilter === d;
            return `
              <button type="button" data-date-chip="${escapeHtml(d)}" class="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium transition border ${
                active
                  ? 'bg-orange-600 text-white border-orange-600 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'
              }">
                ${escapeHtml(formatShortDate(d))} <span class="${active ? 'text-orange-100' : 'text-slate-400'}">(${cnt})</span>
              </button>
            `;
          }).join('');

          const repeatCitiesHtml = st.repeatCities.length > 0
            ? `<div class="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span class="text-[11px] font-semibold text-orange-700 shrink-0">リピート:</span>
                ${st.repeatCities.map((c) => {
                  const active = state.selectedCityFilter === c.name;
                  return `
                    <button type="button" data-city-chip="${escapeHtml(c.name)}" class="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] transition ${
                      active
                        ? 'bg-orange-600 text-white border-orange-600 font-semibold'
                        : 'bg-orange-50/70 text-orange-800 border-orange-200 hover:bg-orange-100'
                    }">
                      <span>${escapeHtml(c.name)}</span>
                      <span class="${active ? 'text-orange-100' : 'text-orange-600'}">${c.dates.length}回</span>
                    </button>
                  `;
                }).join('')}
              </div>`
            : '';

          timelineWrap.innerHTML = `
            <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">${dateChips}</div>
            ${repeatCitiesHtml}
          `;
        } else {
          timelineWrap.classList.add('hidden');
        }

        // Photo / Spot Rows
        if (visiblePhotos.length === 0) {
          listEl.innerHTML = `
            <div class="py-10 text-center space-y-2">
              <div class="w-11 h-11 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <i data-lucide="map-pin-off" class="w-5 h-5"></i>
              </div>
              <p class="text-sm font-semibold text-slate-700">${escapeHtml(st.pref)}はまだ記録がありません</p>
              <p class="text-xs text-slate-500">これから訪れた写真や行きたいメモを「追加」から残せます。</p>
            </div>
          `;
          return;
        }

        const grouped = {};
        for (const p of visiblePhotos) {
          const k = p.date || '日付不明';
          if (!grouped[k]) grouped[k] = [];
          grouped[k].push(p);
        }
        const datesOrdered = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

        listEl.innerHTML = datesOrdered.map((dateKey) => {
          const items = grouped[dateKey];
          return `
            <div class="space-y-1.5">
              <div class="flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-sm py-1 z-10">
                <span class="text-xs font-bold text-slate-700">${escapeHtml(formatJpDate(dateKey))}</span>
                <span class="text-[11px] text-slate-400">${items.length}件</span>
              </div>
              <div class="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden bg-white">
                ${items.map((p) => renderPhotoRow(p, false)).join('')}
              </div>
            </div>
          `;
        }).join('');
      }

      function individualLink(p) {
        if(!/^https:\/\//i.test(p.url) || /[\s\\\x00-\x1f]/.test(p.url))return null;
        try {
          const url=new URL(p.url);
          if(url.protocol==='https:' && !url.username && !url.password && url.hostname)return url;
        } catch {}
        return null;
      }
      function recordCounts(list){
        const saved=pictures(list).length;
        const linked=list.filter(p=>!cover(p) && individualLink(p)).length;
        return '表示中　保存写真 '+saved+'枚 ・ リンクのみ '+linked+'件 ・ 写真未登録 '+(list.filter(x=>!cover(x)).length-linked)+'件';
      }
      function renderPhotoRow(p, showPrefBadge = false) {
        const savedFrames=(p.frames?.length||0)+(p.thumb?1:0);p={...p,thumb:cover(p)};
        const id=escapeHtml(p.id), url=individualLink(p);
        const link=url ? 'href="'+escapeHtml(url.href)+'"' : '';
        const direct=!p.thumb && !!link;
        const outside='target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"';
        const action=direct ? 'data-original-photo="'+id+'" '+link+' '+outside :
          p.thumb ? 'type="button" data-preview-photo="'+id+'" data-preview-scope="'+(showPrefBadge?'unknown':'pref')+'"' :
          'type="button" data-attach-photo="'+id+'"';
        const label=direct ? (url.hostname==='photos.google.com'?'Googleフォトで開く ↗':'外部リンクを開く ↗') :
          p.thumb ? (p.frames?.length?'写真を見る（'+savedFrames+'枚）':showPrefBadge?'写真を見る':'写真を見る ・ 同じ都道府県の保存分') : '写真を選ぶ';
        return `
          <div class="record-row flex items-center gap-2.5 px-3 py-2.5 hover:bg-slate-50/90 transition group">
            <${direct?'a':'button'} ${action} class="flex items-center gap-2.5 flex-1 min-w-0 text-left">
              ${p.thumb
                ? `<img src="${escapeHtml(p.thumb)}" alt="${escapeHtml(p.spot)}" class="w-10 h-10 rounded-lg object-cover shrink-0 border border-slate-200" />`
                : `<div class="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white flex items-center justify-center shrink-0 transition">
                    <i data-lucide="camera" class="w-4 h-4"></i>
                  </div>`
              }
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  ${showPrefBadge ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0">${escapeHtml(p.pref)}</span>` : ''}
                  <h4 class="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-indigo-700 truncate transition">${escapeHtml(p.spot || p.city || '名称未設定')}</h4>
                </div>
                <p class="text-[11px] text-slate-500 truncate mt-0.5">
                  ${escapeHtml(p.city || p.pref)}${p.timeStr ? ' ・ ' + escapeHtml(p.timeStr) : ''}${showPrefBadge && p.date ? ' ・ ' + escapeHtml(formatShortDate(p.date)) : ''}
                </p>
                ${p.memo ? `<p class="text-[11px] text-slate-600 truncate mt-0.5">📝 ${escapeHtml(p.memo)}</p>` : ''}
                <span class="record-action">${label}</span>
              </div>
            </${direct?'a':'button'}>

            <div class="record-options flex items-center gap-0.5 shrink-0">
              ${direct ? `<button type="button" class="record-attach" data-attach-photo="${id}" aria-label="この記録に写真をひもづける">ひもづけ</button>` : ''}
              ${link && p.thumb ? `
                <a ${link} ${outside} class="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 transition" title="元の写真を開く" aria-label="元の写真を開く">
                  <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
                </a>
              ` : ''}
              <button type="button" data-edit-photo="${escapeHtml(p.id)}" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition" title="編集・ボックス移動" aria-label="編集">
                <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          </div>
        `;
      }

      function renderRegionProgress(prefStats) {
        const container = document.getElementById('region-progress-grid');
        const byRegion = {};
        for (const r of REGION_ORDER) byRegion[r] = { total: 0, visited: 0 };
        for (const pref of ALL_PREFECTURES) {
          const r = REGION_MAP[pref];
          byRegion[r].total += 1;
          if (prefStats[pref].photos.length > 0) byRegion[r].visited += 1;
        }
        container.innerHTML = REGION_ORDER.map((r) => {
          const { total, visited } = byRegion[r];
          const pct = Math.round((visited / total) * 100);
          const complete = visited === total;
          return `
            <div class="rounded-xl border ${complete ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-100 bg-slate-50/70'} px-2.5 py-2">
              <div class="flex items-center justify-between text-[11px] mb-1">
                <span class="font-semibold ${complete ? 'text-emerald-800' : 'text-slate-700'} truncate">${escapeHtml(r)}</span>
                <span class="font-bold ${complete ? 'text-emerald-700' : 'text-slate-500'}">${visited}/${total}</span>
              </div>
              <div class="h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                <div class="h-full rounded-full ${complete ? 'bg-emerald-500' : 'bg-indigo-500'}" style="width:${pct}%"></div>
              </div>
            </div>
          `;
        }).join('');
      }

      function renderBoxesGrid(prefStats) {
        renderRegionProgress(prefStats);
        const grid = document.getElementById('boxes-grid');
        let list = ALL_PREFECTURES.map((p) => prefStats[p]);
        if (!state.showEmptyBoxes) {
          list = list.filter((st) => st.photos.length > 0);
        }
        if (state.repeatOnly) {
          list = list.filter((st) => st.isRepeat);
        }

        if (state.boxSort === 'visits') {
          list.sort((a, b) => b.visitCount - a.visitCount || b.displayCount - a.displayCount);
        } else if (state.boxSort === 'latest') {
          list.sort((a, b) => (b.dates[0] || '').localeCompare(a.dates[0] || '') || b.displayCount - a.displayCount);
        } else if (state.boxSort === 'north') {
          list.sort((a, b) => ALL_PREFECTURES.indexOf(a.pref) - ALL_PREFECTURES.indexOf(b.pref));
        } else {
          list.sort((a, b) => b.displayCount - a.displayCount || b.visitCount - a.visitCount || ALL_PREFECTURES.indexOf(a.pref) - ALL_PREFECTURES.indexOf(b.pref));
        }

        if (list.length === 0) {
          grid.innerHTML = '<div class="col-span-full bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">条件に一致する都道府県ボックスがありません。</div>';
          return;
        }

        grid.innerHTML = list.map((st) => {
          const spots = Array.from(new Set(st.photos.map((p) => p.spot))).slice(0, 4);
          const prefAlbum = PREF_ALBUMS[st.pref];
          const albumTotal = st.albumCount;
          return `
            <div class="bg-white rounded-2xl border ${st.photos.length > 0 ? 'border-slate-200 hover:border-indigo-300' : 'border-dashed border-slate-200 bg-slate-50/50'} p-4 shadow-sm transition flex flex-col justify-between gap-3">
              <div>
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <span class="text-[11px] font-semibold text-slate-400">${escapeHtml(REGION_MAP[st.pref])}</span>
                    <h3 class="text-base font-bold text-slate-900">${escapeHtml(st.pref)}</h3>
                  </div>
                  <div class="flex items-center gap-1.5">
                    ${st.isRepeat ? `<span class="px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 text-[11px] font-bold">${st.visitCount}回</span>` : ''}
                    <span class="px-2.5 py-0.5 rounded-full ${st.displayCount > 0 ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'} text-xs font-bold">${albumTotal > 0 ? `全${albumTotal}枚` : `${st.photos.length}件`}</span>
                  </div>
                </div>

                ${st.dates.length > 0 ? `
                  <p class="text-[11px] text-slate-500 mt-2">
                    最新訪問: <span class="font-medium text-slate-700">${escapeHtml(formatJpDate(st.dates[0]))}</span>${st.dates.length > 1 ? ` ほか${st.dates.length - 1}日` : ''}
                  </p>
                ` : '<p class="text-xs text-slate-400 mt-2.5">まだ写真が登録されていません</p>'}

                ${spots.length > 0 ? `
                  <div class="mt-2.5 flex flex-wrap gap-1">
                    ${spots.map((sp) => `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px]">${escapeHtml(sp)}</span>`).join('')}
                  </div>
                ` : ''}
              </div>

              <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                <div class="flex items-center gap-2.5 flex-wrap">
                  ${prefAlbum ? `<a ${linkAttribute(prefAlbum.url)} target="_blank" rel="noopener noreferrer" class="text-xs font-bold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1"><i data-lucide="images" class="w-3.5 h-3.5"></i>アルバム(${prefAlbum.count})</a>${Array.isArray(prefAlbum.extras) ? prefAlbum.extras.map((ex, i) => `<a ${linkAttribute(ex.url)} target="_blank" rel="noopener noreferrer" class="text-xs font-semibold text-indigo-500 hover:text-indigo-700 inline-flex items-center gap-1"><i data-lucide="folder-plus" class="w-3.5 h-3.5"></i>追加${prefAlbum.extras.length > 1 ? (i + 1) : ''}(${ex.count})</a>`).join('') : ''}` : ''}
                </div>
                <div class="flex items-center gap-2.5 ml-auto">
                  <button type="button" data-open-on-map="${escapeHtml(st.pref)}" class="text-xs font-medium text-slate-600 hover:text-indigo-700 inline-flex items-center gap-1">
                    <i data-lucide="map-pin" class="w-3.5 h-3.5"></i>
                    地図
                  </button>
                  <button type="button" data-add-to-pref="${escapeHtml(st.pref)}" class="text-xs font-medium text-slate-500 hover:text-slate-800 inline-flex items-center gap-1">
                    <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                    追加
                  </button>
                </div>
              </div>
            </div>
          `;
        }).join('');
      }

      function renderUnknownView(unknownPhotos) {
        const albumsGrid = document.getElementById('unknown-albums-grid');
        albumsGrid.innerHTML = UNKNOWN_AND_OVERSEAS_ALBUMS.map((a) => `
          <a ${linkAttribute(a.url)} target="_blank" rel="noopener noreferrer" class="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl ${a.kind === 'overseas' ? 'bg-teal-600 hover:bg-teal-700' : 'bg-indigo-600 hover:bg-indigo-700'} text-white text-xs font-bold shadow-sm transition">
            <span class="flex items-center gap-1.5 min-w-0">
              <i data-lucide="${a.kind === 'overseas' ? 'globe' : 'images'}" class="w-3.5 h-3.5 shrink-0"></i>
              <span class="truncate">${escapeHtml(a.label)}（${a.count}枚）</span>
            </span>
            <i data-lucide="external-link" class="w-3.5 h-3.5 opacity-80 shrink-0"></i>
          </a>
        `).join('');

        document.getElementById('unknown-memo-count').textContent = `${unknownPhotos.length}件`;
        const container = document.getElementById('unknown-list');
        const summary='<p class="record-counts col-span-full" data-record-counts>'+recordCounts(unknownPhotos)+'</p>';
        if (unknownPhotos.length === 0) {
          container.innerHTML = summary+`
            <div class="col-span-full bg-white rounded-2xl border border-dashed border-slate-200 p-8 text-center space-y-1.5">
              <p class="text-sm font-semibold text-slate-700">条件に一致する場所不明メモはありません</p>
              <p class="text-xs text-slate-500">場所が分からない写真が見つかったら「場所不明を追加」から一時保管できます。</p>
            </div>
          `;
          return;
        }
        container.innerHTML = summary+unknownPhotos.map((p) => `
          <div class="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            ${renderPhotoRow(p, true)}
          </div>
        `).join('');
      }

      function renderStats(filtered, prefStats, unknownPhotos) {
        const visitedPrefs = ALL_PREFECTURES.filter((p) => prefStats[p].photos.length > 0);
        const repeatPrefs = visitedPrefs.filter((p) => prefStats[p].isRepeat);
        const allDays = new Set(filtered.map((p) => p.date).filter(Boolean));

        document.getElementById('stat-photos').textContent = String(filtered.length);
        document.getElementById('stat-prefs').textContent = String(visitedPrefs.length);
        document.getElementById('stat-repeats').textContent = String(repeatPrefs.length);
        document.getElementById('stat-days').textContent = String(allDays.size);

        // Header overall progress (always based on all photos)
        const allStats = isFilterActive() ? buildPrefStats(state.photos).prefStats : prefStats;
        const totalVisited = ALL_PREFECTURES.filter((p) => allStats[p].photos.length > 0).length;
        document.getElementById('header-pref-count').textContent = String(totalVisited);
        document.getElementById('header-pref-bar').style.width = `${Math.round((totalVisited / 47) * 100)}%`;
        document.getElementById('header-album-total').textContent = String(getTotalDomesticAlbumPhotos());

        document.getElementById('unknown-badge-desktop').textContent = String(unknownPhotos.length);
        document.getElementById('unknown-badge-mobile').textContent = String(unknownPhotos.length);

        document.getElementById('btn-clear-filters').classList.toggle('hidden', !isFilterActive());
        document.getElementById('search-clear').classList.toggle('hidden', !state.searchQuery);
      }

      function renderTabs() {
        document.querySelectorAll('.tab-btn').forEach((btn) => {
          const isActive = btn.dataset.tab === state.activeTab;
          btn.className = 'tab-btn px-3 py-1 rounded-lg text-xs transition flex items-center gap-1.5 ' +
            (isActive ? 'bg-white text-indigo-700 font-semibold shadow-sm' : 'text-slate-600 hover:text-slate-900 font-medium');
        });
        document.querySelectorAll('.tab-btn-mobile').forEach((btn) => {
          const isActive = btn.dataset.tab === state.activeTab;
          btn.className = 'tab-btn-mobile flex-1 flex flex-col items-center gap-0.5 py-1 rounded-xl text-[11px] transition relative ' +
            (isActive ? 'text-indigo-700 bg-indigo-50 font-bold' : 'text-slate-500 font-medium');
        });
        document.getElementById('view-map').classList.toggle('hidden', state.activeTab !== 'map');
        document.getElementById('view-boxes').classList.toggle('hidden', state.activeTab !== 'boxes');
        document.getElementById('view-unknown').classList.toggle('hidden', state.activeTab !== 'unknown');
      }

      function updateRepeatToggleUI() {
        const btn = document.getElementById('repeat-toggle');
        btn.className = state.repeatOnly
          ? 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-orange-400 bg-orange-50 text-xs sm:text-sm font-semibold text-orange-700 shadow-sm transition'
          : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 shadow-sm transition';
      }

      function renderAll() {
        const filtered = getFilteredPhotos();
        const { prefStats, unknownPhotos } = buildPrefStats(filtered);
        state.latestPrefStats = prefStats;

        renderTabs();
        renderStats(filtered, prefStats, unknownPhotos);
        updateRepeatToggleUI();

        if (state.activeTab === 'map') {
          renderLegend();
          renderQuickPills(prefStats);
          renderSelectedBox(prefStats);
          updateMapColors(prefStats);
        } else if (state.activeTab === 'boxes') {
          renderBoxesGrid(prefStats);
        } else if (state.activeTab === 'unknown') {
          renderUnknownView(unknownPhotos);
        }

        if (window.lucide) lucide.createIcons();
      }

      // Modal & Thumbnail Resize Helpers
      let pendingThumbDataUrl = '';

      function updateThumbPreviewUI() {
        const wrap = document.getElementById('field-thumb-preview');
        const img = document.getElementById('field-thumb-img');
        if (pendingThumbDataUrl) {
          img.src = pendingThumbDataUrl;
          wrap.classList.remove('hidden');
        } else {
          img.src = '';
          wrap.classList.add('hidden');
        }
      }

      function resizeImageToDataUrl(file, maxSize = 480, quality = 0.78) {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (ev) => {
            const img = new Image();
            img.onload = () => {
              try {
              let w = img.width;
              let h = img.height;
              if (w > maxSize || h > maxSize) {
                if (w >= h) {
                  h = Math.round((h * maxSize) / w);
                  w = maxSize;
                } else {
                  w = Math.round((w * maxSize) / h);
                  h = maxSize;
                }
              }
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, w, h);
              resolve(canvas.toDataURL('image/jpeg', quality));
              } catch(error){reject(error);}
            };
            img.onerror = reject;
            img.src = String(ev.target.result || '');
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      }

      function openPhotoModal(options = {}) {
        ++photoToken;
        photoPending = false;
        photoShare = options.share || null;
        const modal = document.getElementById('photo-modal');
        const titleEl = document.getElementById('modal-title');
        const deleteBtn = document.getElementById('modal-delete');
        const idEl = document.getElementById('field-id');
        const prefEl = document.getElementById('field-pref');
        const dateEl = document.getElementById('field-date');
        const cityEl = document.getElementById('field-city');
        const spotEl = document.getElementById('field-spot');
        const urlEl = document.getElementById('field-url');
        const memoEl = document.getElementById('field-memo');
        const fileEl = document.getElementById('field-file');

        fileEl.value = '';
        pendingThumbDataUrl = '';

        if (options.photo) {
          const p = options.photo;
          titleEl.textContent = '場所・メモを編集 / ボックス移動';
          idEl.value = p.id;
          prefEl.value = ALL_PREFECTURES.includes(p.pref) ? p.pref : '場所不明';
          dateEl.value = p.date || todayStr();
          cityEl.value = p.city || '';
          spotEl.value = p.spot || '';
          urlEl.value = p.url || '';
          memoEl.value = p.memo || '';
          pendingThumbDataUrl = p.thumb || '';
          deleteBtn.classList.remove('hidden');
        } else {
          titleEl.textContent = '写真をボックスに追加';
          idEl.value = '';
          prefEl.value = options.defaultPref || state.selectedPref || '東京都';
          dateEl.value = todayStr();
          cityEl.value = '';
          spotEl.value = '';
          urlEl.value = '';
          memoEl.value = '';
          deleteBtn.classList.add('hidden');
        }

        updateThumbPreviewUI();
        modal.classList.remove('hidden');
        if (window.lucide) lucide.createIcons({ nodes: [modal] });
      }

      function closePhotoModal() {
        ++photoToken;
        photoShare = null;
        photoPending = false;
        byId('field-file').value = '';
        byId('photo-modal').classList.add('hidden');
      }

      function getCurrentAlbumList(scope) {
        const filtered = getFilteredPhotos();
        const { prefStats, unknownPhotos } = buildPrefStats(filtered);
        if (scope === 'unknown') return unknownPhotos;
        const st = prefStats[state.selectedPref];
        if (!st) return [];
        let list = st.photos;
        if (state.selectedDateFilter) list = list.filter((p) => p.date === state.selectedDateFilter);
        if (state.selectedCityFilter) list = list.filter((p) => (p.city || p.spot || 'その他') === state.selectedCityFilter);
        return list;
      }

      const viewer=byId('preview-modal');
      let gesture=null;
      const cover=p=>p?.thumb || p?.frames?.[0]?.thumb;
      const pictures=list=>list.flatMap(({frames,...p})=>[
        ...(p.thumb?[p]:[]), ...(frames||[]).map(f=>({...p,...f}))
      ]);
      function openFromPlace(target){
        const list=pictures(state.photos.filter(p=>p.pref===target.pref))
          .sort((a,b)=>((b.date||'')+(b.timeStr||'')).localeCompare((a.date||'')+(a.timeStr||'')));
        openAlbumViewer(list,list.findIndex(p=>p.id===target.id));
      }
      function openAlbumViewer(list,startIndex=0) {
        const selected=list[startIndex];
        if(!cover(selected))return;
        state.viewerList=pictures(list);
        state.viewerIndex=state.viewerList.findIndex(x=>x.id===selected.id && (!selected.hash || x.hash===selected.hash));
        if(!viewer.open){
          viewer.classList.remove('hidden');
          viewer.showModal();
        }
        renderAlbumSlide();
      }
      function stepAlbum(delta){
        const n=state.viewerIndex+delta;
        if(!viewer.open || !state.viewerList[n])return;
        state.viewerIndex=n;
        renderAlbumSlide();
      }
      function renderAlbumSlide(){
        const list=state.viewerList,i=state.viewerIndex,p=list[i];
        if(!p)return;
        gesture=null;
        const place=[...new Set([p.pref,p.city].filter(Boolean))].join(' ・ ') || '撮影場所不明';
        const spot=p.spot && ![p.pref,p.city].includes(p.spot) && !/\.(jpe?g|png|webp|heic|avif)$/i.test(p.spot)?p.spot:'';
        const day=(p.timeStr?'':'記録日 ')+(p.date?formatJpDate(p.date):'日付不明')+'  '+(p.timeStr||'時刻不明');
        byId('preview-title').textContent=place;
        const meta=byId('preview-meta'),detail=document.createElement('span');
        detail.className='pv-detail';
        detail.textContent=spot;
        meta.replaceChildren(day,detail);
        byId('preview-title').title=place;
        byId('preview-title').scrollLeft=0;
        byId('preview-counter').textContent=(i+1)+' / '+list.length;
        const caption=byId('preview-caption');
        caption.textContent=[p.rawLoc && !p.city && !spot?p.rawLoc:'',p.memo].filter(Boolean).join(' ・ ');
        caption.hidden=!caption.textContent;
        caption.scrollTop=0;
        byId('preview-prev').disabled=i===0;
        byId('preview-next').disabled=i===list.length-1;
        const ext=byId('preview-external');
        ext.hidden=true;
        ext.removeAttribute('href');
        const original=individualLink(p);
        if(original){
          ext.textContent=p.hash?'記録のリンク ↗':'元の写真 ↗';
          ext.href=original.href;
          ext.hidden=false;
        }
        const body=byId('preview-body');
        body.style.transform='';
        body.replaceChildren();
        const strip=byId('preview-filmstrip');
        strip.replaceChildren();
        {
          const img=new Image();
          img.alt=place+' '+spot+' '+day;
          img.draggable=false;
          img.onerror=()=>{
            if(img.parentNode!==body)return;
            body.textContent='保存写真を読み込めません。'+(ext.hidden?'':'「元の写真」を開くか、')+'「場所を編集」から写真を選び直せます。';
          };
          img.src=p.thumb;
          body.append(img);
          const first=Math.max(0,Math.min(i-3,list.length-7));
          for(let k=first;k<Math.min(list.length,first+7);k++){
            const button=document.createElement('button'), small=new Image(), item=list[k];
            button.type='button';
            button.dataset.filmstripIdx=String(k);
            button.setAttribute('aria-label',(k+1)+'枚目 '+[item.pref,item.city,item.spot].filter(Boolean).join(' '));
            button.setAttribute('aria-current',String(i===k));
            small.alt='';
            small.src=item.thumb;
            button.append(small);
            strip.append(button);
          }
        }
      }
      function clearViewer(){
        gesture=null;
        viewer.classList.add('hidden');
        byId('preview-body').replaceChildren();
        byId('preview-filmstrip').replaceChildren();
        byId('preview-external').removeAttribute('href');
        state.viewerList=[];
      }
      function closePreviewModal(){
        if(viewer.open)viewer.close();
        clearViewer();
      }
      viewer.addEventListener('close',()=>{if(!viewer.open)clearViewer();});
      viewer.addEventListener('cancel',e=>{e.preventDefault();closePreviewModal();});
      // Event Listeners
      function switchTab(tab) {
        state.activeTab = tab;
        renderAll();
        if (state.activeTab === 'map' && state.topoData) {
          setTimeout(() => drawJapanMap(state.latestPrefStats), 30);
        }
      }

      document.querySelectorAll('[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
      });

      document.querySelectorAll('.color-mode-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.colorMode = btn.dataset.colorMode;
          renderLegend();
          updateMapColors(state.latestPrefStats);
        });
      });

      // Dropdown menu
      const moreBtn = document.getElementById('btn-more-menu');
      const moreDropdown = document.getElementById('more-menu-dropdown');
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isHidden = moreDropdown.classList.toggle('hidden');
        moreBtn.setAttribute('aria-expanded', String(!isHidden));
      });
      document.addEventListener('click', () => {
        if (!moreDropdown.classList.contains('hidden')) {
          moreDropdown.classList.add('hidden');
          moreBtn.setAttribute('aria-expanded', 'false');
        }
      });

      document.getElementById('search-input').addEventListener('input', (e) => {
        state.searchQuery = e.target.value;
        state.selectedDateFilter = null;
        state.selectedCityFilter = null;
        renderAll();
      });

      document.getElementById('search-clear').addEventListener('click', () => {
        state.searchQuery = '';
        document.getElementById('search-input').value = '';
        renderAll();
      });

      document.getElementById('year-filter').addEventListener('change', (e) => {
        state.yearFilter = e.target.value;
        state.selectedDateFilter = null;
        state.selectedCityFilter = null;
        renderAll();
      });

      document.getElementById('repeat-toggle').addEventListener('click', () => {
        state.repeatOnly = !state.repeatOnly;
        renderAll();
      });

      document.getElementById('btn-clear-filters').addEventListener('click', () => {
        state.searchQuery = '';
        state.yearFilter = 'all';
        state.repeatOnly = false;
        state.selectedDateFilter = null;
        state.selectedCityFilter = null;
        document.getElementById('search-input').value = '';
        document.getElementById('year-filter').value = 'all';
        renderAll();
      });

      document.getElementById('box-sort').addEventListener('change', (e) => {
        state.boxSort = e.target.value;
        renderAll();
      });

      document.getElementById('show-empty-boxes').addEventListener('change', (e) => {
        state.showEmptyBoxes = e.target.checked;
        renderAll();
      });

      document.getElementById('btn-open-add').addEventListener('click', () => {
        openPhotoModal({ defaultPref: state.activeTab === 'unknown' ? '場所不明' : state.selectedPref });
      });

      document.getElementById('btn-add-unknown').addEventListener('click', () => {
        openPhotoModal({ defaultPref: '場所不明' });
      });

      document.getElementById('modal-close').addEventListener('click', closePhotoModal);
      document.getElementById('modal-cancel').addEventListener('click', closePhotoModal);
      document.getElementById('photo-modal').addEventListener('click', (e) => {
        if (e.target.id === 'photo-modal') closePhotoModal();
      });

      document.getElementById('field-thumb-remove').addEventListener('click', () => {
        ++photoToken;
        photoPending = false;
        pendingThumbDataUrl = '';
        document.getElementById('field-file').value = '';
        updateThumbPreviewUI();
      });

      document.getElementById('field-file').addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const ticket = ++photoToken;
        photoPending = true;
        try {
          const preview = await resizeImageToDataUrl(file, 480, 0.78);
          if (ticket !== photoToken) return;
          pendingThumbDataUrl = preview;

          updateThumbPreviewUI();

          if (window.PhotoExifGeo) {
            const buf = await file.arrayBuffer();
            if (ticket !== photoToken) return;
            const exif = window.PhotoExifGeo.extractExifFromArrayBuffer(buf);
            const notes = [];
            if (exif.date) {
              document.getElementById('field-date').value = exif.date;
              notes.push(exif.date);
            }
            if (exif.lat !== null && exif.lon !== null) {
              const detectedPref = window.PhotoExifGeo.findPrefectureFromCoords(exif.lat, exif.lon, EMBEDDED_JAPAN_GEO);
              if (detectedPref && detectedPref !== '場所不明') {
                document.getElementById('field-pref').value = detectedPref;
                notes.push(detectedPref);
              }

            }
            if (notes.length > 0) {
              showToast(`📍 写真から自動入力: ${notes.join('・')}`);
            }
          }
        } catch (err) {
          if (ticket === photoToken) showToast('画像の読み込みに失敗しました');
        } finally {
          if (ticket === photoToken) photoPending = false;
        }

      });

      document.getElementById('preview-close').addEventListener('click', closePreviewModal);
      document.getElementById('preview-prev').addEventListener('click', () => stepAlbum(-1));
      document.getElementById('preview-next').addEventListener('click', () => stepAlbum(1));
      document.getElementById('preview-edit-btn').addEventListener('click', () => {
        const current = state.viewerList[state.viewerIndex];
        if (!current) return;
        closePreviewModal();
        openPhotoModal({ photo: state.photos.find(x=>x.id===current.id) });
      });

      document.getElementById('preview-modal').addEventListener('click', (e) => {
        if (e.target.id === 'preview-modal') {
          closePreviewModal();
          return;
        }
        const stripBtn = e.target.closest('[data-filmstrip-idx]');
        if (stripBtn) {
          state.viewerIndex = Number(stripBtn.dataset.filmstripIdx);
          renderAlbumSlide();
        }
      });

      // Transform only the image. Keep the location and time anchored during a gesture.
      (function setupSwipe(){
        const stage=byId('preview-stage'),body=byId('preview-body');
        // A tap following a drag may not synthesize click. Handle a short
        // single touch on the arrow once, leaving keyboard and mouse to click.
        let tap=null;
        viewer.addEventListener('touchstart',e=>{
          const arrow=e.target.closest('#preview-prev,#preview-next');
          const first=e.touches[0];
          tap=arrow && !arrow.disabled && e.touches.length===1
            ? {arrow,id:first.identifier,x:first.clientX,y:first.clientY} : null;
        },{passive:true});
        viewer.addEventListener('touchcancel',()=>{tap=null;},{passive:true});
        viewer.addEventListener('touchend',e=>{
          const a=tap;
          tap=null;
          if(!a || !e.cancelable || e.touches.length)return;
          const end=e.changedTouches[0];
          if(!end || end.identifier!==a.id)return;
          e.preventDefault();
          if(Math.hypot(end.clientX-a.x,end.clientY-a.y)<12 && !a.arrow.disabled)a.arrow.click();
        },{passive:false});
        function reset(){
          gesture=null;
          body.style.transform='';
        }
        viewer.addEventListener('pointerdown',e=>{
          if(!e.isPrimary)reset();
        },true);
        stage.addEventListener('pointerdown',e=>{
          if(!e.isPrimary || gesture){reset();return;}
          if(e.button!==0 || e.target.closest('a,button') || state.viewerList.length<2)return;
          gesture={id:e.pointerId,x:e.clientX,y:e.clientY};
          stage.setPointerCapture(e.pointerId);
        });
        stage.addEventListener('pointermove',e=>{
          if(gesture?.id!==e.pointerId)return;
          const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
          if(Math.abs(dy)>14 && Math.abs(dy)>Math.abs(dx)){reset();return;}
          if(Math.abs(dx)>8)body.style.transform='translateX('+Math.round(dx*.45)+'px)';
        });
        stage.addEventListener('pointerup',e=>{
          if(gesture?.id!==e.pointerId)return;
          const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
          reset();
          if(Math.abs(dx)>=38 && Math.abs(dx)>Math.abs(dy)*1.35)stepAlbum(dx<0?1:-1);
        });
        for(const name of ['pointercancel','lostpointercapture']){
          stage.addEventListener(name,e=>{if(gesture?.id===e.pointerId)reset();});
        }
      })();
      // Keyboard shortcuts
      document.addEventListener('keydown', (e) => {
        if (busy) return;
        const previewModal = document.getElementById('preview-modal');
        const photoModal = document.getElementById('photo-modal');
        if (!photoModal.classList.contains('hidden') && e.key === 'Escape') {
          closePhotoModal();
          return;
        }
        if (previewModal.classList.contains('hidden')) return;
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepAlbum(1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepAlbum(-1);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closePreviewModal();
        }
      });

      document.getElementById('photo-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const existingId = document.getElementById('field-id').value;
        const pref = document.getElementById('field-pref').value;
        const date = document.getElementById('field-date').value;
        const city = document.getElementById('field-city').value.trim();
        const spot = document.getElementById('field-spot').value.trim();
        const url = document.getElementById('field-url').value.trim();
        const memo = document.getElementById('field-memo').value.trim();

        if (photoPending) return showToast('写真の解析が終わるまでお待ちください');
        transact(async () => {
          const next = vault.data;
          const fields = {pref, date, city, spot, url, memo, thumb: pendingThumbDataUrl};
          if (existingId) {
            const item = next.photos.find(p => p.id === existingId);
            if (!item) throw Error('対象がありません。再読み込みしてください。');
            Object.assign(item, fields);
          } else {
            next.photos.unshift({id: crypto.randomUUID(), ...fields,
              rawLoc: [spot, city, pref].filter(Boolean).join(', '), timeStr: ''});
          }
          await persist(next, '写真の記録を保存しました', () => {
            if (pref !== '場所不明') state.selectedPref = pref;
            closePhotoModal();
          }, photoShare);
        });
      });

      byId('modal-delete').addEventListener('click', () => transact(async () => {
        const id = byId('field-id').value;
        if (!id || !confirm('この記録と関連写真を一覧から外しますか？ 変更前の履歴は残ります。')) return;
        const next = vault.data;
        next.photos = next.photos.filter(p => p.id !== id);
        await persist(next, '記録を一覧から外しました', closePhotoModal);
      }));

      // Delegated clicks
      document.addEventListener('click', (e) => {
        const jumpBtn = e.target.closest('[data-jump-pref]');
        if (jumpBtn) {
          selectPrefecture(jumpBtn.dataset.jumpPref, true);
          return;
        }

        const openMapBtn = e.target.closest('[data-open-on-map]');
        if (openMapBtn) {
          state.selectedPref = openMapBtn.dataset.openOnMap;
          state.selectedDateFilter = null;
          state.selectedCityFilter = null;
          switchTab('map');
          return;
        }

        const addToPrefBtn = e.target.closest('[data-add-to-pref]');
        if (addToPrefBtn) {
          openPhotoModal({ defaultPref: addToPrefBtn.dataset.addToPref });
          return;
        }

        const editAlbumBtn = e.target.closest('[data-edit-album]');
        if (editAlbumBtn) {
          openAlbumModal(editAlbumBtn.dataset.editAlbum);
          return;
        }

        const dateChip = e.target.closest('[data-date-chip]');
        if (dateChip) {
          const val = dateChip.dataset.dateChip;
          state.selectedDateFilter = (val && state.selectedDateFilter !== val) ? val : null;
          renderAll();
          return;
        }

        const cityChip = e.target.closest('[data-city-chip]');
        if (cityChip) {
          const val = cityChip.dataset.cityChip;
          state.selectedCityFilter = (val && state.selectedCityFilter !== val) ? val : null;
          renderAll();
          return;
        }

        if(e.target.closest('[data-gallery-play]')){
          const list=pictures(getCurrentAlbumList('pref'));
          if(list.length)openAlbumViewer(list);
          return;
        }
        if(e.target.closest('[data-link-setup]')){
          const pref=state.selectedPref;
          if(!state.photos.some(p=>canLink(p,pref)))return;
          openBatchImportModal({gallery:pref,linkOnly:true,title:pref+'の地名に写真をつなぐ',
            subtitle:'同じ県の写真をまとめて選び、訪問記録を確認してください。画像はこのブラウザに縮小して保存します。元の写真・リンクはそのままです。'});
          return;
        }
        const attach=e.target.closest('[data-attach-photo]');
        if(attach || e.target.closest('[data-gallery-import]')){
          const current=attach ? state.photos.find(p=>p.id===attach.dataset.attachPhoto) :
            viewer.open ? state.viewerList[state.viewerIndex] : null;
          if(attach && (!current || current.thumb))return;
          const pref=current ? current.pref || '場所不明' : state.selectedPref;
          if(viewer.open)closePreviewModal();
          openBatchImportModal({gallery:pref,focusId:current && !current.thumb ?current.id:null,
            title:attach?'写真をひもづける':'写真を選んで連続表示',
            subtitle:(attach?'保存先で「'+locationLabel(current)+'」を選んでください。':'')+(ALL_PREFECTURES.includes(pref)?'GPSで判定できない写真は「'+pref+'」を仮選択します。':'新規写真には都道府県の指定が必要です。')+'保存するのは閲覧用の縮小画像です。'});
          return;
        }

        const previewBtn = e.target.closest('[data-preview-photo]');
        if (previewBtn) {
          const scope = previewBtn.dataset.previewScope || 'pref';
          if(scope==='pref'){
            const target=state.photos.find(p=>p.id===previewBtn.dataset.previewPhoto);
            if(cover(target))openFromPlace(target);
            return;
          }
          const list = getCurrentAlbumList(scope);
          const idx = list.findIndex((p) => p.id === previewBtn.dataset.previewPhoto);
          if (idx !== -1) {
            openAlbumViewer(list, idx);
          } else {
            const target = state.photos.find((p) => p.id === previewBtn.dataset.previewPhoto);
            if (target) openAlbumViewer([target], 0);
          }
          return;
        }

        const editBtn = e.target.closest('[data-edit-photo]');
        if (editBtn) {
          const target = state.photos.find((p) => p.id === editBtn.dataset.editPhoto);
          if (target) openPhotoModal({ photo: target });
        }
      });

      // Zoom controls
      document.getElementById('zoom-in').addEventListener('click', () => {
        if (state.svgSelection && state.mapZoom) {
          state.svgSelection.transition().duration(220).call(state.mapZoom.scaleBy, 1.45);
        }
      });
      document.getElementById('zoom-out').addEventListener('click', () => {
        if (state.svgSelection && state.mapZoom) {
          state.svgSelection.transition().duration(220).call(state.mapZoom.scaleBy, 0.7);
        }
      });
      document.getElementById('zoom-reset').addEventListener('click', () => {
        if (state.svgSelection && state.mapZoom) {
          state.svgSelection.transition().duration(260).call(state.mapZoom.transform, d3.zoomIdentity);
        }
      });

      document.getElementById('btn-retry-map').addEventListener('click', initMap);

      byId('btn-export').onclick = () => transact(async () => {
        if (!confirm('記録・縮小画像・アルバムを暗号化して書き出します。写真原本は含みません。復元には今の合言葉が必要です。')) return;
        const content = await vault.exportFile();
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([content], {type:'application/json'}));
        link.download = '日本写真マップ_' + Date.now() + '.json';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        showToast('ダウンロード先でファイルを確認してください');
      });

      function clearFilters() {
        state.selectedDateFilter = state.selectedCityFilter = null;
        state.searchQuery = byId('search-input').value = '';
        state.yearFilter = byId('year-filter').value = 'all';
        state.repeatOnly = false;
      }

      async function restore(data, label) {
        const next = vault.data;
        const detail = data.legacy ? 'アルバム設定は維持します。' :
          'アルバム設定 ' + Object.keys(next.customAlbums).length + '件 → ' + Object.keys(data.customAlbums).length + '件も置き換えます。';
        if (!confirm(label + 'から写真記録 ' + next.photos.length + '件 → ' + data.photos.length +
          '件に置き換えますか？ ' + detail + ' 現在の版は履歴に残ります。')) return;
        next.photos = data.photos;
        if (!data.legacy) next.customAlbums = data.customAlbums;
        await persist(next, '記録を復元しました', clearFilters);
      }

      byId('btn-import').onclick = () => byId('import-file-input').click();
      byId('import-file-input').onchange = e => {
        const file = e.target.files[0];
        e.target.value = '';
        if (file) transact(async () => restore(await vault.parse(await file.text()), 'バックアップ'));
      };
      byId('btn-history').onclick = () => transact(async () => {
        const versions = await vault.history();
        if (!versions.length) return alert('変更前の履歴はまだありません。');
        const rev = prompt('戻したい版番号を入力してください（新しい順） ' + versions.join('、'));
        if (rev === null) return;
        if (!versions.includes(Number(rev))) throw Error('一覧にある版番号を選んでください。');
        await restore(await vault.read(Number(rev)), '履歴 ' + rev);
      });
      byId('btn-reset').onclick = () => transact(() =>
        restore({photos: buildInitialPhotos(), customAlbums:{}}, '初期データ'));

      // === Batch Photo EXIF GPS Import & Android Web Share Target ===
      let batchImportItems = [];
      let galleryPref='',focusRecord=null;
      let linkOnly=false;
      const canLink=(p,pref)=>!!p && !!p.id && p.pref===pref && !cover(p) && !!individualLink(p);
      function clearApproval(it){
        it.approved=it.accepted=it.prefOK='';
      }
      function recordKey(p){
        return JSON.stringify([p.id,p.date,p.timeStr,p.pref,p.city,p.spot,p.rawLoc,p.url]);
      }
      function draftKey(it){
        return JSON.stringify([it.pref,it.date,it.city,it.spot,it.memo,it.target]);
      }
      function suggestRecords(){
        const chosen=batchImportItems; // Include excluded files so ambiguity never silently disappears.
        for(const it of batchImportItems){
          const same=p=>p.date===it.originalDate && p.timeStr===it.timeStr;
          const hits=it.checked && it.originalDate && it.timeStr ? state.photos.filter(same) : [];
          const only=hits.length===1 && !cover(hits[0]) &&
            chosen.filter(o=>o.originalDate===it.originalDate && o.timeStr===it.timeStr).length===1;
          const hint=only && (!linkOnly || canLink(hits[0],galleryPref)) && (!it.gpsPref || hits[0].pref===it.gpsPref) ? hits[0].id : '';
          if(hint!==it.suggested)clearApproval(it);
          it.suggested=hint;
        }
      }
      const conflict=(it,p)=>Boolean((it.gpsPref && it.gpsPref!==p.pref) ||
        (it.originalDate && it.originalDate!==p.date) || (it.timeStr && it.timeStr!==p.timeStr));
      const locationLabel=p=>[p.pref,p.city,p.spot||p.rawLoc,p.date,p.timeStr].filter(Boolean).join(' ');
      function matchOptions(it,idx){
        const choices=state.photos.filter(p=>linkOnly?canLink(p,galleryPref):!cover(p));
        const picked=choices.find(p=>p.id===it.target);
        const suggestion=choices.find(p=>p.id===it.suggested);
        const rank=p=>p===suggestion?0:p.id===focusRecord?1:p.pref===it.pref?2:3;
        choices.sort((a,b)=>rank(a)-rank(b));
        const option=p=>'<option value="'+escapeHtml(p.id)+'" '+(p===picked?'selected':'')+'>'+
          escapeHtml(locationLabel(p))+'</option>';
        const box=(key,on,caption)=>`<label class="block py-2"><input type="checkbox" data-${key}="${idx}" ${on?'checked':''}> ${caption}</label>`;
        const warn=picked && conflict(it,picked);
        return `<div class="text-xs font-medium text-indigo-700" style="overflow-wrap:anywhere">
          <p>写真　${escapeHtml(it.originalDate?it.originalDate+' '+(it.timeStr||'時刻不明'):'撮影日時不明')} ／ GPS　${escapeHtml(it.gpsPref||'県不明')}</p>
          ${suggestion?`<p data-suggestion="${idx}">候補（${it.gpsPref?'日時と県が一致':'日時のみ一致・県は未確認'}） ${escapeHtml(locationLabel(suggestion))}</p>`:''}
          ${choices.length?`<select aria-label="写真の保存先" data-match="${idx}" class="border rounded-lg p-2 my-1 w-full min-w-0 bg-white"><option value="">${linkOnly?'訪問記録を選択（未選択は保存しません）':'新しい写真として追加'}</option>${choices.map(option).join('')}</select>`:''}
          ${picked?`<p>保存先　${escapeHtml(locationLabel(picked))}</p>
            ${warn?'<div class="text-red-700">写真と記録の日時または県が異なります。'+box('accept-diff',it.accepted,'相違を了承し、記録の情報を使う')+'</div>':''}
            ${box('confirm-match',it.approved,'この記録に画像だけを追加する')}`:
            linkOnly?'<p>候補がない場合も、上の一覧から手動で選べます。</p>':
            `<p>${it.dateEdited?'指定した記録日':it.originalDate?'撮影日を使用':it.fileDate?'記録日はファイル更新日（変更可）':'記録日は取込日（変更可）'}</p>
             ${!ALL_PREFECTURES.includes(it.pref)?'都道府県を選んでください。':!it.gpsPref || it.pref!==it.gpsPref?box('confirm-pref',it.prefOK,(it.gpsPref?'GPSと異なる県':'仮選択')+'「'+escapeHtml(it.pref)+'」で登録する'):''}`}
          </div>`;
      }
      const requiresPref=it=>!it.gpsPref || it.pref!==it.gpsPref;
      function bulkTargets(){
        if(!ALL_PREFECTURES.includes(galleryPref))return [];
        return batchImportItems.filter(it=>it.checked && !it.target && !it.gpsPref &&
          it.pref===galleryPref && it.prefOK!==draftKey(it));
      }
      function availablePairs(){
        return batchImportItems.filter(it=>it.checked && !it.target && !it.manual && it.suggested &&
          !batchImportItems.some(other=>other.target===it.suggested));
      }
      byId('link-apply').onclick=()=>{
        if(!linkOnly || batchPending)return;
        suggestRecords();
        const pairs=availablePairs().map(it=>[it,state.photos.find(p=>p.id===it.suggested)]);
        if(!pairs.length)return;
        const details=pairs.map(([it,p])=>it.fileName+' → '+locationLabel(p)+(it.gpsPref?'':'（県未確認）'));
        if(!confirm('撮影日時が一致した候補です。写真と場所が合っていますか？\n'+details.join('\n')))return;
        for(const [it,p] of pairs){
          it.target=p.id;
          it.approved=recordKey(p);
        }
        renderBatchImportList();
      };
      function updateBulk(){
        const apply=byId('link-apply');
        const total=linkOnly?availablePairs().length:0;
        apply.hidden=!total;
        apply.disabled=batchPending;
        apply.textContent='日時が一致した '+total+'枚をまとめて確認';

        const b=byId('gallery-apply');
        const count=galleryPref && !linkOnly?bulkTargets().length:0;
        b.hidden=!count;
        b.disabled=batchPending;
        b.textContent='新規の仮選択 '+count+'枚に「'+galleryPref+'」を適用';
      }
      byId('gallery-apply').onclick=()=>{
        const items=bulkTargets();
        if(!galleryPref || !items.length || batchPending)return;
        const files=items.map(it=>(batchImportItems.indexOf(it)+1)+'枚目　'+it.fileName).join('\n');
        if(!confirm('次の新規写真 '+items.length+'枚の県を「'+galleryPref+'」に確定しますか？\n'+files))return;
        for(const it of items)it.prefOK=draftKey(it);
        renderBatchImportList();
      };
      async function saveGallery(chosen,next){
        const linking=linkOnly;
        const skipped=batchImportItems.length-chosen.length;
        if(linking){
          const used=new Set();
          for(const it of chosen){
            const hits=next.photos.filter(p=>p.id===it.target);
            if(hits.length!==1 || !canLink(hits[0],galleryPref) || used.has(it.target))
              throw Error('同じ記録には1枚だけつなげます。空いている訪問記録を選んでください。');
            used.add(it.target);
          }
        }
        if(chosen.reduce((size,it)=>size+it.thumb.length,0)>20000000)
          throw Error('選んだ画像の容量が大きいため、枚数を減らして分けて保存してください。');
        const ids=[],seen=new Set(pictures(next.photos).map(p=>p.thumb));
        let duplicates=0;
        for(const it of chosen){
          if(!it.thumb)throw Error('画像を読み込めません。選択し直してください。');
          if(seen.has(it.thumb))duplicates++;
          seen.add(it.thumb);
          if(it.target){
            const old=next.photos.find(p=>p.id===it.target);
            if(!old || cover(old))
              throw Error('同じ記録への重複や画像の上書きはできません。保存先を確認してください。');
            const key=recordKey(old);
            if(it.approved!==key || (conflict(it,old) && it.accepted!==key)){
              clearApproval(it);
              renderBatchImportList();
              throw Error(it.fileName+' の保存先・日時・撮影地を確認してください。相違がある場合は個別の了承が必要です。');
            }
            old.thumb=it.thumb;
            ids.push(old.id);
          }else{
            if(!ALL_PREFECTURES.includes(it.pref))throw Error(it.fileName+' の都道府県を選択してください。場所不明は通常の写真取込で登録できます。');
            if(requiresPref(it) && it.prefOK!==draftKey(it))
              throw Error(it.fileName+' の仮選択の県または変更後の県を確認してください。');
            const id=crypto.randomUUID(),pref=it.pref||'場所不明',city=it.city.trim(),spot=it.spot.trim();
            if(!it.date)throw Error('記録日を入力してください。');
            next.photos.push({id,pref,city,spot,date:it.date,timeStr:it.timeStr||'',memo:it.memo.trim(),thumb:it.thumb,url:/^https:\/\/\S+$/i.test(it.memo.trim())?it.memo.trim():'',
              rawLoc:[pref,city].filter(Boolean).join(' ')});
            ids.push(id);
          }
        }
        const pairs=chosen.filter(i=>i.target).length;
        const message=[linking?'未選択・対象外 '+skipped+'枚は保存しません。':'','既存の記録に画像を追加 '+pairs+'枚、新規 '+(chosen.length-pairs)+'枚。',
          duplicates?'同じ画像の可能性がある写真が'+duplicates+'枚あります。':'',
          '保存先と撮影地を確認しましたか？'].filter(Boolean).join('\n');
        if(!confirm(message))return;
        let complete=false;
        await persist(next,chosen.length+'枚を保存しました',()=>{
          closeBatchImportModal();
          complete=true;
        });
        if(complete){
          const saved=ids.map(id=>state.photos.find(p=>p.id===id)).filter(Boolean)
            .sort((a,b)=>(b.date+(b.timeStr||'')).localeCompare(a.date+(a.timeStr||'')));
          if(linking)openFromPlace(saved[0]);
          else openAlbumViewer(saved);
        }
      }


      function openBatchImportModal(options = {}) {
        ++batchToken;
        batchPending = false;
        batchShare = options.share || null;
        galleryPref=options.gallery||'';
        linkOnly=!!(galleryPref && options.linkOnly && !batchShare);
        focusRecord=options.focusId||null;
        byId('smart-batch').hidden=!!(batchShare||galleryPref);
        byId('batch-import-save').textContent=galleryPref?'保存して見る':'ボックスにまとめて追加';
        byId('batch-import-status').classList.add('hidden');
        byId('batch-file-input').disabled = !!batchShare;
        byId('batch-file-input').parentElement.hidden = !!batchShare;
        const modal = byId('batch-import-modal');
        document.getElementById('batch-import-title').textContent = options.title || '写真から自動取り込み（GPS・撮影日判定）';
        document.getElementById('batch-import-subtitle').textContent = options.subtitle || '都道府県・撮影日は端末内で判定します。写真原本は別に保管してください。';
        if (!options.keepItems) {
          batchImportItems = [];
          document.getElementById('batch-file-input').value = '';
          renderBatchImportList();
        }
        modal.classList.remove('hidden');
        if (window.lucide) lucide.createIcons({ nodes: [modal] });
      }

      function closeBatchImportModal() {
        ++batchToken;
        batchPending = false;
        batchImportItems = [];
        batchShare = null;
        galleryPref='';focusRecord=null;linkOnly=false;
        byId('batch-import-list').replaceChildren();
        byId('batch-import-modal').classList.add('hidden');
      }

      function renderBatchImportList() {
        const listEl = document.getElementById('batch-import-list');
        const summaryEl = document.getElementById('batch-import-summary');
        const saveBtn = document.getElementById('batch-import-save');

        updateBulk();
        const selectedCount = batchImportItems.filter((it) => it.checked).length;
        saveBtn.disabled = batchPending || selectedCount === 0;
        summaryEl.textContent = batchImportItems.length > 0
          ? `${selectedCount} / ${batchImportItems.length}枚を選択中`
          : '写真が選択されていません';

        if(linkOnly && batchImportItems.length){
          const n=batchImportItems.filter(it=>it.checked && it.target).length;
          summaryEl.textContent='割当済み '+n+'枚 ・ 保存しない写真 '+(batchImportItems.length-n)+'枚';
          saveBtn.disabled=batchPending || !n;
        }
        if (batchImportItems.length === 0) {
          listEl.innerHTML = '';
          return;
        }

        const prefOptionsHtml = (selected) =>
          (!ALL_PREFECTURES.includes(selected) && selected!=='場所不明'?'<option selected>'+escapeHtml(selected)+'</option>':'')+
          '<option value="場所不明"' + (selected === '場所不明' ? ' selected' : '') + '>場所不明</option>' +
          ALL_PREFECTURES.map((p) => `<option value="${escapeHtml(p)}"${selected === p ? ' selected' : ''}>${escapeHtml(p)}</option>`).join('');

        listEl.innerHTML = batchImportItems.map((it, idx) => `
          <div class="rounded-xl border ${it.checked ? 'border-indigo-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-60'} p-3 flex items-start gap-3 shadow-sm">
            <input type="checkbox" data-batch-check="${idx}" ${it.checked ? 'checked' : ''} class="mt-1 rounded text-indigo-600 focus:ring-indigo-500" />
            ${it.thumb
              ? `<img src="${escapeHtml(it.thumb)}" alt="" class="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0" />`
              : `<div class="w-14 h-14 rounded-lg bg-slate-100 text-slate-400 flex items-center justify-center shrink-0"><i data-lucide="image" class="w-5 h-5"></i></div>`
            }
            <div class="flex-1 min-w-0 space-y-2">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <span class="text-xs font-bold text-slate-800 truncate">${escapeHtml(it.fileName)}</span>
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${it.hasGps ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}">
                  ${it.hasGps ? `📍 GPS判定 (${it.lat.toFixed(3)}, ${it.lon.toFixed(3)})` : 'GPSなし（手動選択可）'}
                </span>
              </div>
              ${galleryPref?matchOptions(it,idx):''}
              <div ${(linkOnly||it.target)?'hidden':''} class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <select data-batch-pref="${idx}" class="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white">${prefOptionsHtml(it.pref)}</select>
                <input type="date" data-batch-date="${idx}" value="${escapeHtml(it.date)}" class="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white" />
                <input type="text" data-batch-city="${idx}" value="${escapeHtml(it.city)}" placeholder="市区町村" class="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white" />
                <input type="text" data-batch-spot="${idx}" value="${escapeHtml(it.spot)}" placeholder="スポット名" class="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white" />
              </div>
              <input ${(linkOnly||it.target)?'hidden':''} type="text" data-batch-memo="${idx}" value="${escapeHtml(it.memo)}" placeholder="メモ・GoogleフォトURL（任意）" class="w-full px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white" />
            </div>
          </div>
        `).join('');
        if (window.lucide) lucide.createIcons({ nodes: [listEl] });
      }

      async function processBatchFiles(files, sharedMeta = null) {
        const token = ++batchToken;
        batchPending = true;
        updateBulk();
        byId('batch-import-save').disabled = true;
        const statusEl = byId('batch-import-status');
        try {
          statusEl.textContent = `${files.length}枚の写真を解析中（GPS・撮影日を読み取っています）...`;
          statusEl.classList.remove('hidden');

          const parsedList = [];
          for (const file of files) {
            let exif = { date: '', timeStr: '', lat: null, lon: null };
            try {
              if (window.PhotoExifGeo) {
                const buf = await file.arrayBuffer();
                exif = window.PhotoExifGeo.extractExifFromArrayBuffer(buf,Boolean(galleryPref));
              }
            } catch (e) {}

            let thumb = '';
            try {
              thumb = await resizeImageToDataUrl(file, galleryPref?1280:480, galleryPref ? .82 : .76);
              if(galleryPref && thumb.length>480000)thumb=await resizeImageToDataUrl(file,960,.74);
              if (!thumb.startsWith('data:image/')) throw Error();
            } catch {
              if (token === batchToken) statusEl.textContent = (linkOnly?file.name+' の':'')+'画像を読み込めませんでした。今回の選択分は登録せず、共有データも残しました。JPEGなどでお試しください。';
              return;
            }
            if (token !== batchToken) return;
            const fallbackDate = file.lastModified
              ? toJstParts(new Date(file.lastModified).toISOString()).dateStr
              : todayStr();
            const hasGps = Number.isFinite(exif.lat) && Number.isFinite(exif.lon);
            let pref = '場所不明';
            let city = '';

            if (hasGps && window.PhotoExifGeo) {
              pref = window.PhotoExifGeo.findPrefectureFromCoords(exif.lat, exif.lon, EMBEDDED_JAPAN_GEO,Boolean(galleryPref));

            }

            const cleanBaseName = String(file.name || '写真').replace(/\.[^.]+$/, '');
            const gpsPref=ALL_PREFECTURES.includes(pref)?pref:'';
            if(galleryPref && !gpsPref)pref=ALL_PREFECTURES.includes(galleryPref)?galleryPref:'場所不明';
            parsedList.push({
              originalDate:exif.date||'',gpsPref,fileDate:!!file.lastModified,
              target:'',

              checked: true,
              fileName: file.name || '写真',
              pref,
              date: exif.date || fallbackDate,
              timeStr: exif.timeStr || '',
              city,
              spot: galleryPref ? '' : city || (sharedMeta && sharedMeta.title) || cleanBaseName,
              url: (sharedMeta && sharedMeta.url) || '',
              memo: (sharedMeta && sharedMeta.text) || '',
              thumb,
              hasGps,
              lat: exif.lat,
              lon: exif.lon
            });
          }

          if (token !== batchToken) return;
          batchImportItems = batchImportItems.concat(parsedList);
          if(galleryPref)suggestRecords();
          const gpsCount = parsedList.filter((it) => it.hasGps && it.pref !== '場所不明').length;

          statusEl.textContent = gpsCount > 0
            ? `📍 ${parsedList.length}枚中 ${gpsCount}枚の撮影都道府県をGPSから自動判定しました！（内容を確認して「まとめて追加」を押してください）`
            : `${parsedList.length}枚を読み込みました。GPS情報がない写真は都道府県を選んで追加できます。`;

          if(linkOnly){
            for(const it of batchImportItems)clearApproval(it);
            statusEl.textContent='撮影日時が一致する候補を確認するか、写真ごとに訪問記録を選んでください。追加で写真を選ぶと再確認が必要です。';
          }else if(galleryPref)statusEl.textContent='写真ごとに保存先を選んでください。新規の仮選択はまとめて確定できます。';
        } catch {
          if (token === batchToken) statusEl.textContent = '解析に失敗しました。もう一度選択してください。';
        } finally {
          if (token === batchToken) {
            batchPending = false;
            renderBatchImportList();
          }
        }
      }

      document.getElementById('btn-open-batch-import').addEventListener('click', () => openBatchImportModal());
      document.getElementById('batch-import-close').addEventListener('click', closeBatchImportModal);
      document.getElementById('batch-import-cancel').addEventListener('click', closeBatchImportModal);
      document.getElementById('batch-import-modal').addEventListener('click', (e) => {
        if (e.target.id === 'batch-import-modal') closeBatchImportModal();
      });

      document.getElementById('batch-file-input').addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;
        e.target.value = '';
        await processBatchFiles(files);

      });

      document.getElementById('batch-import-list').addEventListener('input', (e) => {
        const el = e.target;
        const d=el.dataset;
        const row=d.batchCity??d.batchSpot??d.batchMemo??d.batchDate??d.batchPref;
        if(galleryPref && row!==undefined){
          clearApproval(batchImportItems[Number(row)]);
          const check=byId('batch-import-list').querySelector('[data-confirm-pref="'+row+'"]');
          if(check)check.checked=false;
        }
        if (el.dataset.batchPref !== undefined) batchImportItems[Number(el.dataset.batchPref)].pref = el.value;
        if (el.dataset.batchDate !== undefined) batchImportItems[Number(el.dataset.batchDate)].date = el.value;
        if (el.dataset.batchCity !== undefined) batchImportItems[Number(el.dataset.batchCity)].city = el.value;
        if (el.dataset.batchSpot !== undefined) batchImportItems[Number(el.dataset.batchSpot)].spot = el.value;
        if (el.dataset.batchMemo !== undefined) batchImportItems[Number(el.dataset.batchMemo)].memo = el.value;
        if(galleryPref && row!==undefined)updateBulk();
      });

      document.getElementById('batch-import-list').addEventListener('change', (e) => {
        const el = e.target;
        if(galleryPref){
          const d=el.dataset;
          const index=d.match??d.batchPref??d.batchDate??d.batchCheck??d.confirmMatch??d.confirmPref??d.acceptDiff;
          if(index===undefined)return;
          const it=batchImportItems[Number(index)];
          const p=it.target && state.photos.find(r=>r.id===it.target);
          if(d.confirmMatch!==undefined || d.acceptDiff!==undefined || d.confirmPref!==undefined){
            if(d.confirmMatch!==undefined)it.approved=el.checked && p ? recordKey(p) : '';
            if(d.acceptDiff!==undefined)it.accepted=el.checked && p ? recordKey(p) : '';
            if(d.confirmPref!==undefined)it.prefOK=el.checked ? draftKey(it) : '';
            updateBulk();
            return;
          }
          clearApproval(it);
          if(d.batchCheck!==undefined)it.checked=el.checked;
          if(d.match!==undefined){it.target=el.value;it.manual=true;}
          if(d.batchPref!==undefined)it.pref=el.value;
          if(d.batchDate!==undefined){it.date=el.value;it.dateEdited=true;}
          suggestRecords();
          renderBatchImportList();
          return;
        }
        if (el.dataset.batchCheck !== undefined) {
          batchImportItems[Number(el.dataset.batchCheck)].checked = el.checked;
          renderBatchImportList();
        }
      });

      byId('batch-import-save').onclick = () => transact(async () => {
        const chosen = batchImportItems.filter(it => it.checked && (!linkOnly || it.target));
        if (!chosen.length || batchPending) return;
        if (batchShare && chosen.length !== batchImportItems.length) {
          throw Error('共有分は全件を登録してください。キャンセルすると共有一覧に残ります。');
        }
        const next = vault.data;

        if(galleryPref){await saveGallery(chosen,next);return;}
        let lastPref = state.selectedPref;
        chosen.forEach((it, i) => {
          const pref = it.pref || '場所不明';
          if (pref !== '場所不明') lastPref = pref;
          const memoVal = (it.memo || '').trim();
          const urlFromMemo = /^https:\/\/\S+$/i.test(memoVal) ? memoVal : '';
          next.photos.unshift({
            id: crypto.randomUUID(),

            pref,
            city: (it.city || '').trim(),
            spot: (it.spot || it.city || it.fileName || '写真').trim(),
            rawLoc: [it.spot, it.city, pref].filter(Boolean).join(', '),
            date: it.date || todayStr(),
            timeStr: it.timeStr || '',
            url: it.url || urlFromMemo,
            memo: urlFromMemo && !it.url ? '' : memoVal,
            thumb: it.thumb || ''
          });
        });

        await persist(next, chosen.length + '件を登録しました', () => {
          state.selectedPref = lastPref;
          state.selectedDateFilter = state.selectedCityFilter = null;
          closeBatchImportModal();
        }, batchShare);
      });

      async function pendingShares(auto) {
        const received = new Set(vault.data.receipts);
        const ids = await Inbox.list();
        const pending = [];
        for (const id of ids) {
          if (received.has(id)) { if (manual || !auto) await Inbox.done(id); }
          else pending.push(id);
        }
        if (!pending.length) {
          if (!auto) alert('未登録の共有はありません。');
          return;
        }
        if (auto && !sharedLaunch) {
          showToast('未登録の共有があります。データ管理メニューから開けます。');
          return;
        }
        history.replaceState(null,'',location.pathname);
        const choice = prompt('未登録の共有 ' + pending.length + '件。開く番号を入力してください（1〜' +
          pending.length + '）。登録までは一時ファイルが端末に暗号化されずに残ります。','1');
        if (choice === null) return;
        const id = pending[Number(choice)-1];
        if (!id) throw Error('一覧にある番号を入力してください。');
        const meta = await Inbox.read(id);
        if (!meta) throw Error('別の画面で処理された可能性があります。共有一覧を確認してください。');
        if (meta.url && !/^https:\/\//i.test(meta.url)) {
          meta.text = [meta.text, meta.url].filter(Boolean).join(' ');
          meta.url = '';
        }
        if (meta.files?.length) {
          openBatchImportModal({share:id, title:'共有された写真', subtitle:'撮影場所は端末内だけで判定します。'});
          // Let the user cancel while images are being decoded.
          void processBatchFiles(meta.files, meta);
        } else if (meta.url || meta.text) {
          openPhotoModal({share:id});
          byId('field-url').value = meta.url || '';
          byId('field-memo').value = meta.text || '';
          byId('field-spot').value = meta.title || '';
        } else throw Error('受取内容を確認できません。一時データは保持しました。');
      }
      byId('btn-inbox').onclick = () => transact(() => pendingShares(false));

      // === In-App Prefecture Album Editor ===
      let editingAlbumExtras = [];

      function renderAlbumExtrasInputs() {
        const wrap = document.getElementById('album-extras-list');
        if (editingAlbumExtras.length === 0) {
          wrap.innerHTML = '<p class="text-[11px] text-slate-400">追加サブアルバムはありません</p>';
          return;
        }
        wrap.innerHTML = editingAlbumExtras.map((ex, idx) => `
          <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5">
            <div class="flex items-center gap-1.5">
              <input type="text" data-extra-label="${idx}" value="${escapeHtml(ex.label || '')}" placeholder="ラベル（例: 2026年追加分）" class="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white" />
              <input type="number" min="0" data-extra-count="${idx}" value="${Number(ex.count) || 0}" placeholder="枚数" class="w-16 px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white" />
              <button type="button" data-extra-remove="${idx}" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="削除">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
            <input type="url" data-extra-url="${idx}" value="${escapeHtml(ex.url || '')}" placeholder="https://photos.google.com/album/..." class="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white" />
          </div>
        `).join('');
        if (window.lucide) lucide.createIcons({ nodes: [wrap] });
      }

      function openAlbumModal(pref) {
        const modal = document.getElementById('album-modal');
        const current = PREF_ALBUMS[pref] || { title: `【${pref}】アルバム`, url: '', count: 0, extras: [] };
        document.getElementById('album-modal-title').textContent = `${pref}のGoogleフォト アルバム設定`;
        document.getElementById('album-field-pref').value = pref;
        document.getElementById('album-field-url').value = current.url || '';
        document.getElementById('album-field-title').value = current.title || '';
        document.getElementById('album-field-count').value = Number(current.count) || 0;
        editingAlbumExtras = Array.isArray(current.extras) ? current.extras.map((x) => ({ ...x })) : [];
        renderAlbumExtrasInputs();
        modal.classList.remove('hidden');
        if (window.lucide) lucide.createIcons({ nodes: [modal] });
      }

      function closeAlbumModal() {
        document.getElementById('album-modal').classList.add('hidden');
      }

      document.getElementById('album-modal-close').addEventListener('click', closeAlbumModal);
      document.getElementById('album-modal-cancel').addEventListener('click', closeAlbumModal);
      document.getElementById('album-modal').addEventListener('click', (e) => {
        if (e.target.id === 'album-modal') closeAlbumModal();
      });

      document.getElementById('album-add-extra').addEventListener('click', () => {
        editingAlbumExtras.push({ label: '追加アルバム', count: 0, url: '' });
        renderAlbumExtrasInputs();
      });

      document.getElementById('album-extras-list').addEventListener('input', (e) => {
        const el = e.target;
        if (el.dataset.extraLabel !== undefined) editingAlbumExtras[Number(el.dataset.extraLabel)].label = el.value;
        if (el.dataset.extraCount !== undefined) editingAlbumExtras[Number(el.dataset.extraCount)].count = Number(el.value) || 0;
        if (el.dataset.extraUrl !== undefined) editingAlbumExtras[Number(el.dataset.extraUrl)].url = el.value;
      });

      document.getElementById('album-extras-list').addEventListener('click', (e) => {
        const rm = e.target.closest('[data-extra-remove]');
        if (!rm) return;
        editingAlbumExtras.splice(Number(rm.dataset.extraRemove), 1);
        renderAlbumExtrasInputs();
      });

      document.getElementById('album-reset-default').addEventListener('click', () => {
        const pref = document.getElementById('album-field-pref').value;
        transact(async () => {
          const next = vault.data;
          delete next.customAlbums[pref];
          await persist(next, 'アルバムを初期設定に戻しました', closeAlbumModal);
        });

      });

      document.getElementById('album-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const pref = document.getElementById('album-field-pref').value;
        const url = document.getElementById('album-field-url').value.trim();
        const title = document.getElementById('album-field-title').value.trim() || `【${pref}】アルバム`;
        const count = Number(document.getElementById('album-field-count').value) || 0;
        const cleanExtras = editingAlbumExtras
          .map((x) => ({ label: (x.label || '追加アルバム').trim(), count: Number(x.count) || 0, url: (x.url || '').trim() }))
          .filter((x) => x.url);

        transact(async () => {
          const next = vault.data;
          next.customAlbums[pref] = url ? {title, url, count, extras:cleanExtras} : null;
          await persist(next, 'アルバムを保存しました', closeAlbumModal);
        });

      });

      // Resize handling
      let resizeTimer;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          if (state.activeTab === 'map' && state.topoData) drawJapanMap(state.latestPrefStats);
        }, 180);
      });

      // Boot
      populatePrefSelect();
      populateYearFilter();
      renderAll();
      try{
        await vault.verify(true);
        if(!sameVersion())throw Error();
      }catch{vault.close();throw Error('状態が変わりました。再読み込みしてください。')}
      BrowserLogin.bind(vault);
      byId('opening')?.remove();
      lockScreen.hidden=true;
      lockScreen.classList.add('hidden');
      document.body.classList.remove('locked');
      initMap();
      SmartImport.bind({
        toast:showToast,prefs:ALL_PREFECTURES, records:()=>state.photos, selected:()=>state.selectedPref,
        ready:()=>!busy && !photoPending && !batchPending && !batchShare && BrowserLogin.live(),
        closeBatch:closeBatchImportModal, resize:resizeImageToDataUrl,
        save:(groups,done)=>transact(async()=>{
          const next=vault.data;
          for(const g of groups){
            let p=next.photos.find(x=>x.id===g.id);
            if(!p){
              if(!g.fresh)throw Error('記録が変更されました。再確認してください。');
              p={id:g.id,pref:g.pref,city:g.city,spot:g.city||g.pref,date:g.date,timeStr:g.frames[0].timeStr,
                memo:'',url:'',thumb:'',rawLoc:''};
              next.photos.push(p);
            }else if(g.fresh || p.pref!==g.pref || p.date!==g.date || p.city!==g.city)throw Error('保存先を再確認してください。');
            (p.frames??=[]).push(...g.frames);
          }
          await persist(next,'写真を保存しました',()=>{
            done();
            state.selectedPref=groups[0].pref;
            state.selectedDateFilter=null;
            openFromPlace(state.photos.find(p=>p.id===groups[0].id));
          });
        })
      });
      transact(() => pendingShares(true)).then(()=>SmartImport.resume());
    
  }

  const workerReady=()=>!sw?.controller || sw.controller===verified;
  async function offerDevice(pass,token,sameVersion){
    const dialog=byId('device-dialog'),start=byId('device-start'),skip=byId('device-skip');
    try {
      await new Promise(resolve=>{
        let running=false,id=null,finished=false;
        const abort=new AbortController();
        const current=()=>!finished && dialog.open && sameVersion();
        start.disabled=skip.disabled=false;
        start.textContent='パスキーを登録する';
        function finish(message){
          if(finished)return;
          finished=true;
          pass='';
          id=null;
          start.onclick=skip.onclick=dialog.oncancel=dialog.onclose=null;
          abort.abort();
          if(dialog.open)dialog.close();
          resolve();
          if(message)alert(message);
        }
        skip.onclick=()=>finish();
        dialog.oncancel=e=>{e.preventDefault();finish();};
        dialog.onclose=()=>finish();
        start.onclick=async()=>{
          if(running || finished)return;
          running=start.disabled=true;
          start.textContent=id?'確認中…':'登録中…';
          try {
            if(!id){
              const created=await DeviceUnlock.create(pass,current,abort.signal);
              if(!current()){finish();return;}
              id=created;
              running=start.disabled=false;
              start.textContent='端末認証で確認する';
              start.focus();
              return;
            }
            const saving=DeviceUnlock.enroll(id,pass,token,current,abort.signal);
            pass='';
            await saving;
            finish('設定しました。次回から「指紋などの端末認証で開く」を押してください。');
          } catch {
            finish('端末認証を設定できませんでした。合言葉で引き続き使えます。端末側にパスキーだけ残ることがあります。');
          }
        };
        dialog.showModal();
      });
    } catch {pass='';alert('端末認証の設定を省略します。合言葉で開けます。');}
    finally {pass='';}
  }
  // Restore only an explicitly authorized sign-in.
  async function initUnlockFlow() {
    if (window.lucide) lucide.createIcons();

    const passInput = document.getElementById('unlock-pass');
    const toggleBtn = document.getElementById('toggle-pass-vis');

    const errEl = document.getElementById('unlock-error');
    const submitBtn = document.getElementById('unlock-submit');
    const form = document.getElementById('unlock-form');

    toggleBtn.addEventListener('click', () => {
      const isPwd = passInput.type === 'password';
      passInput.type = isPwd ? 'text' : 'password';
    });

    submitBtn.disabled = true;
    let encObj = null;
    try {
      const res = await fetch('./data.enc.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      encObj = await res.json();
      if (!window.BrowserLogin || !window.PhotoVault || !window.Inbox || !window.PhotoExifGeo ||
          !window.EMBEDDED_JAPAN_GEO || !encObj.ct || !encObj.salt || !encObj.iv)
        throw Error('配信ファイルを確認してください。');
      byId('data-status').textContent = '初期ファイル読込済み';
      submitBtn.disabled = true;
    } catch (e) {
      errEl.textContent = '暗号化データの読み込みに失敗しました。再読み込みしてください。';
      errEl.classList.remove('hidden');
      submitBtn.disabled = true;
      byId('opening')?.remove();
      byId('lock-screen').hidden=false;
      byId('local-reload').hidden=false;
      return;
    }

    const opt=byId('device-opt'),quick=byId('device-unlock'),note=byId('device-note');
    const keep=byId('remember-session');
    opt.checked=keep.checked=false;
    keep.onchange=()=>{if(keep.checked)opt.checked=false};
    opt.onchange=()=>{if(opt.checked)keep.checked=false};
    async function refresh(){
      const ok=await window.DeviceUnlock?.available();
      const bound=window.DeviceUnlock?.active();
      quick.hidden=!(ok && bound);
      byId('device-option').hidden=!ok || bound;
      if (!ok || bound) opt.checked=false;
      note.textContent=!ok ? '合言葉で開いてください。' :
        bound ? '登録済みの端末認証も使えます。' : '端末認証の新規登録とログイン継続はどちらか一方を選んでください。';
    }
    let before,source;
    const fail=message=>{errEl.textContent=message;errEl.classList.remove('hidden')};
    function manual(message){
      if(!BrowserLogin.live())return;
      if(message)fail(message);
      keep.checked=opt.checked=false;
      keep.disabled=!navigator.locks || self!==top;
      if(keep.disabled)byId('keep-label').hidden=true;
      submitBtn.disabled=quick.disabled=opt.disabled=passInput.disabled=toggleBtn.disabled=false;
      submitBtn.textContent='日本写真マップを開く';
      BrowserLogin.show();
      void refresh();
    }
    window.addEventListener('storage',()=>{if(!appBooted)void refresh();});
    form.addEventListener('submit',e=>{e.preventDefault();void enter(false)});
    quick.onclick=()=>enter(true);
    function enter(useDevice,resume=false){
      const run=()=>enterProtected(useDevice,resume);
      return navigator.locks ? navigator.locks.request('jpm-release-switch',{mode:'shared'},run) : run();
    }
    async function enterProtected(useDevice,resume){
      if((!resume && submitBtn.disabled)||appBooted||!BrowserLogin.live())return;
      if(pending){
        if(resume)manual('新版を準備しています。');
        else fail('新版が届きました。合言葉欄を空にし、チェックを外して入力を終えると自動更新します。');
        return;
      }
      errEl.classList.add('hidden');
      if(!workerReady()){
        manual('版を確認中です。オンラインで再読み込みしてください。');
        return;
      }
      const controller=sw?.controller;
      const sameVersion=()=>BrowserLogin.live() && workerReady() && sw?.controller===controller;
      const remember=!resume && keep.checked && !keep.disabled;
      const register=!resume && !remember && !useDevice && opt.checked && !byId('device-option').hidden;
      let pass=resume||useDevice?'':passInput.value;
      if(!resume&&!useDevice&&!pass)return;
      operations++;resetIdle();
      passInput.value='';
      passInput.type='password';
      submitBtn.disabled=quick.disabled=opt.disabled=keep.disabled=passInput.disabled=toggleBtn.disabled=true;
      submitBtn.textContent=useDevice?'端末認証中…':'開いています…';
      let opened=false;
      try{
        let device=null;
        if(useDevice){
          const auth=await DeviceUnlock.unlock();
          pass=auth.pass;auth.pass='';
          device={token:auth.token,current:()=>sameVersion() && auth.current()};
        }else if(resume){
          device={token:before.token,current:sameVersion};
        }
        const payload=await decryptPayload(encObj,resume?before.key:pass);
        opened=true;
        if(!sameVersion())throw Error('共有機能の版が変わりました。再読み込みしてください。');
        const request={before,source,remember,resume};
        const opening=bootApp(payload,pass,device,register,sameVersion,request);
        pass='';
        await opening;
        before=null;
      }catch(err){
        if(!BrowserLogin.live())return;
        if(appBooted){byId('local-reload').hidden=false;fail('表示を完了できませんでした。再読み込みしてください。');BrowserLogin.show();return;}
        const message=resume?'ログインを再開できません。もう一度認証してください。':
          useDevice?'端末認証で開けませんでした。再試行するか合言葉で開いてください。':
          !opened?'合言葉または初期データを確認してください。':
          '記録を開けませんでした。 '+(err.message||'端末の保存設定を確認してください。');
        try{before=await PhotoVault.inspect();before.key=null}
        catch{manual('保存領域を確認できません。画面を再読み込みしてください。');submitBtn.disabled=quick.disabled=true;return}
        manual(message);
      }finally{pass='';operations--;resetIdle()}
    }
    try{
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(encObj)));
      source=Array.from(new Uint8Array(digest)).join('.');
      before=await PhotoVault.inspect();
      if(sw?.controller && !workerReady() && !pending){
        for(let i=0;i<50&&!workerReady()&&!pending&&byId('local-reload').hidden;i++)await new Promise(r=>setTimeout(r,100));
      }
      if(before.key && before.source===source && navigator.locks && self===top){
        await enter(false,true);
      }else{
        before.key=null;
        manual(before.stored?'ログイン状態を確認できません。再認証してください。':'');
      }
    }catch{
      fail('保存領域を確認できません。サイトデータは消さずに、このページを再読み込みしてください。');
      byId('local-reload').hidden=false;
      BrowserLogin.show();
    }
  }
  initUnlockFlow().finally(()=>{warm=true;resetIdle()});
})();
