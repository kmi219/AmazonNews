# Amazon Sale Hub v3

Amazon.co.jpのセール商品と、Amazon公式ニュースに掲載されたセール関連の発表・予告を分けて確認する個人用PWAです。

## v3の変更点
- Creators APIの商品検索を8カテゴリから16カテゴリに拡張
- Amazon公式ニュースRSS（`https://www.aboutamazon.jp/rss/feed.rss`）を1時間ごとに確認
- RSSからセール関連キーワードを含む公式記事だけを抽出し、公式記事・記事公開日・概要・リンクを表示
- ブラックフライデー、プライムデー、プライム感謝祭、初売り、スマイルSALE、タイムセール、ポイントDEAL祭りを分類
- 商品セールと公式発表を別セクションに表示
- 新しく検出した公式発表も24時間の通知一覧に追加
- 商品セールの開始時刻・終了時刻・アクセス区分を取得できる場合に保持
- Amazon公式RSS監視はCreators APIの認証情報が未設定でも独立して実行
- Service Workerのキャッシュ名を更新

## 取得対象・制約

### 商品セール
Creators APIのSearchItemsで以下の16語句を検索し、`offersV2.listings[].dealDetails` が返る商品を表示します。

- ゲーミングマウス、ゲーミングキーボード、ゲーミングヘッドセット、ゲーミングモニター
- グラフィックボード RTX、グラフィックボード Radeon
- CPU Ryzen、CPU Intel Core
- NVMe SSD、SATA SSD、DDR5 メモリ、DDR4 メモリ
- PCケース 電源ユニット、Wi-Fi ルーター、Webカメラ マイク、イヤホン ヘッドホン

Creators APIはAmazon全体のセール一覧ではありません。検索語句に一致し、APIが返す上位商品内にセール情報が含まれるものだけを検知します。APIの制約上、全商品・全セールを網羅するものではありません。

### 公式発表・予告
About Amazon Japanの公式RSSを読み、セール関連キーワードを含む記事を抽出します。これはAmazon.co.jpの全告知ページやタイムセール一覧を網羅する仕組みではありません。記事タイトル・概要・公開日を表示し、開催日程を推測して補完しません。開催期間や対象商品は必ずリンク先の公式記事で確認してください。

RSS初回取得時は既存記事を基準データとして登録し、通知を大量発生させません。2回目以降に初めて検知した記事だけを新着通知に追加します。

### 通知
- アプリ内通知一覧は直近24時間
- ブラウザ通知はアプリを開いている間の定期再確認時に表示
- アプリを完全に閉じた状態で届くWeb Push通知には未対応（Push購読・VAPID設定が別途必要）
- 「新着」はこのアプリが新たに検知したという意味で、Amazonで公開された瞬間を保証しません

## 必要な環境
- Cloudflare Workers + Workers Assets
- Cloudflare D1
- Cloudflare KV
- Creators APIを使う場合は有効な認証情報とPartner Tag
- Node.js 20以降（ローカルテスト用）

公式発表RSSだけを監視する場合でも、Cloudflare D1・KV・Workerの設定が必要です。Creators APIの商品検索を使う場合は、Creators APIの利用資格も必要です。

## Cloudflareへのデプロイ
1. このフォルダをPrivate GitHub repositoryへアップロードします。
2. Cloudflare WorkersでGitHub連携し、`npm install`後に`npm run deploy`を実行します。
3. Cloudflare D1で`amazon-sale-hub`データベースを作成し、`schema.sql`を実行します。既存v2データベースの場合も、このSQLを再実行して追加テーブルを作成してください（既存テーブルは保持されます）。
4. Cloudflare KV namespaceを作成します。
5. `wrangler.toml`内のD1 `database_id` とKV `id`を実際のIDに置き換えます。
6. WorkerのSettings > Variables and Secretsに設定します。
   - `CREATORS_CLIENT_ID`（Secret、商品セール検索を使う場合）
   - `CREATORS_CLIENT_SECRET`（Secret、商品セール検索を使う場合）
   - `PARTNER_TAG`（商品セール検索を使う場合）
   - `ADMIN_KEY`（Secret、長いランダム値）
7. デプロイ後、Cron Triggerが毎時0分に実行されます。初回スキャン後、次回以降に新着検知が有効になります。
8. Worker URLをAndroid Chromeで開き、メニューから「ホーム画面に追加」を選びます。

## 手動スキャン
保護者が管理する端末からPOST `/api/admin/scan`へ`x-admin-key`ヘッダーを付けると手動スキャンできます。管理キーを公開画面やURLに埋め込まないでください。

## API
- `GET /api/health`：稼働確認
- `GET /api/feed`：商品セール一覧
- `GET /api/announcements`：Amazon公式ニュースのセール関連記事
- `GET /api/notifications`：直近24時間の新着通知
- `POST /api/admin/scan`：管理者用手動スキャン

## テスト
Node.js 20以降で `npm test` を実行します。

## 公式資料
- Creators API SearchItems: https://affiliate.amazon.co.jp/creatorsapi/docs/en-us/api-reference/operations/search-items
- Creators API OffersV2: https://affiliate.amazon.co.jp/creatorsapi/docs/en-us/api-reference/resources/offersV2
- Creators API Introduction: https://affiliate.amazon.co.jp/creatorsapi/docs/en-us/introduction
- About Amazon Japan RSS: https://www.aboutamazon.jp/rss/feed.rss

## 注意
- 認証情報・Partner TagはCloudflareのサーバー環境変数に設定し、チャットやGitHubに貼らないでください。
- Amazon APIの商品情報はブラウザのLocalStorage/Service Workerへ保存しません。
- サーバー側の商品情報キャッシュは最大1時間です。
- 価格・在庫・割引率は購入者ごとに異なる場合があります。購入前にAmazonの商品ページで確認してください。
- 本アプリはAmazonの公式アプリではありません。
- 日本向けAmazonアソシエイトの最新ライセンス・運営規約を公開前にアカウント所有者が確認してください。
