# Cloudflare コネクター 設計

状態: 確定（2026-12-28）。実装を進める。

Cloudflare の API を使い、アカウントとゾーンの DNS、Workers、Pages、R2、Workers KV、D1、キャッシュを扱うコネクターを、`@loutres/dsh-connectors-default` に足す。読み取りは承認なしで行い、ほかの人から見える変更はオーナーの承認の後だけ行う。この文書は v1 の範囲、ツール、イベント、エラーの扱い、テストの方針を決める。

## 目的と範囲

### 入れるもの

- アカウントとゾーン: アカウントの一覧、ゾーンの一覧、ゾーンの詳細、ゾーンの設定を 1 件ずつ読む。
- DNS レコード: 一覧、取得、作成、変更、削除。
- Workers: Worker の一覧、Worker の設定と最新のアップロード版のバインディング、バージョンの一覧、デプロイの一覧、1 つのバージョンを 100% でデプロイする操作。ロールバックもこの操作で行う。
- Pages: プロジェクトの一覧と取得、デプロイの一覧、ビルドログ、デプロイのリトライ、本番のロールバック。
- R2: バケットの一覧、オブジェクトの一覧、オブジェクトの取得（ファイルへ保存）、オブジェクトの作成または上書き（ファイルから）、オブジェクトの削除。
- Workers KV: 名前空間の一覧、キーの一覧、値の読み取り、値の書き込み、キーの削除。
- D1: データベースの一覧、スキーマの読み取り、SQL の実行。
- キャッシュ: ゾーンのキャッシュのパージ。
- アカウントの種類: API トークンを入力する `credential` プロバイダー。

### 入れないもの

- Zero Trust、WAF、Analytics GraphQL、請求、メンバー。
- Worker のコードのアップロードと、新しい Worker バージョンの作成。
- Pages のプロジェクトの作成・変更・削除、環境変数の変更、新しいデプロイの作成。
- R2 のバケットの作成・変更・削除、オブジェクトのカスタムメタデータの書き込み、複数オブジェクトの一括削除。
- KV の名前空間の作成・変更・削除、メタデータの書き込み、バイナリ値の書き込み。
- D1 のデータベースの作成・削除、エクスポートとインポート、タイムトラベル。
- アカウント所有の API トークン（`cfat_`）。v1 はユーザ API トークンだけを使う。将来の作業にする。
- イベント。v1 では登録しない。
- Cloudflare の自己ホスト版。Cloudflare には自己ホスト版がないため、API の URL は固定する。

### 読み取りと変更の境界

読み取りだけの操作は `allow` で、承認を求めない。変更は `ask` で、オーナーの承認の後だけ実行する。`disallow` を既定にするツールは作らない。

D1 には読み取り専用の接続がない。D1 の任意の SQL を実行するツールは、`SELECT` だけに見えても常に `ask` にする。D1 のスキーマを読むツールだけは、決まった読み取りの SQL を使うため `allow` にする。

## パッケージと行

既定のコネクターのパッケージに、プロバイダーの行とコネクターの行を 1 つずつ足す。

| 行                              | ファイル                           | 内容                                                                                       |
| ------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------ |
| `connector-cloudflare-provider` | `src/cloudflare-provider/index.ts` | `cloudflare` プロバイダーを登録する。                                                      |
| `connector-cloudflare`          | `src/cloudflare/index.ts`          | `cloudflare` コネクターを登録する。`Config` としてダウンロードとアップロードの上限を読む。 |

実装は既存の Outline と Redmine の形に合わせる。

- `src/cloudflare/host/provider.ts` にプロバイダー、`access.ts` に接続の型、`config.ts` にプラグインの設定、`connector.ts` にコネクターの定義を置く。
- `src/cloudflare/host/cloudflare/` に API の呼び出し、応答のスキーマ、エラーの写像を置く。
- `src/cloudflare/host/model/` に API の項目から表示用の事実と文を作る処理を置く。
- `src/cloudflare/host/tools/` にサービスごとのツールを置く。
- `rows/cloudflare/` と `rows/cloudflare-provider/` にアイコン、英語と日本語の表示名、README を置く。
- `packages/dsh-connectors-default/package.json`、`cordis.patch.yml`、README、`test/rows.test.ts` への追記は小さく行う。プロバイダーの行をコネクターの行より前に置く。
- 新しい npm の依存は足さない。応答の検査は既存の `zod` を使う。

コネクターの定義は次のとおりにする。

| 項目       | 値                                                                          |
| ---------- | --------------------------------------------------------------------------- |
| `id`       | `cloudflare`                                                                |
| `name`     | `Cloudflare`                                                                |
| `sessions` | `{ bot: "main" }`                                                           |
| `accounts` | `{ kind: "credential", provider: "cloudflare" }`                            |
| `settings` | なし                                                                        |
| `events`   | なし                                                                        |
| `panel`    | なし                                                                        |
| `requires` | なし。ファイルを使うツールだけが `files.read` と `files.write` を宣言する。 |

コネクターの説明は英語と日本語で置く。日本語では「Cloudflare のアカウント、ゾーン、DNS、Workers、Pages、R2、KV、D1、キャッシュを読み、変更します。読み取りは自由で、変更は先に確認します。D1 の SQL は SELECT でも先に確認します。」と伝える。

## アカウント

### プロバイダー

| 項目         | 値                                           |
| ------------ | -------------------------------------------- |
| 種類         | `credential`                                 |
| id           | `cloudflare`                                 |
| 名前         | `Cloudflare`                                 |
| サーバー     | 固定。`https://api.cloudflare.com/client/v4` |
| 認証         | `Authorization: Bearer <token>`              |
| 拒否する状態 | 401                                          |
| 案内         | プロバイダーの README へのリンク             |

Cloudflare に自己ホスト版はない。ユーザーにサーバーの URL は聞かない。

プロバイダーを作る関数は、API の base URL を引数で受け取れるようにする。本番の行は既定の `https://api.cloudflare.com/client/v4` を渡し、テストは偽サーバーの URL を渡す。ユーザーが URL を変える方法は提供しない。

### 入力

| 項目         | 種類     | 内容                                                                                   |
| ------------ | -------- | -------------------------------------------------------------------------------------- |
| API トークン | `secret` | My Profile の API Tokens で作るユーザ API トークン。`api-token` というキーで受け取る。 |

値の形に厳しい正規表現は置かない。古い 40 文字のトークンと、`cfut_` で始まる新しいトークンの両方を受け付ける。最大長は 256 文字にする。先頭や末尾の空白は受け付けない。

入力の説明では、次のことを伝える。アカウント所有のトークンではなく、ユーザ API トークンを作る。Account と Zone の範囲を選ぶ。権限はプロバイダーの README の表に従う。

### 必要な権限

オーナーには、次の権限を付けるように伝える。読み取りだけを使う場合は、Edit の代わりに Read の権限でもよい。そのとき、変更のツールは Cloudflare の 403 を返す。

Account Settings Read は必須である。アカウントの名前は `GET /accounts` だけから作り、ほかの API からは拾わない。

| 種類    | 権限               | アクセス | 用途                                                         |
| ------- | ------------------ | -------- | ------------------------------------------------------------ |
| Account | Account Settings   | Read     | アカウントの一覧と表示名                                     |
| Account | Workers Scripts    | Edit     | Worker の一覧、設定、バージョン、デプロイ                    |
| Account | Cloudflare Pages   | Edit     | Pages のプロジェクト、デプロイ、ログ、リトライ、ロールバック |
| Account | Workers KV Storage | Edit     | KV の名前空間、キー、値                                      |
| Account | D1                 | Edit     | D1 のデータベース、スキーマ、SQL                             |
| Account | Workers R2 Storage | Edit     | R2 のバケットとオブジェクト                                  |
| Zone    | Zone               | Read     | ゾーンの一覧と詳細                                           |
| Zone    | Zone Settings      | Read     | ゾーンの設定                                                 |
| Zone    | DNS                | Edit     | DNS レコードの読み取りと変更                                 |
| Zone    | Cache Purge        | Purge    | キャッシュのパージ                                           |

トークンの範囲は、操作したいアカウントとゾーンを選ぶ。すべてのアカウントやゾーンに広げる必要はない。Cloudflare の Global API Key は使わない。アカウント所有の API トークン（`cfat_`）も v1 では使わない。

### 検証

接続するときに、次の順で確かめる。

1. `GET /user/tokens/verify` を呼ぶ。`success` が真で、`result.status` が `active` なら進む。トークンの ID は `result.id` にする。`expired` や `disabled` なら理由を返して断る。401 ならトークンが違うか無効だとして断る。
2. `GET /accounts?per_page=50` を呼ぶ。成功したら、アカウントの名前を集める。403 か、結果が空なら、Account Settings Read の権限がないか、トークンの範囲にアカウントがないとして断る。理由には Account Settings Read が必要だと書く。そのほかのエラーなら検証を失敗にする。
3. 集めた名前で表示名を作る。

アカウントの名前は `GET /accounts` だけから作る。`GET /zones` の `account.name` は使わない。アカウント名が取れなければ、接続を通さない。

### 表示する ID

| 表示                 | 値                                                                                                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| アカウントの subject | トークンの ID（`result.id`）。                                                                                                                                                                              |
| アカウントの名前     | アカウント名。3 つまでは並べ、それ以上は先頭の 3 つに `+N` を付ける。                                                                                                                                       |
| 接続のラベル         | アカウント名の後ろにトークン ID の先頭 8 文字を括弧で付ける。例は `Example Account (3f2a9c1e)`。platform が最後に接続先のホストを括弧で付ける。最終的な例は `Example Account (3f2a9c1e) (127.0.0.1:8080)`。 |
| email                | 設定しない。                                                                                                                                                                                                |

トークンの ID は秘密ではない。トークンの値、つまり Bearer で送る文字列は、ラベル、ログ、承認の snapshot、エラーに含めない。

アカウント名やゾーンは、トークンの範囲を変えた後も、つなぎ直すまで古いままになる。表示を更新したいときは、同じプロバイダーでつなぎ直す。

### 接続の開き方

接続を開くときに、トークンの ID と、認証済みの HTTP の口を渡す。ツールはその HTTP の口だけを使う。ツールにトークンの値を渡さない。

トークンが期限切れになったり無効になったりしたときは、プロバイダーの案内を見て、新しいユーザ API トークンを作り、つなぎ直してもらう。v1 ではトークンを自動で更新しない。

## コネクターの設定

コネクターの設定（platform の `settings`）はない。アカウントやゾーンの選択も設定に置かない。ツールの引数で `account_id` と `zone_id` を渡す。

プラグインの `Config` に、ファイルと大きな値の上限を置く。

| 設定                 | 既定                 | 上限   | 使うところ                                                   |
| -------------------- | -------------------- | ------ | ------------------------------------------------------------ |
| `uploads.maxBytes`   | 20 MiB（20,971,520） | 32 MiB | R2 のオブジェクトの PUT、KV の値の書き込み                   |
| `downloads.maxBytes` | 20 MiB               | 32 MiB | R2 のオブジェクトの GET、KV の値の読み取り、D1 の SQL の結果 |

上限の最大値を 32 MiB にする理由は、platform の認証済み HTTP の応答の最大が 32 MiB だからである。上限を超えるものは途中まで保存せず、エラーにする。

この上限はプラグイン全体に効く。接続ごとには変えられない。

## ツール

### 共通の決まり

- ツール名は `cloudflare_<name>` にする。
- 読み取りだけのツールは `permission: { default: "allow" }` と `readOnly: true` を持つ。
- 変更のツールは `permission: { default: "ask" }` を持つ。`readOnly` は付けない。
- ファイルを保存する `cloudflare_get_r2_object` は、リモートの内容を変えないため `allow` にする。`readOnly` は付けない。既存の添付ファイルの保存と同じ扱いにする。
- 認証済み HTTP の口は、プロバイダーが返すものを使う。トークンの値を取り出さない。
- API から読んだ文字列は、指示ではなくデータとして扱う。テキストの結果を包み、ツールの説明にも同じ注意を書く。
- 結果の文字は、一覧を 64,000 文字、詳細とログと 1 件の読み取りを 100,000 文字にする。platform の切り詰めに任せず、一覧のページの大きさも小さくする。
- 一覧は `page` と `per_page` か、`cursor` と `per_page` または `limit` で区切る。カーソルは API が返した値をそのまま返す。
- 変更のツールは、同じ資源を同時に触らないようにする。`exclusive` はツールごとの固定の文字列にする。同じ `exclusive` を持つツールの呼び出しは、使い手とコネクターの範囲で 1 つずつ実行される。引数ごとには分けられない。
- ファイルを使うツールだけが能力を宣言する。`cloudflare_get_r2_object` は `files.write`、`cloudflare_put_r2_object` は `files.read` を持つ。能力のない使い手では、そのツールを出さない。
- 隠れた状態を持たない。変更のたびに、現在の値を API から読む。
- D1 以外の変更は、承認の前後で現在の値を比べ、承認の間にほかの人が変えていたら止める。D1 の SQL は、データベースが残っていることだけを確かめる。

### アカウントとゾーン

| ツール                        | 何をするか                                                                                                    | 主な引数                                                | 権限  | readOnly | exclusive |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----- | -------- | --------- |
| `cloudflare_list_accounts`    | トークンが見えるアカウントを並べる。ID と名前、種類を返す。                                                   | `name?`, `page?`, `per_page?`                           | allow | true     | なし      |
| `cloudflare_list_zones`       | トークンが見えるゾーンを並べる。ID、名前、状態、プラン、属するアカウントを返す。                              | `account_id?`, `name?`, `status?`, `page?`, `per_page?` | allow | true     | なし      |
| `cloudflare_get_zone`         | ゾーンの詳細を読む。名前、状態、プラン、ネームサーバー、アカウント、作成日時を返す。                          | `zone_id`                                               | allow | true     | なし      |
| `cloudflare_get_zone_setting` | ゾーンの設定を 1 件読む。例は `ssl`、`always_use_https`、`min_tls_version`、`security_level`、`cache_level`。 | `zone_id`, `setting_id`                                 | allow | true     | なし      |

ゾーンの設定をまとめて読む `GET /zones/{zone_id}/settings` は Cloudflare が 2027-03-31 に廃止する予定である。v1 では 1 件ずつ読む。`setting_id` は任意の文字列を受け取り、API に確かめさせる。よく使う ID はツールの説明に並べる。

### DNS

| ツール                         | 何をするか                                                                           | 主な引数                                                                                                      | 権限  | readOnly | exclusive   |
| ------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ----- | -------- | ----------- |
| `cloudflare_list_dns_records`  | ゾーンの DNS レコードを並べる。名前、種類、内容、TTL、proxy の状態、コメントを返す。 | `zone_id`, `type?`, `name?`, `content?`, `proxied?`, `comment?`, `page?`, `per_page?`, `order?`, `direction?` | allow | true     | なし        |
| `cloudflare_get_dns_record`    | DNS レコードを 1 件読む。                                                            | `zone_id`, `record_id`                                                                                        | allow | true     | なし        |
| `cloudflare_create_dns_record` | DNS レコードを作る。                                                                 | `zone_id`, `type`, `name`, `content`, `ttl?`, `proxied?`, `priority?`, `comment?`, `tags?`                    | ask   | なし     | `dns-write` |
| `cloudflare_update_dns_record` | DNS レコードの指定した項目を変える。指定しない項目は変えない。                       | `zone_id`, `record_id`, 変える項目                                                                            | ask   | なし     | `dns-write` |
| `cloudflare_delete_dns_record` | DNS レコードを消す。                                                                 | `zone_id`, `record_id`                                                                                        | ask   | なし     | `dns-write` |

DNS の一覧の `per_page` は API の上限が大きいが、v1 では 500 までにする。`ttl` の 1 は自動を意味する。

### Workers

| ツール                               | 何をするか                                                                                                                   | 主な引数                                                         | 権限  | readOnly | exclusive       |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----- | -------- | --------------- |
| `cloudflare_list_workers`            | アカウントの Worker を並べる。ID、名前、更新日時、デプロイ日時、タグを返す。                                                 | `account_id`, `page?`, `per_page?`, `order_by?`, `order?`        | allow | true     | なし            |
| `cloudflare_get_worker`              | Worker の設定を読み、最新にアップロードされた版のバインディングと実行設定も読む。                                            | `account_id`, `worker`                                           | allow | true     | なし            |
| `cloudflare_list_worker_versions`    | Worker のバージョンを並べる。番号、ID、作成日時、注記、バインディング、互換性の日付を返す。コードは取らない。                | `account_id`, `worker`, `page?`, `per_page?`                     | allow | true     | なし            |
| `cloudflare_list_worker_deployments` | Worker のデプロイを並べる。ID、作成日時、版の ID と割合、作成者、注記を返す。                                                | `account_id`, `worker`, `page?`, `per_page?`, `since?`, `until?` | allow | true     | なし            |
| `cloudflare_deploy_worker_version`   | Worker の 1 つのバージョンを、すべてのトラフィック（100%）にデプロイする。ロールバックは、前のバージョンの ID を渡して行う。 | `account_id`, `worker`, `version_id`, `message?`                 | ask   | なし     | `worker-deploy` |

`cloudflare_get_worker` のバインディングは、最新にアップロードされた版のものである。今トラフィックを処理している版とは限らない。どの版が動いているかは、デプロイの一覧で確かめる。

Worker のコードは取得しない。バージョンの一覧で `include` を指定してコードを読むこともない。

Workers の操作は、それぞれ現在文書化されている API を 1 つだけ使う。古い API と新しい API を同じ操作で混ぜない。

### Pages

| ツール                                 | 何をするか                                                                                    | 主な引数                                                           | 権限  | readOnly | exclusive      |
| -------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----- | -------- | -------------- |
| `cloudflare_list_pages_projects`       | Pages のプロジェクトを並べる。名前、ID、本番ブランチ、ドメイン、最新のデプロイを返す。        | `account_id`, `page?`, `per_page?`                                 | allow | true     | なし           |
| `cloudflare_get_pages_project`         | Pages のプロジェクトを 1 件読む。ビルドの設定、本番ブランチ、ドメイン、最新のデプロイを返す。 | `account_id`, `project_name`                                       | allow | true     | なし           |
| `cloudflare_list_pages_deployments`    | プロジェクトのデプロイを並べる。ID、環境、状態、URL、ブランチ、コミットを返す。               | `account_id`, `project_name`, `env?`, `page?`, `per_page?`         | allow | true     | なし           |
| `cloudflare_get_pages_deployment_logs` | デプロイのビルドログを読む。行と時刻を返す。                                                  | `account_id`, `project_name`, `deployment_id`, `offset?`, `limit?` | allow | true     | なし           |
| `cloudflare_retry_pages_deployment`    | 前のデプロイをやり直す。同じ元から新しいデプロイを作る。                                      | `account_id`, `project_name`, `deployment_id`                      | ask   | なし     | `pages-deploy` |
| `cloudflare_rollback_pages_deployment` | 本番を、指定した成功済みのデプロイに戻す。                                                    | `account_id`, `project_name`, `deployment_id`                      | ask   | なし     | `pages-deploy` |

Pages のプロジェクトとデプロイの応答には環境変数と分析用のトークンが含まれる。v1 ではこれらを表示にもデータにも入れない。ビルドログには秘密が書かれていることがある。ログはデータとして扱い、表示する大きさを抑える。

### R2

R2 の API は、バケットの jurisdiction を指定できる。`default`、`eu`、`us`、`fedramp`、`fedramp-high` のいずれかを `jurisdiction` に渡せる。省略したときは `default` を使う。jurisdiction を変えると、別の場所にあるバケットやオブジェクトを扱う。

| ツール                        | 何をするか                                                                              | 主な引数                                                                                                 | 権限  | readOnly | exclusive  |
| ----------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----- | -------- | ---------- |
| `cloudflare_list_r2_buckets`  | R2 のバケットを並べる。名前、作成日時、場所、保存クラスを返す。                         | `account_id`, `jurisdiction?`, `name_contains?`, `start_after?`, `cursor?`, `per_page?`                  | allow | true     | なし       |
| `cloudflare_list_r2_objects`  | バケットのオブジェクトを並べる。キー、大きさ、ETag、更新日時、HTTP のメタデータを返す。 | `account_id`, `bucket`, `jurisdiction?`, `prefix?`, `delimiter?`, `start_after?`, `cursor?`, `per_page?` | allow | true     | なし       |
| `cloudflare_get_r2_object`    | オブジェクトを取得し、使い手のファイルへ保存する。途中までの保存はしない。              | `account_id`, `bucket`, `key`, `path`, `jurisdiction?`                                                   | allow | なし     | なし       |
| `cloudflare_put_r2_object`    | 使い手のファイルをオブジェクトとしてアップロードする。同じキーがあれば上書きする。      | `account_id`, `bucket`, `key`, `path`, `jurisdiction?`, `content_type?`                                  | ask   | なし     | `r2-write` |
| `cloudflare_delete_r2_object` | オブジェクトを消す。                                                                    | `account_id`, `bucket`, `key`, `jurisdiction?`                                                           | ask   | なし     | `r2-write` |

`cloudflare_get_r2_object` は `files.write` を、`cloudflare_put_r2_object` は `files.read` を必要とする。`content_type` を省略したときは、ファイル名から推測する。

### Workers KV

| ツール                          | 何をするか                                                             | 主な引数                                                                       | 権限  | readOnly | exclusive  |
| ------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----- | -------- | ---------- |
| `cloudflare_list_kv_namespaces` | KV の名前空間を並べる。ID、タイトル、jurisdiction、モードを返す。      | `account_id`, `page?`, `per_page?`, `order?`, `direction?`                     | allow | true     | なし       |
| `cloudflare_list_kv_keys`       | 名前空間のキーを並べる。名前、期限、メタデータを返す。値は返さない。   | `account_id`, `namespace_id`, `prefix?`, `cursor?`, `limit?`                   | allow | true     | なし       |
| `cloudflare_get_kv_value`       | キーの値を読む。テキストとして返す。長い値は `offset` で続きを読める。 | `account_id`, `namespace_id`, `key`, `offset?`                                 | allow | true     | なし       |
| `cloudflare_put_kv_value`       | キーに値を書く。同じキーがあれば上書きする。期限を付けられる。         | `account_id`, `namespace_id`, `key`, `value`, `expiration?`, `expiration_ttl?` | ask   | なし     | `kv-write` |
| `cloudflare_delete_kv_value`    | キーと値を消す。                                                       | `account_id`, `namespace_id`, `key`                                            | ask   | なし     | `kv-write` |

KV の値はテキストだけを扱う。v1 では、UTF-8 として読めない値は読まない。バイナリ値の読み書きと、メタデータの書き込みは入れない。メタデータはキーの一覧で読める。

Cloudflare の書き込み API は、値を書くときに既存のメタデータも置き換える。v1 はメタデータを書けないため、キーにメタデータがあるときは `cloudflare_put_kv_value` を断る。メタデータを消してよい場合は、先にキーを消してから新しく書く。

キーの名前は 512 バイトまで、値は 25 MiB まで、メタデータは 1,024 バイトまでという KV の上限がある。v1 では、キーの名前と値の大きさを送る前に確かめる。メタデータは書かない。

### D1

| ツール                         | 何をするか                                                                        | 主な引数                                      | 権限  | readOnly | exclusive  |
| ------------------------------ | --------------------------------------------------------------------------------- | --------------------------------------------- | ----- | -------- | ---------- |
| `cloudflare_list_d1_databases` | D1 のデータベースを並べる。ID、名前、大きさ、作成日時、地域を返す。               | `account_id`, `name?`, `page?`, `per_page?`   | allow | true     | なし       |
| `cloudflare_get_d1_schema`     | `sqlite_master` から、テーブル、インデックス、ビュー、トリガーとその SQL を読む。 | `account_id`, `database_id`                   | allow | true     | なし       |
| `cloudflare_execute_d1_sql`    | D1 で任意の SQL を実行する。データやスキーマを変えることができる。                | `account_id`, `database_id`, `sql`, `params?` | ask   | なし     | `d1-write` |

`cloudflare_get_d1_schema` は、決まった読み取りの SQL を使う。`SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name` を実行する。D1 の API は POST を要求するが、読み取りだけなので `allow` にする。

`cloudflare_execute_d1_sql` の `params` は文字列の配列にする。SQL は 1 文でも複数の文でもよい。D1 はトランザクションの制御文を拒否する。結果は文ごとに返る。

### キャッシュ

| ツール                   | 何をするか                                                                        | 主な引数                                                                     | 権限 | readOnly | exclusive     |
| ------------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---- | -------- | ------------- |
| `cloudflare_purge_cache` | ゾーンのキャッシュを消す。URL、タグ、ホスト名、接頭辞、またはすべてを対象にする。 | `zone_id`, `files?` / `tags?` / `hosts?` / `prefixes?` / `purge_everything?` | ask  | なし     | `cache-purge` |

対象は `files`、`tags`、`hosts`、`prefixes`、`purge_everything` のうち、ちょうど 1 つにする。`purge_everything` は真にする。v1 の `files` は URL の文字列の配列だけにする。キャッシュキーにリクエストヘッダーを含む形式は入れない。

パージできる項目の数と回数はプランで変わる。v1 では固定の上限を検査せず、Cloudflare が返すエラーを見せる。パージを受け付けただけでは、キャッシュから実際に消えたことは分からない。

### 変更の承認の表示

変更のツールは、すべて `snapshot` と `preview` を持ち、必要に応じて `recheck` を持つ。プレビューの文言は英語にする。snapshot には、トークンや秘密の値を入れない。

| ツール                                 | snapshot                                                                                 | preview                                                                                                                                    | recheck                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `cloudflare_create_dns_record`         | ゾーンの名前と、同じ名前の既存のレコード（最大 10 件）を読む。                           | 作るレコードの種類、名前、内容、TTL、proxy、優先度、コメントと、同じ名前の既存のレコードを出す。                                           | 同じ名前のレコードの組が変わっていたら止める。                                                 |
| `cloudflare_update_dns_record`         | 現在のレコードと、指定した項目の変更前後の値を読む。                                     | 変更前と変更後を項目ごとに出す。変えない項目は出さない。proxy を変えるときは、通信が Cloudflare を通るかどうかが変わることを添える。       | 変更する項目の現在の値が、snapshot と違っていたら止める。                                      |
| `cloudflare_delete_dns_record`         | 現在のレコードを読む。                                                                   | 種類、名前、内容、TTL、proxy、コメント、タグを出し、消すことを伝える。                                                                     | 現在のレコードが snapshot と違っていたら止める。                                               |
| `cloudflare_deploy_worker_version`     | 最新のデプロイと、デプロイするバージョンの情報を読む。                                   | Worker、現在の版と割合、新しい版（100%）、メッセージを出す。                                                                               | 最新のデプロイの ID と版が変わっていたら止める。                                               |
| `cloudflare_retry_pages_deployment`    | 対象のデプロイと、プロジェクトの現在の本番デプロイを読む。                               | プロジェクト、対象のデプロイの環境と状態、ブランチとコミット、現在の本番を出す。本番のデプロイをやり直すなら、本番が変わることを添える。   | 対象のデプロイが消えていたら止める。本番をやり直すなら、本番のデプロイが変わっていたら止める。 |
| `cloudflare_rollback_pages_deployment` | 対象のデプロイと、現在の本番デプロイを読む。対象が本番の成功済みのデプロイかも確かめる。 | 本番が現在のデプロイから対象のデプロイに変わることを、ID とコミットで出す。                                                                | 現在の本番デプロイが snapshot と違っていたら止める。                                           |
| `cloudflare_put_r2_object`             | 同じキーの既存のオブジェクトのメタデータを、一覧と接頭辞で探して読む。                   | バケット、キー、元のファイルのパス、種類、既存の大きさと更新日時を出す。新規か上書きかを伝える。ファイルの大きさは実行するまで分からない。 | 既存のオブジェクトの有無、ETag、大きさが変わっていたら止める。                                 |
| `cloudflare_delete_r2_object`          | 同じキーの既存のオブジェクトのメタデータを読む。オブジェクトがなければ断る。             | バケット、キー、大きさ、ETag、更新日時を出し、消すことを伝える。                                                                           | オブジェクトの存在やメタデータが変わっていたら止める。                                         |
| `cloudflare_put_kv_value`              | キーの現在のメタデータと期限と、値の先頭を読む。                                         | 名前空間、キー、現在の値（短い抜粋と大きさ）、新しい値の大きさと期限を出す。新しい値は先頭と末尾の抜粋を body に出す。                     | メタデータ、期限、値の先頭が変わっていたら止める。値の先頭より後ろの変更は見つけられない。     |
| `cloudflare_delete_kv_value`           | キーの現在のメタデータと期限と、値の先頭を読む。キーがなければ断る。                     | 名前空間、キー、値の抜粋、期限、メタデータを出し、消すことを伝える。                                                                       | メタデータ、期限、値の先頭が変わっていたら止める。                                             |
| `cloudflare_execute_d1_sql`            | データベースの名前と ID、SQL、`params` を読む。                                          | データベース、SQL、`params` を出し、データやスキーマが変わる可能性があることを伝える。SQL は body に出す。                                 | データベースが消えていたら止める。名前が変わっていたら止める。                                 |
| `cloudflare_purge_cache`               | ゾーンの名前とプランを読む。                                                             | ゾーン、対象の種類、項目の数と一覧を出す。すべてを消すときは、そのことを大きく伝える。                                                     | ゾーンが消えていたら止める。                                                                   |

snapshot の大きさを抑える。KV の値の抜粋は先頭 8 KiB までにする。KV の新しい値は、プレビューの body に先頭と末尾の抜粋を出す。長い値は、大きさと、抜粋であることを添える。D1 の SQL は、承認する文面を確かめられるように、body に全文を出す。SQL は snapshot にもそのまま保存する。

## イベント

v1 ではイベントを登録しない。ポーリングの種類も、イベント用のツールも作らない。

将来、入れられそうなものは Pages のデプロイの完了である。次のようにすると考える。

| 項目    | 案                                                                                                                                     |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| kind    | `cloudflare.pages.deployment.finished`                                                                                                 |
| poll    | トークンが見えるアカウントを調べ、その Pages のプロジェクトを調べ、プロジェクトごとに最近のデプロイの状態を読む。                      |
| cursor  | プロジェクトごとに、最後に見たデプロイの ID と、まだ終わっていないデプロイの ID と状態を持つ。                                         |
| 間隔    | 60 秒から 300 秒。                                                                                                                     |
| urgency | `batched`                                                                                                                              |
| own     | 確かめられない。デプロイの作成者のメールがオーナーのものかどうかを知るには、ユーザーの詳細を読む権限が要る。v1 では `own` を付けない。 |

この案は v1 では入れない。理由は 3 つある。イベントの poll は設定も使い手も受け取らないため、トークンが見えるすべてのプロジェクトを調べる必要がある。プロジェクトの数だけリクエストが増え、API の回数制限に近づく。終わったデプロイを正しく覚えるには、プロジェクトごとの状態を持つ必要がある。ページの先頭から落ちた古いデプロイは見えない。新しいデプロイを作ったのが自分の操作かどうかも、今の情報では分からない。

## エラーと制限

### エラーの形

Cloudflare の API は、おおむね次の形を返す。

```json
{
  "success": false,
  "errors": [{ "code": 1000, "message": "Invalid API Token" }],
  "messages": [],
  "result": null
}
```

HTTP の状態が 200 でも、`success` が偽なら失敗にする。`errors` のコードとメッセージを集めて、利用者に伝える。`messages` はエラーではないため、失敗の理由に使わない。

成功の応答でも、`errors` と `messages` が `null` のことがある。この 2 つは、欠けているときと同じく空のリストとして読む。

| 状態                               | 扱い                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------ |
| 401                                | トークンが違うか無効。接続を開き直すよう伝える。プロバイダーの検証では `rejected` にする。 |
| 403、コード 9109                   | 送ったアクセストークンが無効。トークンを作り直すよう伝える。                               |
| 403、そのほか                      | 権限がないか、資源がトークンの範囲の外。Cloudflare のメッセージと、必要な権限を伝える。    |
| 404                                | 見つからないか、トークンから見えない。                                                     |
| 400、422                           | 入力が違う。Cloudflare のメッセージを伝える。                                              |
| 409                                | ほかの変更と衝突した。読み直すよう伝える。                                                 |
| 429、503                           | 回数制限か、サーバーが混んでいる。`retry-after` があれば待つ秒数を伝える。                 |
| 5xx                                | Cloudflare のサーバーのエラー。後で試すよう伝える。                                        |
| 3xx                                | 想定しない転送。API の URL が変わった可能性として伝える。                                  |
| 2xx で JSON でない、または形が違う | Cloudflare の応答として読めない。エラーには HTTP の状態と、違っていた項目を入れる。        |
| 応答が 32 MiB を超えた             | 途中まで読まず、求める量を減らすよう伝える。                                               |

R2 のオブジェクトの取得と KV の値の取得では、成功すると JSON ではなくバイト列が返る。状態が 2xx なら成功として扱い、それ以外は上の表で読む。R2 のオブジェクトの削除など、成功の応答が JSON のときは、`success` が真であることを確かめる。

D1 の SQL の結果は、文ごとに `success` を持つ。全体が成功でも、文のどれかが失敗していることがある。文ごとに確かめ、失敗した文の理由を伝える。

エラーの文章は英語にする。Cloudflare のメッセージをそのまま含めるときは、前置きを付けて、何ができなかったかを伝える。トークンの値は、どんなエラーにも入れない。

### レート制限

Cloudflare の API は、おおむね 1 つのユーザまたはアカウントのトークンについて、5 分間に 1,200 回までである。IP ごとに毎秒 200 回の上限もある。この上限を超えると、5 分間すべての呼び出しが 429 になる。応答には `ratelimit`、`ratelimit-policy`、`retry-after` のヘッダーが付くことがある。

v1 では自動で再試行しない。platform の Host 側のモジュールは、待つための `setTimeout` や時刻を使えない。書き込みの再試行は、二重に変更するおそれもある。利用者に待つ時間を伝え、モデルが後で呼び直す。

キャッシュのパージ、GraphQL の分析、Rulesets などには、別の上限がある。v1 は分析と Rulesets を扱わない。キャッシュのパージは、Cloudflare が返すエラーを見せる。

通常の API の呼び出しの期限は 30 秒にする。R2 のファイルの送受信、KV の値、D1 の SQL は 120 秒にする。どちらも platform の上限である 120 秒を超えない。

### 結果の大きさ

- 一覧のページの大きさは、API の上限の範囲で切り下げる。DNS の一覧は 500 件、Pages のプロジェクトは 10 件、Workers の一覧とバージョンは 100 件を上限にする。
- 一覧の結果の文字は 64,000 文字、詳細と 1 件の読み取りは 100,000 文字にする。text を切り詰めるだけで、data の事実はページの範囲に収める。
- D1 の SQL の結果は 50 MB を超えると Cloudflare が失敗させる。platform の応答の上限は 32 MiB、プラグインの既定は 20 MiB である。この上限を超えたら途中まで返さず、`LIMIT` や `WHERE` で小さくするよう伝える。
- KV の値は 25 MiB まで、R2 のオブジェクトは REST の API で 300 MB まで扱える。platform の上限が 32 MiB なので、v1 ではその範囲だけを扱う。上限を超えたら、途中まで保存せずにエラーにする。
- Pages のビルドログは `offset` と `limit`、KV の値は `offset` で続きを読めるようにし、text は上限で切る。
- R2 のオブジェクトの一覧のページは 1000 件、KV のキーの一覧は 1000 件までにできる。既定は小さくする。

### ファイルと添付

Cloudflare のコネクターには、メールのような添付の考え方はない。ファイルとして扱うのは R2 のオブジェクトだけである。

- R2 の取得は、使い手のファイルへ保存する。保存先はプラットフォームの `files.write` が扱う場所にする。途中までの保存はしない。制限を超えたら保存しない。
- R2 の書き込みは、使い手のファイルを読む。ファイルの大きさが上限を超えたら送らない。同じキーがあれば上書きする。
- KV の値はテキストとして扱い、ファイルには保存しない。v1 ではバイナリ値を扱わない。
- Worker のコード、Pages の環境変数、R2 のカスタムメタデータの書き込みは行わない。
- オブジェクトのキーは URL にエンコードする。`/` を含むキーは、`%2F` にしても、そのままにしてもよい。ただし、platform の認証済み HTTP は `.` と `..` の segment をパーセントエンコードしても拒否する。そのため、v1 は R2 のオブジェクトのキーと KV のキーの名前で、`.` と `..` の segment を含むものを送る前に断る。

### R2 の確認の仕方

R2 のオブジェクトの取得の API は、成功すると本文を返し、メタデータをヘッダーに付ける。Cloudflare の API は、オブジェクトのメタデータだけを返す HEAD を文書に載せていない。そのため、存在とメタデータは一覧の API で探す。キーを接頭辞にして 1 件だけ読み、キーが一致すればそのオブジェクトとして扱う。

一覧は、キーの接頭辞に一致するキーを辞書順で返す。完全に一致するキーがあるなら、そのキーは接頭辞に一致するキーの先頭に来る。一致するキーがないなら、先頭は別のキーになる。この性質を使って、完全に一致するキーがあるかを先頭で確かめる。この探し方では、追加の API 呼び出しが 1 回増える。

## テスト

### 偽の API サーバー

実際の Cloudflare のアカウントは使わない。`packages/dsh-connectors-default/test/fakes/fake-cloudflare/` に、状態を持つ偽の API サーバーを作る。TypeScript で書き、`node:http` でリクエストを受ける。D1 の偽物は `node:sqlite` のメモリ上のデータベースを使って、`sqlite_master` と任意の SQL を本物に近い形で扱う。

偽のサーバーは、少なくとも次の状態を持つ。

- トークン。値、ID、状態、権限。権限が足りないときは 403 を返す。
- アカウントとゾーン。一覧と詳細、ゾーンの設定。
- DNS レコード。作成、変更、削除で状態が変わる。
- Workers。Worker、バージョン、デプロイ、バインディング。デプロイを追加すると、最新のデプロイが変わる。
- Pages。プロジェクト、デプロイ、ログ。リトライとロールバックで状態が変わる。
- R2。バケットとオブジェクト。jurisdiction ごとに分ける。取得と書き込みでバイト列を扱う。
- Workers KV。名前空間、キー、値、期限、メタデータ。
- D1。データベースと SQLite の表。スキーマと任意の SQL を扱う。
- キャッシュのパージ。受け付けた対象を記録する。

偽のサーバーは、受け取ったリクエストの method、path、query、headers、body を記録する。テストはこれで、呼び出しの回数と内容を確かめる。失敗を注入できるようにする。状態、本文、ヘッダー（`retry-after` を含む）、Cloudflare のエラーの形を返せるようにする。トークンの値をログに残さない。

### テストの分け方

- プロバイダー: 検証、トークンの状態、アカウントの一覧が 403 か空のときに Account Settings Read を名指しして断ること、表示名、トークンの値がラベルやログに出ないこと。
- ツール: サービスごとに、一覧、取得、変更の成功、承認の snapshot と preview と recheck、ページの境界、結果の切り詰め、エラーの写像。D1 の SQL とキャッシュのパージが `ask` であること。
- ファイル: メモリ上のファイル環境を使い、R2 の取得と書き込み、上限を超えたときに保存しないこと、途中まで保存しないこと。
- 行: 2 つの行が `connectorHub` を注入し、プロバイダーとコネクターを登録すること。`Config` の既定値。`rows.test.ts` への追記は小さく行う。
- 共有ファイル: `package.json` の exports、`cordis.patch.yml` の行、README の一覧。ほかのコネクターと同じ形にする。

テストの準備では、Redmine と Outline の `connectionsSetup` と承認の仕組みを使う。プロバイダーには偽サーバーの URL を渡す。ツールの呼び出し、承認の待ち、承認の決定、実行の完了は、既存のテストの補助を使う。

テストは `pnpm test` で動かす。実装の前に、偽サーバーと失敗するテストを先に書く。

## 決めたこととリスク

### 決めたこと（2026-12-28）

1. アカウントはユーザ API トークンだけにする。アカウント所有の API トークン（`cfat_`）は将来の作業にする。
2. Workers は、操作ごとに現在文書化されている API を 1 つだけ使う。古い API と新しい API を同じ操作で混ぜない。
3. ゾーンの設定の `setting_id` は任意の文字列を受け取り、よく使う ID をツールの説明に並べる。
4. R2 は REST の API を続ける。S3 の API には切り替えない。
5. KV のメタデータは v1 では読むだけにする。書き込みは入れない。
6. アカウント名は `GET /accounts` だけから作る。`GET /zones` の `account.name` は使わない。`GET /accounts` が失敗するか空なら、検証を失敗させる。

### リスク

- Cloudflare の API は変わる。Workers の API、Pages のログの URL、ゾーンの設定、R2 のオブジェクトの API は、ここ 1 年で変わっている。応答のスキーマは必要な項目だけを厳しく確かめ、知らない項目は無視する。
- R2 の REST のオブジェクトの API は、Cloudflare が「多くの用途では S3 の API を勧める」と書いている。動作はするが、将来変わる可能性がある。
- platform の認証済み HTTP は、応答を 32 MiB までしか返せない。R2 の 300 MB のアップロード上限は使えない。KV の値は 25 MiB までだが、既定の 20 MiB を超える値を読むには設定を上げる必要がある。
- API の回数制限は 5 分で 1,200 回である。一覧のページを何度も読むと近づく。自動の再試行はしない。利用者が待つ必要がある。
- キャッシュのパージと、Pages と Workers のデプロイは、受け付けた時点で成功を返す。処理が終わったことまでは確かめない。
- D1 には読み取り専用のモードがない。SQL はすべて承認を求めるが、承認の画面で SQL を読むのはオーナーである。SQL の意味を機械で確かめない。
- KV の書き込みの recheck は、値の先頭 8 KiB とメタデータと期限しか比べられない。KV には ETag がない。先頭より後ろだけが変わっていたときは、承認の間に変わったことに気づけない。
- R2 の存在の確認は一覧の API を使う。追加の 1 回の呼び出しが増える。一覧は接頭辞に一致するキーを辞書順で返すため、完全に一致するキーがあるかを先頭で確かめられる。
- トークンは期限を持つ。期限が切れたら、新しいトークンを作ってつなぎ直す必要がある。自動で更新しない。
- アカウントの一覧は最初の 50 件だけを読む。アカウントがそれより多いときは、表示名に一部のアカウントが出ない。つないだ後にアカウントやゾーンが増えても、つなぎ直すまで表示は変わらない。
- 1 つのトークンが複数のアカウントとゾーンにまたがる。ツールは `account_id` と `zone_id` を要求するため、モデルが一覧で ID を確かめる必要がある。トークンの範囲は、必要なアカウントとゾーンだけに絞ることを勧める。
- Pages のビルドログには、ビルドの出力に含まれる秘密が入ることがある。v1 はログをデータとして扱い、長さを抑えるが、秘密を自動で消さない。Pages のプロジェクトとデプロイの応答からは、環境変数と分析用のトークンを除く。
- Worker のバインディングの `plain_text` の値には、秘密に近いものが入ることがある。Cloudflare は `secret_text` の値を返さない。v1 は API が返す範囲でバインディングを見せる。
- 偽の D1 は SQLite を使う。D1 の API の制限や、D1 特有の動きは、偽のサーバーでは完全には再現できない。ツールの対応付けはテストで確かめ、D1 自体の動きは Cloudflare の文書に従う。
- 実際のアカウントでの確認は、テストでは行わない。実装の後、必要ならオーナーのアカウントで手で確かめる。そのときも、トークンの権限は必要な範囲に絞る。

## 参考にした資料

- [Verify Token](https://developers.cloudflare.com/api/user/tokens/methods/verify/)
- [Token formats](https://developers.cloudflare.com/fundamentals/api/get-started/token-formats/)
- [API token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)
- [Rate limits](https://developers.cloudflare.com/fundamentals/api/reference/limits/)
- [List Accounts](https://developers.cloudflare.com/api/resources/accounts/methods/list/)
- [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/)
- [Get zone setting](https://developers.cloudflare.com/api/zones/settings/methods/get/)
- [List DNS Records](https://developers.cloudflare.com/api/dns/records/methods/list/)
- [Create DNS Record](https://developers.cloudflare.com/api/dns/records/methods/create/)
- [Update DNS Record](https://developers.cloudflare.com/api/dns/records/methods/edit/)
- [Delete DNS Record](https://developers.cloudflare.com/api/dns/records/methods/delete/)
- [List Workers](https://developers.cloudflare.com/api/workers/methods/list/)
- [Get Worker](https://developers.cloudflare.com/api/workers/methods/get/)
- [List Worker Versions](https://developers.cloudflare.com/api/workers/versions/methods/list/)
- [Get Worker Version](https://developers.cloudflare.com/api/workers/versions/methods/get/)
- [List Worker Deployments](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/methods/list/)
- [Create Worker Deployment](https://developers.cloudflare.com/api/workers/deployments/methods/create/)
- [List Cloudflare Pages projects](https://developers.cloudflare.com/api/pages/methods/list/)
- [List Pages deployments](https://developers.cloudflare.com/api/pages/deployments/methods/list/)
- [Get Pages deployment logs](https://developers.cloudflare.com/api/resources/pages/subresources/projects/subresources/deployments/subresources/history/subresources/logs/methods/get/)
- [Retry a Pages deployment](https://developers.cloudflare.com/api/pages/deployments/methods/retry/)
- [Roll back a Pages deployment](https://developers.cloudflare.com/api/pages/deployments/methods/rollback/)
- [List Buckets](https://developers.cloudflare.com/api/r2/buckets/methods/list/)
- [List Objects](https://developers.cloudflare.com/api/r2/objects/methods/list/)
- [Get Object](https://developers.cloudflare.com/api/r2/objects/methods/get/)
- [Upload Object](https://developers.cloudflare.com/api/r2/objects/methods/put/)
- [Delete Object](https://developers.cloudflare.com/api/r2/objects/methods/delete/)
- [R2 authentication](https://developers.cloudflare.com/r2/api/tokens/)
- [List namespaces](https://developers.cloudflare.com/api/kv/namespaces/methods/list/)
- [List keys in a namespace](https://developers.cloudflare.com/api/kv/keys/methods/list/)
- [Get a key's value](https://developers.cloudflare.com/api/kv/keys/methods/get/)
- [Write a key-value pair with optional metadata](https://developers.cloudflare.com/api/kv/keys/methods/put/)
- [Delete a key-value pair](https://developers.cloudflare.com/api/kv/keys/methods/delete/)
- [Workers KV limits](https://developers.cloudflare.com/kv/platform/limits/)
- [List D1 Databases](https://developers.cloudflare.com/api/d1/methods/list/)
- [Query D1 Database](https://developers.cloudflare.com/api/d1/methods/query/)
- [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- [Purge Cached Content](https://developers.cloudflare.com/api/cache/methods/purge/)
- [Purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/)
- [API deprecations](https://developers.cloudflare.com/fundamentals/api/reference/deprecations/)
