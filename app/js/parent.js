// 保護者画面（PIN で子ども画面と分ける）：学習記録、量と時間帯の設定、語の管理、バックアップ、端末の状態
import * as db from './db.js';
import * as srs from './srs.js';
import * as audio from './audio.js';
import { esc, ruby, today, addDays, el, daysBetween } from './util.js';

const S = srs.state;

async function hashPin(pin) {
  const data = new TextEncoder().encode('kotodama:' + pin);
  if (crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0; for (const b of data) h = (h * 31 + b) >>> 0; return 'x' + h;
}

function pinPad(title, onDone, onCancel) {
  const ov = el(`<div class="overlay"><div class="panel pin"><h2>${title}</h2><div class="dots">○○○○</div>
    <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '×'].map((k) => `<button class="btn key" data-k="${k}">${k}</button>`).join('')}</div>
    <div class="err small"></div></div></div>`);
  document.body.appendChild(ov);
  let v = '';
  const dots = ov.querySelector('.dots');
  ov.querySelector('.pad').addEventListener('click', async (e) => {
    const k = e.target.dataset.k;
    if (k === undefined) return;
    if (k === '×') { ov.remove(); onCancel && onCancel(); return; }
    if (k === 'C') v = '';
    else if (v.length < 4) v += k;
    dots.textContent = '●'.repeat(v.length) + '○'.repeat(4 - v.length);
    if (v.length === 4) {
      const ok = await onDone(v, (msg) => { ov.querySelector('.err').textContent = msg; v = ''; dots.textContent = '○○○○'; });
      if (ok) ov.remove();
    }
  });
}

export function openParent(app, back) {
  if (!S.settings.pinHash) {
    let first = null;
    pinPad('おとなの へや：PIN を きめてください（4けた）', async (v, err) => {
      if (!first) { first = v; err('もう一度 入れてください'); return false; }
      if (first !== v) { first = null; err('ちがいました。はじめから'); return false; }
      S.settings.pinHash = await hashPin(v);
      await srs.saveSettings();
      showParent(app, back, 'records');
      return true;
    });
    return;
  }
  pinPad('PIN を 入れてください', async (v, err) => {
    if ((await hashPin(v)) !== S.settings.pinHash) { err('ちがいます'); return false; }
    showParent(app, back, 'records');
    return true;
  });
}

async function showParent(app, back, tab) {
  const tabs = { records: '学習記録', settings: '設定', words: '語の管理', backup: 'バックアップと端末' };
  app.innerHTML = `<div class="screen parent-screen"><header><button class="btn small back">← 子ども画面へ</button><div class="title">保護者画面</div></header>
    <nav>${Object.entries(tabs).map(([k, v]) => `<button class="tab ${k === tab ? 'sel' : ''}" data-t="${k}">${v}</button>`).join('')}</nav>
    <div class="pbody"></div></div>`;
  app.querySelector('.back').addEventListener('click', back);
  app.querySelectorAll('nav .tab').forEach((b) => b.addEventListener('click', () => showParent(app, back, b.dataset.t)));
  const body = app.querySelector('.pbody');
  const days = S.meta.lastBackupAt ? daysBetween(S.meta.lastBackupAt.slice(0, 10), today()) : null;
  if (days === null || days >= 7) {
    body.appendChild(el(`<div class="warn">学習記録のバックアップを${days === null ? 'まだ取っていません' : `${days}日取っていません`}。サイトデータの削除などで記録が消えることがあるので、週に1回「バックアップと端末」から書き出してください。</div>`));
  }
  if (tab === 'records') await records(body);
  if (tab === 'settings') settings(body, app, back);
  if (tab === 'words') words(body);
  if (tab === 'backup') await backup(body, app, back);
}

async function records(body) {
  const sessions = (await db.getAll('sessions')).sort((a, b) => b.date.localeCompare(a.date));
  const c = srs.stageCounts();
  const weak = S.words.map((w) => ({ w, p: srs.prog(w.id) })).filter((x) => (x.p.lapses || 0) > 0)
    .sort((a, b) => b.p.lapses - a.p.lapses).slice(0, 20);
  const week = [...Array(7)].map((_, i) => addDays(today(), -i));
  const weekWords = S.words.filter((w) => week.includes(srs.prog(w.id).metAt));
  body.insertAdjacentHTML('beforeend', `
    <h3>ステージ別の語数（出題対象 ${S.words.length} 語）</h3>
    <table class="tbl"><tr>${c.map((_, i) => `<th>${i}<br><small>${ruby(srs.STAGE_NAME[i])}</small></th>`).join('')}</tr><tr>${c.map((n) => `<td>${n}</td>`).join('')}</tr></table>
    <p class="small">初回診断：${S.meta.diagnosticDone ? `3級帯の正答率 ${Math.round(S.meta.g3Accuracy * 100)}%（${S.meta.diagnosticAt}）→ 新出語の比率 3級帯:準2級帯 = ${S.meta.bandRatio.join(':')}` : 'まだ'}。
      「すらすら正解」の基準：${(srs.fastMs() / 1000).toFixed(1)} 秒</p>
    <h3>日ごとの記録</h3>
    ${sessions.length ? `<table class="tbl"><tr><th>日付</th><th>問題数</th><th>正答率</th><th>新出語</th><th>時間</th><th>その日の分</th></tr>
      ${sessions.slice(0, 14).map((s) => `<tr><td>${s.date}</td><td>${s.questions}</td><td>${s.questions ? Math.round((s.correct / s.questions) * 100) : 0}%</td>
        <td>${s.newWords}</td><td>${Math.round(s.ms / 60000)}分</td><td>${s.done ? '済' : ''}${s.extra ? `＋おかわり${s.extra}` : ''}</td></tr>`).join('')}</table>` : '<p>まだ記録がありません。</p>'}
    <h3>この1週間に出会った語（${weekWords.length}）</h3>
    <p class="words-inline">${weekWords.map((w) => `${esc(w.headword)}（${ruby(w.jaMeaning.split('、')[0])}）`).join('　') || 'まだありません'}</p>
    <h3>苦手な語（まちがえた回数）</h3>
    <p class="words-inline">${weak.map((x) => `${esc(x.w.headword)}×${x.p.lapses}`).join('　') || 'まだありません'}</p>`);
}

function settings(body, app, back) {
  const s = S.settings;
  const reviewed = S.allWords.filter((w) => w.reviewed).length;
  body.insertAdjacentHTML('beforeend', `
    <label class="row">1日の問題数 <select name="dailyQuestions">${[20, 25, 30, 35, 40].map((n) => `<option ${n === s.dailyQuestions ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="row">新出語の上限（1日） <select name="newWordCap">${[0, 3, 5, 7, 10].map((n) => `<option ${n === s.newWordCap ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="row">使える時間帯 <select name="allowedFrom">${[...Array(25).keys()].map((n) => `<option ${n === s.allowedFrom ? 'selected' : ''}>${n}</option>`).join('')}</select> 時 〜
      <select name="allowedTo">${[...Array(25).keys()].map((n) => `<option ${n === s.allowedTo ? 'selected' : ''}>${n}</option>`).join('')}</select> 時</label>
    <label class="row">音声の速さ <select name="audioRate"><option value="1" ${s.audioRate === 1 ? 'selected' : ''}>ふつう</option><option value="0.8" ${s.audioRate === 0.8 ? 'selected' : ''}>ゆっくり</option></select></label>
    <label class="row"><input type="checkbox" name="includeDrafts" ${s.includeDrafts ? 'checked' : ''}> 未レビューの下書きの語も出す（レビュー済み ${reviewed} / ${S.allWords.length} 語）</label>
    <p class="small">試作のあいだは、レビュー済みの語が少ないので下書きも出しています。全語のレビューが終わったら外してください。</p>
    <h3>やり直し</h3>
    <button class="btn danger reset">学習記録をすべて消す</button> <button class="btn change-pin">PIN を変える</button>`);
  body.querySelectorAll('select, input[type=checkbox]').forEach((x) => x.addEventListener('change', async () => {
    const v = x.type === 'checkbox' ? x.checked : Number(x.value);
    s[x.name] = v;
    if (x.name === 'includeDrafts') srs.applyWordFilter();
    if (x.name === 'audioRate') audio.setRate(v);
    await srs.saveSettings();
  }));
  body.querySelector('.reset').addEventListener('click', async () => {
    if (!confirm('学習記録・設定・PIN をすべて消します。元に戻せません。先にバックアップを取りましたか？')) return;
    if (!confirm('本当に消しますか？')) return;
    await db.clearAll();
    location.reload();
  });
  body.querySelector('.change-pin').addEventListener('click', async () => {
    S.settings.pinHash = null;
    await srs.saveSettings();
    openParent(app, back);
  });
}

function words(body) {
  const ex = new Set(S.settings.excluded || []);
  body.insertAdjacentHTML('beforeend', `<p class="small">チェックを外した語は出題しません。下書き（未レビュー）の語には「下書き」と出ます。例文の直しは vocab/words.csv で行います。</p>
    <input class="search" placeholder="英語か日本語でさがす"><div class="wlist"></div>`);
  const list = body.querySelector('.wlist');
  const render = (q) => {
    const ws = S.allWords.filter((w) => !q || w.headword.includes(q) || w.jaMeaning.includes(q)).slice(0, 200);
    list.innerHTML = ws.map((w) => `<label class="wrow"><input type="checkbox" data-id="${w.id}" ${ex.has(w.id) ? '' : 'checked'}>
      <b>${esc(w.headword)}</b> ${ruby(w.jaMeaning)} <span class="tag">${w.band === 'g3' ? '3級帯' : '準2級帯'}</span>${w.reviewed ? '' : '<span class="tag draft">下書き</span>'}
      <span class="small">ステージ ${srs.prog(w.id).stage}</span><br><span class="small">${esc(w.examples[0].en)} ／ ${ruby(w.examples[0].ja)}</span></label>`).join('');
  };
  render('');
  body.querySelector('.search').addEventListener('input', (e) => render(e.target.value.trim()));
  list.addEventListener('change', async (e) => {
    const id = e.target.dataset.id;
    if (!id) return;
    if (e.target.checked) ex.delete(id); else ex.add(id);
    S.settings.excluded = [...ex];
    srs.applyWordFilter();
    await srs.saveSettings();
  });
}

async function backup(body, app, back) {
  let est = '';
  try { const e = await navigator.storage.estimate(); est = `${(e.usage / 1024 / 1024).toFixed(1)} MB 使用（上限の目安 ${(e.quota / 1024 / 1024).toFixed(0)} MB）`; } catch { est = '取得できません'; }
  let persisted = '不明';
  try { persisted = (await navigator.storage.persisted()) ? '許可されています' : '許可されていません（サイトデータの削除などで消えることがあります）'; } catch { /* 古い端末 */ }
  const a = audio.status();
  body.insertAdjacentHTML('beforeend', `
    <h3>バックアップ</h3>
    <p>前回：${S.meta.lastBackupAt ? S.meta.lastBackupAt.replace('T', ' ').slice(0, 16) : 'まだ'}</p>
    <button class="btn primary save">ファイルに書き出す</button> <button class="btn share">共有する</button>
    <label class="btn load">ファイルから読みこむ<input type="file" accept="application/json,.json" hidden></label>
    <p class="small">書き出したファイルは「ダウンロード」フォルダーに入ります。読みこむと、この端末の記録は上書きされます。</p>
    <h3>端末の状態</h3>
    <table class="tbl kv">
      <tr><th>記録の永続化</th><td>${persisted}</td></tr>
      <tr><th>使用容量</th><td>${est}</td></tr>
      <tr><th>音声</th><td>音声ファイル ${a.files} 件／端末の英語読み上げ：${a.tts ? esc(a.tts) : 'なし'}${!a.files && !a.tts ? '（ききとりクイズは出ません。音声ファイルの用意待ち）' : ''}</td></tr>
      <tr><th>語彙データ</th><td>${S.allWords.length} 語（出題対象 ${S.words.length} 語）</td></tr>
    </table>`);
  const name = () => `kotodama-backup-${today()}.json`;
  const blob = async () => new Blob([JSON.stringify(await db.exportAll())], { type: 'application/json' });
  const mark = async () => { S.meta.lastBackupAt = new Date().toISOString(); await srs.saveMeta(); };
  body.querySelector('.save').addEventListener('click', async () => {
    const url = URL.createObjectURL(await blob());
    const a2 = document.createElement('a');
    a2.href = url; a2.download = name();
    document.body.appendChild(a2); a2.click(); a2.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    await mark();
    alert(`${name()} を書き出しました`);
  });
  body.querySelector('.share').addEventListener('click', async () => {
    const file = new File([await blob()], name(), { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name() }); await mark(); } catch { /* キャンセル */ }
    } else alert('この端末では共有できません。「ファイルに書き出す」を使ってください');
  });
  body.querySelector('.load input').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!confirm('この端末の記録を、ファイルの内容で上書きします。よろしいですか？')) return;
    try {
      await db.importAll(JSON.parse(await f.text()));
      alert('読みこみました。アプリを開き直します');
      location.reload();
    } catch (err) { alert('読みこめませんでした：' + err.message); }
  });
}
