// タブレット動作チェック本体。外部ライブラリなし、ES2017。
(function () {
  'use strict';

  const CACHE = 'fire-check-v2';
  const DB_NAME = 'fire-check';
  const results = {};   // id -> {label, status: 'ok'|'ng'|'wait', detail, group}
  let deferredInstall = null;
  let audioCtx = null;

  // ---------- 表示 ----------
  const LABEL = {
    browser: 'ブラウザー', screen: '画面', standalone: 'アプリとして起動',
    sw_support: 'Service Worker 対応', sw_register: 'Service Worker 登録', sw_control: 'Service Worker の制御',
    cache_api: 'キャッシュ（Cache API）', idb: '学習記録の保存（IndexedDB）', launches: '起動回数',
    offline_launch: 'オフライン起動', storage_est: '使える容量', persisted: '記録の保護（persist）',
    webaudio: 'Web Audio 対応', tts_support: '読み上げ対応', tts_voices: '英語の声',
    install_prompt: 'インストールの案内',
    audio_a: 'A. 音声ファイル（Audio 要素）', audio_b: 'B. Web Audio', audio_c: 'C. 保存した音声（IndexedDB）', audio_d: 'D. 読み上げ（speechSynthesis）',
  };
  const GROUP = {
    audio_a: 'audio', audio_b: 'audio', audio_c: 'audio', audio_d: 'audio',
    persisted: 'store', storage_est: 'store', install_prompt: 'store', standalone: 'store',
  };

  function set(id, status, detail) {
    results[id] = { label: LABEL[id] || id, status: status, detail: detail == null ? '' : String(detail) };
    render(id);
    saveResults();
  }

  function render(id) {
    const r = results[id];
    const table = document.getElementById(GROUP[id] || 'auto');
    let row = document.getElementById('row-' + id);
    if (!row) {
      row = document.createElement('tr');
      row.id = 'row-' + id;
      row.innerHTML = '<td class="name"></td><td class="st"></td><td><div class="detail"></div><div class="ask"></div></td>';
      table.appendChild(row);
    }
    row.querySelector('.name').textContent = r.label;
    const st = row.querySelector('.st');
    st.textContent = r.status === 'ok' ? 'OK' : r.status === 'ng' ? 'NG' : '確認中';
    st.className = 'st ' + r.status;
    row.querySelector('.detail').textContent = r.detail;
  }

  // 「聞こえた？」の問いを行に出す
  function ask(id, detail) {
    set(id, 'wait', detail + '／聞こえましたか？');
    const box = document.querySelector('#row-' + id + ' .ask');
    box.innerHTML = '';
    [['聞こえた', 'ok'], ['聞こえない', 'ng']].forEach(function (pair) {
      const b = document.createElement('button');
      b.textContent = pair[0];
      b.onclick = function () { box.innerHTML = ''; set(id, pair[1], detail + '／' + pair[0]); };
      box.appendChild(b);
    });
  }

  // ---------- IndexedDB ----------
  function openDB() {
    return new Promise(function (resolve, reject) {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        const db = req.result;
        db.createObjectStore('kv');
        db.createObjectStore('launches', { autoIncrement: true });
        db.createObjectStore('blobs');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function tx(db, store, mode, fn) {
    return new Promise(function (resolve, reject) {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then(function (v) { out = v; });
      t.oncomplete = function () { resolve(out); };
      t.onerror = function () { reject(t.error); };
    });
  }
  function reqP(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  let dbPromise = null;
  function db() { return dbPromise || (dbPromise = openDB()); }

  function saveResults() {
    db().then(function (d) {
      return tx(d, 'kv', 'readwrite', function (s) { s.put(JSON.parse(JSON.stringify(results)), 'results'); });
    }).catch(function () {});
  }

  // ---------- 自動チェック ----------
  async function autoChecks() {
    // 前回までの音声の回答などを、何かを書き込む前に読み出して復元する
    let saved = null;
    try {
      const d0 = await db();
      saved = await tx(d0, 'kv', 'readonly', function (s) { return reqP(s.get('results')); });
    } catch (e) { /* 下の idb チェックで報告 */ }
    if (saved) {
      ['audio_a', 'audio_b', 'audio_c', 'audio_d', 'persisted', 'install_prompt'].forEach(function (k) {
        if (saved[k] && saved[k].status !== 'wait') {
          const detail = saved[k].detail.indexOf('（前回の結果）') === 0 ? saved[k].detail : '（前回の結果）' + saved[k].detail;
          set(k, saved[k].status, detail);
        }
      });
    }

    // 環境
    const brands = navigator.userAgentData && navigator.userAgentData.brands
      ? navigator.userAgentData.brands.map(function (b) { return b.brand + ' ' + b.version; }).join(', ') : '';
    set('browser', 'ok', navigator.userAgent + (brands ? '／' + brands : ''));
    set('screen', 'ok', screen.width + '×' + screen.height + '（CSS px）, 表示領域 ' + innerWidth + '×' + innerHeight +
      ', devicePixelRatio ' + devicePixelRatio + ', 向き ' + ((screen.orientation && screen.orientation.type) || '不明'));
    const standalone = matchMedia('(display-mode: standalone)').matches;
    set('standalone', standalone ? 'ok' : 'wait', standalone ? 'アプリの画面で動いている' : 'ブラウザーの中で動いている（Fire では通常こちら）');

    // IndexedDB と起動記録
    try {
      const d = await db();
      const launch = {
        at: new Date().toISOString(),
        online: navigator.onLine,
        controlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
        standalone: standalone,
      };
      await tx(d, 'launches', 'readwrite', function (s) { s.add(launch); });
      const all = await tx(d, 'launches', 'readonly', function (s) { return reqP(s.getAll()); });
      set('idb', 'ok', '書き込みと読み出しができた');
      set('launches', all.length > 1 ? 'ok' : 'wait',
        all.length + ' 回（最初の起動 ' + all[0].at + '）。閉じて開き直したり再起動したりして増えれば、記録が残っている');
      const offline = all.filter(function (l) { return !l.online; });
      if (offline.length) {
        set('offline_launch', 'ok', 'オフラインで ' + offline.length + ' 回起動できた（最新 ' + offline[offline.length - 1].at + '）');
      } else {
        set('offline_launch', 'wait', 'まだオフラインで開いていない（手順5）');
      }
      window.__launches = all;
    } catch (e) {
      set('idb', 'ng', e && e.message ? e.message : e);
    }

    // Service Worker
    if (!('serviceWorker' in navigator)) {
      set('sw_support', 'ng', 'navigator.serviceWorker がない');
      set('sw_register', 'ng', '対応していないため登録できない');
      set('sw_control', 'ng', '対応していない');
    } else {
      set('sw_support', 'ok', '対応している');
      try {
        const reg = await navigator.serviceWorker.register('sw.js');
        set('sw_register', 'ok', 'scope ' + reg.scope);
      } catch (e) {
        set('sw_register', 'ng', e && e.message ? e.message : e);
      }
      if (navigator.serviceWorker.controller) {
        set('sw_control', 'ok', 'このページは Service Worker 経由で読み込まれた');
      } else {
        set('sw_control', 'wait', 'まだ制御されていない。ページを再読み込みしてください（手順2）');
      }
    }

    // Cache API
    if (!('caches' in window)) {
      set('cache_api', 'ng', 'window.caches がない');
    } else {
      try {
        const names = await caches.keys();
        const c = names.indexOf(CACHE) >= 0 ? await caches.open(CACHE) : null;
        const n = c ? (await c.keys()).length : 0;
        set('cache_api', n > 0 ? 'ok' : 'wait', n > 0 ? n + ' 個のファイルがキャッシュ済み' : 'まだキャッシュされていない（再読み込みで入るはず）');
      } catch (e) {
        set('cache_api', 'ng', e && e.message ? e.message : e);
      }
    }

    // 容量と保護
    if (navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        set('storage_est', 'ok', '使用 ' + mb(est.usage) + ' MB／上限の目安 ' + mb(est.quota) + ' MB');
      } catch (e) { set('storage_est', 'ng', e.message || e); }
    } else {
      set('storage_est', 'ng', 'navigator.storage.estimate がない');
    }
    if (navigator.storage && navigator.storage.persisted) {
      const p = await navigator.storage.persisted();
      if (p) set('persisted', 'ok', '保護されている');
      else if (!results.persisted) set('persisted', 'wait', 'まだ保護されていない（ボタンで頼む）');
    } else {
      set('persisted', 'ng', 'navigator.storage.persisted がない');
    }

    // Web Audio と読み上げ
    const AC = window.AudioContext || window.webkitAudioContext;
    set('webaudio', AC ? 'ok' : 'ng', AC ? '対応している' : 'AudioContext がない');
    if (!('speechSynthesis' in window)) {
      set('tts_support', 'ng', 'speechSynthesis がない');
      set('tts_voices', 'ng', '-');
    } else {
      set('tts_support', 'ok', '対応している');
      listVoices();
      speechSynthesis.onvoiceschanged = listVoices;
    }

    // インストールの案内
    if (!results.install_prompt) {
      set('install_prompt', 'wait', 'beforeinstallprompt はまだ来ていない（Fire では来ない見込み）');
    }
  }

  function mb(n) { return n == null ? '?' : (n / 1048576).toFixed(1); }

  function listVoices() {
    const v = speechSynthesis.getVoices();
    const en = v.filter(function (x) { return /^en/i.test(x.lang); });
    set('tts_voices', en.length ? 'ok' : 'wait',
      '全 ' + v.length + ' 個、英語 ' + en.length + ' 個' +
      (en.length ? '：' + en.slice(0, 6).map(function (x) { return x.name + '(' + x.lang + ')'; }).join(', ') : '（あとで出てくることもある）'));
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstall = e;
    document.getElementById('btnInstall').disabled = false;
    set('install_prompt', 'ok', 'インストールの案内を出せる');
  });
  window.addEventListener('appinstalled', function () {
    set('install_prompt', 'ok', 'インストールされた');
  });

  // ---------- 音声 ----------
  function unlockAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  async function testA() {
    unlockAudio();
    try {
      const a = new Audio('test.mp3');
      await a.play();
      ask('audio_a', 'play() は成功');
    } catch (e) {
      set('audio_a', 'ng', 'play() が失敗：' + (e.name || '') + ' ' + (e.message || e));
    }
  }

  async function testB() {
    const ctx = unlockAudio();
    if (!ctx) { set('audio_b', 'ng', 'AudioContext がない'); return; }
    try {
      const buf = await (await fetch('test.mp3')).arrayBuffer();
      const audio = await new Promise(function (res, rej) { ctx.decodeAudioData(buf, res, rej); });
      const src = ctx.createBufferSource();
      src.buffer = audio;
      src.connect(ctx.destination);
      src.start();
      ask('audio_b', 'デコード成功（' + audio.duration.toFixed(2) + ' 秒）、状態 ' + ctx.state);
    } catch (e) {
      set('audio_b', 'ng', 'Web Audio で失敗：' + (e && (e.message || e.name) || e));
    }
  }

  async function testC() {
    unlockAudio();
    try {
      const d = await db();
      let blob = await tx(d, 'blobs', 'readonly', function (s) { return reqP(s.get('test.mp3')); });
      let note = '保存済みの音声を使用';
      if (!blob) {
        const r = await fetch('test.mp3');
        blob = await r.blob();
        await tx(d, 'blobs', 'readwrite', function (s) { s.put(blob, 'test.mp3'); });
        blob = await tx(d, 'blobs', 'readonly', function (s) { return reqP(s.get('test.mp3')); });
        note = 'IndexedDB に保存して読み出した';
      }
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      await a.play();
      ask('audio_c', note + '（' + blob.size + ' バイト）、play() は成功');
    } catch (e) {
      set('audio_c', 'ng', '失敗：' + (e && (e.message || e.name) || e));
    }
  }

  function testD() {
    if (!('speechSynthesis' in window)) { set('audio_d', 'ng', 'speechSynthesis がない'); return; }
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance('Hello. This is a test. Pollution is bad for the earth.');
      u.lang = 'en-US';
      const en = speechSynthesis.getVoices().filter(function (x) { return /^en/i.test(x.lang); });
      if (en.length) u.voice = en.find(function (x) { return /en[-_]US/i.test(x.lang); }) || en[0];
      u.rate = 0.9;
      u.onerror = function (e) { set('audio_d', 'ng', '読み上げエラー：' + (e.error || e)); };
      speechSynthesis.speak(u);
      ask('audio_d', '声：' + (u.voice ? u.voice.name : '既定'));
    } catch (e) {
      set('audio_d', 'ng', e && e.message ? e.message : e);
    }
  }

  // ---------- 保存・インストール ----------
  async function requestPersist() {
    if (!(navigator.storage && navigator.storage.persist)) { set('persisted', 'ng', 'navigator.storage.persist がない'); return; }
    try {
      const granted = await navigator.storage.persist();
      set('persisted', granted ? 'ok' : 'ng', granted ? '保護が認められた' : '保護は認められなかった（ブラウザーが拒否）');
    } catch (e) { set('persisted', 'ng', e.message || e); }
  }

  async function install() {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    const choice = await deferredInstall.userChoice;
    set('install_prompt', choice.outcome === 'accepted' ? 'ok' : 'wait', 'インストールの案内に「' + choice.outcome + '」');
    deferredInstall = null;
  }

  // ---------- レポート ----------
  function buildReport() {
    const out = {
      generatedAt: new Date().toISOString(),
      url: location.href,
      online: navigator.onLine,
      results: {},
      launches: window.__launches || [],
    };
    Object.keys(results).forEach(function (k) { out.results[k] = results[k].status + '｜' + results[k].detail; });
    return JSON.stringify(out, null, 2);
  }

  async function copyReport() {
    const text = buildReport();
    const ta = document.getElementById('report');
    ta.value = text;
    try {
      await navigator.clipboard.writeText(text);
      alertish('コピーしました');
    } catch (e) {
      ta.focus(); ta.select();
      try { document.execCommand('copy'); alertish('コピーしました'); }
      catch (e2) { alertish('自動でコピーできませんでした。下の文字を長押しして全部選択し、コピーしてください'); }
    }
  }

  // ---------- レポートを端末の外へ送る（サーバーには送らない） ----------
  // 送信先はすべて利用者が自分で選ぶ。外部サービスへの自動送信はしない。
  function compactReport() {
    return JSON.stringify(JSON.parse(buildReport()));
  }

  function showReport() {
    const text = buildReport();
    document.getElementById('report').value = text;
    return text;
  }

  function say(msg) {
    document.getElementById('sendMsg').textContent = msg;
  }

  function reportFileName() {
    const d = new Date();
    const p = function (n) { return String(n).padStart(2, '0'); };
    return 'tablet-check-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
  }

  async function shareReport() {
    const text = showReport();
    const title = 'タブレット動作チェックのレポート';
    try {
      let data = { title: title, text: text };
      try {
        const file = new File([text], reportFileName(), { type: 'application/json' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) data = { title: title, text: text, files: [file] };
      } catch (e) { /* File 非対応なら文字だけで共有 */ }
      await navigator.share(data);
      say('共有の画面を開きました');
    } catch (e) {
      if (e && e.name === 'AbortError') { say('共有をやめました'); return; }
      say('共有できませんでした（' + (e && (e.message || e.name) || e) + '）。メールかQRコードを使ってください');
    }
  }

  function mailReport() {
    showReport();
    const body = 'タブレット動作チェックのレポートです。\n\n' + compactReport();
    const href = 'mailto:?subject=' + encodeURIComponent('タブレット動作チェックのレポート') + '&body=' + encodeURIComponent(body);
    say(href.length > 8000
      ? 'メールを開きます。本文が長いため途中で切れることがあります。切れていたらQRコードかファイル保存を使ってください'
      : 'メールアプリを開きます。宛先を入れて送ってください');
    location.href = href;
  }

  function saveReport() {
    const text = showReport();
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = reportFileName();
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      say(a.download + ' を保存しました（「ダウンロード」フォルダーを見てください）');
    } catch (e) {
      say('保存できませんでした（' + (e.message || e) + '）');
    }
  }

  // QRコード：読み取りやすいよう1枚あたり約900バイトに分ける。
  // 複数枚のときは 1枚目から順に読み、文字をそのままつなげると元の JSON になる。
  const QR_CHUNK_BYTES = 900;
  let qrChunks = [];
  let qrIndex = 0;

  function utf8Len(ch) {
    const c = ch.codePointAt(0);
    return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }

  function splitByBytes(text, max) {
    const out = [];
    let cur = '', n = 0;
    for (const ch of text) {
      const len = utf8Len(ch);
      if (n + len > max && cur) { out.push(cur); cur = ''; n = 0; }
      cur += ch; n += len;
    }
    if (cur) out.push(cur);
    return out;
  }

  function drawQr() {
    const qr = qrcode(0, 'L');
    qr.addData(qrChunks[qrIndex], 'Byte');
    qr.make();
    document.getElementById('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
    const many = qrChunks.length > 1;
    document.getElementById('qrNav').hidden = !many;
    document.getElementById('qrPrev').disabled = qrIndex === 0;
    document.getElementById('qrNext').disabled = qrIndex === qrChunks.length - 1;
    document.getElementById('qrLabel').textContent = many
      ? (qrIndex + 1) + ' / ' + qrChunks.length + ' 枚目。スマホやPCのカメラで1枚目から順に読み、読んだ文字をそのままつなげて貼り付けてください'
      : 'スマホやPCのカメラで読み取ってください';
  }

  function showQr() {
    showReport();
    if (typeof qrcode !== 'function') { say('QRコードの部品が読み込めませんでした'); return; }
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    qrChunks = splitByBytes(compactReport(), QR_CHUNK_BYTES);
    qrIndex = 0;
    document.getElementById('qrBox').hidden = false;
    try { drawQr(); say(''); }
    catch (e) { say('QRコードを作れませんでした（' + (e.message || e) + '）'); }
    document.getElementById('qrBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function stepQr(d) {
    qrIndex = Math.max(0, Math.min(qrChunks.length - 1, qrIndex + d));
    drawQr();
  }

  function alertish(msg) {
    const b = document.getElementById('btnReport');
    const old = b.textContent;
    b.textContent = msg;
    setTimeout(function () { b.textContent = old; }, 2500);
  }

  async function resetAll() {
    try {
      if (dbPromise) { (await dbPromise).close(); dbPromise = null; }
      await new Promise(function (res) { const r = indexedDB.deleteDatabase(DB_NAME); r.onsuccess = r.onerror = r.onblocked = res; });
      if ('caches' in window) await caches.delete(CACHE);
      if (navigator.serviceWorker) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(function (r) { return r.unregister(); }));
      }
    } finally {
      location.reload();
    }
  }

  // ---------- 起動 ----------
  function netStatus() {
    document.getElementById('net').textContent = navigator.onLine ? 'オンライン' : 'オフライン';
  }

  document.addEventListener('DOMContentLoaded', function () {
    netStatus();
    window.addEventListener('online', netStatus);
    window.addEventListener('offline', netStatus);
    document.getElementById('btnA').onclick = testA;
    document.getElementById('btnB').onclick = testB;
    document.getElementById('btnC').onclick = testC;
    document.getElementById('btnD').onclick = testD;
    document.getElementById('btnPersist').onclick = requestPersist;
    document.getElementById('btnInstall').onclick = install;
    document.getElementById('btnReport').onclick = copyReport;
    if (navigator.share) {
      const bs = document.getElementById('btnShare');
      bs.hidden = false; bs.onclick = shareReport;
    }
    document.getElementById('btnMail').onclick = mailReport;
    document.getElementById('btnQr').onclick = showQr;
    document.getElementById('btnSave').onclick = saveReport;
    document.getElementById('qrPrev').onclick = function () { stepQr(-1); };
    document.getElementById('qrNext').onclick = function () { stepQr(1); };
    document.getElementById('btnReset').onclick = function () {
      if (confirm('記録とキャッシュを消して最初からやり直しますか？')) resetAll();
    };
    autoChecks().then(function () {
      document.getElementById('report').value = buildReport();
    });
  });
})();
