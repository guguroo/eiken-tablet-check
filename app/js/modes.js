// 5つのモード（ことばのたまご、ピクチャーマッチ、いみバトル、あなうめパズル、ききとりクイズ）の1問分の画面。
// どれも Promise を返し、答えが決まると { correct, chosenId, choiceIds, ms } で解決する。
import { esc, ruby, shuffle, el, sleep, inflectLike } from './util.js';
import * as audio from './audio.js';
import * as K from './kotodama.js';
import { distractors, sentenceWithBlank, prog, fastMs } from './srs.js';

let images = new Set();
export async function initImages() {
  try {
    const r = await fetch('images/index.json', { cache: 'no-cache' });
    if (r.ok) images = new Set((await r.json()).files || []);
  } catch { /* 絵なし */ }
}

// 絵：images/<imageKey>.svg|png があればそれ、無ければ仮の絵（ことだま＋日本語の意味）
function picture(w, withLabel = true) {
  const k = w.imageKey || w.id;
  if (images.has(k + '.png')) return `<img class="pic" src="images/${esc(k)}.png" alt="">`;
  if (images.has(k + '.svg')) return `<img class="pic" src="images/${esc(k)}.svg" alt="">`;
  return `<div class="pic temp">${K.svg(w, Math.max(1, prog(w.id).stage))}${withLabel ? `<span class="pic-label">${ruby(w.jaMeaning.split('、')[0])}</span>` : ''}</div>`;
}

function highlight(sentence, w) {
  const re = new RegExp(`\\b(${w.headword}[a-z]*)\\b`, 'i');
  return esc(sentence).replace(re, '<b>$1</b>');
}

function speakBtn(key, text, label = '') {
  const can = audio.canPlay(key);
  return `<button class="speak ${can ? '' : 'off'}" data-key="${esc(key)}" data-text="${esc(text)}" aria-label="音声を再生">🔊${label}</button>`;
}
function wireSpeak(root) {
  root.querySelectorAll('.speak').forEach((b) => b.addEventListener('click', () => {
    audio.unlock();
    audio.play(b.dataset.key, b.dataset.text).then((ok) => { if (!ok) b.classList.add('off'); });
  }));
}

// 選択肢をならべて、タップを待つ
function choose(root, options, correctId, { cls = '' } = {}) {
  const box = root.querySelector('.choices');
  box.className = `choices ${cls} n${options.length}`;
  box.innerHTML = options.map((o) => `<button class="choice" data-id="${esc(o.id)}">${o.html}</button>`).join('');
  const t0 = performance.now();
  return new Promise((resolve) => {
    box.addEventListener('click', function onClick(e) {
      const b = e.target.closest('.choice');
      if (!b) return;
      box.removeEventListener('click', onClick);
      const ms = Math.round(performance.now() - t0);
      const chosenId = b.dataset.id;
      const correct = chosenId === correctId;
      box.querySelectorAll('.choice').forEach((x) => {
        x.disabled = true;
        if (x.dataset.id === correctId) x.classList.add('right');
      });
      if (!correct) b.classList.add('wrong');
      resolve({ correct, chosenId: chosenId === '_dk' ? null : chosenId, choiceIds: options.map((o) => o.id), ms });
    });
  });
}

// 正誤の表示（色だけにたよらず ○× と音でも）
async function feedback(root, w, r, { battle = false } = {}) {
  audio.sfx(r.correct ? 'ok' : 'ng');
  const fb = el(`<div class="feedback ${r.correct ? 'ok' : 'ng'}" role="status"><span class="mark">${r.correct ? '○' : '×'}</span>
    <span class="msg">${r.correct ? (battle && r.ms <= fastMs() / 2 ? 'クリティカル！' : 'せいかい！') : 'ざんねん'}</span></div>`);
  root.appendChild(fb);
  if (r.correct) { await sleep(900); return; }
  // まちがえたときは、正しい答えと例文を見せてから次へ
  const ex = w.examples[0];
  const more = el(`<div class="answer-card">
    <div class="ac-word">${esc(w.headword)} ${speakBtn(w.id, w.headword)}</div>
    <div class="ac-ja">${ruby(w.jaMeaning)}</div>
    <div class="ac-ex">${highlight(ex.en, w)} ${speakBtn(w.id + '_ex1', ex.en)}<br><span class="ja">${ruby(ex.ja)}</span></div>
    ${battle ? '<div class="note">もやもやがことばを持っていった！あとで取りかえそう</div>' : '<div class="note">あとでもう一度出てくるよ</div>'}
    <button class="btn primary next">つぎへ</button></div>`);
  root.appendChild(more);
  wireSpeak(more);
  await new Promise((res) => more.querySelector('.next').addEventListener('click', res, { once: true }));
}

function frame(stage, title, body) {
  stage.innerHTML = `<div class="q"><div class="q-title">${title}</div>${body}<div class="choices"></div></div>`;
  return stage.querySelector('.q');
}

// ---------- ことばのたまご（新しい語との出会い） ----------
export async function egg(stage, w) {
  const q = frame(stage, 'あたらしいことだまのたまごを見つけた！', `<div class="egg-area">${K.egg()}<div class="hint">たまごをタップしてね</div></div>`);
  await new Promise((res) => q.querySelector('.egg-area').addEventListener('click', res, { once: true }));
  audio.unlock();
  q.querySelector('.egg-area').innerHTML = K.egg(true);
  await sleep(500);
  const ex = w.examples[0];
  q.querySelector('.egg-area').outerHTML = `<div class="meet">
    <div class="meet-pic">${picture(w, false)}</div>
    <div class="meet-text">
      <div class="headword">${esc(w.headword)} ${speakBtn(w.id, w.headword)}</div>
      <div class="ex">${highlight(ex.en, w)} ${speakBtn(w.id + '_ex1', ex.en)}</div>
      <div class="ja reveal">${ruby(ex.ja)}</div>
      <div class="meaning reveal">いみ：<b>${ruby(w.jaMeaning)}</b></div>
      ${w.jaConcept ? `<div class="concept reveal">💡 ${ruby(w.jaConcept)}</div>` : ''}
    </div></div>`;
  q.querySelector('.q-title').textContent = `${w.headword} の ことだまに であった！`;
  q.insertAdjacentHTML('beforeend', '<button class="btn primary got">おぼえた！</button>');
  wireSpeak(q);
  audio.play(w.id, w.headword).then(() => sleep(1200)).then(() => audio.play(w.id + '_ex1', ex.en));
  await new Promise((res) => q.querySelector('.got').addEventListener('click', res, { once: true }));
  audio.stop();
  // 意味と訳をかくしてから聞く（見くらべではなく、思い出して答えるように）
  q.querySelector('.got').remove();
  q.querySelector('.meet').outerHTML = `<div class="meet recall">
    <div class="meet-pic">${picture(w, false)}</div>
    <div class="meet-text"><div class="headword">${esc(w.headword)} ${speakBtn(w.id, w.headword)}</div></div></div>`;
  wireSpeak(q);
  q.querySelector('.q-title').textContent = `${w.headword} の いみは どっちだった？`;
  const [d] = await distractors(w, 2, 0);
  const opts = shuffle([{ id: w.id, html: ruby(w.jaMeaning.split('、')[0]) }, { id: d.id, html: ruby(d.jaMeaning.split('、')[0]) }]);
  const r = await choose(q, opts, w.id, { cls: 'two' });
  await feedback(q, w, r);
  // 声に出して言ってみよう（録音はしない。言えたら自分でタップ）
  await sayIt(stage, w, true);
  return r;
}

export async function sayIt(stage, w, joined = false) {
  const ex = w.examples[0];
  stage.innerHTML = `<div class="q say">
    ${joined ? `<div class="joined">${K.svg(w, 1)}<div><b>${esc(w.headword)}</b> のことだまが なかまになった！</div></div>` : ''}
    <div class="q-title">声に出して言ってみよう</div>
    <div class="headword">${esc(w.headword)} ${speakBtn(w.id, w.headword)}</div>
    <div class="ex">${highlight(ex.en, w)} ${speakBtn(w.id + '_ex1', ex.en)}</div>
    <button class="btn primary said">いえた！</button></div>`;
  wireSpeak(stage);
  audio.play(w.id, w.headword);
  await new Promise((res) => stage.querySelector('.said').addEventListener('click', res, { once: true }));
}

// ---------- ピクチャーマッチ（英語を聞いて絵をえらぶ） ----------
export async function picture_(stage, w) {
  const s = prog(w.id).stage;
  const n = s <= 1 ? 3 : 4;
  const ds = await distractors(w, n, s);
  const q = frame(stage, 'この ことばに あう 絵は どれ？', `<div class="prompt">${esc(w.headword)} ${speakBtn(w.id, w.headword)}</div>`);
  wireSpeak(q);
  audio.play(w.id, w.headword);
  const opts = shuffle([w, ...ds]).map((x) => ({ id: x.id, html: picture(x) }));
  const r = await choose(q, opts, w.id, { cls: 'pics' });
  await feedback(q, w, r);
  return r;
}

// ---------- いみバトル（英語→日本語。ステージ3は日本語→英語） ----------
export async function imi(stage, w, battle, reverse = false) {
  const s = prog(w.id).stage;
  const ds = await distractors(w, 4, s);
  const hp = battle.hp / battle.max;
  const prompt = reverse
    ? `<div class="prompt ja-prompt">${ruby(w.jaMeaning)}</div>`
    : `<div class="prompt">${esc(w.headword)} ${speakBtn(w.id, w.headword)}</div>`;
  const q = frame(stage, reverse ? 'この いみの <ruby>英語<rt>えいご</rt></ruby>は どれ？' : 'この ことばの いみは どれ？',
    `<div class="battle"><div class="foe">${K.monster(hp)}<div class="hp"><i style="width:${hp * 100}%"></i></div></div>${prompt}</div>`);
  wireSpeak(q);
  if (!reverse) audio.play(w.id, w.headword);
  const opts = shuffle([w, ...ds]).map((x) => ({ id: x.id, html: reverse ? `<span class="en">${esc(x.headword)}</span>` : ruby(x.jaMeaning.split('、').slice(0, 2).join('、')) }));
  const r = await choose(q, opts, w.id);
  if (r.correct) {
    battle.hp = Math.max(0, battle.hp - 1);
    const foe = q.querySelector('.foe');
    foe.classList.add('hit');
    foe.querySelector('.hp i').style.width = `${(battle.hp / battle.max) * 100}%`;
  }
  await feedback(q, w, r, { battle: true });
  return r;
}

// ---------- あなうめパズル（例文の空所に入る語を4つから。ドラッグでもタップでも） ----------
export async function anaume(stage, w) {
  const p = prog(w.id);
  const sb = sentenceWithBlank(w);
  if (!sb) return imi(stage, w, { hp: 1, max: 1 });
  const ds = await distractors(w, 4, p.stage);
  const showJa = p.stage <= 4 && (p.streak || 0) < 2;   // 慣れるまでは訳を出す
  const q = frame(stage, '（　）に 入る ことばは どれ？',
    `<div class="sentence">${esc(sb.before)}<span class="blank" aria-label="空所">　　　　</span>${esc(sb.after)}</div>
     ${showJa ? `<div class="ja">${ruby(sb.ja)}</div>` : ''}`);
  const opts = shuffle([w, ...ds]).map((x) => ({ id: x.id, html: `<span class="en">${esc(x.id === w.id ? sb.form : inflectLike(sb.form, w.headword, x.headword))}</span>` }));
  const pr = choose(q, opts, w.id, { cls: 'chips' });
  enableDrag(q);
  const r = await pr;
  const right = opts.find((o) => o.id === w.id);
  q.querySelector('.blank').innerHTML = right.html;
  q.querySelector('.blank').classList.add('filled');
  await feedback(q, w, r);
  return r;
}

// 選択肢を空所までドラッグしたら、タップと同じに扱う
function enableDrag(q) {
  const blank = q.querySelector('.blank');
  q.querySelectorAll('.choice').forEach((b) => {
    b.addEventListener('pointerdown', (e) => {
      const sx = e.clientX, sy = e.clientY;
      let ghost = null;
      const move = (ev) => {
        if (!ghost && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) {
          ghost = b.cloneNode(true);
          ghost.classList.add('ghost');
          document.body.appendChild(ghost);
        }
        if (ghost) { ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px'; }
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (!ghost) return;   // 動かしていなければ普通のタップ
        ghost.remove();
        const r = blank.getBoundingClientRect();
        if (ev.clientX > r.left - 30 && ev.clientX < r.right + 30 && ev.clientY > r.top - 30 && ev.clientY < r.bottom + 30) b.click();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  });
}

// ---------- ききとりクイズ（音声だけで聞いて、意味をえらぶ。文字は出さない） ----------
export async function kikitori(stage, w) {
  const s = prog(w.id).stage;
  const ds = await distractors(w, 4, s);
  const q = frame(stage, 'よく聞いて、いみを えらんでね',
    `<div class="listen"><button class="big-speak" aria-label="もう一度聞く">🔊</button><div class="plays">あと <b>2</b> 回 聞けるよ</div></div>`);
  let left = 2;
  const btn = q.querySelector('.big-speak');
  const playOnce = () => {
    if (left <= 0) return;
    left--;
    q.querySelector('.plays b').textContent = left;
    if (left === 0) btn.disabled = true;
    audio.play(w.id, w.headword);
  };
  btn.addEventListener('click', playOnce);
  playOnce();
  const opts = shuffle([w, ...ds]).map((x) => ({ id: x.id, html: ruby(x.jaMeaning.split('、')[0]) }));
  const r = await choose(q, opts, w.id);
  q.querySelector('.listen').innerHTML = `<div class="prompt">${esc(w.headword)}</div>`;
  await feedback(q, w, r);
  return r;
}

// ---------- 初回診断の1問（英語→意味。わからないボタンつき） ----------
export async function diagnostic(stage, w, i, n) {
  const ds = await distractors(w, 4, 0);
  const q = frame(stage, `ちからだめし ${i + 1} / ${n}`,
    `<div class="bar"><i style="width:${(i / n) * 100}%"></i></div><div class="prompt">${esc(w.headword)} ${speakBtn(w.id, w.headword)}</div>`);
  wireSpeak(q);
  const opts = shuffle([w, ...ds]).map((x) => ({ id: x.id, html: ruby(x.jaMeaning.split('、')[0]) }));
  opts.push({ id: '_dk', html: 'わからない' });
  const r = await choose(q, opts, w.id, { cls: 'diag' });
  await sleep(350);
  return r;
}
