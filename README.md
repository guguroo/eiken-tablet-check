# eiken-tablet-check

英単語ゲームアプリ「英検ボキャビル」（仮称）の資料置き場です。中身は、タブレットで PWA が動くかを確かめる検証ページ、設計書、語彙データ、アプリの試作（MVP）です。

- アプリの試作：https://guguroo.github.io/eiken-tablet-check/app/
- 検証ページ：https://guguroo.github.io/eiken-tablet-check/
- 引き継ぎメモ：[docs/handoff.md](docs/handoff.md)

## 構成

| パス | 中身 |
| --- | --- |
| `index.html` `check.js` `sw.js` `manifest.webmanifest` `icon-*.png` `test.mp3` | 検証ページ（GitHub Pages でリポジトリのルートから配信） |
| [app/](app/README.md) | アプリの試作（MVP）。5モード、ライトナー方式、初回診断、端末内保存、バックアップ |
| [docs/handoff.md](docs/handoff.md) | 決まったこと・次にやること・未決事項 |
| [docs/design.md](docs/design.md) | 設計書（学習設計、ゲームモード、アルゴリズム、画面、技術構成、ロードマップ） |
| [docs/tablet-check.md](docs/tablet-check.md) | 検証ページの置き方・手順・判定基準 |
| [vocab/](vocab/README.md) | 語彙マスタ（MVP 500語）、候補一覧、品質チェックツール |

設計書の原本は非公開の場所にあります。ここにある設計書は、学習者の学年やスコアなどの個人情報を一般化した写しです。

## データの出典

語彙データには、CEFR-J Vocabulary Profile（東京外国語大学 投野研究室）、wordfreq、KANJIDIC 由来のデータが含まれます。出典と利用条件は [vocab/README.md](vocab/README.md) を参照してください。

## 検証ページを更新するとき

`sw.js` の `CACHE` の名前（`fire-check-v1`）を変えてから push します。変えないと、タブレットに古いファイルが残ります。
