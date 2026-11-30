# タブレット動作チェック

Fire タブレット（Silk）で英単語ゲームの PWA が動くかを確かめるページです。外部ライブラリは使っていません。

## ファイル

| ファイル | 役割 |
| --- | --- |
| index.html | 画面と手順 |
| check.js | チェック処理（Service Worker、Cache API、IndexedDB、storage.persist、音声4種、読み上げ、インストールの案内、レポート） |
| sw.js | 全ファイルを先にキャッシュし、以後はキャッシュから返す Service Worker |
| manifest.webmanifest, icon-*.png | インストール用の設定とアイコン |
| test.mp3 | 0.8 秒のテスト音（660Hz → 880Hz） |

## 置き場所

Service Worker は HTTPS でしか動かないので、HTTPS の静的ホスティングに置きます。サーバー側の処理は要りません。

- Cloudflare Pages：`npx wrangler pages deploy tablet-check --project-name tablet-check`、またはダッシュボードの Direct Upload でフォルダーをアップロード
- GitHub Pages：リポジトリの公開フォルダーに置く

家庭内 LAN の `http://192.168.x.x` では Service Worker が動かないので、そのままでは使えません。

## 手順（タブレット側）

画面上部の手順に従います。要点は次の4つです。

1. Wi-Fi ありで開き、1回再読み込みする
2. 音声 A〜D を押して、聞こえたかを答える
3. 機内モードにしてブラウザーを閉じ、開き直す → 表示されればオフライン OK
4. 再起動後に「起動回数」が増えていれば、学習記録が残る

最後に「レポートをコピー」を押し、出てきた JSON を送ってください。

## 判定

| 結果 | 使い方 |
| --- | --- |
| オフライン起動・音声（A か C）・起動回数の増加がすべて OK | Fire で本番の PWA を使う |
| オフライン起動だけ NG、C（保存した音声）が OK | 音声・画像を IndexedDB に保存し、「起動時だけネットが必要」として Fire で使うか決める |
| 音声が全部 NG、または起動回数が増えない | Android 14 のタブレットに切り替える |

## 作り直すとき

ファイルを変えたら、sw.js の `CACHE` の名前（`fire-check-v1`）を変えてから置き直します。変えないと、タブレットに古いファイルが残ります。
