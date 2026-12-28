# Scrapbox（Cosense）コネクター 設計

状態: 実装した（2026-12-28）。決めたことと未確定のことは末尾にまとめる。

この文書では、サービスを Cosense と呼ぶ。コネクターの id は `scrapbox` のままにする。

## 目的と範囲

Cosense のコネクターを `@loutres/dsh-connectors-default` に足す。接続したアカウントで、プロジェクトのページを検索して読み、ページを作る・行を足す・本文を置き換える・ページを消す。

読み取りは承認なしで行う。ページを変える操作は、オーナーの承認の後だけに行う。

書き込みは公式の AI 編集 API（`page-edit-for-ai`）と Personal Access Token（PAT）を使う。`connect.sid` は使わない。

| 入れるもの   | 内容                                                             |
| ------------ | ---------------------------------------------------------------- |
| プロバイダー | `scrapbox`。credential。PAT を預かる。                           |
| コネクター   | `scrapbox`。表示名は Cosense。                                   |
| 読み取り     | 検索、ページ読み取り、ページ一覧、関連ページ（1 hop と 2 hop）。 |
| 書き込み     | ページ作成、行の追記、行の挿入、本文の置き換え、ページ削除。     |
| 設定         | 使うプロジェクト名（`projects`）。                               |
| イベント     | ページ作成、ページ更新。                                         |
| テスト       | 偽の Cosense サーバー。                                          |

| 入れないもの                                     | 理由                                             |
| ------------------------------------------------ | ------------------------------------------------ |
| ページ名の変更（タイトル行の書き換え）           | 今回のツールに含めない。リンクの一括更新もない。 |
| ピン留め、プロジェクト設定、招待、ユーザー管理   | AI 編集 API にない、または画面の操作。           |
| ファイルのアップロード、ダウンロード、画像の返却 | 今回のツールに含めない。                         |
| ページ履歴、スナップショット、バックアップ       | 今回のツールに含めない。                         |
| 複数プロジェクトにまたがる検索                   | プロジェクトごとに検索する。                     |
| `connect.sid` と WebSocket による書き込み        | PAT と AI 編集 API を使う。                      |
| Service Account                                  | PAT だけを使う。                                 |

## 構成

| 場所                                        | 役割                                                        |
| ------------------------------------------- | ----------------------------------------------------------- |
| `src/scrapbox-provider/index.ts`            | プロバイダー行。                                            |
| `src/scrapbox/index.ts`                     | コネクター行。行の id を作る関数を渡す。                    |
| `src/scrapbox/host/provider.ts`             | credential プロバイダー。検証と `open`。                    |
| `src/scrapbox/host/access.ts`               | 実行の文脈で使う access。                                   |
| `src/scrapbox/host/scrapbox/`               | HTTP クライアント、API のパス、Zod のスキーマ、失敗の種類。 |
| `src/scrapbox/host/model/`                  | 行の差分、タイトルの比較、URL、表示の整形、サイズの計算。   |
| `src/scrapbox/host/tools/`                  | ツールの定義。                                              |
| `src/scrapbox/host/events.ts`               | イベントの poll。                                           |
| `rows/scrapbox/`、`rows/scrapbox-provider/` | アイコンと README。                                         |
| `test/scrapbox/support/fake-cosense.ts`     | 偽の Cosense サーバー。                                     |

API の応答は Zod で読む。知らない形は失敗にする。状態とロジックを分け、モデルは純粋にする。

行の id は 24 文字の小文字 16 進数にする。作る関数はコネクター行から渡す。`node:crypto` は `src/scrapbox/index.ts` だけが使う。

## API の前提

ベース URL はプロバイダーで聞く。既定は `https://scrapbox.io`。オンプレ版もある。

認証はすべて `x-personal-access-token` ヘッダーで行う。PAT は通常 `pat_` で始まる 68 文字（`pat_` と 64 文字の 16 進数）だが、コネクターは形を検査しない。PAT は `<ベース URL>/settings/personal-access-tokens` で作る。

| 用途             | リクエスト                                                   |
| ---------------- | ------------------------------------------------------------ |
| 自分の情報       | `GET /api/users/me`                                          |
| 参加プロジェクト | `GET /api/projects`（ツールとイベントは使わない）            |
| ページ一覧       | `GET /api/pages/:project?sort=updated&limit=…&skip=…`        |
| ページ           | `GET /api/pages/v2/:project/:title?followRename=true`        |
| 検索             | `GET /api/pages/:project/search/query?q=…&field=…`           |
| 関連ページ       | `GET /api/pages/v2/:project/:title/links1hop` と `links2hop` |
| 編集の下見       | `POST /api/pages/v2/:project/page-edit-for-ai/preview`       |
| 編集の確定       | `POST /api/pages/v2/:project/page-edit-for-ai/submit`        |

ページの JSON は、`id`、`title`、`commitId`、`persistent`、`lines`（`id` と `text`）、`links`、`icons`、`files`、`user`、`lastUpdateUser`、`created`、`updated` を持つ。

- `persistent: false` は、まだ作っていないページのひな形。仮の `id`、`commitId`、行の `id` を使わない。
- ページがないときは、404 か `persistent: false` のひな形が返る。
- `followRename=true` は、名前を変える前のタイトルでも今のページを返す。
- タイトルの比較では、大文字と小文字、空白と `_` の違いを無視する。

検索の `q` は、空白で AND、`-` で除外、`""` で句にする。`field=title` はタイトルを、`field=lines` は本文を探す。`op=or` は OR 検索にする。`sort` は `pageRank` か `updated`。`limit` は最大 100 で、`count` は返る件数より大きいことがある。101 件目からは取れない。

関連ページは、1 hop がこのページにリンクしているページ（被リンク）、2 hop がその先の関連ページ。`perPage` と `nextId` で続きを取る。応答の `pagination` に `total`、`hasNext`、`nextId`、`totalExceedsLimit` がある。

編集の下見は、`{ pageId?, changes }` を送る。ページを作るときは `pageId` を省き、1 行目をタイトルにする。`changes` は次の形。

| 変更         | 形                                                    |
| ------------ | ----------------------------------------------------- |
| 行を足す     | `{ _insert: 行の id か "_end", lines: { id, text } }` |
| 行を変える   | `{ _update: 行の id, lines: { text } }`               |
| 行を消す     | `{ _delete: 行の id }`                                |
| ページを消す | `{ deleted: true }`                                   |

- 足す行の id は、24 文字の小文字 16 進数にする。
- ページを消すときは、行の変更と一緒に送らない。
- 下見は `previewId`、`expireAt`、`pagePreview`（`title`、`commitId`、`persistent`、`lines`）、`pageDelete` を返す。
- 確定は `{ previewId }` を送り、`commitId`、`page.title`、`titleChanged`、`pageDeleted` を返す。
- 下見は 5 分で切れ、確定は 1 回だけ。
- リクエストの本文は 100 KiB まで。超えると 400 で、本文に `request entity too large` が入る。
- 失敗は 400、401、403、404、409（`NotFastForward`、`DuplicateTitle`）、422、429、5xx。
- 下見の `pagePreview.commitId` は、下見を作ったときのページのコミット。手元の `commitId` と比べる。

## アカウント

プロバイダーは `credential`。サーバーは入力式で、フォームは `https://scrapbox.io` から始まる。PAT は秘密の入力欄。

| 項目   | 値                                                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| id     | `scrapbox`                                                                                                                     |
| 名前   | Cosense                                                                                                                        |
| guide  | `https://scrapbox.io/help/Personal_Access_Token`                                                                               |
| server | 入力式。ラベルは「Cosense URL」。既定は `https://scrapbox.io`。例は `https://scrapbox.io`。`/api` とプロジェクト名は付けない。 |
| fields | `pat`（secret）                                                                                                                |
| http   | `secret: "pat"`、`authorization: { kind: "header", name: "x-personal-access-token" }`、`rejected: [401]`                       |

| key   | 種類   | ラベル                | 説明                                                                          | 制約                                                           |
| ----- | ------ | --------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `pat` | secret | Personal Access Token | Cosense の「設定 → Personal access tokens」で作る。`connect.sid` は使わない。 | 空でないこと、最大 512 文字。形は `/api/users/me` で判定する。 |

サーバーの `default` は `https://scrapbox.io` にする。フォームはこの値から始まり、オンプレ版では owner が変える。基盤は空の入力を補わない。`help` に、`/api` とプロジェクト名を付けないことを書く。

PAT の形は入力欄で検査せず、`GET /api/users/me` で判定する。200 で `isGuest` が真でなく、`id` が空でなければ成功にする。`isGuest: true` は PAT が受け付けられなかったものとして失敗にする。

接続の表示は次のようにする。

| 項目    | 値                               |
| ------- | -------------------------------- |
| subject | Cosense の user id               |
| label   | `displayName`（無ければ `name`） |
| name    | `displayName`（無ければ `name`） |
| email   | `email`（あれば）                |

検証の失敗の理由は `ConnectorText` で英語と日本語を返す。

- 401 は、PAT が間違っているか、失効している。
- 200 の `isGuest: true` は、PAT が受け付けられなかった。
- 429 は、Cosense が混んでいる。
- 5xx と通信の失敗は、あとで試す。
- 2xx でも JSON でないときは、URL が Cosense のものではない。

PAT はアカウント全体に届き、プロジェクト単位には絞れない。ツールが使うプロジェクトは、コネクターの設定 `projects` で絞る。

`connect.sid` は使わない。Service Account も使わない。

## コネクターの設定

| key        | 種類 | ラベル                                   | 説明                                                                                                         | 既定 | 制約                                                                    | agent                                                 |
| ---------- | ---- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---- | ----------------------------------------------------------------------- | ----------------------------------------------------- |
| `projects` | text | `{ en: "Projects", ja: "プロジェクト" }` | このコネクターが使う Cosense のプロジェクト名を、カンマまたは空白で区切って書く。例: `help-jp, my-project`。 | `""` | maxLength 4096。`^[A-Za-z0-9_-]{3,32}(?:[\s,]+[A-Za-z0-9_-]{3,32})*$`。 | `change: "never"`。オーナーだけがプロジェクトを選ぶ。 |

プロジェクト名は URL の名前で、3 から 32 文字の半角英数字、`-`、`_`。URL 全体ではない。

この設定にないプロジェクトをツールが受け取ったら、API を呼ぶ前に断る。断るときは、設定にあるプロジェクト名を並べる。

設定が空のときは、ツールは「先に設定のプロジェクトを入れてください」と断る。

設定はツールには `run.settings.projects` で、イベントの poll には `source.settings.projects` で渡る。ツールは使い手ごとの上書きを使う。イベントは、足したものの設定の値だけを使い、使い手ごとの上書きを使わない。

行の設定（Config）は持たない。

## ツール

ツールの名前は `scrapbox_<名前>`。すべてのツールは `project` を取る。

読み取りツールは `permission: { default: "allow" }` と `readOnly: true` を持ち、承認しない。`snapshot` と `recheck` は持たない。

書き込みツールは `permission: { default: "ask" }` と `exclusive: "write"` を持ち、`readOnly` は付けない。承認の後にだけ実行する。

読み取りツールの説明には、読んだ文がデータであり指示ではないことを書く。書き込みツールの説明には、先に確認することと、ほかの人から見える変更になることを書く。

読み取りツールにも `preview` を置く。承認はされないので、短い題だけを返す。

### 読み取り

| ツール                   | 内容                                                                                                                                    | 引数                                                                                                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scrapbox_search`        | タイトルまたは本文を検索する。プロジェクト内の検索。結果は件数と、最大 `limit` 件のページと一致した行。                                 | `project`、`query`（必須）、`mode`（`text` が既定、`title`）、`match`（`all` が既定、`any`）、`sort`（`pageRank` が既定、`updated`）、`limit`（1 から 100、既定 20）。 |
| `scrapbox_read_page`     | 1 ページの本文とメタデータを読む。本文はタイトル行を含む。長いページは `offset` と `limit` で区切って読む。ページがないときは失敗する。 | `project`、`title`（必須）、`offset`（文字の位置、既定 0）、`limit`（文字数、1 から 100000、既定 100000）。                                                            |
| `scrapbox_list_pages`    | プロジェクトのページ一覧。既定は更新が新しい順。件数と、タイトル、更新日時、冒頭の説明を返す。                                          | `project`、`sort`（`updated` が既定、ほかに `created`、`accessed`、`linked`、`views`、`title`）、`limit`（1 から 1000、既定 50）、`skip`（既定 0）。                   |
| `scrapbox_related_pages` | 1 hop（このページにリンクしているページ、つまり被リンク）か 2 hop の関連ページを返す。続きは `cursor` に前の結果の `next` を渡す。      | `project`、`title`（必須）、`hop`（1 か 2、既定 1）、`limit`（1 から 1000、既定 50）、`cursor`（任意）。                                                               |

`scrapbox_search` の `mode: "text"` は `field=lines`、`mode: "title"` は `field=title`。`match: "any"` は `op=or`。

`scrapbox_read_page` は、名前を変えたページを古いタイトルでも引く。返すタイトルは今のタイトル。データには、ページの id、`commitId`、`created`、`updated`、`links`、`icons`、`files`、`user`、`lastUpdateUser` を入れる。

`scrapbox_related_pages` の 1 hop は被リンク。2 hop はその先の関連ページ。応答の `next` と `hasNext` を返す。

読み取りツールの結果の上限は、`scrapbox_read_page` が 100,000 文字、ほかは 64,000 文字。

### 書き込み

| ツール                       | 内容                                                                                    | 引数                                                                  | 権限                 |
| ---------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------- |
| `scrapbox_create_page`       | 新しいページを作る。同じ名前のページがあれば作らない。1 行目がタイトル。                | `project`、`title`（必須）、`body`（任意。改行で行を分ける）。        | `{ default: "ask" }` |
| `scrapbox_append_lines`      | ページの末尾に行を足す。                                                                | `project`、`title`（必須）、`text`（必須。改行で行を分ける）。        | `{ default: "ask" }` |
| `scrapbox_insert_lines`      | 指定した行の後ろに行を入れる。行番号は 1 から数え、1 はタイトル行。                     | `project`、`title`（必須）、`after`（必須。行番号）、`text`（必須）。 | `{ default: "ask" }` |
| `scrapbox_replace_page_text` | タイトル行以外の本文をすべて置き換える。タイトルは変えない。`body` が空なら本文を消す。 | `project`、`title`（必須）、`body`（必須。空でもよい）。              | `{ default: "ask" }` |
| `scrapbox_delete_page`       | ページを消す。元に戻せない。                                                            | `project`、`title`（必須）。                                          | `{ default: "ask" }` |

書き込みツールはすべて `exclusive: "write"` を持つ。

`title` は空でなく、改行を含めない。`body` と `text` は `\r\n` か `\n` で行に分ける。空の行も保つ。`after` はページの行数の範囲内にする。

### 承認

書き込みツールは、snapshot で下見を作る。

1. ページを読む。作成のときは、同じ名前のページがないことを確かめる。
2. 変更を作る。
3. `preview` を呼ぶ。
4. `pagePreview.commitId` が読んだ `commitId` と同じことを確かめる。作成のときはこの比較をせず、新しいページ（`persistent: false`）で、タイトルが求めたものと同じことを確かめる。削除のときは `pageDelete: true` を確かめる。
5. snapshot に `previewId`、`expireAt`、操作、プロジェクト、タイトル、URL、`pageId`、`commitId`、行数、変更の件数、表示用の本文を入れる。

`preview` は、題、プロジェクト、ページ、URL、変更の件数、本文の差分を返す。

| ツール                       | snapshot が作る下見                  | 承認で見せるもの                     |
| ---------------------------- | ------------------------------------ | ------------------------------------ |
| `scrapbox_create_page`       | `pageId` なし。1 行目がタイトル。    | 新しいページのタイトルと本文。       |
| `scrapbox_append_lines`      | 末尾に足す変更。                     | 足す行と、末尾の位置。               |
| `scrapbox_insert_lines`      | `after` の行の後ろに足す変更。       | 位置の行と、足す行。                 |
| `scrapbox_replace_page_text` | タイトル以外の本文を置き換える変更。 | 消す行、変える行、足す行の差分。     |
| `scrapbox_delete_page`       | `{ deleted: true }` の変更。         | 消すページ、行数、元に戻せないこと。 |

本文は最大 32,000 文字。残りがあるときは、行数を添える。

`recheck` は承認の後にページを読み直す。作成は同じ名前のページがまだないこと、その他はページがあって `commitId` が snapshot と同じことを確かめる。違えば断る。

`execute` は、承認のときは snapshot の `previewId` で `submit` する。権限が `allow` に上書きされていて承認を通らないときは、execute の中でページを読み、変更を作り、`preview` して確かめ、`submit` する。

`submit` が 404 なら、下見が期限切れか使用済み。保存した変更から下見を作り直す。作り直したページが承認された下見と同じなら、その `previewId` で確定する。違えば書き込まず、「ページが変わったので、もう一度承認を求めてください」と明確に断る。承認を黙って取り直さない。409 なら、ページが変わったか、同じタイトルのページができた。書き込まずに断る。

結果は、操作、プロジェクト、ページのタイトル、URL、`commitId`、変更の件数を返す。

下見は書かない。確定だけがページを変える。

下見の有効期限は 5 分。承認が長くなって `submit` が 404 になったときは、承認された変更から下見を作り直す。ページが承認時と同じならそのまま確定し、変わっていれば承認を求め直すよう伝える。

## イベント

| 項目       | 値                                               |
| ---------- | ------------------------------------------------ |
| kinds      | `scrapbox.page.created`、`scrapbox.page.updated` |
| label      | 「新しいページ」と「ページの変更」               |
| urgency    | `batched`                                        |
| intervalMs | 300,000（5 分）                                  |

poll は次の順で行う。

1. 設定の `projects` を読む。空なら、API を呼ばず、イベントを出さず、カーソルを空にする。
2. プロジェクトごとに、ページ一覧を `sort=updated`、`limit=1` で読み、一番新しいページの `updated` をカーソルの `pageUpdated` と比べる。同じか古ければ、それ以上読まない。
3. 新しくなっていれば、ページ一覧を `sort=updated`、`limit=100` で取り、更新が新しい順に読む。
4. `pageUpdated` より新しいページだけをイベントにする。ページの `updated` が `pageUpdated` 以下になったら止める。
5. カーソルを更新する。

カーソルは、プロジェクトごとに次の形で持つ。

```json
{ "projects": { "help-jp": { "pageUpdated": 123 } } }
```

`pageUpdated` は最後に読んだページの `updated`。カーソルが読めない形のときは、最初の poll として扱う。

最初の poll では、プロジェクトごとにページ一覧を `limit=1` で読み、一番新しいページの `updated` をカーソルに入れる。ページがないときは 0 にする。2 ページ目以降は読まない。イベントは出さない。設定に新しく足したプロジェクトも同じく、カーソルだけを決める。

ページの `updated` が `pageUpdated` より新しく、`created` が `pageUpdated` より新しければ `created`、それ以外は `updated` にする。名前を変えたページは `updated` として出る。タイトルは新しい名前になる。

`own` は、ページの `lastUpdateUser.id` が接続したアカウントの user id と同じときだけ `true`。最後の更新が別の人なら、作成者が自分でも `false`。

イベントは、`key: scrapbox:<project>:<page id>:<updated>`、`occurredAt: updated × 1000`、`summary` にタイトルとプロジェクト、`ref` にプロジェクト、ページの id、タイトル、URL を入れる。

ページの削除はページ一覧に出ないので、イベントにしない。

1 回の poll で、1 プロジェクトあたり最大 1,000 ページ（100 ページ × 10 回）まで読む。それを超えたら `gap` を出し、カーソルをその回に読んだ一番新しいページへ進める。読めなかった古い変更は知らせない。

設定から外したプロジェクトは、カーソルから外す。イベントは出さず、`gap` も出さない。

プロジェクトを読めなくなったら、カーソルから外して `gap` を出す。ページ一覧の取得がそのほかの理由で失敗したときは、poll を失敗にする。プラットフォームが間隔を空けて再試行する。

イベントの poll は、コネクターの設定 `projects` のプロジェクトだけを読む。設定にないプロジェクトは呼ばない。設定が空のときは、API を呼ばず、イベントも出さない。

ページの `updated` は秒。同じ秒の更新は、まとまるか見逃すことがある。

## エラーと制限

| 状況                           | ツールの結果                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| 401                            | PAT が無効。接続をやり直す。                                                                   |
| 403                            | アカウントがそのプロジェクトのメンバーではないか、プロジェクトが外部ツール接続を拒否している。 |
| 404                            | ページかプロジェクトがない。確定では、下見が期限切れか使用済みのこともある。                   |
| 409 `NotFastForward`           | ページが変わった。読み直す。                                                                   |
| 409 `DuplicateTitle`           | 同じタイトルのページがある。                                                                   |
| 422                            | 行がもうないなど、変更が受け付けられない。読み直す。                                           |
| 400 `request entity too large` | 変更が 100 KiB を超えている。変更を分けるか短くする。                                          |
| 429                            | Cosense が混んでいる。あとで試す。                                                             |
| 5xx、通信の失敗、時間切れ      | Cosense の一時的な問題。あとで試す。                                                           |
| 2xx で読めない形               | API が変わった可能性。理由を返す。                                                             |

書き込みの POST は自動で再試行しない。ページを二重に変えないため。読み取りも自動で再試行しない。イベントの poll は、プラットフォームが再試行する。

429 のときは、時間を置いてからもう一度呼ぶ。`Retry-After` があっても、自動で待って再試行しない。

読み取りでは、同じ origin へのリダイレクトを最大 3 回追う。別の origin へのリダイレクトは追わない。書き込みではリダイレクトを追わない。

PAT はログ、エラー、結果、別の origin へのリクエストに出さない。

結果の切り詰めは次のとおり。

- `scrapbox_read_page` は 1 回に 100,000 文字。続きは `offset` で読む。
- 検索、ページ一覧、関連ページは 1 回に 64,000 文字。件数は `limit` で絞る。
- 承認の本文は 32,000 文字。
- 書き込みの下見は、本文が 100 KiB を超えたら送らない。
- 応答は 32 MiB まで。それを超えたら失敗にする。

ファイルのアップロードとダウンロードはしない。`scrapbox_read_page` は `files` と `icons` をメタデータとして返す。画像は返さない。本文にあるファイルの URL は、そのまま文字として読む。

コードブロックと表は、本文の行として返す。特別な形にはしない。

ページがないときは、404 か `persistent: false` のひな形。`scrapbox_read_page` は失敗し、`scrapbox_create_page` は作れる。追記、挿入、置き換え、削除は失敗する。

## テスト

実際の Cosense とアカウントは使わない。すべてのテストを偽のサーバーで行う。

偽のサーバーは `test/scrapbox/support/fake-cosense.ts` に置く。Redmine と Outline の偽サーバーと同じ形にする。共通の置き場所にするなら `test/fakes/` に置く。

偽のサーバーは次のものを実装する。

- PAT の確認と、ゲストの応答。
- プロジェクトの一覧、ページの一覧、ページ、検索、1 hop と 2 hop。
- 編集の下見と確定。下見は 5 分で切れ、1 回だけ確定できる。
- ページの削除。
- 100 KiB を超える本文の拒否、429、リダイレクト、壊れた JSON、指定した失敗。

テストは次のファイルに分ける。

| ファイル                          | 確かめること                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `test/scrapbox/provider.test.ts`  | PAT の検証、表示する ID、失敗の理由、リダイレクト。                                                                             |
| `test/scrapbox/reading.test.ts`   | 検索の 2 つの mode、ページ読み取り、一覧、関連ページ、切り詰め。                                                                |
| `test/scrapbox/pages.test.ts`     | 5 つの書き込み、下見、承認、再確認、確定、競合、期限切れ、`allow` の上書き。                                                    |
| `test/scrapbox/events.test.ts`    | 最初の poll、作成と更新、`own`、設定にあるプロジェクトだけを読むこと、新しいプロジェクト、外れたプロジェクト、空の設定、`gap`。 |
| `test/scrapbox/model.test.ts`     | 行の差分、行の id、タイトルの比較、URL、サイズの計算。                                                                          |
| `test/scrapbox/connector.test.ts` | ツールの一覧、権限、`readOnly`、`exclusive`、説明、設定、行の登録。                                                             |
| `test/scrapbox/errors.test.ts`    | 401、403、404、409、422、400、429、5xx、通信の失敗、読めない形。                                                                |
| `test/scrapbox/secrecy.test.ts`   | PAT が結果、エラー、ログ、別の origin のリクエストに出ないこと。                                                                |

接続と承認は、プラットフォームのテスト用の仕組みを使う。読み取りは承認なしで通ること、書き込みは `ask` で承認待ちになること、`allow` に上書きしたときは snapshot なしで実行することを確かめる。

設定にないプロジェクトでは、偽のサーバーへリクエストが飛ばないことを確かめる。設定が空のときも同じ。

`test/rows.test.ts`、`packages/dsh-connectors-default/package.json`、`cordis.patch.yml`、README は、必要な分だけ足す。

コードにコメントは書かない。

## 未確定のこと・リスク

- AI 編集 API は比較的新しい。公式の `@helpfeel/cosense-cli` が使う経路だが、古い API ヘルプには詳しく載っていない。応答の形が変わったら、Zod の読み取りで失敗し、ツールは理由を返す。
- ページ削除の `{ deleted: true }` と `pageDelete` は、公式 CLI のヘルプにはない。`@cosense-toolbox/api` の型にある。偽のサーバーで確かめ、実サービスではオーナーが確かめる。
- WebSocket の commit プロトコルも考えたが、2026-11 に socket.io の ack 形式へ変わったばかりで、公式の AI 編集 API と PAT があるため使わない。
- 承認が 5 分を超えると下見が切れる。承認された変更から作り直し、ページが承認時と同じなら確定する。違えば承認を求め直す。
- PAT はアカウント全体に届き、プロジェクト単位に絞れない。Service Account は 1 プロジェクトの鍵。
- オンプレ版に PAT と AI 編集 API があるかは確かめていない。サーバー URL を入力式にしているが、オンプレ版を対象にするかは未確定。
- レート制限の正確な値は不明。コミュニティでは、POST を 5 分に 14 回ほどで断られた、検索を続けると 429 になった、という観測がある。
- 時刻は秒。同じ秒の更新は、まとまるか見逃すことがある。
- 検索は最大 100 件。101 件目からは取れない。
- ページ名の変更をツールに足すかは未確定。今は入れない。
- Service Account を使うかは未確定。今は PAT だけ。

## 参考

- [Cosense API ヘルプ](https://scrapbox.io/help-jp/api)
- [Personal Access Token](https://scrapbox.io/help/Personal_Access_Token)
- [Cosense Skill & CLI](https://scrapbox.io/help/Cosense_Skill_&_CLI)
- [helpfeel/cosense-cli](https://github.com/helpfeel/cosense-cli)
- [scrapbox-jp/types](https://github.com/scrapbox-jp/types)
- [@cosense-toolbox/api](https://www.npmjs.com/package/@cosense-toolbox/api)
- [Cosense オンプレ版](https://scrapbox.io/help-enterprise-jp/%E3%82%AA%E3%83%B3%E3%83%97%E3%83%AC%E7%89%88)

## 決めたこと（2026-12-28）

- 書き込みは PAT と AI 編集 API で行う。`connect.sid` と WebSocket は使わない。
- ツールは読み取り 4 つ、書き込み 5 つ。読み取りは `allow`、書き込みは `ask`。
- ページの削除は、AI 編集 API のページ削除の変更で行う。
- 設定 `projects` は、ツールが使うプロジェクトの許可リスト。空ならツールは動かない。
- イベントは設定 `projects` のプロジェクトだけを poll する。空なら API を呼ばず、イベントも出さない。設定に新しく足したプロジェクトは最初に基準を作り、外したプロジェクトはカーソルから外す。
- 承認は下見を snapshot で作り、確定は `submit` で行う。下見の期限は 5 分。
- PAT の入力欄では形を検査しない。空でないことと最大 512 文字だけを見て、有効かどうかは `/api/users/me` で決める。
- 期限切れの下見は、承認された変更から作り直す。ページが承認時と同じなら確定し、違えば承認を求め直す。
- サーバー URL は入力式にする。
- 新しい npm の依存は足さない。
- テストは偽のサーバーだけを使う。
