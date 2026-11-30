#!/usr/bin/env node
// 読みがとくべつな語（special_readings.txt）に、words.csv の中でまとめてルビを付ける。
//   node tools/fix_ruby.mjs words.csv
// すでにルビの中にある部分はさわらない。英語の列には漢字が無いので、ファイル全体に当てて問題ない。

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const path = process.argv[2];
if (!path) { console.error('使い方: node tools/fix_ruby.mjs words.csv'); process.exit(2); }

const list = readFileSync(join(HERE, 'special_readings.txt'), 'utf8').split(/\r?\n/)
  .filter((l) => l.trim() && !l.startsWith('#'))
  .map((l) => { const [word, ruby, except] = l.split('\t'); return { word, ruby, except }; });

let count = 0;
// 全部の語を1つの正規表現にして1回で置きかえる（長い語が先に当たる。置きかえた所に二重に当たらない）
const re = new RegExp(list.map((sp) => sp.word + (sp.except ? `(?![${sp.except}])` : '')).join('|'), 'g');
const byWord = new Map(list.map((sp) => [sp.word, sp.ruby]));
// ルビ {…} の外側だけを置きかえる
const parts = readFileSync(path, 'utf8').split(/(\{[^{}]*\})/);
for (let i = 0; i < parts.length; i += 2) {
  parts[i] = parts[i].replace(re, (m) => { count++; return byWord.get(m); });
}
writeFileSync(path, parts.join(''));
console.log(`${count} か所にルビを付けた`);
