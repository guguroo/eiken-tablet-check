// ライトナー方式の出題と記録（設計書 5章）
import * as db from './db.js';
import { today, addDays, daysBetween, shuffle, median, plain, findHeadword } from './util.js';
import * as audio from './audio.js';

// ステージごとの「正解後の次回まで」（日）。ステージ5は 14→30→60 日で維持
const INTERVAL = [0, 1, 2, 4, 7, 14];
const MAINT = [14, 30, 60];
export const STAGE_NAME = ['まだ会っていない', '音と絵がつながる', '意味がわかる', '{英語|えいご}をえらべる', '文の中で使える', 'しっかり{覚|おぼ}えた'];

export const state = {
  words: [],          // 語彙 JSON の語（出題対象）
  byId: new Map(),
  progress: new Map(),
  settings: null,
  meta: null,
};

export const DEFAULT_SETTINGS = {
  dailyQuestions: 30, newWordCap: 7, allowedFrom: 0, allowedTo: 24, includeDrafts: true, audioRate: 1, pinHash: null,
};
export const DEFAULT_META = { diagnosticDone: false, g3Accuracy: null, bandRatio: [3, 2], fastMs: 8000, lastBackupAt: null, persisted: null };

export async function load(wordsJson) {
  state.settings = { ...DEFAULT_SETTINGS, ...(await db.getKV('settings', {})) };
  state.meta = { ...DEFAULT_META, ...(await db.getKV('meta', {})) };
  state.allWords = wordsJson.words;
  applyWordFilter();
  state.progress = new Map((await db.getAll('progress')).map((p) => [p.wordId, p]));
}

export function applyWordFilter() {
  const ex = new Set(state.settings.excluded || []);
  state.words = state.allWords.filter((w) => (state.settings.includeDrafts || w.reviewed) && !ex.has(w.id));
  state.byId = new Map(state.allWords.map((w) => [w.id, w]));
}

export async function saveSettings() { await db.setKV('settings', state.settings); }
export async function saveMeta() { await db.setKV('meta', state.meta); }

export function prog(id) {
  return state.progress.get(id) || { wordId: id, stage: 0, due: null, lapses: 0, streak: 0, maint: 0, seen: false };
}
async function saveProg(p) { state.progress.set(p.wordId, p); await db.put('progress', p); }

export function primaryTheme(w) { return (w.themes && w.themes[0]) || 'general'; }

// ---------- モードと選択肢 ----------

export function modeFor(stage) {
  return ['egg', 'picture', 'imi', 'imiRev', 'anaume', 'anaume'][stage] || 'imi';
}

function sameMeaning(a, b) { return plain(a.jaMeaning).split('、')[0] === plain(b.jaMeaning).split('、')[0]; }

// 正解 w に対して、ほかの選択肢を n-1 個えらぶ
export async function distractors(w, n, stage) {
  const pool = state.words.filter((x) => x.id !== w.id && x.pos === w.pos && (!w.familyId || x.familyId !== w.familyId) && !sameMeaning(x, w));
  const picked = [];
  const take = (x) => { if (x && !picked.includes(x) && picked.length < n - 1 && pool.includes(x)) picked.push(x); };
  if (stage >= 3) {
    // 過去に取り違えた語と、紛らわしい語を先に
    const conf = (await db.getAll('confusions')).filter((c) => c.wordId === w.id).sort((a, b) => b.count - a.count);
    conf.forEach((c) => take(state.byId.get(c.chosenId)));
    (w.confusables || []).forEach((id) => take(state.byId.get(id)));
  }
  const sameBand = shuffle(pool.filter((x) => x.band === w.band));
  sameBand.forEach(take);
  shuffle(pool).forEach(take);
  return picked;
}

// ---------- 1日の出題を組む ----------

export async function recentAccuracy(days = 3) {
  const s = (await db.getAll('sessions')).filter((x) => daysBetween(x.date, today()) <= days && daysBetween(x.date, today()) >= 1);
  const q = s.reduce((a, x) => a + x.questions, 0);
  const c = s.reduce((a, x) => a + x.correct, 0);
  return q ? c / q : null;
}

export function dueWords(day = today()) {
  return state.words
    .map((w) => ({ w, p: prog(w.id) }))
    .filter(({ p }) => p.stage >= 1 && p.due && p.due <= day)
    .sort((a, b) => daysBetween(b.p.due, day) - daysBetween(a.p.due, day) || a.p.stage - b.p.stage);
}

export function newCandidates(island) {
  const fresh = state.words.filter((w) => prog(w.id).stage === 0);
  const inIsland = fresh.filter((w) => primaryTheme(w) === island || (w.themes || []).includes(island));
  return { fresh, inIsland };
}

// island: 子どもがえらんだ島（テーマ）。extraOnly: おかわり（復習だけ10問）
export async function buildSession(island, extraOnly = false) {
  const N = extraOnly ? 10 : state.settings.dailyQuestions;
  const due = dueWords();
  let nNew = 0;
  if (!extraOnly) {
    nNew = 5;
    const acc = await recentAccuracy(3);
    if ((acc !== null && acc < 0.75) || due.length > 40) nNew = 0;
    else if (acc !== null && acc > 0.9) nNew = 7;
    if (due.length < 10 && nNew > 0) nNew = Math.max(nNew, 8);   // 始めたばかりで復習が少ない日は少し多めに
    nNew = Math.min(nNew, state.settings.newWordCap);
  }

  // 新出語：帯の比率に合わせて、島の語から頻度順に
  const { fresh, inIsland } = newCandidates(island);
  const [rg3, rp2] = state.meta.bandRatio;
  const wantG3 = Math.round((nNew * rg3) / (rg3 + rp2));
  const byFreq = (a, b) => b.freqScore - a.freqScore;
  const pick = (list, band, k) => list.filter((w) => w.band === band).sort(byFreq).slice(0, k);
  let news = [...pick(inIsland, 'g3', wantG3), ...pick(inIsland, 'pre2', nNew - wantG3)];
  for (const w of fresh.sort(byFreq)) { if (news.length >= nNew) break; if (!news.includes(w)) news.push(w); }
  news = news.slice(0, nNew);

  // 復習：期日の来た語。足りなければ、期日前でもステージの低い語で埋める
  let reviewSlots = Math.max(0, N - news.length * 2);
  let reviews = due.slice(0, reviewSlots).map((x) => x.w);
  if (reviews.length < reviewSlots && extraOnly) {
    const more = state.words.filter((w) => prog(w.id).stage >= 1 && !reviews.includes(w))
      .sort((a, b) => prog(a.id).stage - prog(b.id).stage);
    reviews = reviews.concat(more.slice(0, reviewSlots - reviews.length));
  }

  // 並べる：ラウンドの1問目と3問目は簡単な復習語（ステージの高い語）から
  const easy = [...reviews].sort((a, b) => prog(b.id).stage - prog(a.id).stage);
  const firsts = easy.slice(0, 2);
  const rest = shuffle(reviews.filter((w) => !firsts.includes(w)));
  const queue = [];
  const push = (w, kind) => queue.push({ w, kind });
  if (firsts[0]) push(firsts[0], 'review');
  if (rest[0]) push(rest.shift(), 'review');
  if (firsts[1]) push(firsts[1], 'review');
  // 新出語はラウンド2あたりから。たまごのあとに 3〜5問あけてピクチャーマッチで確認
  const mid = [...rest];
  news.forEach((w, i) => {
    const at = Math.min(mid.length, 5 + i * 2);
    mid.splice(at, 0, { egg: w });
  });
  for (const x of mid) x.egg ? push(x.egg, 'new') : push(x, 'review');

  // 音声だけの問題（ききとり）を、ステージ2以上の復習の約3分の1に
  let listenLeft = Math.round(N / 3);
  for (const q of queue) {
    const p = prog(q.w.id);
    q.mode = q.kind === 'new' ? 'egg' : modeFor(p.stage);
    if (q.kind === 'review' && p.stage >= 2 && listenLeft > 0 && Math.random() < 0.45 && audio.canPlay(q.w.id)) {
      q.mode = 'kikitori';
      listenLeft--;
    }
  }
  return { queue, news, island, total: queue.length + news.length, extraOnly };
}

// 同じ語が続かないように、n 問あとに入れる
export function insertLater(queue, idx, item, n) {
  let at = Math.min(queue.length, idx + n);
  while (at < queue.length && (queue[at - 1]?.w.id === item.w.id || queue[at]?.w.id === item.w.id)) at++;
  queue.splice(at, 0, item);
}

// ---------- 回答の記録 ----------

export function fastMs() { return state.meta.fastMs || 8000; }

// 結果：'egg' | 'fast' | 'slow' | 'wrong'
export async function record(w, mode, { correct, ms, chosenId, choiceIds }) {
  const p = { ...prog(w.id) };
  const d = today();
  const before = p.stage;
  let result;
  if (mode === 'egg') {
    p.stage = Math.max(1, p.stage);
    p.due = d;
    p.seen = true;
    p.startedFrom = p.startedFrom || 'new';
    p.metAt = p.metAt || d;
    result = 'egg';
  } else if (!correct) {
    p.lapses = (p.lapses || 0) + 1;
    p.streak = 0;
    // 診断で正解していた語の、最初の確認で間違えたら、ことばのたまごからやり直す
    if (p.startedFrom === 'diagnostic' && !p.checked) { p.stage = 0; p.due = null; }
    else p.stage = Math.max(1, p.stage - 1);
    if (p.stage > 0) p.due = addDays(d, 1);
    p.maint = 0;
    result = 'wrong';
  } else if (ms <= fastMs()) {
    p.streak = (p.streak || 0) + 1;
    if (p.stage >= 5) {
      p.due = addDays(d, MAINT[Math.min(p.maint || 0, MAINT.length - 1)]);
      p.maint = (p.maint || 0) + 1;
    } else {
      p.due = addDays(d, Math.max(1, INTERVAL[p.stage]));
      p.stage += 1;
    }
    result = 'fast';
  } else {
    p.streak = (p.streak || 0) + 1;
    p.due = addDays(d, Math.max(1, p.stage >= 5 ? MAINT[0] : INTERVAL[p.stage]));
    result = 'slow';
  }
  if (mode !== 'egg') p.checked = true;
  p.lastAt = Date.now();
  await saveProg(p);
  await db.add('answers', { wordId: w.id, mode, choiceIds, chosenId, correct, ms, at: Date.now() });
  if (!correct && chosenId && chosenId !== w.id) {
    const key = `${w.id}|${chosenId}`;
    const c = (await db.get('confusions', key)) || { key, wordId: w.id, chosenId, count: 0 };
    c.count++; c.lastAt = Date.now();
    await db.put('confusions', c);
  }
  return { result, before, after: p.stage };
}

// 回答時間から「すらすら」の基準を本人に合わせる（中央値の1.5倍、5〜15秒）
export async function tuneFastMs() {
  const a = (await db.getAll('answers')).filter((x) => x.correct && x.mode !== 'egg').slice(-60).map((x) => x.ms);
  if (a.length < 20) return;
  state.meta.fastMs = Math.round(Math.min(15000, Math.max(5000, median(a) * 1.5)));
  await saveMeta();
}

export async function saveSession(summary) {
  const d = today();
  const s = (await db.get('sessions', d)) || { date: d, questions: 0, correct: 0, newWords: 0, ms: 0, rounds: 0, done: false, extra: 0 };
  s.questions += summary.questions;
  s.correct += summary.correct;
  s.newWords += summary.newWords;
  s.ms += summary.ms;
  // とちゅうでやめた回は、その日の分を終えたことにも、おかわりにも数えない
  if (!summary.partial) { if (summary.extraOnly) s.extra += 1; else s.done = true; }
  await db.put('sessions', s);
  return s;
}

// ---------- 初回診断 ----------

export function diagnosticWords() {
  const g3 = state.words.filter((w) => w.band === 'g3').sort((a, b) => b.freqScore - a.freqScore);
  const p2 = state.words.filter((w) => w.band === 'pre2').sort((a, b) => b.freqScore - a.freqScore);
  // 頻度の上から順に、間をあけて取る（似た語ばかりにならないように）
  const spread = (list, k) => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / k)) === 0).slice(0, k);
  return shuffle([...spread(g3, 26), ...spread(p2, 14)]);
}

export async function finishDiagnostic(results) {
  const d = today();
  for (const { w, correct } of results) {
    if (!correct) continue;
    const p = { ...prog(w.id), stage: 2, due: addDays(d, 1), startedFrom: 'diagnostic', checked: false, seen: true, metAt: d };
    await saveProg(p);
  }
  const g3 = results.filter((r) => r.w.band === 'g3');
  const acc = g3.length ? g3.filter((r) => r.correct).length / g3.length : 0;
  state.meta.g3Accuracy = acc;
  state.meta.bandRatio = acc < 0.8 ? [4, 1] : acc < 0.95 ? [3, 2] : [1, 4];
  state.meta.diagnosticDone = true;
  state.meta.diagnosticAt = d;
  await saveMeta();
  return acc;
}

// ---------- 集計（ずかん・保護者画面） ----------

export function stageCounts() {
  const c = [0, 0, 0, 0, 0, 0];
  for (const w of state.words) c[prog(w.id).stage]++;
  return c;
}

export function islandStats(theme) {
  const ws = state.words.filter((w) => primaryTheme(w) === theme);
  const met = ws.filter((w) => prog(w.id).stage >= 1).length;
  const s2 = ws.filter((w) => prog(w.id).stage >= 2).length;
  return { total: ws.length, met, s2 };
}

export function sentenceWithBlank(w) {
  const ex = w.examples[1] || w.examples[0];
  const pos = findHeadword(ex.en, w.headword);
  if (!pos) return null;
  return { before: ex.en.slice(0, pos.start), after: ex.en.slice(pos.end), form: pos.form, ja: ex.ja };
}
