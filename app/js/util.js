// 小さな道具

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// {漢字|かんじ} を <ruby> にする
export function ruby(s) {
  return esc(s).replace(/\{([^|{}]+)\|([^{}]+)\}/g, '<ruby>$1<rt>$2</rt></ruby>');
}

// ルビを外した文字列（比較用）
export function plain(s) {
  return String(s ?? '').replace(/\{([^|{}]+)\|([^{}]+)\}/g, '$1');
}

export function shuffle(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

// 端末の時刻での日付 YYYY-MM-DD
export function today(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return today(new Date(y, m - 1, d + n));
}
export function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000);
}

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

// 見出し語が文のどこにあるかを探す（活用形も含む）。[開始, 終了] を返す
export function findHeadword(sentence, head) {
  const hw = head.toLowerCase();
  const re = /[A-Za-z]+(?:'[A-Za-z]+)?/g;
  let m;
  while ((m = re.exec(sentence))) {
    const t = m[0].toLowerCase();
    if (lemmas(t).includes(hw)) return { start: m.index, end: m.index + m[0].length, form: m[0] };
  }
  return null;
}

const IRR = { became: 'become', went: 'go', ate: 'eat', saw: 'see', took: 'take', made: 'make', got: 'get', gave: 'give', found: 'find',
  thought: 'think', told: 'tell', said: 'say', knew: 'know', ran: 'run', wrote: 'write', bought: 'buy', brought: 'bring', caught: 'catch',
  taught: 'teach', felt: 'feel', kept: 'keep', left: 'leave', lost: 'lose', met: 'meet', paid: 'pay', sold: 'sell', sent: 'send',
  built: 'build', heard: 'hear', held: 'hold', meant: 'mean', began: 'begin', broke: 'break', chose: 'choose', fell: 'fall', forgot: 'forget',
  grew: 'grow', hid: 'hide', rose: 'rise', spoke: 'speak', threw: 'throw', understood: 'understand', won: 'win', hung: 'hang', laid: 'lay',
  forgave: 'forgive', sought: 'seek', shut: 'shut', hit: 'hit', quit: 'quit', worst: 'worst', feet: 'foot' };

export function lemmas(t) {
  const out = new Set([t]);
  if (IRR[t]) out.add(IRR[t]);
  const add = (s) => { if (s && s.length > 1) out.add(s); };
  if (t.endsWith('ies')) add(t.slice(0, -3) + 'y');
  if (t.endsWith('es')) add(t.slice(0, -2));
  if (t.endsWith('s')) add(t.slice(0, -1));
  if (t.endsWith('ied')) add(t.slice(0, -3) + 'y');
  if (t.endsWith('ed')) { add(t.slice(0, -2)); add(t.slice(0, -1)); if (t.at(-3) === t.at(-4)) add(t.slice(0, -3)); }
  if (t.endsWith('ing')) { add(t.slice(0, -3)); add(t.slice(0, -3) + 'e'); if (t.at(-4) === t.at(-5)) add(t.slice(0, -4)); }
  if (t.endsWith('ly')) { add(t.slice(0, -2)); if (t.endsWith('ily')) add(t.slice(0, -3) + 'y'); }
  return [...out];
}

// 見出し語の形（received など）に合わせて、ほかの語も同じ形にする（あなうめの選択肢用）
export function inflectLike(form, head, other) {
  const f = form.toLowerCase();
  const h = head.toLowerCase();
  if (f === h) return other;
  const cons = (w) => !/[aeiou]/.test(w.at(-1));
  if (f.endsWith('ing')) return other.endsWith('e') && !other.endsWith('ee') ? other.slice(0, -1) + 'ing' : other + 'ing';
  if (f.endsWith('ed') || (IRR[f] && IRR[f] === h && /^[a-z]+$/.test(f) && !f.endsWith('s'))) {
    if (other.endsWith('e')) return other + 'd';
    if (other.endsWith('y') && cons(other.slice(0, -1))) return other.slice(0, -1) + 'ied';
    return other + 'ed';
  }
  if (f.endsWith('s')) {
    if (/(s|x|z|ch|sh)$/.test(other)) return other + 'es';
    if (other.endsWith('y') && cons(other.slice(0, -1))) return other.slice(0, -1) + 'ies';
    return other + 's';
  }
  return other;
}
