# 語彙データ（MVP 用 500 語）

## ファイル

| ファイル | 内容 |
| --- | --- |
| words.csv | 語彙マスタ。MVP 用 500 語（3級帯 250、準2級帯 250）。全語の意味・例文などを下書き済み（未レビュー） |
| candidates.csv | 候補の全件（CEFR-J の A1〜B2、7,799 件）。級・品詞・頻度・テーマのヒント・除外理由つき。語の入れ替えに使う |
| tools/check_words.mjs | 品質チェックと JSON 書き出し（Node.js 18 以上、外部パッケージなし） |
| tools/build_candidates.py | candidates.csv と words.csv（中身なし）を作り直すスクリプト（Python と wordfreq が必要） |
| tools/cefrj_levels.csv | 例文の語の難しさを判定するための、見出し語ごとの CEFR-J の級 |
| tools/kanji_grade1-3.txt | 小学1〜3年の配当漢字 440 字（ルビ要否の判定用） |
| tools/special_readings.txt, tools/fix_ruby.mjs | 小1〜3の漢字でも読みがとくべつな語の一覧と、それにまとめてルビを付けるスクリプト |

## 使い方

```
node tools/check_words.mjs words.csv                      # 全体をチェック
node tools/check_words.mjs words.csv --only-drafted       # 中身を書いた行だけ
node tools/check_words.mjs words.csv --json words.json    # レビュー済みの語だけアプリ用 JSON に
```

エラーがあると終了コード 1 になるので、Git の pre-commit やビルドの前段に入れられます。

## レビューの流れ

1. words.csv を表計算ソフトかエディターで開き、下書きを直す（UTF-8 のまま保存）
2. 問題なければ reviewed を true にする。notes の「Claude下書き」は消してよい
3. `check_words.mjs` を通す。エラー 0 を確認し、警告は目で見て判断する
4. `--json` で書き出したものをアプリに入れる（未レビューの語は出題されない）

## 書き方の約束

| 項目 | 書き方 |
| --- | --- |
| ルビ | `{漢字|かんじ}`。小4以上の漢字には必須（チェックでエラー）。小3までの漢字でも、読みがとくべつな語（今日、上手、一人、部屋、父さんなど。tools/special_readings.txt）は必須で、`node tools/fix_ruby.mjs words.csv` でまとめて付けられる |
| 複数の値 | `;` で区切る（themes、collocations、confusables） |
| themes | school, home, nature, food, town, travel, health, work, society, science, free, people, general |
| abstractness | 1＝物の名前など具体的、2＝中間、3＝抽象的（3は ja_concept が必須） |
| 例文 | 2本、各12語以内。見出し語を必ず含める。それ以外の語は見出し語より易しい語（3級帯は CEFR-J の A1、準2級帯は A2 まで） |
| ja_concept | 40字以内の目安。子どもが日本語でも知らない概念の説明 |
| family_id | 派生語のまとまり（decide と decision は f_decide） |
| confusables | 選択肢に混ぜる紛らわしい語の id。同じ family_id の語は入れない（エラー） |

## 下書きの方針（v1）

500 語すべてをこの方針で下書きしています（notes が「Claude下書き（方針v1）」の行）。reviewed は人が確認してから true にします。

| 項目 | 方針 |
| --- | --- |
| 場面 | 学校・家・友だち・動物・スポーツなど子どもの生活。社会的な語（government、tax など）も町や学校の身近な例から入る |
| 避ける内容 | こわい・不安になる場面（事故や災害で人があぶない、お金に困る）、性別による役割のかたより（料理はいつも母、など） |
| 人物 | I / we か名前（Ken、Aya、Emma、Tom、Mr. Kato など）。he / she はなるべく使わない |
| 英語 | 12語以内で、ふつうに言う形。1本目は基本の意味、2本目はよく使う形（be proud of ~ など）。3級帯の例文に A2 の語が混じるのは、自然さを優先して許している（警告として残る） |
| 日本語訳 | 子どもが言う自然な言い方。「あなた」「彼」「彼女」は使わず、名前・「きみ」・主語の省略で訳す。一人称は「わたし」 |
| 表記 | 小4以上の漢字はルビ必須。子どもがふだんかなで書く語（かんぺき、ころぶ）はかなのまま |
| ja_meaning | 英検の選択肢で問われる意味を先に、2つまで |

## 選び方と仮置きの前提

- 帯は CEFR-J の級から仮に当てています：A1・A2 → g3（3級帯）、B1 → pre2（準2級帯）、B2 → pre2plus。英検 CSE と CEFR の対応（3級＝A1、準2級＝A2、2級＝B1）と、級ごとの語彙数の目安からの近似です
- MVP 500 語は、A2 と B1 の内容語（名詞・動詞・形容詞・副詞）から、品詞の割合（名詞 44%、動詞 26%、形容詞 20%、副詞 10%）を保って頻度順に選んでいます
- 次の語は外しています：複数語の表現とハイフンでつながった語（熟語は過去問から別に作る）、動詞の活用形の形容詞（used、given など）、子ども向けに合わない語、英国の制度語など。外した語は candidates.csv の exclude 列か、build_candidates.py の OFF_TARGET で分かります
- freq_score は一般的な英語の頻度（wordfreq の Zipf 値を 0〜1 に換算）で、ニュース寄りの語（government、policy など）が上に来やすいです。過去問の頻度が手に入ったら差し替え、freq_source を kakomon にします
- build_candidates.py が選んだ語のうち、子ども向けの例文が作れない 10 語を同じ帯・同じ品詞の候補と入れ替えています：soil（動詞）→ stretch、counter（動詞）→ announce、finance（動詞）→ volunteer、grant（動詞）→ forgive、function（動詞）→ compare、round（副詞）→ easily、vice → amazing、joint → environmental、mass → tiny、fifth → climate。stream・cycle・occasion・format は同じ帯の名詞に変えています。build_candidates.py で作り直すと元に戻るので注意
- CEFR-J の A1 の語（3級帯の基本語）は MVP に入れていません。初回診断で抜けている語が分かったら、candidates.csv から足します

## 出典とライセンス

| データ | 出典 | 条件 |
| --- | --- | --- |
| 見出し語・品詞・級・話題タグ | CEFR-J Vocabulary Profile ver. 1.5（東京外国語大学 投野研究室）、Open Language Profiles 経由 | 研究・商用とも無償。出典の明記が必要 |
| 頻度（freq_score） | wordfreq（Robyn Speer） | データは CC BY-SA 4.0 |
| 小学1〜3年の配当漢字 | KANJIDIC（kanji-data リポジトリ経由） | CC BY-SA 4.0 |
| 意味・概念説明・例文・コロケーション | Claude による下書き | 要レビュー |
