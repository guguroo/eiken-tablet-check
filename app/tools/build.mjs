#!/usr/bin/env node
// アプリ用の語彙 JSON を作り、Service Worker のキャッシュ名を中身に合わせて更新する。
//
//   node app/tools/build.mjs          レビュー済みの語だけ（本番）
//   node app/tools/build.mjs --all    未レビューの下書きも含める（試作・確認用）
//
// 語彙のチェックでエラーがあれば止まる。リポジトリのルートで実行する。

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const all = process.argv.includes('--all');
if (!existsSync('app/data')) mkdirSync('app/data');
const args = ['vocab/tools/check_words.mjs', 'vocab/words.csv', '--json', 'app/data/words.json'];
if (all) args.push('--all');
try {
  const out = execFileSync(process.execPath, args, { encoding: 'utf8' });
  console.log(out.split('\n').filter((l) => !l.startsWith('警告')).join('\n').trim());
} catch (e) {
  console.error(e.stdout || e.message);
  console.error('語彙のチェックでエラーがあったので止めました');
  process.exit(1);
}

// 音声と絵の一覧。アプリはこれを見て、あるファイルだけ使う（無い語は仮の絵・端末の読み上げ）
const audioDir = 'app/audio';
const imageDir = 'app/images';
for (const d of [audioDir, imageDir]) if (!existsSync(d)) mkdirSync(d);
const audio = readdirSync(audioDir).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)).sort();
writeFileSync(join(audioDir, 'index.json'), JSON.stringify({ files: audio }));
const images = readdirSync(imageDir).filter((f) => /\.(png|svg)$/.test(f)).sort();
writeFileSync(join(imageDir, 'index.json'), JSON.stringify({ files: images }));
console.log(`音声 ${audio.length} 件、絵 ${images.length} 件を index.json に書いた`);

// キャッシュ名＝アプリのファイルの中身のハッシュ。中身が変わったときだけ端末側で更新が入る
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const files = walk('app').filter((p) => !p.includes('tools') && !p.endsWith('sw.js') && !p.endsWith('.md')).sort();
const h = createHash('sha256');
for (const f of files) h.update(relative('app', f)).update(readFileSync(f));
const version = h.digest('hex').slice(0, 10);
const precache = files.filter((f) => !f.endsWith('.mp3')).map((f) => './' + relative('app', f).replace(/\\/g, '/'));
let sw = readFileSync('app/sw.js', 'utf8');
sw = sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`);
sw = sw.replace(/const FILES = \[[\s\S]*?\];/, `const FILES = [\n  './',\n${precache.map((f) => `  '${f}',`).join('\n')}\n];`);
writeFileSync('app/sw.js', sw);
console.log(`sw.js の VERSION を ${version}、先読みを ${precache.length + 1} 件にした`);
