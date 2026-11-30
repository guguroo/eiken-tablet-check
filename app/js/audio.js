// 音声。事前に作った mp3（audio/<キー>.mp3）を優先し、無ければ端末の英語の読み上げ、どちらも無ければ鳴らさない。
// キーの決まり：見出し語は語の id（w_safe）、例文は id に _ex1 / _ex2 を付ける（w_safe_ex1）。
// TTS サービスが決まったら mp3 を audio/ に置き、node app/tools/build.mjs を実行すると audio/index.json に一覧が入る。

let files = new Set();
let enVoice = null;
let ctx = null;
let current = null;
let rate = 1;

export async function init() {
  try {
    const r = await fetch('audio/index.json', { cache: 'no-cache' });
    if (r.ok) files = new Set((await r.json()).files || []);
  } catch { /* オフラインでキャッシュも無いときは mp3 なし扱い */ }
  pickVoice();
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = pickVoice;
}

function pickVoice() {
  if (!('speechSynthesis' in window)) return;
  const vs = speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
  enVoice = vs.find((v) => /en[-_]US/i.test(v.lang)) || vs[0] || null;
}

export function setRate(r) { rate = r; }

// 子どもが最初にタップしたときに呼ぶ（自動再生の制限を外す）
export function unlock() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* 効果音なしで続ける */ }
}

export function source(key) {
  if (files.has(key)) return 'file';
  if (enVoice) return 'tts';
  return null;
}
export function canPlay(key) { return source(key) !== null; }
export function status() { return { files: files.size, tts: enVoice ? enVoice.name : null }; }

export function stop() {
  if (current) { current.pause(); current = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

// text は読み上げ用（mp3 が無いとき）
export function play(key, text) {
  stop();
  const src = source(key);
  if (src === 'file') {
    const a = new Audio(`audio/${key}.mp3`);
    a.playbackRate = rate;
    current = a;
    return a.play().then(() => true).catch(() => false);
  }
  if (src === 'tts' && text) {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = enVoice;
    u.lang = enVoice.lang;
    u.rate = 0.9 * rate;
    speechSynthesis.speak(u);
    return Promise.resolve(true);
  }
  return Promise.resolve(false);
}

// 正解・不正解の効果音（ファイル不要）
export function sfx(kind) {
  if (!ctx) return;
  const notes = kind === 'ok' ? [660, 880] : kind === 'ng' ? [330, 262] : [523, 659, 784];
  const t0 = ctx.currentTime;
  notes.forEach((f, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + i * 0.12);
    g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.12 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.12 + 0.2);
    o.connect(g).connect(ctx.destination);
    o.start(t0 + i * 0.12);
    o.stop(t0 + i * 0.12 + 0.22);
  });
}
