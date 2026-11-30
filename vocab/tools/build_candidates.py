"""CEFR-J 語彙プロファイルと wordfreq から、語彙候補（全件）と MVP 用 500 語の words.csv を作る。

使い方: python3 build_candidates.py <cefrj-vocabulary-profile-1.5.csv> <出力フォルダー>
"""
import csv
import re
import sys
from pathlib import Path

from wordfreq import zipf_frequency

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)

CONTENT_POS = {'noun', 'verb', 'adjective', 'adverb'}
# 英検 CSE の CEFR 対応（3級=A1、準2級=A2、2級=B1）と語彙数の目安から、CEFR-J の級を英検の帯に仮に当てる
BAND_OF = {'A1': 'g3', 'A2': 'g3', 'B1': 'pre2', 'B2': 'pre2plus'}
LEVEL_ORDER = {'A1': 1, 'A2': 2, 'B1': 3, 'B2': 4}

# CEFR-J の話題タグ → アプリの島（テーマ）
THEME_OF = {
    'Education': 'school', 'Books and literature': 'school', 'Language': 'school',
    'Family life': 'home', 'Objects and rooms': 'home', 'House and home': 'home', 'Daily life': 'home',
    'environment': 'nature', 'Weather': 'nature',
    'Food and drink': 'food',
    'Things in the town': 'town', 'shops and shopping': 'town', 'Shopping': 'town', 'Services': 'town', 'Places': 'town',
    'Travel and services vocab': 'travel', 'Ways of travelling': 'travel', 'Ways of traveling': 'travel',
    'Holidays': 'travel', 'Travel': 'travel',
    'Health and body care': 'health',
    'Work and Jobs': 'work', 'Work and jobs': 'work',
    'News': 'society', 'lifestyles and current affairs': 'society', 'Media': 'society', 'Film': 'free',
    'Technical and legal language': 'society', 'Scientific development': 'science',
    'Hobbies and pastimes': 'free', 'Hobbies and lifestyles': 'free', 'Leisure activities': 'free',
    'Free time': 'free', 'entertainment': 'free', 'Arts': 'free', 'Art': 'free',
    'Personal information': 'people', 'Personal identification': 'people',
    'Relations with other people': 'people', 'Nationalities and countries': 'people',
    'Clothes': 'people', 'Colours': 'people', 'feelings': 'people',
    'Adjectives: personality': 'people', 'description': 'people',
}

# 小学生向けアプリでは MVP に入れない語（内容が年齢に合わない）。候補一覧には理由付きで残す。
EXCLUDE = {
    'abortion', 'alcohol', 'beer', 'wine', 'whisky', 'whiskey', 'vodka', 'cigarette', 'cigar', 'tobacco',
    'drug', 'sex', 'sexy', 'sexual', 'kill', 'murder', 'murderer', 'gun', 'rifle', 'bomb', 'weapon',
    'suicide', 'rape', 'terrorist', 'terrorism', 'prison', 'prisoner', 'criminal', 'crime', 'drunk',
    'blood', 'dead', 'death', 'die', 'violence', 'violent', 'pub', 'bar', 'casino', 'gamble', 'gambling',
    'divorce', 'divorced', 'nightclub', 'smoke', 'smoking', 'shoot', 'attack', 'war', 'army', 'soldier',
}

FIELDS = ['id', 'kind', 'headword', 'pos', 'band', 'cefr_j', 'freq_score', 'freq_source', 'themes',
          'abstractness', 'ja_meaning', 'ja_concept', 'example1_en', 'example1_ja', 'example2_en', 'example2_ja',
          'collocations', 'family_id', 'confusables', 'image_key', 'reviewed', 'notes']


def slug(s):
    return re.sub(r'[^a-z0-9]+', '_', s.lower()).strip('_')


rows = list(csv.DictReader(SRC.open(encoding='utf-8')))
cands = []
for r in rows:
    lvl = r['CEFR'].strip()
    if lvl not in BAND_OF:
        continue
    head = r['headword'].split('/')[0].strip()      # 米英の綴りの違いは最初（米）を採る
    pos = r['pos'].strip()
    tags = []
    for k in ('CoreInventory 1', 'CoreInventory 2', 'Threshold'):
        tags += [t.strip() for t in r[k].split(',') if t.strip()]
    themes = sorted({THEME_OF[t] for t in tags if t in THEME_OF})
    z = zipf_frequency(head, 'en')
    cands.append({
        'headword': head, 'pos': pos, 'cefr_j': lvl, 'band': BAND_OF[lvl],
        'kind': 'phrase' if ' ' in head else 'word',
        'zipf': round(z, 2), 'themes': ';'.join(themes) or 'general',
        'content': pos in CONTENT_POS,
        'exclude': 'age' if head.lower() in EXCLUDE else '',
    })

# 全候補（A1〜B2）の一覧
cands.sort(key=lambda c: (LEVEL_ORDER[c['cefr_j']], -c['zipf'], c['headword']))
with (OUT / 'candidates.csv').open('w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=['headword', 'pos', 'kind', 'cefr_j', 'band', 'zipf', 'themes', 'content', 'exclude'])
    w.writeheader()
    for c in cands:
        w.writerow({k: c[k] for k in w.fieldnames})

# MVP 500 語：内容語で年齢に合う語のうち、A2（3級帯）250 語と B1（準2級帯）250 語を頻度順に取る。
# 同じ見出し語が別品詞・別級で出るときは、級の低いほうを1件だけ使う。
first_level = {}
for c in cands:
    first_level.setdefault(c['headword'].lower(), c['cefr_j'])
verbs = {c['headword'].lower() for c in cands if c['pos'] == 'verb'}


IRREGULAR = {'given', 'lost', 'paid', 'known', 'taken', 'written', 'broken', 'chosen', 'driven', 'grown',
             'hidden', 'spoken', 'stolen', 'frozen', 'fallen', 'built', 'bought', 'caught', 'left', 'made', 'sold'}


def verb_form(head, pos):
    """used / given / working のような、動詞の活用形がそのまま形容詞・名詞として載っている語を見分ける"""
    h = head.lower()
    if pos == 'verb':
        return False
    if h in IRREGULAR:
        return True
    if not re.search(r'(ed|en|ing)$', h):
        return False
    stems = {h[:-1], h[:-2], h[:-3], h[:-2] + 'e', h[:-3] + 'e', h[:-4] if h.endswith('ied') else ''}
    if h.endswith('ing') and len(h) > 5 and h[-4] == h[-5]:
        stems.add(h[:-4])                     # running -> run
    if h.endswith('ed') and len(h) > 4 and h[-3] == h[-4]:
        stems.add(h[:-3])                     # stopped -> stop
    return any(s in verbs for s in stems if s)


# 小学生向け・英検向けに外れる語（英国の制度語など）。レビューで増減する前提の最小限
OFF_TARGET = {'county', 'court', 'pro', 'democratic', 'press', 'full stop', 'make-up', 'being', 'anti', 'yeah',
              'gay', 'sports', 'military', 'bet', 'council', 'election', 'union', 'district', 'christian', 'holy',
              'religious', 'dude', 'cancer', 'arrest', 'swear', 'battle', 'nuclear', 'soul', 'witness', 'shot',
              'stupid', 'hunt', 'iron', 'stick', 'lie', 'hate', 'blame', 'crash', 'grab', 'capture', 'defeat'}

pool = [c for c in cands
        if c['content'] and not c['exclude'] and c['kind'] == 'word' and '-' not in c['headword']
        and c['headword'].lower() not in OFF_TARGET
        and first_level[c['headword'].lower()] == c['cefr_j']
        and not verb_form(c['headword'], c['pos'])]

# 品詞ごとの割合（帯あたり）。名詞に偏らないよう動詞と形容詞の枠を確保する
QUOTA = {'noun': 0.44, 'verb': 0.26, 'adjective': 0.20, 'adverb': 0.10}


def pick(level, n):
    seen, out = set(), []
    for pos, share in QUOTA.items():
        want = round(n * share)
        got = 0
        for c in sorted((c for c in pool if c['cefr_j'] == level and c['pos'] == pos), key=lambda c: -c['zipf']):
            key = c['headword'].lower()
            if key in seen:
                continue
            seen.add(key)
            out.append(c)
            got += 1
            if got == want:
                break
    # 端数の調整：足りない分を頻度順で埋める
    for c in sorted((c for c in pool if c['cefr_j'] == level), key=lambda c: -c['zipf']):
        if len(out) >= n:
            break
        if c['headword'].lower() not in seen:
            seen.add(c['headword'].lower())
            out.append(c)
    return sorted(out[:n], key=lambda c: -c['zipf'])


mvp = pick('A2', 250) + pick('B1', 250)
ids = set()
with (OUT / 'words.csv').open('w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=FIELDS)
    w.writeheader()
    for c in mvp:
        wid = 'w_' + slug(c['headword'])
        if wid in ids:
            wid += '_' + slug(c['pos'])
        ids.add(wid)
        w.writerow({
            'id': wid, 'kind': c['kind'], 'headword': c['headword'], 'pos': c['pos'], 'band': c['band'],
            'cefr_j': c['cefr_j'], 'freq_score': round(min(1, max(0, (c['zipf'] - 2) / 5)), 3),
            'freq_source': 'wordfreq', 'themes': c['themes'], 'reviewed': 'false',
        })

print('candidates', len(cands), 'pool', len(pool), 'mvp', len(mvp))
