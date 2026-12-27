# LettuceMeet コネクター 設計

状態: 実装した（2026-12-28）。lead の回答と実装の内容を反映した。

この文書は、`@loutres/dsh-connectors-default` に足す `lettucemeet` コネクターの仕様である。LettuceMeet には公開 API がない。web アプリが使う非公式の GraphQL API を、型の付いたクライアントの内側に閉じ込めて使う。

## 目的と範囲

LettuceMeet は日程調整の poll を作り、リンクを配って回答を集めるサービスである。このコネクターは、接続したアカウントで次のことをする。

- poll を URL か id で読み、回答と、回答から計算した最適な時間枠を出す。
- 作成した poll と、回答した poll を一覧する。
- poll を作る・変える・消す。
- poll に回答する・回答を変える・消す。
- 決めた会議の時間を poll に設定する・取り消す。
- 作成した poll の回答の追加・変更・削除と、確定時刻の設定・変更・取り消しを、イベントとして知らせる。

### 入れないもの

- 公開 API がないため、OAuth のプロバイダーは作らない。アカウントは `credential` で、ブラウザで手に入れたセッショントークンを入れる。
- 匿名だけで使うモードは作らない。理由は「アカウント」の節に書く。
- アカウントの登録・パスワードの変更・メールアドレスの変更・Google や Outlook の連携・アカウントの削除は扱わない。これらは LettuceMeet の画面で行う。
- Google カレンダーと Outlook カレンダーの予定は取得しない。poll の回答とは別の個人の予定であり、API の `googleEvents` と `outlookEvents` も使わない。
- poll の種類（グループ / 1 対 1）の変更は API に無いので扱わない。
- イベントは作成した poll だけを対象にする。回答しただけの poll は監視しない。poll の削除と題名の変更はイベントにしない。
- 通知の一覧や既読の操作、フィードバック、プロフィール、ICS の出力、添付ファイルは扱わない。
- 匿名で作られた poll は編集・削除しない。API もアカウントを要る。
- 接続したアカウントで作った回答以外の回答（ほかの人や匿名の回答）は、このコネクターから変更・削除しない。

## API の調査結果

調査は 2026-12-28 に行った。実際のデータを作らないため、書き込みの操作（poll の作成、回答、変更、削除）は試していない。公開 poll の読み取り、存在しない id への読み取り、無効なトークンでの 401 の確認だけを行った。

### 接続と認証

| 項目               | 内容                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| エンドポイント     | `POST https://api.lettucemeet.com/graphql`。JSON で `query`、`variables`、`operationName` を送る。                                                                        |
| ホスト             | 固定。self-hosted 版はない。                                                                                                                                              |
| 認証               | `Authorization: Bearer <session token>`。                                                                                                                                 |
| トークンの置き場所 | web アプリは `localStorage["akoko:session_token"]` に保存する。                                                                                                           |
| サインイン         | メールアドレスとパスワード（`CreateUser` / `GetToken`）、または Google（`googleOAuthUrl` / `confirmGoogleAuth`）。最後は同じセッショントークンになる。                    |
| poll の URL        | `https://lettucemeet.com/l/<id>`。編集の画面は `/l/<id>/edit`。                                                                                                           |
| トークンの寿命     | 確認できていない。無効なトークンでは HTTP 401 と HTML の `Unauthorized` が返る。`validateAuthToken` は OAuth のログイン直後に使うもので、トークンの更新には使っていない。 |
| ブラウザからの利用 | 応答の CORS は `https://lettucemeet.com` を許す。サーバーから呼ぶので関係ない。                                                                                           |

### 操作

| 操作                                                  | 用途                                    | 認証                                                                                              |
| ----------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `currentUser` query                                   | アカウントの確認、poll の一覧、イベント | 要る。無いと `currentUser` は `null`。                                                            |
| `event(id: ID!)` query                                | poll を読む。承認前の状態を読む。       | 公開。                                                                                            |
| `node(id: ID!)` query                                 | 回答を id で読む。                      | 公開。                                                                                            |
| `createEvent(input: CreateEventInput!)`               | poll を作る。                           | 要らない（web アプリでは匿名でも作れる）。このコネクターは常にトークンを送る。                    |
| `updateEvent(input: UpdateEventInput!)`               | poll を変える。                         | 要る。要らないと `Unauthenticated`。                                                              |
| `deleteEvent(input: DeleteEventInput!)`               | poll を消す。                           | 要る。                                                                                            |
| `scheduleEvent(input: ScheduleEventInput!)`           | 会議の時間を設定する・取り消す。        | 不明。web アプリはグループの poll なら匿名でも確定でき、1 対 1 ではゲストの名前とメールを求める。 |
| `createPollResponse(input: CreatePollResponseInput!)` | 回答する。                              | 要らない。web アプリでは名前とメールで匿名の回答ができる。                                        |
| `updatePollResponse(input: UpdatePollResponseInput!)` | 回答を変える。                          | 不明。web アプリは匿名の回答も、ブラウザが持つ id で変えられる。                                  |
| `deletePollResponse(input: DeletePollResponseInput!)` | 回答を消す。                            | 不明。web アプリは匿名の回答も、ブラウザが持つ id で消せる。                                      |

### 入力

| 入力                      | 項目                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CreateEventInput`        | `title` (String!)、`description` (String)、`pollType` (Int)、`pollStartTime` (Time!)、`pollEndTime` (Time!)、`pollDates` ([Date]!)、`maxScheduledDurationMins` (Int)、`timeZone` (String)。 |
| `UpdateEventInput`        | `id` (ID!)、`title`、`description`、`timeZone`、`pollStartTime`、`pollEndTime`、`pollDates`、`maxScheduledDurationMins`。`pollType` は無い。                                                |
| `CreatePollResponseInput` | `eventId` (ID!)、`name` (String)、`email` (String)、`availabilities` ([DateTimeRangeInput]!)。                                                                                              |
| `UpdatePollResponseInput` | `id` (ID!)、`availabilities` ([DateTimeRangeInput]!)。                                                                                                                                      |
| `DeletePollResponseInput` | `id` (ID!)。                                                                                                                                                                                |
| `DeleteEventInput`        | `id` (String!)。                                                                                                                                                                            |
| `ScheduleEventInput`      | `id` (ID!)、`start` (DateTime)、`end` (DateTime)。取り消しは `start` と `end` を `null` にする。                                                                                            |
| `DateTimeRangeInput`      | `start` (DateTime!)、`end` (DateTime!)。                                                                                                                                                    |

- `pollType` は 0 がグループ、1 が 1 対 1。
- `maxScheduledDurationMins` は web の画面では 0（制限なし）と 30 から 180 までの 30 分刻み。
- `CreateEventInput` の `location`、`latitude`、`longitude`、`start`、`end` は使わない。
- `ScheduleEventInput` の `name` と `email` は使わない。匿名の利用者が確定するときの項目である。
- 参考にした非公式 CLI は `CreatePollResponseInput` に `timeZone` を送るが、今のスキーマにその項目は無い。この CLI は使わず、スキーマを正とする。

### 読むデータ

| 型               | 項目                                                                                                                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event            | `id`、`title`、`description`、`type`、`pollStartTime`、`pollEndTime`、`maxScheduledDurationMins`、`timeZone`、`pollDates`、`start`、`end`、`isScheduled`、`createdAt`、`updatedAt`、`editable`、`user { id }`、`pollResponses`。 |
| PollResponse     | `id`、`user`、`availabilities { start end }`。                                                                                                                                                                                   |
| PollResponseUser | `User { id name email }` か `AnonymousUser { name email }`。                                                                                                                                                                     |
| User             | `id`、`name`、`email`、`events`、`eventsRespondedTo`。                                                                                                                                                                           |

- `events`、`eventsRespondedTo`、`pollResponses` はスキーマ上 `null` になりうる。`null` は空の一覧として読む。
- `user` は匿名で作った poll では `null`。
- `editable` は、今の利用者がその poll を編集できるかを表す。認証なしでは `false`。
- `user.id` は不透明な文字列。base64 のように見えるが、形を当てにしない。

### 時刻

| 種類                                         | 意味                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------- |
| `pollStartTime`、`pollEndTime`               | `event.timeZone` での時計の時刻。`08:00:00.000Z` の `Z` は UTC を意味しない。 |
| `pollDates`                                  | `event.timeZone` での日付。                                                   |
| `start`、`end`                               | 確定した会議の時刻。UTC の瞬間。                                              |
| `availabilities.start`、`availabilities.end` | 回答者の空き時間。UTC の瞬間。                                                |

- 公開 poll `oRKm8` では `timeZone` が `America/Denver`、`pollStartTime` が `08:00:00.000Z`、ある回答の最初の枠が `15:00:00.000Z` だった。`15:00Z` はデンバーの `08:00` なので、窓は現地時刻として読む。
- web アプリは回答者の空き時間を、poll の `timeZone` から見る人のタイムゾーンへ変換して表示する。このコネクターは、下のツールの規則で決めたタイムゾーンで表示する。
- このコネクターは、`timeZone` 引数があればそのタイムゾーン、無ければ poll の `timeZone`、それも無ければ設定のタイムゾーンで表示する。
- 時刻の変換には `Intl` を使い、新しい依存は足さない。夏時間の変わり目はテストする。存在しない現地時刻は先の時刻に移し、重なる現地時刻は前の方を選ぶ。

### 匿名の扱い

| 操作                   | アカウント                                           | 根拠                                                                                                                                                   |
| ---------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| poll を読む            | 要らない。                                           | 認証なしで公開 poll と回答が読めた。                                                                                                                   |
| poll を作る            | 要らない。                                           | 作成の画面はログインを挟まない。web アプリは作成時にセッションの有無を計測の値として送るだけである。実際の書き込みは試していない。                     |
| poll に回答する        | 要らない。名前とメールで回答できる。                 | ゲストの画面がある。`CreatePollResponseInput` の `name` と `email` は任意である。グループの poll ではメールは任意、1 対 1 では必須と画面に書いてある。 |
| 自分の poll を一覧する | 要る。                                               | `currentUser` はトークンが無いと `null`。                                                                                                              |
| poll を編集・削除する  | 要る。                                               | 編集のボタンは匿名の poll で無効になり、登録を促す。更新と削除の API は認証なしで `Unauthenticated` を返した。                                         |
| 回答を編集・削除する   | 不明。このコネクターではアカウントの回答だけにする。 | API は回答の id だけを受け取る。web アプリは匿名の回答も id で変えられる。サーバーが認証を求めるかは確認できていない。                                 |

### エラーの形

| 形                                         | 観察したこと                                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| HTTP 401                                   | HTML の `Unauthorized`。JSON ではない。トークンが無効なとき。                                 |
| HTTP 200 と `errors`                       | GraphQL のエラー。認証なしの書き込みで `Unauthenticated`。`data` は `null` になることがある。 |
| HTTP 500 と `errors`                       | 変数の検査のエラー。`title` などの必須項目が無いとき。JSON で `errors` を返す。               |
| HTTP 200 と `data.event: null`             | poll が見つからない。                                                                         |
| HTTP 200 と `data.currentUser: null`       | 認証がない。                                                                                  |
| HTTP 200 と `errors` の `Invalid ID: <値>` | 変数の id がその操作の形に合わない。回答の更新・削除と会議の確定で見えた。                    |
| レート制限                                 | 見つからない。レスポンスのヘッダーにもレート制限の項目は見えなかった。                        |
| GraphQL の拡張                             | `extensions` や安定したコードは見ていない。メッセージだけを使う。                             |
| その他                                     | `x-powered-by: Express`。introspection は有効。                                               |

### 確度

| 項目                                                                 | 確度                                                                          |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| エンドポイント、トークンのヘッダー、`localStorage` のキー            | 高い。アプリのコードと実際の 401 で確認した。                                 |
| 操作、入力、型、フィールド                                           | 高い。introspection とアプリの操作で確認した。                                |
| poll の窓が `timeZone` の現地時刻であること                          | 高い。アプリの変換コードと公開 poll の値で確認した。                          |
| 公開 poll が認証なしで読めること                                     | 高い。実際に読めた。                                                          |
| poll の作成と回答が認証なしでできること                              | 中。画面とスキーマの根拠はあるが、書き込みは試していない。                    |
| `updatedAt` が回答の追加・変更で変わること                           | 中。回答の mutation が `event.updatedAt` を返すが、実際の変化は試していない。 |
| 回答の更新・削除と会議の確定で、サーバーが認証や持ち主を確かめること | 未確認。                                                                      |
| トークンの期限と更新の方法                                           | 未確認。                                                                      |
| レート制限、利用条件、自動利用の可否                                 | 未確認。                                                                      |
| poll の日付を減らしたとき、その日の回答がどうなるか                  | 未確認。                                                                      |

### 調査に使ったもの

- 実際の API の introspection と、公開 poll の読み取り。
- web アプリの `https://lettucemeet.com/static/js/main.0670f3f4.chunk.js`（2026-12-28 時点。名前のハッシュは変わりうる）。
- 公開 poll の例: `https://lettucemeet.com/l/oRKm8` と `https://lettucemeet.com/l/0a3DK`。
- 参考にした非公式 CLI: `https://github.com/brchn6/LettuceMeet_CLI`。API の入口とトークンの置き場所の手掛かりになった。今のスキーマと合わない点があるので、仕様には使わない。

## アカウント

種類は `credential`。ブラウザで入手したセッショントークンを 1 つ入れる。LettuceMeet のアカウントを持っている必要がある。

匿名でも poll の読み取り、作成、回答はできる。それでもアカウントを必須にする。理由は、poll の一覧、poll の編集・削除、イベントがアカウントを要るためである。基盤は、アカウントを宣言したコネクターを使えるアカウントが無いと有効にしない。匿名だけのモードを別に作ると、それらの機能を失う。

| 項目                  | 値                                                 |
| --------------------- | -------------------------------------------------- |
| provider id           | `lettucemeet`                                      |
| provider の名前       | LettuceMeet                                        |
| 種類                  | `credential`                                       |
| サーバー              | 固定の `https://api.lettucemeet.com`               |
| シークレットの項目    | `session-token` の 1 つ。                          |
| HTTP の認証           | `Authorization: Bearer`。                          |
| 断られたときの status | 401。                                              |
| 表示                  | provider の行は `connector-lettucemeet-provider`。 |

### 入力の項目

| key             | 種類   | 表示                               | 条件                                                 |
| --------------- | ------ | ---------------------------------- | ---------------------------------------------------- |
| `session-token` | secret | Session token / セッショントークン | 必須。空白を含まない印字可能 ASCII。最長 4096 文字。 |

ヘルプには、トークンの取り方を書く。

1. `https://lettucemeet.com` にサインインする。Google でも、メールアドレスとパスワードでもよい。
2. ブラウザの開発者ツールを開き、Console で `copy(localStorage.getItem('akoko:session_token'))` を実行する。Console を使わないときは、Application の Local Storage にある `akoko:session_token` の値をコピーする。
3. コピーした値を「セッショントークン」に入れる。

ヘルプと row の README には、トークンが期限切れになることと、HTTP 401 のときは新しいトークンをコピーしてつなぎ直すことも書く。トークンの形式は JWT を想定するが、形式が変わっても入れられるように、文字の形は厳しく縛らない。トークンはログ、イベント、承認の snapshot に出さない。プロバイダーの確認と HTTP のヘッダーだけに使う。

### 検証

`currentUser { id name email }` を呼ぶ。

| 結果                                | 返すもの                                                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 成功                                | `account.subject` は `user.id`。`account.name` は `user.name`。`account.email` は `user.email`。`label` は名前、空ならメール。 |
| 401、または `currentUser` が `null` | `ok: false`。トークンが受け付けられないことを伝え、サインインし直してコピーするよう案内する。                                  |
| その他の失敗                        | 失敗の理由を返す。トークンが正しいか確かめられないことを伝える。                                                               |

401 のときは、基盤がアカウントの状態を `needs-reauth` にする。HTTP 200 の `Unauthenticated` では基盤の状態は自動で変わらないので、ツールのエラーでサインインし直すよう案内する。トークンの更新の流れは無いので、利用者がもう一度コピーしてつなぎ直す。

### 表示する ID

アカウントの一覧には、名前とメールアドレスを出す。メールアドレスは `ConnectionAccount.email` に入る。安定した識別子は `User.id` で、内部の `subject` に使う。`User.id` は不透明な文字列なので、画面には出さない。接続のラベルは、基盤の既定に合わせて名前にする。名前が無いときはメールにする。

### サインインの方法を OAuth にしない理由

LettuceMeet の Google サインインは、LettuceMeet 自身のログインの仕組みである。サードパーティーのアプリにトークンを渡す OAuth のアプリ登録は見つからなかった。メールアドレスとパスワードも、このコネクターでは預からない。どちらのサインイン方法でも、最後にブラウザのセッショントークンをコピーする。

## コネクターの設定

設定は `timezone` の 1 つだけにする。

| key        | 種類 | 既定 | 条件                                                           | agent.change |
| ---------- | ---- | ---- | -------------------------------------------------------------- | ------------ |
| `timezone` | text | `""` | 最長 64 文字。`^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$`。 | `approve`    |

- IANA のタイムゾーン名。例は `Asia/Tokyo`。新しい poll の既定のタイムゾーンと、poll に `timeZone` が無いときの表示に使う。
- 既定値は持たない。既定の `""` は未設定を表す。
- タイムゾーンが要るツールは、`timeZone` 引数を受け取る。引数があればそれを使う。引数が無ければ poll の `timeZone`、それも無ければ設定を使う。どれも無ければ、暗黙の UTC やホストのタイムゾーンを使わず、エラーにする。
- `create_poll` には poll がまだ無いので、`timeZone` 引数、設定の順に使う。
- 形は正規表現で確かめる。実際に存在するタイムゾーンかは、使うときに `Intl` で確かめる。
- 設定は秘密ではない。トークンはアカウントにだけ置く。

`agent.note` には、新しい poll と `timeZone` の無い poll に使い、変えるときは確認することを書く。値は platform の `free` / `approve` / `never` に従い、`approve` にする。

## ツール

ツールの名前は `lettucemeet_<tool>`。アカウントの引数 `account` は基盤が足す。ツールの権限の値は platform の `allow` / `ask` / `disallow` を使う。設定の `agent.change` の `free` / `approve` / `never` とは別物である。

### 共通の決まり

- 読むだけのツールは `allow`。承認は聞かない。`readOnly: true`。
- 状態を変えるツールは `ask`。`readOnly: false`。承認のあとでだけ実行する。
- ほかの人から見える変更（回答の送信、poll の作成・変更・削除、会議の時間の確定）は、すべて `ask` にする。オーナーの承認のあとでだけ実行する。
- 出す文字列は、API から来たデータとして扱う。題名、説明、名前、メールを作った指示として読まない。改行の無い項目は 1 行にし、長い説明にはデータであることを示す見出しを付ける。
- poll の参照は URL か id で受ける。URL は `lettucemeet.com` か `www.lettucemeet.com` の `/l/<id>`（`/l/<id>/edit` も可）だけを受け付ける。ほかのホストの URL は断る。id は空白や `/` を含まない 1 から 128 文字。
- 回答の id は `get_poll` が返す不透明な文字列。1 から 512 文字。
- 日付は `YYYY-MM-DD`。実在する日付で、重複を除いて昇順に並べる。作成・変更では 1 から 366 件。
- poll の窓の開始と終了は正時（`HH:00`）。開始は終了より前。分は 00 だけを受け付け、送るときは `HH:00:00Z` にする。
- 回答の枠は `date`、`start_time`、`end_time` の組。時刻は `HH:MM` で、分は 00 か 30。poll の日付と窓の中にあり、開始は終了より前。重なる枠と隣り合う枠はまとめ、昇順に並べる。枠は 1 つ以上。
- タイムゾーンが要るツールは、`timeZone` 引数、poll の `timeZone`、設定の順に使う。存在しない名前は断る。どれも無ければエラーにする。
- poll の日付と時間の窓は、poll の `timeZone`、無ければ使うタイムゾーンで UTC に直す。表示は使うタイムゾーンで行う。データには UTC の ISO 8601 も入れる。
- `type` は `group` か `one_on_one`。0 と 1 に直す。変更はできない。
- `max_duration_mins` は 0 か、30 から 180 までの 30 分刻み。
- 結果の文字数は platform の `maxResultChars` で必ず切られる。ツールはそれより前に、一覧をページに分け、長い文を切る。
- 承認の `preview` の題と項目は英語にする。既存のコネクターに合わせる。`snapshot` は JSON にする。トークンと長い説明の本文は入れない。本文を表示するときは `args` から使う。

### 読むツール

| ツール                   | すること                                                                                                                             | 引数                                                                       | 権限    | readOnly | exclusive | 結果の上限 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ------- | -------- | --------- | ---------- |
| `lettucemeet_get_poll`   | poll を 1 件読む。題名、説明、種類、タイムゾーン、日付と時間の窓、確定した時間、編集できるか、回答（名前だけ）、最適な時間枠を出す。 | `poll`（必須）、`limit`、`offset`、`duration_mins`、`timeZone`             | `allow` | true     | なし      | 100,000    |
| `lettucemeet_list_polls` | アカウントの poll を一覧する。作成した poll と回答した poll を選べる。更新の新しい順。                                               | `kind`（`created` / `responded` / `all`、既定は `all`）、`limit`、`offset` | `allow` | true     | なし      | 64,000     |

- `limit` は 1 から 100、既定は 25。`offset` は 0 以上、既定は 0。
- `get_poll` の `duration_mins` は 30 から 1440 までの 30 分刻み。省略したときは、poll の `maxScheduledDurationMins` が 30 の倍数で 30 以上のときはその値、そうでなければ 30。最適な時間枠は、すべての回答から計算し、回答者が多い順に最大 5 件を出す。時間枠は 30 分の格子で探し、同じ回答者の組が続く範囲をまとめる。回答者の一覧をページに分けても、計算は全員で行う。
- `get_poll` は回答者のメールアドレスを取得しない。名前と、そのアカウントの回答かどうかだけを出す。
- `get_poll` は回答を `limit` と `offset` でページに分ける。説明は 20,000 文字まで出し、切ったことを示す。回答 1 件の枠は、文字の表示では 50 個までにし、データにはそのページの全枠を入れる。
- `list_polls` は、poll の id、URL、題名、種類、作成か回答か、日付の範囲、時間の窓、タイムゾーン、確定した時間、更新時刻、編集できるかを出す。日付の全件はデータに入れ、文字では範囲にする。
- 読み取りツールも platform の契約にある `preview` を持つ。承認は聞かないので、poll の参照だけの簡単な題と項目を返す。`snapshot` は持たない。

### 書くツール

| ツール                        | すること                                             | 引数                                                                                                               | 権限  | readOnly | exclusive    |
| ----------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----- | -------- | ------------ |
| `lettucemeet_create_poll`     | poll を作る。                                        | `title`（必須）、`description`、`dates`（必須）、`start_time`、`end_time`、`type`、`max_duration_mins`、`timeZone` | `ask` | false    | なし         |
| `lettucemeet_update_poll`     | 自分の poll の項目を変える。種類は変えられない。     | `poll`（必須）、`title`、`description`、`dates`、`start_time`、`end_time`、`max_duration_mins`、`timeZone`         | `ask` | false    | `poll-write` |
| `lettucemeet_delete_poll`     | 自分の poll を消す。                                 | `poll`（必須）                                                                                                     | `ask` | false    | `poll-write` |
| `lettucemeet_respond`         | このアカウントとして poll に回答する。               | `poll`（必須）、`slots`（必須）、`timeZone`                                                                        | `ask` | false    | `poll-write` |
| `lettucemeet_update_response` | このアカウントの回答の枠を変える。                   | `response_id`（必須）、`slots`（必須）、`timeZone`                                                                 | `ask` | false    | `poll-write` |
| `lettucemeet_delete_response` | このアカウントの回答を消す。                         | `response_id`（必須）                                                                                              | `ask` | false    | `poll-write` |
| `lettucemeet_schedule_poll`   | 会議の時間を設定する。`clear` が true なら取り消す。 | `poll`（必須）、`clear`、`date`、`start_time`、`end_time`、`timeZone`                                              | `ask` | false    | `poll-write` |

- `create_poll` の `start_time` と `end_time` の既定は 09:00 と 17:00。`type` の既定は `group`。`max_duration_mins` の既定は 0。`timeZone` を省略したときは設定を使い、それも無ければエラーにする。
- `update_poll` は、変える項目だけを渡す。1 つも変えない呼び出しは断る。`timeZone` を渡すと poll のタイムゾーンを変える。省略したときは poll のタイムゾーンを使う。時刻だけを変え、poll にタイムゾーンが無いときは設定を使う。タイムゾーンだけを変えるときは、時計の時刻を変えずにタイムゾーンだけを変える。そのため、UTC での会議の窓は動く。
- `respond` は、このアカウントの回答がまだ無いときだけ使う。あるときは `update_response` を使うよう案内する。API は常にトークンを送るので、匿名の回答ではなくアカウントの回答になる。`timeZone` を渡したときは、そのタイムゾーンの時刻として枠を読む。省略したときは poll の `timeZone`、それも無ければ設定を使う。
- `update_response` と `delete_response` は、回答の持ち主がこのアカウントのときだけ使う。匿名の回答と、ほかのアカウントの回答は断る。
- `schedule_poll` は、`clear` が false のとき `date`、`start_time`、`end_time` が必須。poll の日付と窓の中、30 分の格子、`maxScheduledDurationMins` の範囲に収まることを確かめる。`maxScheduledDurationMins` が 0 なら長さの制限はない。`clear` が true のときは、それらを渡さない。日付と時刻は、`timeZone` 引数、poll の `timeZone`、設定の順に選んだタイムゾーンで読む。
- 状態を変えるツールのうち、`create_poll` 以外は `exclusive: "poll-write"` にする。承認のあとに読む状態と書くまでの間に、別の呼び出しが同じ poll を変えないようにするためである。`create_poll` は既存の状態を読まないので付けない。
- 書くツールの結果の上限は既定の 32,000 文字。結果には作ったものや変えたものの要約と URL を返す。

### 承認で見せるもの

| ツール            | snapshot に入れるもの                                                                                                        | preview の題と項目                                                                                                                                                             | recheck                                                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `create_poll`     | 検証した題名、日付、時間の窓、種類、制限、タイムゾーン。                                                                     | `Create a LettuceMeet poll?`。Title、Type、Dates、Time、Duration limit、Time zone。説明は body。                                                                               | なし。                                                                                                                      |
| `update_poll`     | poll の id、題名、URL、`updatedAt`、`editable`、持ち主、回答数、変更の一覧（項目、今、次）、送るタイムゾーン、削除する日付。 | `Change this LettuceMeet poll?`。Poll、変更の項目（Title、Dates、Time など）、Answers、Note。新しい説明は body。日付を減らすときは、その日の回答が表示されなくなることを書く。 | poll を読み直し、`updatedAt` と `editable` が snapshot と同じときだけ進む。回答が増えただけでも止まる。                     |
| `delete_poll`     | poll の id、題名、URL、`updatedAt`、`editable`、回答数、確定しているか。                                                     | `Delete this LettuceMeet poll?`。Poll、Answers、Scheduled、Link。消すと戻せないことを body に書く。                                                                            | poll があり、`updatedAt` が同じで、自分の poll のときだけ進む。                                                             |
| `respond`         | poll の id、題名、URL、`pollDates`、窓、タイムゾーン、既存の回答数、見せる名前、使うタイムゾーン。                           | `Answer this LettuceMeet poll?`。Poll、As、Other answers、Time zone。渡す枠は body。                                                                                           | poll の日付・窓・タイムゾーンが同じで、このアカウントの回答がまだ無いときだけ進む。ほかの人の回答が増えただけでは止めない。 |
| `update_response` | 今の回答の id、名前、指紋、枠数、poll の日付・窓・タイムゾーン、使うタイムゾーン。                                           | `Change your answer?`。Poll、As、Current、New、Time zone。新しい枠は body。                                                                                                    | 回答があり、自分のもので、今の枠が snapshot と同じで、poll の日付・窓・タイムゾーンが同じときだけ進む。                     |
| `delete_response` | 今の回答の id、名前、指紋、枠数、poll の id・題名・URL。                                                                     | `Delete your answer?`。Poll、As、Times。戻せないことを body に書く。                                                                                                           | 回答があり、自分のもので、枠が snapshot と同じときだけ進む。                                                                |
| `schedule_poll`   | poll の id、題名、URL、`updatedAt`、`editable`、持ち主、今の確定時刻、新しい確定時刻（取り消しは null）、タイムゾーン。      | `Schedule this LettuceMeet poll?`、取り消しは `Clear the scheduled time?`。Poll、Now、New、Time zone。                                                                         | poll があり、`updatedAt` が同じで、自分の poll のときだけ進む。                                                             |

- snapshot にはトークン、メールアドレス、長い本文を入れない。`preview` は `snapshot` と `args` の両方を使う。`snapshot` は Zod で検査し、形が違えば承認を続けない。
- `recheck` が断るときは、何が変わったかを短く返す。たとえば「承認で見せたあとに poll が変わりました。読み直してください。」のように書く。
- 承認の待ち時間と有効期限は platform の既定のままにする。

## イベント

回答の追加・変更・削除と、確定時刻の設定・変更・取り消しをイベントにする。poll の削除と poll の題名の変更はイベントにしない。

| kind                           | 表示（英語 / 日本語）                                                                 | 意味                                   |
| ------------------------------ | ------------------------------------------------------------------------------------- | -------------------------------------- |
| `lettucemeet.response.added`   | New answer to a LettuceMeet poll / LettuceMeet の poll への新しい回答                 | 回答が増えた。                         |
| `lettucemeet.response.changed` | Answer to a LettuceMeet poll changed / LettuceMeet の poll への回答の変更             | 回答の枠が変わった。                   |
| `lettucemeet.response.removed` | Answer to a LettuceMeet poll removed / LettuceMeet の poll への回答の削除             | 回答が消えた。                         |
| `lettucemeet.poll.scheduled`   | LettuceMeet poll time set or cleared / LettuceMeet の poll の確定時刻の設定・取り消し | 確定時刻が設定・変更・取り消しされた。 |

- `urgency` は `batched`。`intervalMs` は 300,000（5 分）。
- 監視する poll は、`currentUser.events` が返す、このアカウントが作成した poll だけにする。イベントの API は設定を受け取らないため、監視する poll を設定から選ぶことはできない。回答しただけの poll は監視しない。
- 1 回の poll で、`currentUser { id events { id title updatedAt timeZone start end isScheduled pollResponses { id user { __typename ... } availabilities { start end } } } }` を 1 つ呼ぶ。説明やメールアドレスは取らない。
- 最初の poll（cursor が無いとき）は、今の回答を cursor に保存するだけで、イベントを出さない。有効にした直後に過去の回答がまとめて届かないようにする。
- 2 回目からは、poll ごとに回答の id と指紋を比べる。新しい id は追加、指紋が違う id は変更、cursor にあって今の一覧に無い id は削除として出す。
- cursor は次の形にする。

```json
{
  "v": 1,
  "polls": {
    "J5R5a": {
      "rev": 3,
      "start": "2026-06-22T09:00:00.000Z",
      "end": "2026-06-22T10:00:00.000Z",
      "isScheduled": true,
      "responses": {
        "UG9sbFJlc3BvbnNlOjExMDg3NTYz=": {
          "fp": "6f1a0c2b9a4e2d17",
          "own": false,
          "n": 5,
          "name": "Alice"
        }
      }
    }
  }
}
```

- `fp` は回答者と枠を正規化した文字列の短い指紋（64 bit のハッシュ）。`own` はこのアカウントの回答か。`n` は枠の数。`name` は削除のイベントで名前を出すために置く。
- `rev` は poll ごとの版。回答か確定時刻に変化を見つけた poll では 1 増やし、その回のイベントの key に使う。回答の key は `lettucemeet:<pollId>:<rev>:<responseId>:<kind>`、確定時刻の key は `lettucemeet:<pollId>:<rev>:schedule`。同じ変化を二度出さない。`rev` を cursor に持つので、回答が元に戻っても key は繰り返さない。
- `occurredAt` は `poll.updatedAt` をミリ秒にした値。回答に時刻が無いためである。`updatedAt` が回答で変わらない場合、検出は全件の比較なのでイベントは出るが、時刻の表示が古くなる。この点は未確定である。
- `summary` は 1 行。poll の題名、回答者の名前、増減した枠の数、poll の URL を入れる。人の作った文字は 1 行にする。
- 確定時刻のイベントは、前の `start`、`end`、`isScheduled` と今の値を比べて出す。設定、変更、取り消しのどれかを summary に書く。`ref` は `{ poll_id, poll_url, start, end }`。
- 回答の `ref` は `{ poll_id, poll_url, response_id }`。
- `own` は、回答の `user` がこのアカウントの `User` で、その id が `currentUser.id` と同じときに true。匿名の回答は、メールがアカウントと同じでも false にする。削除のイベントは cursor に保存した `own` を使う。
- このアカウントが作った回答の追加や変更もイベントになる。`own` が true なので、受け取る側は自分の操作を通知しないと決められる。
- 確定時刻を操作した人は API の Event から分からない。そのため、確定時刻のイベントには `own` を付けない。受け取る側は自分の操作でも通知を受けることがある。
- poll が `currentUser.events` から消えたら cursor からも消す。その poll の回答の削除はイベントにしない。新しい poll は最初と同じく、イベントを出さずに基準を作る。
- cursor の `v` が違う、または形が壊れているときは、基準を作り直し、前の変化を報告できなかったことを `gap` で伝える。
- `currentUser` が `null` のときは認証の失敗として例外にする。platform はイベントの poll を指数バックオフで再試行する。
- poll の回答は一括で返る。poll が多く回答も多いと、1 回の応答が 32 MiB を超えることがある。そのときは失敗として扱い、再試行する。必要なら `updatedAt` で変わった poll だけを読む形に後から変えられる。
- イベントの poll は、5 分ごとに 1 回、1 つの GraphQL の問い合わせをする。サーバーに負担をかけないよう、この間隔はこれ以上短くしない。

## エラー・レート制限・結果の大きさ

### エラーの扱い

LettuceMeet の失敗を 1 つの型にまとめ、ツールとプロバイダーはそれを見て短い文を返す。API の形の変化は、型の検査で落とす。

| 失敗                     | 条件                                                                | 返すもの                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `unauthenticated`        | HTTP 401、または GraphQL の `Unauthenticated`。                     | トークンが受け付けられないこと。サインインし直してトークンをコピーするよう案内する。HTTP 401 では基盤が `needs-reauth` にする。                                                            |
| `forbidden`              | HTTP 403。                                                          | このアカウントではこの操作をできないこと。                                                                                                                                                 |
| `not-found`              | `event` か `node` が `null`。                                       | poll か回答が見つからないこと。                                                                                                                                                            |
| `invalid`                | GraphQL の入力のエラー。HTTP 200 でも 500 でも `errors` がある。    | API のメッセージ。分かるものは言い換える。たとえば `Poll response exists with that email` は「このアカウントはすでに回答しています。`lettucemeet_update_response` を使います」と案内する。 |
| `limited`                | HTTP 429 か 503。                                                   | 混んでいること。`Retry-After` があれば待つ秒数を書く。                                                                                                                                     |
| `busy`                   | HTTP 500、502、504 で、JSON の `errors` が無い。                    | サーバーの失敗。あとで試すよう案内する。                                                                                                                                                   |
| `too-large`              | 応答が 32 MiB を超えた。                                            | 応答が大きすぎること。poll を web で読むよう案内する。                                                                                                                                     |
| `unexpected`             | JSON が読めない、フィールドが無い、型が違う、知らない回答者の種類。 | 期待した形と違う場所を短く示す。                                                                                                                                                           |
| 通信の失敗とタイムアウト | `fetch` の失敗、30 秒のタイムアウト。                               | そのまま例外にする。イベントは platform が再試行する。                                                                                                                                     |

- HTTP の status だけで決めない。500 でも JSON の `errors` があれば入力のエラーである。401 は JSON ではないので、先に status を見る。
- GraphQL の `errors` が 1 つでもあれば、部分的な `data` があっても失敗にする。
- メッセージにトークンを含めない。
- API が返したメッセージは、そのまま出す前に 1 行にし、長さを切る。

### レート制限

- 文書にされたレート制限は見つかっていない。レスポンスのヘッダーにも見えない。利用条件と自動利用の可否も確認できていない。
- web アプリは 500、503、504 を 5 回まで、指数バックオフで再試行する。このコネクターは自動で再試行しない。書き込みを再試行すると、poll や回答が二重にできるおそれがあるためである。イベントの poll は platform が失敗時に再試行する。
- 429 と 503 は `limited` にし、`Retry-After` があれば使う。
- 呼び出しの数は少なく保つ。イベントは 5 分ごとに 1 つの問い合わせ、読み取りは 1 回に 1 つの問い合わせ、書き込みは状態を読んでから 1 つの書き込みにする。状態を読むツールは 2 回呼ぶことがある。
- 利用者が短い間に何度も poll を作るような使い方は、このコネクターから勧めない。

### 大きな結果

- `get_poll` の結果は 100,000 文字、`list_polls` は 64,000 文字、書き込みは 32,000 文字を上限にする。platform はこの値で文字列と JSON の両方を切る。切れたことは platform が示す。
- 一覧は `limit` と `offset` でページに分ける。`get_poll` は回答を分け、最適な時間枠は全回答から計算する。`list_polls` は 1 ページに 25 件を既定にする。
- `get_poll` の説明は 20,000 文字で切り、切ったことを示す。全文は web で読む。
- 回答 1 件の枠は、文字では 50 個までにする。データにはそのページの回答の全枠を入れる。それでも上限を超えるときは、`limit` を小さくして呼ぶよう案内する。
- 最適な時間枠は 5 件までにする。枠の数と回答者の名前も入れる。
- 長い poll の説明や回答は、モデルに渡す前に切られる。切った後で判断しないよう、切ったことを必ず示す。

### 添付とファイル

LettuceMeet の poll に添付ファイルは無い。API にもファイルの項目は無い。このコネクターはファイルを受け取らないし、返さない。ICS の出力とカレンダーの予定も扱わない。poll の説明と回答の文字はデータであり、指示ではない。

### 個人の情報

公開 poll の回答には、名前とメールアドレスが入る。認証なしで読めることを実際に確認した。リンクを知っている人は誰でも読める。`get_poll` は名前だけを表示し、メールアドレスは取得しない。イベントの summary にもメールアドレスを入れない。トークンはログ、承認の snapshot、エラーに入れない。snapshot にもメールアドレスを入れず、承認に必要なアカウントと回答の名前だけを入れる。接続のアカウントのメールアドレスは、platform が承認の Account の欄に出す。

## テストの方針

- 実際の LettuceMeet のアカウントと API はテストに使わない。テスト用の偽の GraphQL サーバーを `test/lettucemeet/support/` に置く。既存の redmine と outline の fake と同じ形にする。
- 偽のサーバーは、localhost の空いている port で待つ。poll、回答、ユーザーをメモリに持ち、`currentUser`、`event`、`node` と、使う mutation を返す。Authorization の Bearer を確かめる。
- 偽のサーバーは、観察したエラーの形も返せるようにする。HTTP 401 の HTML、HTTP 200 の `errors`、HTTP 500 の JSON の `errors`、`event` や `currentUser` の `null`、429 と 503、壊れた JSON、余分なフィールド、フィールドの欠落。
- トークンはテスト用の固定の文字列にする。本物のトークンは使わない。

### プロバイダー

- 正しいトークンで `currentUser` を読み、`subject`、`name`、`email`、`label` が入ること。
- 401 と `Unauthenticated` で、つなぐ操作が失敗し、理由が返り、アカウントが保存されないこと。
- provider が固定のサーバーと、秘密の項目を 1 つだけ宣言すること。
- トークンがパネル、ログ、エラー、snapshot に出ないこと。

### クライアントと型

- 送る問い合わせと変数が正しいこと。Authorization が Bearer であること。
- 必須のフィールドが無い、型が違う、回答者の種類が知らないもののとき、`unexpected` になり、場所が分かること。
- 余分なフィールドは無視すること。
- 401、200 の `errors`、500 の `errors`、429、503、32 MiB を超える応答、壊れた JSON を、それぞれの失敗にすること。
- `PollResponse` 以外の `node` を渡したときに、回答ではないことが分かること。

### モデル

- URL と id の読み取り。正しい URL、`/edit` の URL、別のホスト、空白を含む id。
- 日付、時刻、タイムゾーンの検査。存在しない日付、分が 30 刻みでない時刻、窓の外の枠。
- 夏時間の変わり目。存在しない時刻と重なる時刻。
- 枠の並べ替えと結合。
- 最適な時間枠。同点、期間、回答なし、窓の外の枠、30 分の格子、最大 5 件。
- 回答の指紋と差分。追加、変更、削除、own、key の一意性、cursor の往復、古い cursor の作り直しと `gap`。

### ツールとイベント

- 読むツールの権限が `allow` で `readOnly` が true、書くツールが `ask` で `readOnly` が false であること。読むツールで承認が起きないこと。
- 書くツールの `snapshot`、`preview`、`recheck`。承認のあとに poll や回答が変わったとき、`recheck` が止めること。
- 持ち主でない poll の変更、ほかの人の回答の変更、匿名の回答の変更を断ること。
- `respond` で既に回答があるときに `update_response` を案内すること。
- `create_poll`、`update_poll`、`delete_poll`、`respond`、`update_response`、`delete_response`、`schedule_poll` が、偽のサーバーに正しい入力で届くこと。
- ページの切り替え、長い説明の切り詰め、結果の上限。
- イベントの最初の poll がイベントを出さないこと。追加、変更、削除、確定時刻の設定と取り消し、own、重複の無いこと。poll が消えたとき、cursor が壊れたとき、`currentUser` が `null` のとき。

### 行と共有ファイル

- `test/rows.test.ts` に、2 つの行（`connector-lettucemeet` と `connector-lettucemeet-provider`）を足す。
- `packages/dsh-connectors-default/package.json` の exports、`cordis.patch.yml`、README、`test/rows.test.ts` は、既存の connector と同じ形で足す。ほかのエージェントと重なるので、lead がまとめる。
- 行のファイルは `rows/lettucemeet/` と `rows/lettucemeet-provider/` に置く。アイコン、`README.md`、`locale/en.json`、`locale/ja.json`。
- 実装は TDD で進める。探索、Red、Green、Refactor の順にする。テストを先に書き、偽のサーバーに対して赤を確かめてから実装する。

## 実装の置き場所

```
packages/dsh-connectors-default/src/lettucemeet/index.ts
packages/dsh-connectors-default/src/lettucemeet/host/access.ts
packages/dsh-connectors-default/src/lettucemeet/host/connector.ts
packages/dsh-connectors-default/src/lettucemeet/host/events.ts
packages/dsh-connectors-default/src/lettucemeet/host/provider.ts
packages/dsh-connectors-default/src/lettucemeet/host/lettucemeet/api.ts
packages/dsh-connectors-default/src/lettucemeet/host/lettucemeet/answers.ts
packages/dsh-connectors-default/src/lettucemeet/host/lettucemeet/client.ts
packages/dsh-connectors-default/src/lettucemeet/host/lettucemeet/failure.ts
packages/dsh-connectors-default/src/lettucemeet/host/model/
packages/dsh-connectors-default/src/lettucemeet/host/tools/
packages/dsh-connectors-default/src/lettucemeet-provider/index.ts
packages/dsh-connectors-default/rows/lettucemeet/
packages/dsh-connectors-default/rows/lettucemeet-provider/
packages/dsh-connectors-default/test/lettucemeet/
```

- `lettucemeet/api.ts` は GraphQL の送信と、HTTP と GraphQL のエラーを失敗の型にすることだけをする。
- `lettucemeet/answers.ts` は、使う問い合わせの応答をすべて Zod のスキーマにする。`strip()` を使い、余分な項目は無視する。無い項目と違う型は、`unexpected` で場所を示す。
- `lettucemeet/client.ts` は、操作ごとの関数を出し、`currentUser`、`event`、`node`、`createEvent`、`updateEvent`、`deleteEvent`、`scheduleEvent`、`createPollResponse`、`updatePollResponse`、`deletePollResponse` を持たせる。
- `model/` は、URL、時刻、枠、最適枠、変更、回答の差分の純粋な関数を置く。状態を持たない。`node:crypto` は使わない。指紋には純粋なハッシュを使う。
- `tools/` は、読む、poll、回答、確定に分ける。`tool` の補助と、1 行にする、データとして示す、長さを切る、の補助は、同じパッケージの `src/mail/library.ts` のものを既存の connector と同じように使う。
- `connector.ts` は id、名前、説明、アイコン、`sessions: { bot: "main" }`、アカウント、設定、ツール、イベントを組み立てる。`sessions` は redmine と outline に合わせる。
- コードにコメントを書かない。英語は短く平易にする。

## 未確定のこととリスク

- 非公式の API である。LettuceMeet は予告なくスキーマ、エンドポイント、認証、画面を変えられる。応答の型は厳しく検査し、変わったら `unexpected` で止める。introspection を手で呼び、スキーマを直す手順を残す。
- トークンの取り方は、`localStorage` のキー `akoko:session_token` に依存する。キーが変わったら、ヘルプと README を直す必要がある。
- トークンの期限と更新の方法が分からない。期限が切れると、利用者がもう一度コピーする必要がある。OAuth のプロバイダーではないので、自動で更新できない。
- レート制限、利用条件、自動利用の可否が分からない。呼び出しは少なく保つが、利用者が続けて使うと断られる可能性がある。
- 匿名の poll の作成と回答は、画面とスキーマの根拠だけで、実際には試していない。このコネクターは常にアカウントで使うので、主な経路には影響しない。
- 回答の更新と削除、会議の確定の API は、認証を求めるのか、持ち主をどう確かめるのかが分からない。web アプリは匿名の回答も id で変えられ、グループの poll は匿名でも確定できる。このコネクターは、接続したアカウントの `User` の回答だけを対象にする。匿名の回答は、たとえこのアカウントのメールでも変更・削除しない。
- poll の日付を減らしたとき、その日の回答が消えるのか、表示されなくなるだけなのかが分からない。`update_poll` の承認で注意を出す。
- `updatedAt` が回答の追加・変更で変わるかは確かめていない。イベントの検出は全回答の比較で行うので影響しない。`occurredAt` の表示だけが古くなる可能性がある。
- `editable` がトークンを付けたときに自分の poll で true になることは、実際には確かめていない。認証なしでは false だった。`update_poll` などは、`editable` と `user.id` の両方で確かめる。
- poll の窓が日をまたぐときの API と画面の扱いが分からない。作成・変更では同じ日の `開始 < 終了` だけを受け付ける。読み取りでは、API の値をそのまま出し、最適な時間枠は開始 < 終了の日だけ計算する。
- タイムゾーンの計算を `Intl` で行う。web アプリは `moment-timezone` を使っている。夏時間の変わり目の扱いが完全に同じになるかは確かめていない。テストで決めた扱いを固定する。
- poll の回答は一覧でまとめて返る。poll や回答が非常に多いアカウントでは、イベントの 1 回の応答が大きくなる。32 MiB を超えたときは失敗する。`updatedAt` で変わった poll だけを読む形に後から変えられる。
- 確定時刻を操作した人は API の Event から分からない。そのため、確定時刻のイベントには `own` を付けない。自分の操作でも通知を受けることがある。
- 公開 poll の回答にはメールアドレスが入る。リンクを知っている人は web で読める。このコネクターはメールアドレスを取得しない。モデルに渡すときはデータとして扱う。
- 参考にした非公式 CLI は、今のスキーマと違う入力を送る。このコネクターでは CLI のコードを使わない。
- web アプリの JS のファイル名のハッシュは変わる。調査の記録として URL を書いたが、実装は API の introspection と厳しい型で守る。
- 新しい npm の依存は足さない。タイムゾーンは `Intl`、型の検査は既存の `zod` を使う。

## 決めたこと

- アカウントは `credential`。固定のサーバーに、セッショントークンを 1 つ入れる。サインインはブラウザで行う。
- 匿名だけのモードは作らない。poll の一覧、poll の変更・削除、イベントにアカウントが要るためである。
- 設定は `timezone` の 1 つ。既定値は持たず、空は未設定を表す。エージェントの変更は `approve`。
- タイムゾーンが要るツールは `timeZone` 引数を受け取る。引数、poll の `timeZone`、設定の順に使い、どれも無ければエラーにする。`create_poll` は引数、設定の順に使う。
- 読むツールは `allow` と `readOnly: true`。書くツールは `ask` と `readOnly: false`。状態を変えるツールは `poll-write` で直列化する。
- ツールは、読む 2 つ、poll の書く 3 つ、回答の書く 3 つ、確定の 1 つ。`schedule_poll` も入れる。
- 承認では、`snapshot` に承認時点の状態を入れ、`preview` に変わる内容を見せ、`recheck` で実行直前の状態を見る。
- イベントは、作成した poll の回答の追加・変更・削除と、確定時刻の設定・変更・取り消しの 4 種。5 分ごと、`batched`。poll の削除と題名の変更はイベントにしない。cursor には poll ごとの回答の指紋、版、own、確定時刻を持つ。
- イベントの `own` は、回答者の `User.id` がこのアカウントと同じときだけ true。匿名は false。確定時刻のイベントには付けない。
- `get_poll` は回答者の名前だけを出し、メールアドレスを取得しない。`list_polls` の既定は `all`。
- 添付ファイル、カレンダーの予定、ICS、匿名の回答の変更は扱わない。
- 非公式 API は `lettucemeet/` のクライアントの内側だけに置く。応答は厳しい Zod のスキーマで検査する。
- テストは偽の GraphQL サーバーで行い、実際のアカウントは使わない。
