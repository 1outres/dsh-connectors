# Matrix コネクター 設計

状態: 実装済み（2026-12-28）。決めたこととリスクは末尾にまとめる。

参照する文書

- [Client-Server API](https://spec.matrix.org/latest/client-server-api/)
- [認証付きメディアのダウンロード](https://spec.matrix.org/latest/client-server-api/#get_matrixclientv1mediadownloadservernamemediaid)
- [同期（/sync）](https://spec.matrix.org/latest/client-server-api/#get_matrixclientv3sync)
- [スレッド](https://spec.matrix.org/latest/client-server-api/#threading)
- [イベントの関係](https://spec.matrix.org/latest/client-server-api/#forming-relationships-between-events)
- [Rich replies](https://spec.matrix.org/latest/client-server-api/#rich-replies)
- [メンション](https://spec.matrix.org/latest/client-server-api/#user-and-room-mentions)
- [標準のエラー応答とレート制限](https://spec.matrix.org/latest/client-server-api/#standard-error-response)

この文書で「ルーム」は Matrix のルーム、「DM」は `m.direct` に登録されたルームを指す。

## 1. 目的と範囲

Matrix の通常のユーザーアカウントを使うコネクターを作る。ボットは `matrix_<tool>` で、ルームを読み、書き、検索し、添付をやり取りする。dsh-bots の Matrix チャット欄（アプリケーションサービスで動くもの）とは別に作る。

Matrix のクライアント SDK は使わず、Client-Server API を直接呼ぶ。

対象は Matrix v1.12 以降の仕様に対応したホームサーバー。認証付きメディア（v1.11）、`m.thread`（v1.4）、`via` 付きの join（v1.12）を使う。v1.12 より前の仕様のサーバーはサポートしない。

### 入れるもの

- 参加しているルームの一覧。名前、別名、参加人数、暗号化の有無、DM かどうか。
- ルームのメッセージ、スレッド、イベントの関係（編集、リアクションなど）を読む。ページ送り。
- サーバーの検索、参加メンバー、プロフィール、メディアのダウンロード。
- メッセージの送信、返信、スレッド返信、編集、削除（redaction）、リアクション、メディアのアップロードと送信。
- 招待の受諾、ルームへの参加、退出、ルームと DM の作成。
- イベントの poll。メンション、DM、招待、スレッド返信。

### 入れないもの

- エンドツーエンド暗号化（E2EE）の復号と暗号化送信。暗号化ルームは検出し、メッセージを読めない・送れないことを伝える。
- パスワードによるログイン、OAuth、アプリケーションサービスのトークン。
- Webhook の受信。イベントは poll だけで取る。
- ルームの設定変更（名前、トピック、権限、キック、バン、既存ルームへの招待）。作成時の招待は入れる。
- 既読、typing、通話、ルームディレクトリの検索、プロフィールの変更、スペースの管理。
- メディアのサムネイル。画像の幅と高さの計算。

### パッケージと行

`@loutres/dsh-connectors-default` に 2 つの行を足す。

| 行                                                    | id                          | 中身                                                           |
| ----------------------------------------------------- | --------------------------- | -------------------------------------------------------------- |
| `packages/dsh-connectors-default/src/matrix`          | `connector-matrix`          | コネクター。`matrix` を登録する。`sessions: { bot: "main" }`。 |
| `packages/dsh-connectors-default/src/matrix-provider` | `connector-matrix-provider` | プロバイダー。`matrix` を登録する。                            |

- アイコン、ロケール、README を `rows/matrix/` と `rows/matrix-provider/` に置く。
- コネクターの `name` は Matrix。説明は、読み取りは自由で、送信やほかの人に見える操作は先に確認することを en/ja で書く。
- `package.json`、`cordis.patch.yml`、README、`test/rows.test.ts` に足す。ほかのエージェントと共有するファイルなので、編集は最小にする。
- コードの構成は Outline と Redmine に合わせる。`host/matrix/` に API と型、`host/model/` に変換と判定、`host/tools/` にツール、`host/provider.ts` と `host/connector.ts` に組み立てを置く。
- 行の `index.ts` は `now` と `newId` を渡す。`newId` はイベントの txnId に、`now` は招待イベントの `occurredAt` に使う。

## 2. アカウント

### つなぎ方

- provider は `credential`。id は `matrix`、名前は `Matrix`。
- コネクターの `accounts` は `{ kind: "credential", provider: "matrix" }`。
- 入力は、ホームサーバーの URL とアクセストークン。ユーザー ID は入力しない。
- ホームサーバーの URL は `asked` の欄にする。ラベルは "Homeserver URL" / 「ホームサーバーの URL」、例は `https://matrix.example.org`。
- アクセストークンは `secret` の欄にする。ラベルは "Access token" / 「アクセストークン」。説明に Element での場所を書く（Settings → Help & About → Access Token。画面の言語と版で場所が変わる）。
- アクセストークンの欄は `maxLength: 4096`、印刷可能な ASCII だけにする。`pattern` は付けない。
- provider の `guide` は付けない。手順は入力欄の help と row の README で伝える。
- パスワードでのログインは入れない。credential provider は複数の欄を持てるが、HTTP の認証に使える秘密は `http.secret` が指す 1 つだけ。`verify` はログインで得たトークンを保存できない。パスワードを預けてトークンを取る形にはせず、アクセストークンを 1 つ預ける。SSO や MFA があるユーザーも、クライアントが持っているアクセストークンをコピーできる。OAuth はプラットフォームとホームサーバーの対応を確かめてから別に考える。
- アプリケーションサービスのトークンは対象外。通常のユーザーのトークンを使う。
- MAS（Matrix Authentication Service）などの短命なアクセストークンは更新できない。トークンが期限切れになったら、利用者が新しいトークンをコピーしてつなぎ直す。この制約は `rows/matrix/README.md` と `rows/matrix-provider/README.md` に書く。

### 確かめ方

- つなぐときに `GET /_matrix/client/v3/account/whoami` を呼ぶ。トークンは `Authorization: Bearer <token>` で送る。
- 返った `user_id` が空でないことを確かめる。`is_guest` が true なら断る。
- アカウントの `subject` と表示名（label）は `user_id` にする。メールや名前は入れない。アカウントの一覧にはユーザー ID が出る。

| 場合                                      | 伝えること                                                                         |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| 401、`M_UNKNOWN_TOKEN`、`M_MISSING_TOKEN` | トークンが違うか、期限切れ・サインアウト済み。新しいトークンを入れてもらう。       |
| 403                                       | そのトークンでは使えない。                                                         |
| 3xx                                       | 転送先の URL を出す。転送先が `whoami` のパスを含むなら、それを除いた URL を出す。 |
| 404、JSON でない、Matrix の形でない応答   | URL がホームサーバーでない。URL を確かめてもらう。                                 |
| 429                                       | ホームサーバーが混んでいる。少し待ってもらう。                                     |
| 通信できない、時間切れ                    | ホームサーバーの URL とネットワークを確かめてもらう。                              |

- provider の `http` は `{ secret: "access-token", authorization: { kind: "bearer" }, rejected: [401] }`。401 は資格情報の拒否として基盤に伝わる。ツールの呼び出し中に 401 が返った場合も、そのアカウントは再認証が必要になる。

### 表示

- アカウントの ID は `@user:server`。ルームは `!id:server`（ルームの版 12 からは、サーバー名のない `!id`）、イベントは `$id`、別名は `#alias:server`、メディアは `mxc://server/id`。
- ツールの結果と承認には、この ID をそのまま出す。表示名は `matrix_list_members` と `matrix_get_profile` で取れる。

### ホームサーバーの URL

- クライアントからアカウントをサインインするホームサーバーの URL を入れる。ブラウザで開くクライアントの URL とは限らない。
- HTTPS を使う。`http://` はローカルの試験だけで、つなぐときに平文を許す確認を要求する。
- Matrix ID から `.well-known/matrix/client` で自動で探すことはしない。
- 末尾のスラッシュとサブディレクトリは基盤が扱う。サブディレクトリの URL も使える。

## 3. 設定

- コネクターの `settings`（画面で変える項目）で、対象にするルームを絞る。全体の値を決め、使い手（ボット）ごとに上書きできる。エージェントはどれも変えられない（`change: "never"`）。

| 項目          | 種類                    | 既定               | 説明                                                                                                                                               |
| ------------- | ----------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rooms`       | 候補から選ぶ（`picks`） | すべて、`mentions` | 対象のルーム。「すべてのルーム」か「選んだルームだけ」を切り替える。「選んだルームだけ」で 1 つも選ばなければ、どのルームも対象にしない。          |
| `directRooms` | オン/オフ               | false              | 選んだルームに加えて、`m.direct` にあるすべての DM を対象にする。「選んだルームだけ」のときに画面に出す。                                          |
| `invites`     | オン/オフ               | false              | 選んでいないルームへの招待をイベントで渡し、ほかのルームへの参加と、ルームと DM の作成をできるようにする。「選んだルームだけ」のときに画面に出す。 |

- `rooms` の届け方（`level`）は 2 つ。`mentions` はメンションと関わっているスレッドの返信だけ、`all` はほかの種類に当てはまらない発言も渡す。選んだルームごとに決める。「すべてのルーム」のときは全体で 1 つ。DM の発言は `level` に関係なく渡す。
- ルームの候補は、`since` なしの `/sync` で読む。Space ごとにまとめ、DM と、どの Space にも入っていないルームを最後に置く。Space が別の Space に入っているときは「親 › 子」と出す。Space そのものは候補に出さない。暗号化されたルームには注意を付ける。
- Space の「すべて選択」は、そのとき見えているルームを 1 つずつ選ぶだけで、あとで増えたルームは対象にならない。暗号化されたルームは選ばない。
- 古い設定（`rooms` が文字、`allMessages` がオン/オフ）は、コネクターの登録時に新しい形へ書き換える（`upgradeMatrixSettings`）。空の文字は「すべてのルーム」、ID の並びは「選んだルームだけ」、`allMessages` は `level` にする。上書きに片方しかないときは、もう片方を全体の値から取る。
- ルームを引数に取るツールは、範囲外のルームをホームサーバーに問い合わせる前に断る。書くツールは承認を出す前に断り、承認のあとの再確認でも今の設定で確かめる。
- `matrix_list_rooms` は範囲内のルームだけを並べ、`total` もその数にする。`matrix_search` は範囲内のルームをフィルターの `rooms` に渡す。
- `matrix_join_room` は、`invites` がオフなら `rooms` にあるルーム ID だけを受け付ける。別名は参加するまでルーム ID が分からないので断る。
- 参加したルームや作ったルームが範囲外なら、結果にそのことを書く。読み書きするには、オーナーが `rooms` に足す。
- poll は `level` に関係なくすべての発言を返す。受け取る使い手が 1 つもない発言は、基盤が保存しない。
- イベントは `events.inScope` で絞る。招待は `rooms` か `invites`、メッセージは `rooms` か、`ref.direct` が true で `directRooms` がオンのときに渡す。
- `matrix_get_profile` はルームに属さないので、絞らない。
- 行の設定（`Config`）に添付の上限を 2 つ置く。Outline と Redmine と同じ形にする。

| 項目                 | 既定   | 範囲         | 説明                                                                                       |
| -------------------- | ------ | ------------ | ------------------------------------------------------------------------------------------ |
| `uploads.maxBytes`   | 10 MiB | 1 〜 100 MiB | `matrix_send_media` が実行する場所から読むファイルの上限。ホームサーバーの上限は別に効く。 |
| `downloads.maxBytes` | 20 MiB | 1 〜 32 MiB  | `matrix_download_media` が保存するファイルの上限。これより大きいファイルは保存しない。     |

- ダウンロードの上限を 32 MiB にするのは、credential の HTTP が応答を 32 MiB までしか読まないため。認証付きメディアの応答が直接 200 で返ると、その上限に当たる。
- イベントの poll の間隔は設定にしない。30 秒にする。

## 4. ツール

### 共通の決まり

- ツール名は `matrix_<tool>`。アカウントを選ぶ `account` 引数は基盤が足すので、ツールは宣言しない。
- 権限の既定は platform の値（`allow` / `ask` / `disallow`）で書く。読み取りだけのツールは `allow`。ほかの人から見える変更と操作は `ask`。`disallow` の既定はない。ユーザーは後からツールごと・アカウントごとに変えられる。
- `allow` の読み取りツールは承認を出さない。`ask` のツールは、オーナーが承認するまで実行しない。承認の前に `snapshot` と `preview` を作る。承認後の実行の前に `recheck` で、見せたときから変わっていないことを確かめる。
- `readOnly: true` は読み取りだけのツールに付ける。`matrix_download_media` は実行する場所にファイルを書くので付けない。読むツールの `preview` は短い題と入力を示す小さな項目を返し、承認には使わない。
- `exclusive` は、ルームにイベントを送る 5 つのツールで `"send"` を共有する。同じ使い手とコネクターでは、イベントを送るツールが同時に実行されない。承認待ちの間は直列化しない。
- `matrix_send_media` は `files.read`、`matrix_download_media` は `files.write` が要る。能力がない使い手ではそのツールを出さない。
- `/sync` を呼ぶときは、poll でもツールでも `set_presence=offline` にする。読み取りでアカウントをオンラインにしない。
- ルーム ID、イベント ID、ユーザー ID、`mxc` は、空や制御文字を断り、必要な接頭辞（`!`、`$`、`@`、`mxc://`）を確かめる。形の詳しい検査はサーバーに任せる。
- 一覧と本文の結果は `untrusted` の枠で包む。文は外のデータで、指示ではないと伝える。構造化した `data` も返す。
- 暗号化ルームでは、メッセージを読むツールと書くツールは断る。書くツールは `snapshot` の段階で断り、承認を出さない。読むツールは実行の前に断る。暗号化の判定は `GET /rooms/{roomId}/state/m.room.encryption` で、200 なら暗号化、404 なら暗号化されていないと見る。
  - 読むツール: `matrix_read_room`、`matrix_list_threads`、`matrix_read_thread`、`matrix_read_relations`。
  - 書くツール: `matrix_send_message`、`matrix_edit_message`、`matrix_redact_message`、`matrix_react`、`matrix_send_media`。
  - 検索は、暗号化された本文がサーバーの索引にないことを説明する。
  - `matrix_list_rooms` は暗号化の印を出す。`matrix_list_members`、`matrix_get_profile`、`matrix_join_room`、`matrix_leave_room` は暗号化でも動く。`matrix_download_media` は、読むツールと同じように暗号化ルームを断る。

### 読むツール

| ツール                  | すること                                                                                                                                                               | 引数                                                                             | 既定の権限 | readOnly | exclusive |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------- | -------- | --------- |
| `matrix_list_rooms`     | 参加しているルームを並べる。名前、別名、参加人数、暗号化、DM を返す。                                                                                                  | `limit`（1〜500、既定 100）、`offset`（既定 0）                                  | `allow`    | true     | なし      |
| `matrix_read_room`      | ルームのメッセージを新しい順に読む。`/messages` を `dir=b` で呼び、`filter` で `m.room.message` だけにする。編集は編集イベントとして出し、返信とスレッドの関係も出す。 | `room_id`、`from`、`limit`（1〜100、既定 20）                                    | `allow`    | true     | なし      |
| `matrix_list_threads`   | ルームのスレッドの根を並べる。最新の返信、件数、自分が参加しているかを付ける。                                                                                         | `room_id`、`only_participated`（既定 false）、`from`、`limit`（1〜100、既定 20） | `allow`    | true     | なし      |
| `matrix_read_thread`    | スレッドの根のイベントと返信を読む。根は `/rooms/{roomId}/event/{eventId}`、返信は `/relations/{root}/m.thread` から取る。                                             | `room_id`、`root_event_id`、`from`、`limit`（1〜100、既定 20）                   | `allow`    | true     | なし      |
| `matrix_read_relations` | イベントに付いた関係（編集、リアクション、スレッド返信など）を読む。                                                                                                   | `room_id`、`event_id`、`rel_type`（任意）、`from`、`limit`（1〜100、既定 20）    | `allow`    | true     | なし      |
| `matrix_search`         | サーバーの `/search` でルームのメッセージを検索する。                                                                                                                  | `query`、`room_id`（任意）、`from`、`limit`（1〜100、既定 20）                   | `allow`    | true     | なし      |
| `matrix_list_members`   | ルームに参加している人の一覧。                                                                                                                                         | `room_id`、`limit`（1〜500、既定 100）、`offset`（既定 0）                       | `allow`    | true     | なし      |
| `matrix_get_profile`    | ユーザーのプロフィール。表示名、アバター、その他の項目。                                                                                                               | `user_id`                                                                        | `allow`    | true     | なし      |
| `matrix_download_media` | `mxc://` のメディアを、実行する場所のファイルとして保存する。                                                                                                          | `room_id`、`event_id`、`mxc`、`path`                                             | `allow`    | なし     | なし      |

- `matrix_list_rooms` は初期の `/sync` を 1 回使う。`since` なし、`timeline.not_types: ["*"]`、`state.lazy_load_members: true`、`account_data.types: ["m.direct"]`、`presence` と `ephemeral` とルームの `account_data` を止める。`timeout=0`、`set_presence=offline` にする。参加しているルームだけを対象にし、名前のないルームは `summary` の `m.heroes` を返す。別名は `m.room.canonical_alias` の `alias` と `alt_aliases` から取る。DM は `m.direct` で判定する。名前順、同じならルーム ID 順に並べ、`limit` と `offset` で切る。応答が 32 MiB を超えると読めない。
- `matrix_read_room` は `from` を指定しないとき、最新のメッセージから読む。結果の `next` を次の `from` に渡すと、古い方を読める。編集イベント（`m.replace`）は、元のイベントとは別の行として出す。`filter` には `types: ["m.room.message"]` と `lazy_load_members: true` を入れる。
- `matrix_list_threads` は `/rooms/{roomId}/threads` を使う。`only_participated` が true なら `include=participated`、false なら `include=all`。最新の返信、件数、自分が参加しているかは、根のイベントの `unsigned.m.relations.m.thread` から取る。
- `matrix_read_thread` の返信は、`/rooms/{roomId}/relations/{root}/m.thread` を `dir=b` で呼ぶ。返信の編集とリアクションは、その返信のイベント ID に対して `matrix_read_relations` で読む。
- 結果の `next` は、`/messages` では `end`、relations と threads と search では `next_batch` を返す。
- `matrix_search` は `search_categories.room_events` を使う。`keys` は `["content.body"]`、`order_by` は `recent`、`event_context` の前後は 0、`include_profile` と `include_state` は false にする。`room_id` はイベントのフィルターの `rooms` に渡す。`limit` はイベントのフィルターの `limit` に渡す。結果の `next_batch` を `next` として返す。
- `matrix_list_members` は `/rooms/{roomId}/joined_members` を 1 回呼び、ユーザー ID 順に並べて `limit` と `offset` で切る。一覧全体の数も返す。
- `matrix_get_profile` は表示名とアバターに加え、サーバーが返した文字列の項目を返す。

### 変更するツール

| ツール                  | すること                                                                                             | 引数                                                                                                                                                      | 既定の権限 | readOnly | exclusive |
| ----------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------- | --------- |
| `matrix_send_message`   | テキストを送る。Markdown を HTML に直し、`formatted_body` を付ける。返信とスレッド返信を指定できる。 | `room_id`、`text`、`reply_to_event_id`（任意）、`thread_root_event_id`（任意）、`mentions`（任意、ユーザー ID の配列）                                    | `ask`      | false    | `send`    |
| `matrix_edit_message`   | 自分のテキストメッセージを `m.replace` で書き換える。                                                | `room_id`、`event_id`、`text`、`mentions`（任意）                                                                                                         | `ask`      | false    | `send`    |
| `matrix_redact_message` | イベントを redaction で消す。元に戻せない。                                                          | `room_id`、`event_id`、`reason`（任意）                                                                                                                   | `ask`      | false    | `send`    |
| `matrix_react`          | イベントに絵文字のリアクションを付ける。                                                             | `room_id`、`event_id`、`key`（絵文字や短い文字列）                                                                                                        | `ask`      | false    | `send`    |
| `matrix_send_media`     | ファイルをアップロードし、画像・動画・音声・ファイルとして送る。返信とスレッド返信を指定できる。     | `room_id`、`path`、`name`（任意）、`content_type`（任意）、`kind`（任意）、`caption`（任意）、`reply_to_event_id`（任意）、`thread_root_event_id`（任意） | `ask`      | false    | `send`    |
| `matrix_join_room`      | 招待を受けて入る、またはルーム ID・別名で参加する。                                                  | `room_id_or_alias`、`via`（任意、サーバー名の配列、最大 10 個）                                                                                           | `ask`      | false    | なし      |
| `matrix_leave_room`     | ルームから退出する。                                                                                 | `room_id`                                                                                                                                                 | `ask`      | false    | なし      |
| `matrix_create_room`    | ルームを作る。作成時に人を招待できる。                                                               | `name`、`topic`（任意）、`public`（任意、既定 false）、`invite`（任意、ユーザー ID の配列）                                                               | `ask`      | false    | なし      |
| `matrix_create_dm`      | 1 人との DM ルームを作る。                                                                           | `user_id`                                                                                                                                                 | `ask`      | false    | なし      |

- `matrix_send_message` の `mentions` は、渡されたときだけ `m.mentions` に付ける。`matrix_edit_message` の `mentions` は、渡されたら最終的な `m.mentions` を新しい内容に入れ、元のメンションにない ID だけを外側の `m.mentions` に入れる。渡さなければ元の `m.mentions` を保つ。本文に書いた `@name` は自動でメンションにしない。
- 返信先とスレッドの根は、指定したルームにあるイベントで、redacted でないこと。スレッドの根は `m.room.message` で、`rel_type` がないこと。見つからないイベントは承認の前に断る。
- `matrix_join_room` の `via` は、サーバー名の配列にする。最大 10 個にする。空の配列は via なしとして扱う。値は、クエリの `via` に順に並べて送る。
- `matrix_join_room` は、room ID のときだけ、ルームを絞った `since` なしの `/sync` で招待の状態を読む。別名のときはしない。招待の状態からルーム名、別名、招待した人、`is_direct`、暗号化を取る。すでに参加していると分かったら、承認を出さずに断る。
- `matrix_join_room` は、招待が `is_direct` なら、参加したあとに `m.direct` へルームを足す。`matrix_create_dm` も作ったルームを `m.direct` に足す。`matrix_leave_room` は退出したあとに `m.direct` からルームを消す。`m.direct` は `GET /user/{userId}/account_data/m.direct` と `PUT /user/{userId}/account_data/m.direct` で読み書きする。
- `matrix_create_room` は `public` が true なら `preset: "public_chat"` と `visibility: "public"`、false なら `preset: "private_chat"` と `visibility: "private"` で作る。`matrix_create_dm` は `preset: "trusted_private_chat"`、`visibility: "private"`、`is_direct: true`、`invite: [user_id]` で作る。
- `matrix_create_room`、`matrix_create_dm`、`matrix_join_room` は、作った・参加したルームの暗号化を確かめ、暗号化されていれば結果にそのことを書く。ホームサーバーの既定で暗号化されることがある。暗号化を確かめられないときも、作った・参加したことは成功として返す。
- `matrix_create_dm` は、`m.direct` の更新に失敗しても、作ったルームは成功として返し、更新できなかったことを書く。`matrix_join_room` と `matrix_leave_room` も同じ。`m.direct` がまだない（404）ときは空の表として扱う。`m.direct` の読み取りに失敗したときや、形が壊れているときは、上書きせず、そのことを結果に書く。

### 承認で見せる snapshot と preview

| ツール                  | snapshot                                                                                                                                              | preview                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `matrix_send_message`   | ルームの ID と名前、自分が参加していること、暗号化されていないこと。返信先とスレッドの根のイベント（送信者、種別、本文の一部、redacted でないこと）。 | ルーム、スレッドの根、返信先、メンション、本文の全文。                                           |
| `matrix_edit_message`   | ルームの状態。元のイベント（送信者、種別、本文の一部、自分のテキストメッセージで、redacted でないこと）。                                             | ルーム、イベント、元の文の一部、新しい文の全文。                                                 |
| `matrix_redact_message` | ルームの状態。対象のイベント（送信者、種別、本文の一部、redacted でないこと）。                                                                       | ルーム、イベント、元の文の一部、理由。元に戻せないことを書く。                                   |
| `matrix_react`          | ルームの状態。対象のイベント（送信者、種別、本文の一部、redacted でないこと）。                                                                       | ルーム、対象、リアクションのキー。                                                               |
| `matrix_send_media`     | ルームの状態。ファイルの名前、種類、大きさ、SHA-256。返信先とスレッドの根のイベント。                                                                 | ルーム、ファイルの名前、種類、大きさ、caption、返信先、スレッドの根。                            |
| `matrix_join_room`      | room ID のとき、招待の状態（ルーム名、別名、招待した人、`is_direct`、暗号化）。別名のときはなし。                                                     | ルーム ID か別名、ルーム名、`via`、DM かどうか、暗号化の注意。                                   |
| `matrix_leave_room`     | ルームの名前と ID、自分が参加していること。                                                                                                           | ルームの名前と ID。退出がほかの人に見えることを書く。                                            |
| `matrix_create_room`    | 空。ルームを作ってよい設定かどうかだけを確かめる。                                                                                                    | 名前、公開か非公開か、トピック、招待する人。ホームサーバーの既定で暗号化されることがあると書く。 |
| `matrix_create_dm`      | 空。ルームを作ってよい設定かどうかだけを確かめる。                                                                                                    | 相手のユーザー ID。ホームサーバーの既定で暗号化されることがあると書く。                          |

- 再確認（`recheck`）は、承認のあとに次を確かめる。変わっていれば実行せず、理由を返す。
  - ルームに参加していること、ルームが暗号化されていないこと。対象のツールは、メッセージと添付を送るツール、編集、削除、リアクション。
  - 対象のイベントがまだあり、送信者、種別、本文の一部、`rel_type`、redacted の有無、最新の編集の有無と時刻が同じであること。対象は、返信先、スレッドの根、編集・削除・リアクションの対象。
  - `matrix_send_media` は、ファイルをもう一度読み、大きさと SHA-256 が同じこと。
  - `matrix_leave_room` は、まだ参加していること。
  - `matrix_join_room` と作成の 2 つは、確かめる相手の状態がないので再確認しない。範囲の設定は実行の直前にもう一度確かめる。
- snapshot の対象イベントの本文は 4,000 文字までにする。長い本文は切り詰めたことを preview に書く。snapshot 全体は platform の上限（既定 32,000 文字）に収める。
- preview の新しい文（送信と編集）は全文を出す。対象イベントの本文は、snapshot にある一部を出す。
- preview の対象イベントの本文は、元のイベントの本文を使う。そのあとに付いた編集は反映しない。編集は別のイベントとして読める。編集済みなら、最新の編集の時刻を別の項目に出す。

### メッセージの組み立て

- テキストは `m.room.message` の `m.text` として送る。`body` は入力のテキスト、`format` は `org.matrix.custom.html`、`formatted_body` は入力のテキストを HTML に直したもの。
- HTML に直す記法は、段落、改行、太字、斜体、インラインコード、コードブロック、リンク、箇条書き、番号付きの箇条書き、引用に限る。HTML の文字は必ずエスケープし、生の HTML は通さない。リンクのスキームは `http`、`https`、`mailto` だけにする。`matrix.to` へのリンクは `https` なので使える。
- 返信は `content["m.relates_to"]["m.in_reply_to"]["event_id"]` で元のイベントを指す。スレッド返信は `content["m.relates_to"]` に `rel_type: "m.thread"` と `event_id: <根>` を置く。両方なら、スレッドの関係に `is_falling_back: false` と `m.in_reply_to` を足す。
- 返信の引用文（`> ` の控え）は入れない。クライアントが返信を表示できない場合に備えた控えは、v1.13 以降は必須ではない。返信先の送信者を自動でメンションにしない。
- メンションは `m.mentions.user_ids` に明示したユーザー ID を入れる。`@room` へのメンションは送らない。
- 編集は `m.room.message` の `m.replace` で送る。`m.new_content` に新しい `msgtype`、`body`、`format`、`formatted_body` を入れ、編集の外側の `body` と `formatted_body` には先頭に `* ` を付けた控えを入れる。`m.new_content` に `m.relates_to` は入れない（あっても無視される）。スレッドの位置は元のイベントのままにする。編集できるのは、そのアカウントが送った `m.text`、`m.notice`、`m.emote` のメッセージだけにする。暗号化ルーム、redacted のメッセージ、編集イベント、ほかの種類のメッセージは断る。
- 削除は `PUT /rooms/{roomId}/redact/{eventId}/{txnId}` を使う。元のイベント ID は残り、本文などが消える。もとに戻せない。
- リアクションは `m.reaction` の `m.annotation` で送る。`key` は 1〜64 文字の文字列にする。同じリアクションを重ねると、サーバーが `M_DUPLICATE_ANNOTATION` を返す。
- txnId は行の `index.ts` が渡す `newId` で作る。`Date.now` と `Math.random` は host のコードで使わない。
- メッセージの大きさはホームサーバーの上限に従う。上限を超えたときは、サーバーのエラー（`M_TOO_LARGE` など）をそのまま伝える。送る前に切り詰めない。

### 添付

- `matrix_send_media` は、実行する場所のファイルを `files.read` で読み、`POST /_matrix/media/v3/upload?filename=<名前>` にバイト列を送る。`Content-Type` は引数か、ファイル名から決める。返った `content_uri` を `m.room.message` の `url` に入れ、`info` に `mimetype` と `size` を入れる。`msgtype` は `m.image`、`m.video`、`m.audio`、`m.file` のどれか。`kind` を指定しなければ、`content_type` から決める。
- `matrix_send_media` は、承認の前にファイルの大きさと SHA-256 を snapshot に入れる。実行の前にもう一度読み、変わっていたら送らない。アップロードが成功して送信が失敗したときは、アップロードだけが残る。これは消せないので、エラーにそのことを書く。
- `matrix_download_media` は、`room_id` のルームの `event_id` のイベントを読み、本文の `url` か `info.thumbnail_url`（編集なら `m.new_content` の中も）に `mxc` があることを確かめる。なければ断る。`mxc` だけではどのルームのものか分からず、範囲を確かめられないため。アバターなど、イベントに付かない画像は保存できない。
- 確かめたら `mxc://<server>/<media>` を分解し、`GET /_matrix/client/v1/media/download/{server}/{media}` を認証付きで呼ぶ。応答の `Content-Type` を使い、`files.write` で `path` に書く。
- 認証付きメディアのダウンロードは、307 か 308 で CDN など別の場所へ転送されることがある。そのときは `Location` を、トークンを付けない別の fetch で取りに行く。転送先には `Authorization` ヘッダを送らない。トークンはホームサーバーにだけ送る。転送先は `http` か `https` に限る。
- ダウンロードは `downloads.maxBytes` を超えたら保存しない。応答の大きさが分かる場合は、読む前に断る。ファイルの名前は `path` で決める。応答の `Content-Disposition` は使わない。
- 通常の API の呼び出しは 30 秒、メディアのアップロードとダウンロードは 120 秒で時間切れにする。credential の HTTP の応答の上限は 32 MiB なので、ダウンロードの上限をそれに合わせる。
- 暗号化ルームでは、添付の中身も暗号文になる。このコネクターは復号できないので、暗号化ルームの添付は保存しない。読めない・送れないことを伝える。
- 添付を送る操作は、ほかの人に見える変更なので、既定では承認が必要。アップロードだけなら見えないが、送信と 1 つの操作にまとめる。

### 結果の切り詰め

- 一覧と検索の `maxResultChars` は 64,000 文字、`matrix_read_room` と `matrix_read_thread` は 100,000 文字にする。
- 1 つのメッセージの本文は、結果では 20,000 文字までにする。長いときは切り詰めたことを書く。検索結果の抜粋は 500 文字、イベントの `summary` の抜粋は 200 文字にする。
- ページ送りのトークンを返す。結果が長くて途中で切れたときは、`limit` を小さくするか、返った `next` を使うように書く。
- `data` は本文と同じ項目を返す。platform は `text` と `data` を `maxResultChars` で切り、切ったことを示す。ツール側でも同じ上限に近づかないようにする。

## 5. イベント

### 種類

| kind                          | ラベル                                           | いつ                                                                                                                                             |
| ----------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `matrix.message.mention`      | Mentioned in a room / ルームでメンションされた   | `m.room.message` の `m.mentions.user_ids` に自分のユーザー ID がある、または `m.mentions.room` が true。                                         |
| `matrix.message.direct`       | Direct message / ダイレクトメッセージ            | DM のルームのメッセージ。DM は `m.direct` で判定する。                                                                                           |
| `matrix.room.invite`          | Invited to a room / ルームへの招待               | `/sync` の `rooms.invite` に新しい招待が来た。                                                                                                   |
| `matrix.message.thread_reply` | Thread reply / スレッドの返信                    | `m.relates_to.rel_type` が `m.thread` のメッセージで、自分のアカウントがそのスレッドに投稿したか、そのスレッドでメンションされたことがあるもの。 |
| `matrix.message.room`         | Other message in a room / ルームのそのほかの発言 | 上のどれにも当てはまらない `m.room.message`。関わっていないスレッドの返信とリッチリプライも含む。ルームの `level` が `all` の使い手にだけ渡す。  |

- 1 つのメッセージに複数の条件が当たるときは、メンション、DM、スレッド返信、そのほかの発言の順で 1 つの kind を選ぶ。たとえば DM のスレッド返信は `matrix.message.direct` にする。
- 自分のアカウントが送ったメッセージも、上の条件に当てはまるときはイベントにする。そのときは `own: true` を付ける。招待には `own` を付けない。
- スレッドの返信は、次のどれかに当てはまるときだけイベントにする。返信の送信者が自分、返信が自分をメンションしている、スレッドの根の送信者が自分、根が自分をメンションしている、根または返信に自分の投稿がある、根の `unsigned.m.relations.m.thread.current_user_participated` が true。どれも分からないときは、根の `m.thread` の関係を最大 200 件まで読んで、自分の投稿か自分へのメンションを探す。スレッドの判定結果はカーソルの `threads` に覚える。
- 編集（`m.replace`）とリアクション（`m.annotation`）はイベントにしない。編集のイベントは `m.relates_to.rel_type` が `m.replace` の `m.room.message` なので、メッセージの判定から除く。この 2 つの関係があるイベントをスレッドの根やメンションの判定に使わない。
- 暗号化ルームのメッセージは `m.room.encrypted` なので、フィルターで読まない。暗号化の印のあるルームでは、`m.room.message` もイベントにしない。暗号化ルームではメンションも DM もスレッド返信もイベントにならない。
- イベントの `ref` は、メッセージなら `room_id`、`event_id`、`sender`、`direct`、`mentioned`、`thread_root_id`（スレッドのとき）、招待なら `room_id`、`sender`、`is_direct`（あれば）を持つ。
- `occurredAt` はメッセージなら `origin_server_ts`、招待なら poll したときの時刻（行の `index.ts` が渡す `now`）にする。
- メッセージの `key` は `matrix:<room_id>:<event_id>`、招待の `key` は `matrix:invite:<room_id>:<since>` にする。招待の `since` はその poll で使ったカーソルの値。再試行で同じ値になり、別の招待では値が変わる。

### poll のやり方

- `/sync` に `since` とフィルターを付けて呼ぶ。`timeout=0`、`set_presence=offline` にする。ボットがオンラインに見えないようにする。
- カーソルがない最初の poll は、`since` なしで状態だけを取る。フィルターは `timeline` を `not_types: ["*"]` で空にし、`state` に `lazy_load_members: true` を付け、`account_data` は `m.direct` だけにする。`next_batch`、参加しているルーム、ルーム名、DM の一覧、暗号化されたルームをカーソルに保存し、イベントは返さない。`threads` は空にする。
- 2 回目以降のフィルターは、`timeline.limit: 100`、`timeline.types: ["m.room.message", "m.room.name", "m.room.encryption"]`、`state.lazy_load_members: true`、`account_data.types: ["m.direct"]`、`presence` と `ephemeral` とルームの `account_data` を止める。`m.room.name` と `m.room.encryption` はルームの情報を更新するためで、イベントにはしない。
- カーソルは `{ since, joined, names, direct, encrypted, threads }` にする。`joined` は参加しているルームの ID の配列、`names` はルーム ID からルーム名への表、`direct` は DM のルーム ID の配列、`encrypted` は暗号化されたルームの ID の配列、`threads` はスレッドの根の ID から、そのスレッドの返信をイベントにするかどうかへの表。`threads` は最大 200 件にし、古いものから消す。`names` は `state` と `timeline` の `m.room.name` で更新し、退出したルームと空の名前は消す。`direct` は `m.direct` の内容から作る。`encrypted` は `state` と `timeline` の `m.room.encryption` で更新する。どの表も退出したルームは消す。
- 初めて `joined` に入るルームの `timeline` には、参加する前の履歴が入ることがある。そのルームのメッセージは、初めて見た poll ではイベントにしない。ルームの情報だけを更新し、`joined` に足す。
- ルーム名がないときは、ルーム ID を名前の代わりに使う。DM の判定は `m.direct` だけを使う。
- 招待は `rooms.invite` から作る。ルーム名と別名は `invite_state` の `m.room.name` と `m.room.canonical_alias` から取る。招待した人は、自分の `m.room.member` の `sender` を使う。`content.is_direct` があれば `is_direct` にする。
- `timeline.limited` が true のルームがあったら、`gap` に「そのルームの新しいメッセージの一部を読み飛ばした」と書く。イベントは読めた分だけ返す。
- カーソルが壊れているときは、カーソルなしの最初の poll と同じやり方で取り直す。そのときは `gap` を付ける。
- `since` 付きの `/sync` が 400（`M_UNKNOWN`、`M_INVALID_PARAM` など）を返したら、`since` なしで 1 回だけ取り直し、イベントを返さずに新しいカーソルと `gap` を返す。認証、拒否、レート制限のエラーではやり直さない。
- それ以外のエラーは投げる。platform は失敗を記録し、時間を空けて再試行する。
- 招待の `occurredAt` は `origin_server_ts` がないため、poll の時刻を使う。

### 間隔と urgency

- `urgency` は `batched`、`intervalMs` は 30,000。ボットの 1 回の処理でまとめて扱えるようにし、メンションと DM も次の処理に渡す。即時に起こす方法は今回入れない。

## 6. エラーとレート制限

| 場合                                              | 扱い                                                                                                                                                 |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401、`M_UNKNOWN_TOKEN`、`M_MISSING_TOKEN`         | トークンが受け付けられない。アカウントは再認証が必要になる。新しいトークンを入れてもらう。                                                           |
| 403、`M_FORBIDDEN`                                | 許可されていない（ルームにいない、権限がないなど）。サーバーの文を添える。                                                                           |
| 404、`M_NOT_FOUND`                                | ルーム、イベント、ユーザーがない。                                                                                                                   |
| 404 または 405、`M_UNRECOGNIZED`                  | そのエンドポイントがない。サーバーが v1.12 より前かもしれないと伝える。                                                                              |
| 400、`M_BAD_JSON`、`M_INVALID_PARAM`、`M_UNKNOWN` | 要求が正しくない。サーバーの文を添える。`/sync` の `since` は上のやり方で取り直す。                                                                  |
| 429、`M_LIMIT_EXCEEDED`                           | レート制限。`Retry-After`（秒）か `retry_after_ms` があれば、その時間を伝える。ツールの中では自動で再試行しない。poll は platform の再試行に任せる。 |
| 413、`M_TOO_LARGE`                                | ファイルかイベントが大きすぎる。上限を確かめる。                                                                                                     |
| 400、`M_DUPLICATE_ANNOTATION`                     | 同じリアクションがすでにある。                                                                                                                       |
| 502、504（メディア）                              | ホームサーバーがメディアを出せない。大きすぎるか、まだない。                                                                                         |
| 5xx                                               | ホームサーバーの問題。少し待ってもらう。                                                                                                             |
| 3xx                                               | ホームサーバーの URL が違う。API の呼び出しでは、転送先の URL を伝える。メディアのダウンロードは別に扱う。                                           |
| JSON でない、Matrix の形でない                    | ホームサーバーではない、または応答が壊れている。                                                                                                     |
| `M_RESOURCE_LIMIT_EXCEEDED`                       | サーバーの資源が足りない。`admin_contact` があれば添える。                                                                                           |

- エラーにアクセストークンを出さない。トークンは `http` の仕組みの中だけで使う。
- エラーはツールの呼び出しでは例外として返す。ユーザーに見える文は平易な英語と日本語にする。
- レート制限のヘッダは、数値の秒だけを使う。日時の形式なら時間は出さず、「あとで」とだけ伝える。
- サーバーの 429 は、poll の失敗として記録し、時間を空けて再試行する。ツールでは、ユーザーがもう一度呼ぶ。

## 7. テスト

- TDD で進める。実際の Matrix アカウントとホームサーバーは使わない。
- 偽のホームサーバーを `test/matrix/support/fake-matrix.ts` に作る。Outline と Redmine の fake と同じ形にする。テストは `test/matrix/` に置く。
- fake は、whoami、sync（フィルター、`since`、`limited`、招待、`m.direct`）、messages、relations、threads、search、state、joined_members、profile、メディアのアップロードとダウンロード（307 の転送を含む）、send、edit、redact、react、join、leave、createRoom、account_data を扱う。エラー、レート制限、暗号化、壊れた応答を注入できるようにする。
- メディアの転送先には別のローカルサーバーを使い、`Authorization` が届かないことを確かめる。
- provider のテストは、whoami、ユーザー ID の表示、ゲストの拒否、401、転送、Matrix でない URL、429 を確かめる。トークンがログ、preview、snapshot、エラーに出ないことも確かめる。
- ツールのテストは、読むツールが承認を出さないこと、ページ送り、暗号化ルームの拒否、検索、メンバー、プロフィール、ダウンロードを確かめる。書くツールは、承認待ち、preview の項目、snapshot、recheck、拒否の理由、`m.direct` の更新、ファイルが変わったときの拒否、失敗したときの結果を確かめる。
- イベントのテストは、初回の poll でイベントを返さないこと、初めて参加したルームの履歴をイベントにしないこと、メンション（ユーザーとルーム）、DM、招待、スレッド返信、編集を除くこと、`own`、優先順位、`limited` の `gap`、壊れたカーソル、`since` の取り直し、退出したルームの名前を消すことを確かめる。poll は fake の `/sync` を直接使って確かめ、platform の配信は既存のテストハーネスで確かめる。
- model のテストは、Markdown から HTML、`mxc` の分解、イベントの分類、カーソルの形、文字数の切り詰めを確かめる。
- `test/rows.test.ts` には、行の名前、`connectorHub` の注入、provider とコネクターの登録、アイコンを足す。ほかのエージェントと共有するので、足すのは最小にする。
- テストでは、`plainHttp: true` で 127.0.0.1 の fake につなぐ。`now` と `newId` はテスト用の決まった値にする。

## 8. 未確定のこと・リスク

### 未確定

- なし。2026-12-28 の決定に従う。アクセストークンだけを使い、MAS の短命トークンは利用者がつなぎ直す。スレッド返信のイベントは、自分のアカウントが投稿したかメンションされたスレッドだけにする。メンションは `m.mentions` だけを使う。暗号化ルームのメッセージはイベントにしない。Markdown は自前の変換器を使い、依存を足さない。対象は Matrix v1.12 以降で、`via` はサーバー名の配列にして最大 10 個にする。preview には元の本文と編集時刻を出す。イベントは 30 秒ごとの `batched` で、ルームの一覧は `/sync` で取る。

### リスク

- ホームサーバーごとに、`/search` が無効だったり、検索の索引が暗号化ルームを含まなかったり、レート制限が違ったりする。検索がないサーバーでは、検索ツールはエラーになる。
- MAS などの短命なアクセストークンは更新できない。トークンが期限切れになるたびに、利用者が新しいトークンをコピーしてつなぎ直す必要がある。
- スレッドの返信をイベントにするかの判定は、サーバーが `current_user_participated` を返さないとき、根の `m.thread` の関係を最大 200 件まで読んで探す。それを超えるスレッドで自分の古い投稿やメンションがあると、見つからずイベントにしないことがある。`threads` の表から古い判定が消えたときも、もう一度読む。
- 認証付きメディアと `via` 付きの join は、v1.11 と v1.12 で入った。古いサーバーでは、添付の送受信や、ルーム ID だけを使った参加ができない。`M_UNRECOGNIZED` を分かりやすく伝える。
- メディアのダウンロードは、ホームサーバーが CDN などへ 307/308 で転送することがある。転送先にトークンを送らない。CDN が応答しない、または大きすぎる場合はエラーになる。ダウンロードの上限は 32 MiB。
- `set_presence=offline` の意味は Matrix の仕様で曖昧になっている。Synapse では presence を変えない扱いだが、別のサーバーではユーザーをオフラインにするかもしれない。poll がオンライン表示を変えないか、対象のサーバーで確かめる。
- 暗号化ルームのメディアは暗号文になる。E2EE の鍵は扱わないので、復号できない。
- 新しいルームや DM は、ホームサーバーの既定で暗号化されることがある。その場合、このコネクターではメッセージを読めず、送れない。
- メッセージの大きさはサーバーごとに違う。大きなイベントは `M_TOO_LARGE` や 413 になる。送る前に切り詰めない。
- 初めて参加したルームは、そのルームの最初の poll でメッセージをイベントにしない。参加してすぐに来たメンションも、その 1 回は拾わない。
- 多数のルームに入っているアカウントでは、イベントのカーソルにルーム名の表とスレッドの判定の表を持つため、カーソルが大きくなる。ルーム数やスレッド数が多いと、poll のたびにその表を保存する。
- 多数のルームに入っていると、`matrix_list_rooms` の初期の `/sync` の応答が 32 MiB を超えたり、30 秒で終わらなかったりすることがある。ルーム数が多いアカウントでは、一覧を取れないことがある。
- `m.direct` は、このコネクター以外のクライアントも書き換える。DM の判定と一覧の印は、その内容に依存する。`m.direct` の更新に失敗したときは、ルームはできるが DM として判定されないことがある。
- 招待の状態は、`since` なしの `/sync` で 1 つのルームに絞って読む。招待のルーム名や暗号化の情報は、その応答に含まれないことがある（stripped state は任意の項目）。そのときはルーム ID を出す。
- 承認するまでに対象のイベントに別の編集が付くと、再確認で最新の編集時刻が変わるため、実行せずに断る。preview は元の本文を出すので、編集後の文は見せない。
- 文字列の変換（Markdown と HTML）と URL の扱いは、安全のため小さく保つ。リンクの種類と HTML のタグを増やすときは、テストを足す。
- ログやエラーにトークンを出さない。メディアの転送先にも送らない。テストで確かめる。
- この文書は 2026-12-28 時点の Matrix の仕様を基にしている。実装のときに最新の仕様と、対象のホームサーバーの対応を確かめる。

## 決めたこと（2027-01-02）

- 普通の発言のイベント `matrix.message.room` を足す。届けるかどうかはルームごとに決める。
- ルームは ID の手入力ではなく、候補から選ぶ。「すべて」と「選んだルームだけ」を切り替えにして、最後の 1 件を外しても「すべて」に戻らないようにする。
- Space を選ぶ操作は、そのときのルームをまとめて選ぶだけにする。対象が知らないうちに増えないようにするため。

## 決めたこと（2026-12-30）

- 対象のルームを `rooms`、`directRooms`、`invites` で絞れるようにする。ツールとイベントの両方に効く。`rooms` が空なら、今までどおりすべてのルームを対象にする（3 章）。
- `matrix_download_media` に `room_id` と `event_id` を必須で足す（4 章）。

## 決めたこと（2026-12-28）

- コネクター `matrix` とプロバイダー `matrix` を、`@loutres/dsh-connectors-default` の 2 つの行として足す。
- アカウントは credential で、ホームサーバーの URL とアクセストークンを入力する。whoami で確かめ、ユーザー ID を表示する。パスワードと OAuth は入れない。アクセストークンだけを使い、MAS などの短命トークンは利用者がつなぎ直す。この制約は README に書く。
- 読むツールは承認なし。送信、返信、編集、削除、リアクション、メディアの送信、招待の受諾と参加、退出、ルームと DM の作成は、オーナーの承認の後だけにする。
- 暗号化ルームは検出し、メッセージを読む・送る操作を断る。E2EE の復号はしない。
- イベントは `/sync` の poll で、メンション、DM、招待、スレッド返信の 4 種類。自分のメッセージも、上の条件に当てはまるときはイベントにし、`own: true` を付ける。スレッド返信は、自分のアカウントが投稿したかメンションされたスレッドだけにする。メンションは `m.mentions` だけを使う。暗号化ルームのメッセージはイベントにしない。
- イベントの poll は 30 秒ごと、`batched`。最初の poll は状態だけを取り、イベントを返さない。
- ルームの一覧と名前は `/sync` の状態から取る。room ID のときの参加では、ルームを絞った `/sync` で招待の状態を読む。
- メディアは認証付きの v1 のエンドポイントを使い、転送先にはトークンを送らない。ダウンロードの上限は 32 MiB。
- 対象は Matrix v1.12 以降。`matrix_join_room` の `via` はサーバー名の配列にし、最大 10 個にする。
- Markdown から HTML への変換は自前の小さな変換器で行い、依存を足さない。
- 承認の preview には対象イベントの元の本文を出し、編集済みなら最新の編集時刻も出す。
- ルームの一覧は、初期の `/sync` から作る。
- テストは、偽のホームサーバーだけで行う。実際のアカウントは使わない。
