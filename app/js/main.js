// 画面の切りかえと1日の流れ（ホーム → 今日のぼうけん → けっか）
import * as db from './db.js';
import * as srs from './srs.js';
import * as audio from './audio.js';
import * as M from './modes.js';
import * as K from './kotodama.js';
import { openParent } from './parent.js';
import { esc, ruby, today, addDays, el, sleep } from './util.js';

const app = document.getElementById('app');
const S = srs.state;
let swWaiting = null;
let inRound = false;

// ---------- 起動 ----------
async function boot() {
  registerSW();
  try {
    const res = await fetch('data/words.json');
    const data = await res.json();
    await srs.load(data);
  } catch (e) {
    app.innerHTML = `<div class="screen center"><p>ことばのデータを読みこめませんでした。<br>Wi-Fi につないで、もう一度ひらいてください。</p><p class="small">${esc(e.message)}</p></div>`;
    return;
  }
  await audio.init();
  audio.setRate(S.settings.audioRate || 1);
  await M.initImages();
  if (S.meta.persisted === null && navigator.storage && navigator.storage.persist) {
    try { S.meta.persisted = await navigator.storage.persist(); } catch { S.meta.persisted = false; }
    await srs.saveMeta();
  }
  window.addEventListener('popstate', onBack);
  if (!S.meta.diagnosticDone) showDiagnosticIntro();
  else showHome();
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const check = () => {
      if (reg.waiting && navigator.serviceWorker.controller) { swWaiting = reg.waiting; if (!inRound) showUpdateBanner(); }
    };
    check();
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw && nw.addEventListener('statechange', () => { if (nw.state === 'installed') check(); });
    });
  }).catch(() => { /* Service Worker なしでも遊べる */ });
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
}

function showUpdateBanner() {
  const b = document.querySelector('.update');
  if (b) b.hidden = false;
}

// ---------- 戻るジェスチャー：ぼうけん中は「いちじていし」 ----------
let pauseHandler = null;
function onBack() {
  if (inRound && pauseHandler) { history.pushState({ r: 1 }, ''); pauseHandler(); }
}

// ---------- 初回診断 ----------
function showDiagnosticIntro() {
  app.innerHTML = `<div class="screen center intro">
    <div class="intro-pics">${K.egg()}${K.egg()}${K.egg()}</div>
    <h1>ことだまアイランドへ ようこそ！</h1>
    <p>この島には、<ruby>英語<rt>えいご</rt></ruby>のことばから生まれた「ことだま」がすんでいるよ。<br>さいしょに、どのことばを知っているか <b>ちからだめし</b>（40問）をしよう。</p>
    <p class="small">わからないときは「わからない」をおしてね。あてずっぽうより そのほうが いいよ。</p>
    <button class="btn primary big start">はじめる</button>
    <button class="btn link parent-link">おとなの へや</button></div>`;
  app.querySelector('.start').addEventListener('click', () => { audio.unlock(); runDiagnostic(); });
  app.querySelector('.parent-link').addEventListener('click', () => openParent(app, showDiagnosticIntro));
}

async function runDiagnostic() {
  const ws = srs.diagnosticWords();
  const results = [];
  const stage = stageEl();
  for (let i = 0; i < ws.length; i++) {
    const r = await M.diagnostic(stage, ws[i], i, ws.length);
    results.push({ w: ws[i], correct: r.correct });
    await db.add('answers', { wordId: ws[i].id, mode: 'diagnostic', choiceIds: r.choiceIds, chosenId: r.chosenId, correct: r.correct, ms: r.ms, at: Date.now() });
  }
  await srs.finishDiagnostic(results);
  const known = results.filter((r) => r.correct).length;
  app.innerHTML = `<div class="screen center">
    <h1>ちからだめし おしまい！</h1>
    <p class="big-num">${known} <small>/ ${results.length}</small></p>
    <p>知っていたことばは、ことだまが もう なかまに なっているよ。<br>知らなかったことばは、これから たまごで 出会えるよ。</p>
    <button class="btn primary big go">島へ いこう</button></div>`;
  app.querySelector('.go').addEventListener('click', showHome);
}

function stageEl() {
  app.innerHTML = '<div class="screen play"><div class="stage"></div></div>';
  return app.querySelector('.stage');
}

// ---------- ホーム（島の地図） ----------
function recommendedIsland() {
  // 出会っていない語が多くて、まだ完成していない島
  let best = 'general', score = -1;
  for (const t of K.ISLAND_ORDER) {
    const st = srs.islandStats(t);
    if (!st.total) continue;
    const left = st.total - st.met;
    if (left > score) { score = left; best = t; }
  }
  return best;
}

async function showHome() {
  inRound = false;
  const sessions = await db.getAll('sessions');
  const todayS = sessions.find((s) => s.date === today());
  const doneToday = todayS && todayS.done;
  const stamps = sessions.filter((s) => s.done).length;
  const h = new Date().getHours();
  const allowed = h >= S.settings.allowedFrom && h < S.settings.allowedTo;
  let island = sessionStorage.getItem('island') || recommendedIsland();
  const week = [...Array(7)].map((_, i) => addDays(today(), i - 6));

  const islands = K.ISLAND_ORDER.map((t) => {
    const st = srs.islandStats(t);
    if (!st.total) return '';
    const open = st.total && st.s2 / st.total >= 0.7;
    return `<button class="island ${t === island ? 'sel' : ''} ${open ? 'clear' : ''}" data-t="${t}">
      <span class="i-icon">${K.ISLANDS[t].icon}</span><span class="i-name">${K.ISLANDS[t].name}</span>
      <span class="i-count">${st.met}/${st.total}</span>${open ? '<span class="i-flag">🏁</span>' : ''}</button>`;
  }).join('');

  app.innerHTML = `<div class="screen home">
    <header><div class="title">ことだまアイランド</div>
      <div class="stamps" aria-label="スタンプ">${week.map((d) => `<span class="st ${sessions.find((s) => s.date === d && s.done) ? 'on' : ''}">${d.slice(8)}</span>`).join('')}<span class="st-total">⭐ ${stamps}</span></div>
      <button class="btn small zukan">ずかん</button><button class="btn small parent">おとな</button></header>
    <div class="update" hidden>あたらしい バージョンが あるよ <button class="btn small do-update">こうしん</button></div>
    <div class="map">${islands}</div>
    <footer>${!allowed ? '<div class="msg">いまは おやすみの 時間。また あとでね！</div>'
      : doneToday ? `<div class="msg">きょうの ぼうけんは おわり！ また あした あおうね。</div>
          ${(todayS.extra || 0) < 1 ? '<button class="btn extra">おかわり（ふくしゅう 10問）</button>' : ''}`
      : '<button class="btn primary big go">しゅっぱつ！</button>'}</footer></div>`;

  if (swWaiting) showUpdateBanner();
  app.querySelector('.do-update')?.addEventListener('click', () => swWaiting && swWaiting.postMessage('skipWaiting'));
  app.querySelectorAll('.island').forEach((b) => b.addEventListener('click', () => {
    island = b.dataset.t;
    sessionStorage.setItem('island', island);
    app.querySelectorAll('.island').forEach((x) => x.classList.toggle('sel', x === b));
  }));
  app.querySelector('.go')?.addEventListener('click', () => { audio.unlock(); runAdventure(island, false); });
  app.querySelector('.extra')?.addEventListener('click', () => { audio.unlock(); runAdventure(island, true); });
  app.querySelector('.zukan').addEventListener('click', () => showZukan(island));
  app.querySelector('.parent').addEventListener('click', () => openParent(app, showHome));
}

// ---------- 今日のぼうけん ----------
async function runAdventure(island, extraOnly) {
  const plan = await srs.buildSession(island, extraOnly);
  if (!plan.queue.length) {
    app.innerHTML = `<div class="screen center"><p>いまは ふくしゅうする ことばが ないよ。また あしたね！</p><button class="btn primary home-btn">ホームへ</button></div>`;
    app.querySelector('.home-btn').addEventListener('click', showHome);
    return;
  }
  inRound = true;
  history.pushState({ r: 1 }, '');
  const queue = plan.queue;
  const limit = queue.length + plan.news.length + 10;   // 取りかえし（再出題）を入れても、ここまでで終わる
  const sum = { questions: 0, correct: 0, newWords: 0, ms: 0, extraOnly };
  const evolved = [];
  const met = [];
  const retried = new Set();
  const battle = { hp: 10, max: 10 };
  let quit = false;

  app.innerHTML = `<div class="screen play"><div class="topbar"><button class="btn small pause" aria-label="いちじていし">⏸</button>
    <div class="round"></div><div class="bar"><i></i></div></div><div class="stage"></div></div>`;
  const stage = app.querySelector('.stage');
  const bar = app.querySelector('.bar i');
  const roundEl = app.querySelector('.round');

  const pause = () => new Promise((resolve) => {
    const ov = el(`<div class="overlay"><div class="panel"><h2>いちじていし</h2>
      <button class="btn primary cont">つづける</button><button class="btn quit">ホームへ もどる</button></div></div>`);
    document.body.appendChild(ov);
    ov.querySelector('.cont').addEventListener('click', () => { ov.remove(); resolve(); });
    ov.querySelector('.quit').addEventListener('click', () => { ov.remove(); quit = true; resolve(); finish(); });
  });
  // 終わり（最後まで解いたときも、とちゅうでホームへ戻ったときも、ここを1回だけ通る）
  let finished = false;
  const finish = async () => {
    if (finished) return;
    finished = true;
    inRound = false;
    pauseHandler = null;
    audio.stop();
    await srs.saveSession({ ...sum, extraOnly, partial: quit });
    await srs.tuneFastMs();
    if (quit) showHome(); else showResult(sum, met, evolved);
  };
  let pausing = null;
  pauseHandler = () => { if (!pausing) pausing = pause().then(() => { pausing = null; }); };
  app.querySelector('.pause').addEventListener('click', pauseHandler);

  let i = 0;
  let answered = 0;
  while (i < queue.length && answered < limit) {
    if (pausing) await pausing;
    if (quit) break;
    const round = Math.floor(answered / 10) + 1;
    roundEl.textContent = `ラウンド ${Math.min(3, round)}`;
    bar.style.width = `${Math.min(100, (answered / Math.max(queue.length, 1)) * 100)}%`;
    const item = queue[i];
    const w = item.w;
    let mode = item.mode;
    if (mode === 'kikitori' && !audio.canPlay(w.id)) mode = 'imi';
    let r;
    if (mode === 'egg') r = await M.egg(stage, w);
    else if (mode === 'picture') r = await M.picture_(stage, w);
    else if (mode === 'imi') r = await M.imi(stage, w, battle);
    else if (mode === 'imiRev') r = await M.imi(stage, w, battle, true);
    else if (mode === 'anaume') r = await M.anaume(stage, w);
    else r = await M.kikitori(stage, w);
    if (pausing) await pausing;
    if (quit) return;   // 答えている途中でホームへ戻った（この問題は記録しない）
    const rec = await srs.record(w, mode, r);
    answered++;
    sum.questions++;
    if (r.correct) sum.correct++;
    sum.ms += r.ms;
    if (mode === 'egg') {
      sum.newWords++;
      met.push(w);
      srs.insertLater(queue, i + 1, { w, kind: 'check', mode: 'picture' }, 3 + Math.floor(Math.random() * 3));
    } else if (!r.correct && !retried.has(w.id)) {
      retried.add(w.id);
      srs.insertLater(queue, i + 1, { w, kind: 'retry', mode: srs.modeFor(Math.max(1, rec.after)) }, 3 + Math.floor(Math.random() * 3));
    }
    if ([1, 3, 5].some((s) => rec.before < s && rec.after >= s) && mode !== 'egg') evolved.push({ w, stage: rec.after });
    i++;
    if (answered % 10 === 0 && i < queue.length && answered < limit) {
      if (battle.hp === 0) battle.hp = battle.max;
      await roundBreak(stage, Math.floor(answered / 10));
    }
  }
  await finish();
}

async function roundBreak(stage, n) {
  audio.sfx('fan');
  stage.innerHTML = `<div class="q center break"><div class="q-title">ラウンド ${n} クリア！</div>
    <div class="party">${'🎉'.repeat(n)}</div><p>ひと休みしたら つぎへ いこう</p><button class="btn primary go">つぎの ラウンド</button></div>`;
  await new Promise((res) => stage.querySelector('.go').addEventListener('click', res, { once: true }));
}

function showResult(sum, met, evolved) {
  const rate = sum.questions ? Math.round((sum.correct / sum.questions) * 100) : 0;
  app.innerHTML = `<div class="screen result">
    <h1>${sum.extraOnly ? 'おかわり クリア！' : 'きょうの ぼうけん クリア！'}</h1>
    <div class="res-row"><div class="res-box"><b>${sum.questions}</b>問</div><div class="res-box"><b>${rate}</b>% せいかい</div>
      ${sum.extraOnly ? '' : '<div class="res-box stamp">⭐ スタンプ ゲット</div>'}</div>
    ${met.length ? `<h2>なかまに なった ことだま</h2><div class="cards">${met.map((w) => card(w, 1)).join('')}</div>` : ''}
    ${evolved.length ? `<h2>しんかした ことだま</h2><div class="cards">${evolved.map((e) => card(e.w, e.stage)).join('')}</div>` : ''}
    <div class="res-btns"><button class="btn primary home-btn">おしまい</button></div></div>`;
  audio.sfx('fan');
  app.querySelector('.home-btn').addEventListener('click', showHome);
}

function card(w, stage) {
  return `<div class="kcard">${K.svg(w, stage)}<div class="k-name">${esc(w.headword)}</div></div>`;
}

// ---------- ことばずかん（見るだけ。復習には数えない） ----------
function showZukan(island) {
  const tabs = K.ISLAND_ORDER.filter((t) => srs.islandStats(t).total).map((t) =>
    `<button class="tab ${t === island ? 'sel' : ''}" data-t="${t}">${K.ISLANDS[t].icon}</button>`).join('');
  const ws = S.words.filter((w) => srs.primaryTheme(w) === island).sort((a, b) => a.headword.localeCompare(b.headword));
  const st = srs.islandStats(island);
  app.innerHTML = `<div class="screen zukan">
    <header><button class="btn small back">← もどる</button><div class="title">${K.ISLANDS[island].name}の ずかん（${st.met}/${st.total}）</div></header>
    <div class="tabs">${tabs}</div>
    <div class="grid">${ws.map((w) => {
      const s = srs.prog(w.id).stage;
      return s >= 1 ? `<button class="kcard" data-id="${w.id}">${K.svg(w, s)}<div class="k-name">${esc(w.headword)}</div></button>`
        : `<div class="kcard sil">${K.svg(w, 1, { silhouette: true })}<div class="k-name">？？？</div></div>`;
    }).join('')}</div></div>`;
  app.querySelector('.back').addEventListener('click', showHome);
  app.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showZukan(b.dataset.t)));
  app.querySelectorAll('.grid button.kcard').forEach((b) => b.addEventListener('click', () => zukanDetail(S.byId.get(b.dataset.id))));
}

function zukanDetail(w) {
  const s = srs.prog(w.id).stage;
  const ov = el(`<div class="overlay"><div class="panel detail">
    <div class="d-top">${K.svg(w, s)}<div><div class="headword">${esc(w.headword)} <button class="speak" data-k="${w.id}">🔊</button></div>
      <div class="ja">${ruby(w.jaMeaning)}</div><div class="small">${ruby(srs.STAGE_NAME[s])}（ステージ ${s}）</div></div></div>
    ${w.examples.map((ex, i) => `<div class="ex">${esc(ex.en)} <button class="speak" data-k="${w.id}_ex${i + 1}" data-t="${esc(ex.en)}">🔊</button><br><span class="ja">${ruby(ex.ja)}</span></div>`).join('')}
    ${w.collocations.length ? `<div class="small">よく いっしょに 使う：${esc(w.collocations.join(' / '))}</div>` : ''}
    <button class="btn primary close">とじる</button></div></div>`);
  document.body.appendChild(ov);
  ov.querySelectorAll('.speak').forEach((b) => b.addEventListener('click', () => { audio.unlock(); audio.play(b.dataset.k, b.dataset.t || w.headword); }));
  ov.querySelector('.close').addEventListener('click', () => ov.remove());
}

boot();
