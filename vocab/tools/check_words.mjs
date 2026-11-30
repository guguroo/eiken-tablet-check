#!/usr/bin/env node
// 語彙マスタ（words.csv）の品質チェックと JSON 書き出し。外部パッケージなし、Node.js 18 以上。
//
//   node tools/check_words.mjs words.csv                 チェックだけ
//   node tools/check_words.mjs words.csv --json out.json レビュー済みの語を JSON に書き出す
//   node tools/check_words.mjs words.csv --json out.json --all   未レビューも含めて書き出す
//   node tools/check_words.mjs words.csv --only-drafted  意味や例文が入っている行だけチェックする
//
// エラーが1件でもあれば終了コード 1。警告はレビューの手がかりで、終了コードには影響しない。

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const csvPath = args.find((a) => !a.startsWith('--'));
if (!csvPath) {
  console.error('使い方: node tools/check_words.mjs words.csv [--json out.json] [--all] [--only-drafted]');
  process.exit(2);
}
const jsonPath = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const exportAll = args.includes('--all');
const onlyDrafted = args.includes('--only-drafted');

// ---------- 設定 ----------
const ENUMS = {
  kind: ['word', 'idiom', 'phrase'],
  band: ['g3', 'pre2', 'pre2plus'],
  pos: ['noun', 'verb', 'adjective', 'adverb', 'preposition', 'conjunction', 'pronoun', 'determiner', 'idiom', 'phrase'],
  reviewed: ['true', 'false'],
  abstractness: ['', '1', '2', '3'],
};
const THEMES = ['school', 'home', 'nature', 'food', 'town', 'travel', 'health', 'work', 'society', 'science', 'free', 'people', 'general'];
const MAX_EXAMPLE_WORDS = 12;
const MAX_CONCEPT_CHARS = 40;
// 例文に使ってよい語の上限（見出し語の帯ごと）。見出し語より易しい語だけで例文を書く
const ALLOWED_LEVEL = { g3: 1, pre2: 2, pre2plus: 3 };   // 1=A1, 2=A2, 3=B1
const LEVEL_NUM = { A1: 1, A2: 2, B1: 3, B2: 4 };
const NAMES = new Set(['ken', 'yuki', 'aya', 'taro', 'hana', 'mika', 'sota', 'riko', 'tom', 'emma', 'mike', 'lucy', 'sam', 'ben', 'amy', 'jack',
  'japan', 'tokyo', 'yokohama', 'osaka', 'kyoto', 'america', 'canada', 'australia', 'london', 'english', 'japanese', 'mr', 'ms', 'mrs']);
const SENSITIVE = ['kill', 'die', 'dead', 'death', 'blood', 'gun', 'bomb', 'war', 'alcohol', 'beer', 'wine', 'cigarette', 'drug', 'sex', 'murder', 'suicide'];
const IRREGULAR = {
  am: 'be', is: 'be', are: 'be', was: 'be', were: 'be', been: 'be', being: 'be', has: 'have', had: 'have', does: 'do', did: 'do', done: 'do',
  became: 'become', went: 'go', gone: 'go', came: 'come', ate: 'eat', eaten: 'eat', saw: 'see', seen: 'see', took: 'take', taken: 'take', made: 'make',
  got: 'get', gotten: 'get', gave: 'give', given: 'give', found: 'find', thought: 'think', told: 'tell', said: 'say', knew: 'know', known: 'know',
  ran: 'run', sat: 'sit', stood: 'stand', wrote: 'write', written: 'write', read: 'read', bought: 'buy', brought: 'bring', caught: 'catch',
  taught: 'teach', felt: 'feel', kept: 'keep', left: 'leave', lost: 'lose', met: 'meet', paid: 'pay', sold: 'sell', sent: 'send', slept: 'sleep',
  spent: 'spend', built: 'build', heard: 'hear', held: 'hold', meant: 'mean', began: 'begin', begun: 'begin', broke: 'break', broken: 'break',
  chose: 'choose', chosen: 'choose', drank: 'drink', drove: 'drive', driven: 'drive', fell: 'fall', fallen: 'fall', flew: 'fly', flown: 'fly',
  forgot: 'forget', forgotten: 'forget', froze: 'freeze', frozen: 'freeze', grew: 'grow', grown: 'grow', hid: 'hide', hidden: 'hide',
  rode: 'ride', rang: 'ring', rose: 'rise', sang: 'sing', spoke: 'speak', spoken: 'speak', stole: 'steal', swam: 'swim', threw: 'throw',
  thrown: 'throw', understood: 'understand', woke: 'wake', wore: 'wear', worn: 'wear', won: 'win', children: 'child', men: 'man',
  women: 'woman', people: 'person', feet: 'foot', teeth: 'tooth', mice: 'mouse', better: 'good', best: 'good', worse: 'bad', worst: 'bad',
  more: 'much', most: 'much', less: 'little', least: 'little', i: 'i', me: 'i', my: 'my', mine: 'mine', him: 'he', his: 'he', her: 'she',
  them: 'they', their: 'they', us: 'we', our: 'we', 'cannot': 'can', "can't": 'can', "won't": 'will', "don't": 'do', "doesn't": 'do', "didn't": 'do',
  "isn't": 'be', "aren't": 'be', "wasn't": 'be', "weren't": 'be', "i'm": 'be', "it's": 'it', "that's": 'that', "let's": 'let', "you're": 'you',
  "we're": 'we', "they're": 'they', "i'll": 'will', "i've": 'have', "haven't": 'have', "hasn't": 'have', "couldn't": 'could', "shouldn't": 'should',
};

// ---------- 読み込み ----------
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.some((v) => v !== '')).map((r, n) => {
    const o = { _line: n + 2 };
    head.forEach((h, i) => { o[h] = (r[i] ?? '').trim(); });
    return o;
  });
}

const levels = new Map(parseCSV(readFileSync(join(HERE, 'cefrj_levels.csv'), 'utf8')).map((r) => [r.headword, LEVEL_NUM[r.level]]));
const easyKanji = new Set([...readFileSync(join(HERE, 'kanji_grade1-3.txt'), 'utf8').trim()]);
// 小1〜3の漢字でも読みがとくべつな語（今日、上手、父さんなど）
export const specialReadings = readFileSync(join(HERE, 'special_readings.txt'), 'utf8').split(/\r?\n/)
  .filter((l) => l.trim() && !l.startsWith('#')).map((l) => { const [word, ruby, except] = l.split('\t'); return { word, ruby, except }; });
const words = parseCSV(readFileSync(csvPath, 'utf8'));

// ---------- 道具 ----------
const problems = [];
function report(level, w, field, msg) { problems.push({ level, line: w._line, id: w.id || '(id なし)', field, msg }); }

function lemmas(tok) {
  const t = tok.toLowerCase();
  const out = new Set([t]);
  if (IRREGULAR[t]) out.add(IRREGULAR[t]);
  const add = (s) => { if (s && s.length > 1) out.add(s); };
  if (t.endsWith("'s")) add(t.slice(0, -2));
  if (t.endsWith('ies')) add(t.slice(0, -3) + 'y');
  if (t.endsWith('es')) add(t.slice(0, -2));
  if (t.endsWith('s')) add(t.slice(0, -1));
  if (t.endsWith('ied')) add(t.slice(0, -3) + 'y');
  if (t.endsWith('ed')) { add(t.slice(0, -2)); add(t.slice(0, -1)); if (t.at(-3) === t.at(-4)) add(t.slice(0, -3)); }
  if (t.endsWith('ing')) { add(t.slice(0, -3)); add(t.slice(0, -3) + 'e'); if (t.at(-4) === t.at(-5)) add(t.slice(0, -4)); }
  if (t.endsWith('er')) { add(t.slice(0, -2)); add(t.slice(0, -1)); if (t.endsWith('ier')) add(t.slice(0, -3) + 'y'); }
  if (t.endsWith('est')) { add(t.slice(0, -3)); add(t.slice(0, -2)); if (t.endsWith('iest')) add(t.slice(0, -4) + 'y'); }
  if (t.endsWith('ly')) { add(t.slice(0, -2)); if (t.endsWith('ily')) add(t.slice(0, -3) + 'y'); }
  return [...out];
}

function tokens(sentence) {
  return sentence.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) ?? [];
}

function containsHeadword(sentence, head) {
  const hw = head.toLowerCase();
  if (hw.includes(' ')) {
    // 熟語：各語がどれかの形で順に出てくるか
    const parts = hw.split(/\s+/);
    const toks = tokens(sentence).map((t) => lemmas(t));
    let k = 0;
    for (const ls of toks) { if (k < parts.length && ls.includes(parts[k])) k++; }
    return k === parts.length;
  }
  return tokens(sentence).some((t) => lemmas(t).includes(hw));
}

function stripRuby(s) { return s.replace(/\{([^|{}]+)\|([^{}]+)\}/g, '$1'); }
function checkJapanese(w, field) {
  const s = w[field];
  if (!s) return;
  const bad = s.match(/\{[^}]*$|^[^{]*\}|\{[^|}]*\}/g);
  if (bad) report('error', w, field, `ルビの書き方が崩れている：${bad.join(' ')}`);
  for (const m of s.matchAll(/\{([^|{}]+)\|([^{}]+)\}/g)) {
    if (!/[一-鿿々]/.test(m[1])) report('warn', w, field, `漢字のない部分にルビ：${m[0]}`);
    if (!/^[ぁ-ゟ゠-ヿー]+$/.test(m[2])) report('error', w, field, `読みがかなになっていない：${m[0]}`);
  }
  const outside = s.replace(/\{([^|{}]+)\|([^{}]+)\}/g, '');
  const hard = [...new Set([...outside].filter((c) => /[一-鿿]/.test(c) && !easyKanji.has(c)))];
  if (hard.length) report('error', w, field, `小4以上の漢字にルビがない：${hard.join('')}`);
  const special = [];
  let rest = outside;
  for (const sp of specialReadings) {
    const re = new RegExp(sp.word + (sp.except ? `(?![${sp.except}])` : ''), 'g');
    if (re.test(rest)) { special.push(sp.word); rest = rest.replace(re, ''); }
  }
  if (special.length) report('error', w, field, `読みがとくべつな語にルビがない：${special.join(' ')}（node tools/fix_ruby.mjs で付けられる）`);
}

// ---------- チェック ----------
const ids = new Map();
const byHeadPos = new Map();
for (const w of words) {
  if (!w.id) { report('error', w, 'id', 'id が空'); continue; }
  if (!/^w_[a-z0-9_]+$/.test(w.id)) report('error', w, 'id', 'id は w_ で始まる英小文字・数字・_ にする');
  if (ids.has(w.id)) report('error', w, 'id', `id が重複（${ids.get(w.id)} 行目）`);
  ids.set(w.id, w._line);
  const hp = `${w.headword}\t${w.pos}`;
  if (byHeadPos.has(hp)) report('warn', w, 'headword', `同じ見出し語・品詞が ${byHeadPos.get(hp)} 行目にもある`);
  byHeadPos.set(hp, w._line);
}

for (const w of words) {
  const drafted = Boolean(w.ja_meaning || w.example1_en);
  if (onlyDrafted && !drafted) continue;

  for (const f of ['kind', 'headword', 'pos', 'band', 'freq_score', 'reviewed']) {
    if (!w[f]) report('error', w, f, `${f} が空`);
  }
  for (const [f, vals] of Object.entries(ENUMS)) {
    if (w[f] !== undefined && w[f] !== '' && !vals.includes(w[f])) report('error', w, f, `${f} の値が想定外：${w[f]}`);
  }
  const fs = Number(w.freq_score);
  if (w.freq_score && !(fs >= 0 && fs <= 1)) report('error', w, 'freq_score', '0〜1 の数にする');
  for (const t of (w.themes || '').split(';').filter(Boolean)) {
    if (!THEMES.includes(t)) report('error', w, 'themes', `未定義のテーマ：${t}`);
  }

  if (!drafted) continue;   // ここから下は中身を書いた行だけ

  for (const f of ['ja_meaning', 'example1_en', 'example1_ja', 'example2_en', 'example2_ja']) {
    if (!w[f]) report('error', w, f, `${f} が空（例文は2本必要）`);
  }
  if (!w.abstractness) report('warn', w, 'abstractness', '抽象度（1〜3）が未設定');
  if (w.abstractness === '3' && !w.ja_concept) report('error', w, 'ja_concept', '抽象度3の語は概念の説明が必須');
  if (w.ja_concept && stripRuby(w.ja_concept).length > MAX_CONCEPT_CHARS) {
    report('warn', w, 'ja_concept', `${stripRuby(w.ja_concept).length} 字（目安 ${MAX_CONCEPT_CHARS} 字以内）`);
  }
  if (w.reviewed === 'true' && (w.themes || 'general') === 'general') report('warn', w, 'themes', 'レビュー済みなのにテーマが general のまま');

  for (const f of ['ja_meaning', 'ja_concept', 'example1_ja', 'example2_ja']) checkJapanese(w, f);

  for (const f of ['example1_en', 'example2_en']) {
    const s = w[f];
    if (!s) continue;
    const toks = tokens(s);
    if (toks.length > MAX_EXAMPLE_WORDS) report('error', w, f, `${toks.length} 語（${MAX_EXAMPLE_WORDS} 語以内）`);
    if (!containsHeadword(s, w.headword)) report('error', w, f, `見出し語 ${w.headword} が入っていない`);
    if (!/^[A-Z"']/.test(s) || !/[.!?]["']?$/.test(s)) report('warn', w, f, '大文字で始めて . ! ? で終える');
    const allowed = ALLOWED_LEVEL[w.band] ?? 1;
    const hw = w.headword.toLowerCase().split(/\s+/);
    const hard = [];
    toks.forEach((t, i) => {
      const ls = lemmas(t);
      if (ls.some((l) => hw.includes(l))) return;
      if (NAMES.has(t.toLowerCase())) return;
      if (/^[A-Z]/.test(t) && i > 0 && t.toLowerCase() !== 'i') return;   // 文中の固有名詞
      const lv = Math.min(...ls.map((l) => levels.get(l) ?? 9));
      if (lv > allowed) hard.push(lv === 9 ? `${t}(?)` : `${t}(${['', 'A1', 'A2', 'B1', 'B2'][lv]})`);
    });
    if (hard.length) report('warn', w, f, `見出し語より難しい語・未登録の語：${hard.join(' ')}`);
    const low = s.toLowerCase();
    const sens = SENSITIVE.filter((x) => new RegExp(`\\b${x}(s|d|ed|ing)?\\b`).test(low));
    if (sens.length) report('warn', w, f, `子ども向けに確認したい語：${sens.join(' ')}`);
  }

  for (const c of (w.confusables || '').split(';').filter(Boolean)) {
    if (!ids.has(c)) report('warn', w, 'confusables', `存在しない id：${c}`);
    const other = words.find((x) => x.id === c);
    if (other && other.family_id && other.family_id === w.family_id) report('error', w, 'confusables', `同じファミリーの語は紛らわしい語にしない：${c}`);
  }
}

// ---------- 出力 ----------
const errors = problems.filter((p) => p.level === 'error');
const warns = problems.filter((p) => p.level === 'warn');
for (const p of problems) {
  console.log(`${p.level === 'error' ? 'エラー' : '警告  '} ${String(p.line).padStart(4)}行 ${p.id.padEnd(22)} ${p.field.padEnd(13)} ${p.msg}`);
}
const drafted = words.filter((w) => w.ja_meaning || w.example1_en).length;
const reviewed = words.filter((w) => w.reviewed === 'true').length;
console.log(`\n${words.length} 語（中身あり ${drafted}、レビュー済み ${reviewed}）／エラー ${errors.length}、警告 ${warns.length}`);

if (jsonPath) {
  const out = words
    .filter((w) => exportAll || w.reviewed === 'true')
    .map((w) => ({
      id: w.id, kind: w.kind, headword: w.headword, pos: w.pos, band: w.band,
      freqScore: Number(w.freq_score), themes: (w.themes || 'general').split(';').filter(Boolean),
      abstractness: w.abstractness ? Number(w.abstractness) : null,
      jaMeaning: w.ja_meaning, jaConcept: w.ja_concept || null,
      examples: [[w.example1_en, w.example1_ja], [w.example2_en, w.example2_ja]]
        .filter(([en]) => en).map(([en, ja]) => ({ en, ja })),
      collocations: (w.collocations || '').split(';').filter(Boolean),
      familyId: w.family_id || null,
      confusables: (w.confusables || '').split(';').filter(Boolean),
      imageKey: w.image_key || w.id,
      reviewed: w.reviewed === 'true',
    }));
  writeFileSync(jsonPath, JSON.stringify({ generatedAt: new Date().toISOString(), count: out.length, words: out }, null, 1));
  console.log(`JSON に ${out.length} 語を書き出した：${jsonPath}`);
}
process.exit(errors.length ? 1 : 0);
