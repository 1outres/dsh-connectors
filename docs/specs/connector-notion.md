# Notion コネクターの設計

状態: 設計（2026-12-28）。実装はまだしていない。

## 目的と範囲

`@loutres/dsh-connectors-default` に `notion` コネクターと `notion` プロバイダーを足す。既存の Outline と Redmine と同じく、コネクターは基盤の公開の契約だけで作る。基盤のパッケージは変えない。

### 入れるもの

- 内部接続の API トークンでつなぐ credential プロバイダー
- ページと data source の検索、ページの本文とプロパティの読み取り、data source の照会、ブロックの一覧、コメントとユーザーの読み取り
- ページの作成、プロパティの変更、ブロックの追加と変更、本文の置き換え、ブロックの削除、ページのゴミ箱への移動と復元、コメントの追加
- 共有されたページの作成と変更と、見張るページのコメントを見つける poll のイベント

### 入れないもの

- 公開 OAuth の接続と、パーソナルアクセストークンの正式なサポート
- ファイルのアップロードとダウンロード、コメントへの添付
- database と data source の作成、削除、スキーマの変更
- ページの移動、複製、テンプレートからの作成
- 解決済みのコメントの読み取り、コメントの変更と削除、discussion の解決
- Notion の webhook の受信
- パネル、常駐リソース、添付の口

## Notion API の前提

参照した文書は [API の紹介](https://developers.notion.com/reference/intro)、[リクエストの上限](https://developers.notion.com/reference/request-limits)、[ステータスコード](https://developers.notion.com/reference/status-codes)、[バージョンごとの変更](https://developers.notion.com/reference/changes-by-version)、[検索の制限](https://developers.notion.com/reference/search-optimizations-and-limitations) である。

| 項目             | 内容                                                                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ベース URL       | `https://api.notion.com/v1`。セルフホスト版はない。接続先の URL は入力させない。                                                                                       |
| 認証             | `Authorization: Bearer <token>`                                                                                                                                        |
| バージョン       | すべての要求に `Notion-Version: 2026-12-01` を付ける。                                                                                                                 |
| 要求の本文       | JSON。`Content-Type: application/json` は基盤が付ける。                                                                                                                |
| ページネーション | `start_cursor` と `page_size`（1 から 100）で読み、`next_cursor` と `has_more` を返す。カーソルは不透明な文字列として扱う。                                            |
| クエリの上限     | data source のクエリは 1 回の検索条件で最大 10,000 件。打ち切られると `request_status.type` が `incomplete` になる。                                                   |
| データモデル     | database は data source の入れ物である。ページの作成、検索、クエリには `data_source_id` を使う。database の ID は `GET /v1/databases/{id}` で data source に解決する。 |
| Markdown         | `GET /v1/pages/{id}/markdown` と `PATCH /v1/pages/{id}/markdown` を使う。`markdown_version` は v2 を使う。                                                             |
| 変更の検知       | 内部接続には変更フィードがない。公式の webhook は公開 HTTPS の受信先が要る。基盤は webhook を受け取らないので poll する。                                              |

`2026-12-01` を選ぶ理由は、今の最新のバージョンであり、data source、`in_trash`、Notion 形式の Markdown に合わせて作れることである。このバージョンでは、検索と data source のクエリは `filter_properties` を渡さないと題名のプロパティしか返さない。status のフィルターでは `equals` が選択肢の名前だけに合う。バージョンを上げるときは、テストとこの仕様を直す。

notion のデータは次のように階層になる。

| もの        | 意味                                                                                                |
| ----------- | --------------------------------------------------------------------------------------------------- |
| workspace   | Notion の作業場所。bot は 1 つの workspace の内部接続として動く。                                   |
| database    | data source を束ねる入れ物。見出しや説明を持つ。                                                    |
| data source | ページの集まりとプロパティの定義を持つ表。クエリはこの単位で行う。                                  |
| page        | data source の行、またはほかのページの子。プロパティと本文を持つ。                                  |
| block       | 本文を作る部品。見出し、段落、リスト、to_do、コード、画像などを表す。ページもブロックとして扱える。 |
| rich text   | 文字と書式の並び。文字の長さは 1 つの object で 2000 文字まで。                                     |
| comment     | ページ、ブロック、または discussion に付くコメント。                                                |
| user        | 人と bot。ページの作成者や更新者に付く。                                                            |

## アカウント

プロバイダーの id は `notion`、行の id は `connector-notion-provider` にする。種類は `credential` で、接続先は `https://api.notion.com` に固定する。

| 項目            | 内容                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 接続先          | `server: { kind: "fixed", url: "https://api.notion.com" }`。利用者に入力させない。                                                                             |
| 入力の項目      | `api-token` という 1 つの secret。ラベルは「API トークン」。                                                                                                   |
| トークンの形    | `secret_` または `ntn_` で始まる内部接続の API トークン。印字可能な ASCII、長さは 512 文字まで。トークンの形式は変わる可能性があるので、`pattern` は付けない。 |
| 認証の見せ方    | `Authorization: Bearer`。401 を受け取ったらキーが拒否されたものとして扱う。                                                                                    |
| 検証            | `GET /v1/users/me` を呼び、`object` が `user`、`type` が `bot`、`bot.owner.type` が `workspace` であることを確かめる。                                         |
| アカウントの ID | bot ユーザーの `id` を `subject` にする。                                                                                                                      |
| 表示            | bot の `name` と `bot.workspace_name` を表示する。`name` が null なら workspace の名前を、両方が null なら `subject` を使う。メールは表示しない。              |
| 検証に要る権限  | `/users/me` は、内容、プロパティ、コメントのどれかの権限が要る。ユーザー情報の権限だけでは呼べない。                                                           |

トークンの入手方法はフィールドの説明に書く。Notion の開発者ポータルで Connections を開き、New connection で API token の内部接続を作る。Configuration で API トークンをコピーする。Capabilities で次を有効にする。

- Read content
- Insert content
- Update content
- Read comments
- Insert comments
- Read user information

接続が読むページと database は、Notion の画面で共有する。ページの `•••` から Connections を開いて追加するか、開発者ポータルの Content access で選ぶ。

`bot.owner.type` が `workspace` でないトークンは、パーソナルアクセストークンか公開接続のトークンとみなして断る。理由には、内部接続の API トークンを入れるように書く。

内部接続のトークンは期限を付けられる。期限が切れると 401 になる。Notion のトークン交換で自動更新する仕組みは入れない。401 のときは、利用者が Notion でトークンを更新し、コネクターの画面でも入れ直す。

プロバイダーの `guide` には、[内部接続の作り方](https://developers.notion.com/guides/connections-and-tokens/internal-connections) の URL を入れる。

## コネクターの設定

| key     | 種類 | ラベル                                        | 説明                                                                                  | 既定 | 制約                                                    | agent                                                   |
| ------- | ---- | --------------------------------------------- | ------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------- | ------------------------------------------------------- |
| `pages` | text | `{ en: "Watched pages", ja: "見張るページ" }` | コメントを見張る Notion のページ。ページの ID か URL を、カンマか改行で区切って書く。 | `""` | maxLength 4096。ページ ID か Notion のページ URL だけ。 | `change: "never"`。オーナーだけが見張るページを決める。 |

ページ ID は 16 進 32 文字で、ハイフン付きでもよい。URL は `https://` で、ホストは `notion.so`、`www.notion.so`、または `*.notion.site`。URL の最後の部分にあるページ ID を使う。ID は小文字にし、ハイフンを入れた形にそろえる。同じ ID が複数書かれていても、1 つとして扱う。形に合わない値は、保存するときに断る。

ページは設定に書いた順に poll する。1 回の poll では最大 20 ページを見る。それより多いときは、`nextPage` に続きのページを記録し、次の poll で続きから見る。そのときは `gap` を出す。

設定はツールには使わない。イベントの poll には `source.settings.pages` で渡る。イベントは、足したものの設定の値だけを使い、使い手ごとの上書きを使わない。設定が空なら、コメントのイベントは出さない。ページのイベントは、この設定に関係なく poll する。

コネクターの行は `connector-notion` にする。`accounts` は `{ kind: "credential", provider: "notion" }`、`sessions` は `{ bot: "main" }` にする。特別な能力、準備、常駐リソース、添付、パネル、状態は持たない。

## ツール

ツールの名前は `notion_<短い名前>` にする。読むツールは `permission: { default: "allow" }`、`readOnly: true` で、`exclusive` を付けない。読むだけなので承認は要らない。変更するツールは `permission: { default: "ask" }` で、`readOnly` を付けない。`exclusive: "write"` を付けて、同じ足したものへの変更を 1 つずつ実行する。

`page_size` は 1 から 100 までで、既定は 25 にする。`start_cursor` は Notion が返した値をそのまま渡す。

`filter`、`sorts`、`properties` のようにキーが自由な JSON を受けるツールは、`schemaTool` と `inputSchema` で引数を定義する。実行のときは、`zod` を使って形を確かめる。`edits` のように形が決まる配列は `parameters` で表す。

### 読むツール

| 名前                         | 何をするか                                                                                                                                         | 引数                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `notion_search`              | ページと data source を題名で探す。結果は `last_edited_time` の新しい順に並べる。                                                                  | `query?`、`object?`（`page` か `data_source`）、`in_trash?`、`page_size?`、`start_cursor?`                 |
| `notion_get_page_markdown`   | ページまたはブロックの内容を Notion 形式の Markdown で読む。長い本文は `offset` から続きを読む。                                                   | `page_id`、`offset?`                                                                                       |
| `notion_get_page_properties` | ページの題名、URL、親、時刻、ゴミ箱の状態とプロパティを読む。`property_id` を付けると、そのプロパティだけを `page_size` と `start_cursor` で読む。 | `page_id`、`property_id?`、`page_size?`、`start_cursor?`                                                   |
| `notion_list_blocks`         | ページまたはブロックの直下のブロックを読む。ブロックの ID、型、短い内容、子の有無を返す。                                                          | `block_id`、`page_size?`、`start_cursor?`                                                                  |
| `notion_get_database`        | database の題名と data source の一覧を返す。database の ID から data source の ID を調べる。                                                       | `database_id`                                                                                              |
| `notion_get_data_source`     | data source の題名とプロパティの定義を返す。プロパティの名前、ID、型、選択肢などを含む。                                                           | `data_source_id`                                                                                           |
| `notion_query_data_source`   | data source のページを、Notion の filter と sorts で絞り、並べる。                                                                                 | `data_source_id`、`filter?`、`sorts?`、`filter_properties?`、`page_size?`、`start_cursor?`、`result_type?` |
| `notion_list_comments`       | ページまたはブロックの未解決のコメントを古い順に読む。                                                                                             | `block_id`、`page_size?`、`start_cursor?`                                                                  |
| `notion_list_users`          | workspace のユーザーを読む。ゲスト、Custom Agent、権限グループは含まれない。並び順は保証されない。                                                 | `page_size?`、`start_cursor?`                                                                              |

### 変更するツール

| 名前                       | 何をするか                                                                                                                                                                       | 引数                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `notion_create_page`       | ページの下、または data source の下にページを作る。親がページなら `title`、親が data source なら `properties` を渡す。`markdown` は Notion がブロックに変換する。                | `parent_page_id?`、`parent_data_source_id?`（どちらか 1 つ）、`title?`、`properties?`、`markdown?`   |
| `notion_update_properties` | ページのプロパティを更新する。`properties` は Notion の page property value の形にする。                                                                                         | `page_id`、`properties`                                                                              |
| `notion_append_blocks`     | ページの末尾、先頭、または指定した文字列の前後に Markdown を追加する。Notion がブロックに変換する。`position` が `after` か `before` のときは `anchor` が要る。                  | `page_id`、`markdown`、`position?`（`end`、`start`、`after`、`before`）、`anchor?`                   |
| `notion_update_content`    | ページ内の Markdown の文字列を置き換える。`edits` は最大 100 件。一致しない edit は、ほかの edit が成功したとき `warnings` で返る。                                              | `page_id`、`edits`（`old_str`、`new_str`、`replace_all_matches?` の配列）、`allow_deleting_content?` |
| `notion_update_block`      | 1 つのブロックの文字、または to_do のチェックを変える。文字はプレーンテキストにする。書式付きの置換は `notion_update_content` を使う。子ページと child database は変えられない。 | `block_id`、`text?`、`checked?`                                                                      |
| `notion_delete_block`      | 1 つのブロックをゴミ箱に移す。子孫も一緒にゴミ箱に入る。`child_page` と `child_database` は断る。ページは `notion_archive_page` を使う。                                         | `block_id`                                                                                           |
| `notion_archive_page`      | ページをゴミ箱に移す。子ページも一緒にゴミ箱に入る。Notion はページの完全削除を API で許さない。                                                                                 | `page_id`                                                                                            |
| `notion_restore_page`      | ゴミ箱のページを戻す。teamspace にないトップレベルのページは Notion が戻せない。                                                                                                 | `page_id`                                                                                            |
| `notion_add_comment`       | ページ、ブロック、または既存の discussion にコメントを書く。Markdown はインラインの書式だけを使える。                                                                            | `page_id?`、`block_id?`、`discussion_id?`（どれか 1 つ）、`markdown`                                 |

`notion_create_page` では、`parent_page_id` と `parent_data_source_id` の両方や、どちらもない指定を断る。親がページなら `title` を必須にし、`properties` を断る。親が data source なら `properties` を必須にし、`title` を断る。

`notion_query_data_source` の `filter` と `sorts` は Notion API の形をそのまま受ける。`filter` は JSON のオブジェクト、`sorts` は `property` か `timestamp` と `direction` を持つ配列にする。プロパティの名前と型は `notion_get_data_source` で調べる。`filter_properties` を渡さないと題名のプロパティだけが返るので、一覧に表示するプロパティの名前か ID を渡す。`request_status.type` が `incomplete` のときは、結果が 10,000 件で打ち切られたことを文に出す。

`filter_properties` は、Notion の決まりに合わせて、同じ名前のクエリを値の数だけ並べて渡す。基盤のクエリは同じ名前の値を配列で受け取る。このコネクターは、一覧に表示するプロパティをまとめて 1 回のクエリで送る。題名を指定しなければ題名を足す。基盤は 1 つの名前につき 100 個の値まで受け取る。それを超える指定はエラーにする。

`notion_get_page_properties` に渡す `property_id` は、Notion が返す URL エンコードされた ID をそのまま受ける。コネクターは ID を 1 回デコードし、パスの `properties` の後ろの区間として基盤に渡す。基盤がその区間を URL エンコードする。そのため `%5C%3Fa` や `a%2Fb` のような ID も使える。URL エンコードとして正しくない `%` があるときは、リクエストを送らずにエラーにする。

`notion_get_page_markdown` は、応答の `truncated` が true のとき、`unknown_block_ids` を結果に入れる。利用者はその ID を `page_id` に渡して、その部分だけを読める。権限のないブロックは読めないので、そのときは Notion の 404 を返す。

`notion_list_blocks` は直下のブロックだけを返す。子があるブロックは `has_children` を true にし、子を読むときはそのブロックの ID を `block_id` に渡す。深さの制限は付けない。

検索、クエリ、一覧、プロパティの結果は、内容を 1 行にまとめた文と、小さな `data` を返す。`data` には ID、題名、URL、親、時刻、ページネーション、切り詰めの情報を入れる。生の API の応答は入れない。本文は `text` にだけ入れる。

### 承認で見せるもの

変更するツールは `snapshot`、`preview`、`recheck` を持つ。読むツールは承認しないので、短い `preview` だけを返す。

`snapshot` には、あとで確かめるための小さな事実だけを入れる。ID、型、親、題名、URL、`last_edited_time`、`in_trash`、`has_children`、変更する値の短い要約、data source のスキーマの `last_edited_time` とプロパティの名前である。ページの本文は入れない。

`preview` は人に見せる。本文は 2000 文字まで、1 つの値や短い抜き出しは 200 文字までに切り、全体の文字数を添える。

`recheck` は実行の直前に、対象をもう一度読む。ページかブロックの `last_edited_time` か `in_trash` が snapshot と違うときは、一度断って読み直すよう求める。`last_edited_time` は分単位なので、同じ分に変わった変更はこの比較で見つからない。

| ツール                     | snapshot と recheck                                                                                                        | preview                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `notion_create_page`       | 親の ID、型、題名、URL、`last_edited_time`、`in_trash`。data source ならスキーマの `last_edited_time` とプロパティの名前。 | 親の種類と題名、作るページの題名かプロパティの要約、Markdown の抜き出しと文字数、親を見られる人に見えること。 |
| `notion_update_properties` | ページの ID、題名、URL、`last_edited_time`、`in_trash`、変えるプロパティの現在の値の要約。                                 | ページ、プロパティごとの現在の値と新しい値。                                                                  |
| `notion_append_blocks`     | ページの ID、題名、URL、`last_edited_time`、`in_trash`。                                                                   | ページ、追加する位置と anchor、Markdown の抜き出しと文字数。                                                  |
| `notion_update_content`    | ページの ID、題名、URL、`last_edited_time`、`in_trash`。                                                                   | ページ、edit ごとの `old_str` と `new_str` の抜き出し、`allow_deleting_content` が true のときの注意。        |
| `notion_update_block`      | ブロックの ID、型、親、現在の文字かチェック、`last_edited_time`、`in_trash`。                                              | 親のページ、ブロック、現在の値と新しい値。                                                                    |
| `notion_delete_block`      | ブロックの ID、型、親、内容の要約、`has_children`、`last_edited_time`、`in_trash`。                                        | 親のページ、消すブロック、子孫も一緒にゴミ箱に入ること。このコネクターでは戻せないこと。                      |
| `notion_archive_page`      | ページの ID、題名、URL、親、`last_edited_time`、`in_trash`。                                                               | ページ、親、子ページも一緒に入ること、`notion_restore_page` で戻せること。                                    |
| `notion_restore_page`      | ページの ID、題名、URL、親、`last_edited_time`、`in_trash`。                                                               | ページ、親、戻すとまた見えること、トップレベルのページは Notion が戻せない場合があること。                    |
| `notion_add_comment`       | 対象のページかブロックの ID、題名か内容、`in_trash`。discussion なら `discussion_id`。                                     | 対象、コメントの本文、対象を見られる人に見えること、メンションや通知が届くこと。                              |

`notion_add_comment` は、ページやブロックがまだ読めてゴミ箱にないことを `recheck` で確かめる。コメントは追加だけなので、ページの `last_edited_time` は比べない。discussion のときは、その discussion の親を引く口がないので、存在を確かめられない。discussion が消えていれば Notion のエラーを返す。

## イベント

### 種類

| kind                     | label          | 意味                                             |
| ------------------------ | -------------- | ------------------------------------------------ |
| `notion.page.created`    | ページの作成   | 前回の poll のあとに作られたページ               |
| `notion.page.edited`     | ページの変更   | 前回の poll のあとに変わったページ               |
| `notion.comment.created` | コメントの追加 | 前回の poll のあとに見張るページに付いたコメント |

`urgency` は `batched`、`intervalMs` は 300,000（5 分）にする。

### poll

`POST /v1/search` に `filter: { property: "object", value: "page", in_trash: false }`、`sort: { timestamp: "last_edited_time", direction: "descending" }`、`page_size: 100` を渡し、共有されたページを新しい順に読む。`query` は付けないので、題名に関係なくすべてのページが対象になる。

カーソルは次の形にする。

```json
{
  "version": 1,
  "watermark": "2026-12-28T02:00:00.000Z",
  "seen": ["page-id-1", "page-id-2"],
  "comments": {
    "page-id-1": { "watermark": "2026-12-28T01:30:00.000Z", "seen": ["comment-id-1"] }
  },
  "nextPage": "page-id-3"
}
```

- `watermark` は、最後に処理したページの `last_edited_time` である。
- `seen` は、`watermark` と同じ時刻を持つページの ID である。時刻の精度だけでは同じページを取りこぼしたり重複させたりするので、ID で境目を分ける。
- `comments` は、見張るページごとのコメントの状態である。中身は「コメントの poll」で説明する。
- `nextPage` は、見張るページが 20 を超えるときの、次に見るページの ID である。20 以下なら持たない。
- `comments` と `nextPage` を持たない古いカーソルは、コメントの状態が空で続きのページがないものとして読む。

最初の poll ではイベントを返さない。最初の 2 ページ（最大 200 件）を読み、一番新しい `last_edited_time` と、その時刻を持つ ID をカーソルに入れる。境目の ID が 200 件を超えるときは、`gap` を付ける。共有されたページが 1 つもないときは、`watermark` を null、`seen` を空にし、次の poll でまた最初の状態から始める。

2 回目からは、結果を新しい順に読む。

- `last_edited_time` が `watermark` より新しいページはイベントにする。
- `last_edited_time` が `watermark` と同じで、ID が `seen` にないページもイベントにする。
- `last_edited_time` が `watermark` より古いページに来たら、そこで読むのをやめる。
- 最大 2 ページ（200 件）まで読む。それより多い変更があるときは、200 件だけをイベントにし、`gap` に「変更が多すぎて一部を取りこぼした」と書く。カーソルは一番新しい時刻に進める。
- `watermark` と同じ時刻を持つ ID が 200 件を超えるときも、`gap` を付けてカーソルを進める。

新しいカーソルは、読んだ中で一番新しい `last_edited_time` と、その時刻を持つ ID にする。新しいページがないときは、カーソルを変えない。

ページが前回の poll のあとに作られたものなら `notion.page.created`、それ以外は `notion.page.edited` にする。見分けは `created_time` と前回の `watermark` を比べる。

イベントのキーは `notion:page:<page_id>:<last_edited_time>` にする。`occurredAt` は `last_edited_time` をミリ秒にした値、`ref` は `{ page_id, url }`、`summary` は題名と URL を 1 行にしたものにする。`last_edited_by.id` がアカウントの `subject` と同じなら `own: true` を付ける。

ページのイベントは、接続に共有されたページの作成と変更だけを見つける。次は見つけられない。

- ページのゴミ箱への移動と完全削除
- あとから共有されただけの古いページ（`last_edited_time` が `watermark` より古いため、結果に現れても止まる位置より後ろにある）
- data source のスキーマの変更
- 検索の索引が遅れて現れた変更
- 同じ分に 2 回以上変わったページの 2 回目以降の変更。`last_edited_time` が分に丸められるので、同じ時刻と同じキーになる。
- 200 件を超えた変更のうち、新しい 200 件以外

検索の結果は、ページをまたぐ間に変わることがある。検索は接続が見られるすべての内容を返す保証もない。Notion も、検索結果を完全な一覧として扱わないよう書いている。

poll が API のエラーで失敗したときは、カーソルを変えずに例外を返す。基盤が 5 秒から 300 秒の間で間隔を延ばしてやり直す。poll の中では待たない。

### コメントの poll

設定の `pages` をページ ID の一覧に変え、同じ ID は 1 つにする。設定にないページのコメントの状態は、カーソルから外す。

1 回の poll では、最大 20 ページを見る。前回の `nextPage` があればそのページから始め、足りなければ先頭に戻る。見終わったら、続きがあるページの ID を `nextPage` に入れる。見張るページが 20 より多いときは `gap` を出す。

見張るページごとに、`GET /v1/comments` に `block_id` と `page_size=100` を渡し、古い順に読む。1 回の poll で、1 ページあたり最大 10 ページ（1,000 コメント）まで読む。それより多いときは `gap` を出す。コメントの一覧は古い順にしか読めないため、1 ページに 1,000 件を超えるコメントがあるときは、新しいコメントまで届かないことがある。

コメントのカーソルは、ページごとに `watermark` と `seen` を持つ。`watermark` は最後に読んだコメントの `created_time`、`seen` は `watermark` と同じ時刻を持つコメントの ID である。最初にそのページを見た poll では、イベントを出さず、読んだコメントから `watermark` と `seen` を作る。コメントがないページでは、`watermark` を null、`seen` を空にする。

2 回目からは、`created_time` が `watermark` より新しいコメントと、`created_time` が `watermark` と同じで ID が `seen` にないコメントを `notion.comment.created` にする。`created_time` は分に丸められるので、ページのイベントと同じく ID で境目を分ける。`seen` が 200 件を超えるときは `gap` を出す。

イベントのキーは `notion:comment:<page_id>:<comment_id>:<created_time>` にする。`occurredAt` は `created_time` をミリ秒にした値、`ref` は `{ page_id, comment_id, discussion_id }`、`summary` はページの ID とコメントの本文を 1 行にしたものにする。`created_by.id` がアカウントの `subject` と同じなら `own: true` を付ける。

見張るページのコメントを読めない（404 か 403）ときは、そのページの状態をカーソルから外し、`gap` を出す。ほかのページは続ける。

## エラーと制限

### エラーの形と扱い

Notion のエラーは `{ "object": "error", "status": 400, "code": "validation_error", "message": "…", "additional_data": {…} }` の形で返る。`request_id` があれば文に含める。

| 応答                                                     | 扱い                                                                                                                                                                                            |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401 `unauthorized`                                       | トークンが無効か期限切れ。利用者に、Notion でトークンを更新してコネクターに入れ直すよう伝える。                                                                                                 |
| 403 `restricted_resource`、`status_change_not_allowed`   | 接続の能力が足りないか、共有されていないか、workspace のブロックの上限に達した。Notion の文を出し、Read content、Insert content、Update content、コメント、ユーザー情報のどれが要るかを添える。 |
| 404 `object_not_found`                                   | 対象がないか、接続に共有されていない。共有する方法を添える。                                                                                                                                    |
| 400 `validation_error`                                   | 要求の形が悪い。Notion の文をそのまま出し、直せるようにする。プロパティの名前や値の誤りはここに出る。                                                                                           |
| 400 `missing_version`、`invalid_json`、`invalid_request` | コネクターの不具合として扱い、応答の本文と状態を出す。                                                                                                                                          |
| 406 `row_limit_exceeded`                                 | 行やレコードの上限で断られた。条件を狭めるかページを分けるよう伝える。                                                                                                                          |
| 409 `conflict_error`                                     | 同時に変わったか、一時的な衝突。やり直す前に読み直すよう伝える。自動ではやり直さない。                                                                                                          |
| 429 `rate_limited`                                       | `Retry-After` と `additional_data.rate_limit_reason` を文に出す。自動ではやり直さない。                                                                                                         |
| 529 `service_overload`                                   | 429 と同じく、`Retry-After` を出し、自動ではやり直さない。                                                                                                                                      |
| 500、502、503、504                                       | Notion の一時的な不具合として扱う。503 は書き込みが保存されたあとに返ることがある。書き込みは自動でやり直さない。`additional_data.retry_guidance` があれば文に含める。                          |

書き込みを 5xx で自動的にやり直すと、同じ内容が 2 回入ることがある。コネクターは API の失敗を自動でやり直さない。読み取りは、イベントの poll だけが基盤のやり直しに乗る。

応答の本文が JSON として読めないとき、`object` が想定と違うとき、必要な項目がないときは、予期しない応答として扱い、メソッドと状態だけを出す。トークンや秘密は、エラーやログに出さない。

### レート制限

Notion は接続ごとに 60 秒の予算を持つ。通常のプランは 180 回（平均 3 回/秒）、Business と Enterprise は 600 回（平均 10 回/秒）である。data source のクエリには、別に約 3 回/秒の制限がある。workspace 全体で共有する制限もある。

コネクターは待ち行列を持たない。各ツールは必要な回数だけ要求し、ページネーションを自動で最後まで回さない。検索、クエリ、一覧は 1 回の呼び出しで 1 ページだけを読む。イベントの poll は、ページの検索を最大 2 回、コメントの一覧を見張るページ 1 つあたり最大 10 回行う。スナップショットと再確認で足す要求も含めて、1 回の呼び出しの要求は数回に収める。

429 と 529 は `Retry-After` を守れるよう、利用者かモデルに待ち時間を返す。イベントの poll は失敗を返し、基盤が間隔を延ばしてやり直す。

### 要求の大きさ

Notion の上限は次のとおりである。

- 1 回の要求にブロックは 1000 個、全体で 500 KB まで。
- ブロックや rich text の配列は 100 要素まで。
- rich text の `text.content` とリンクの URL は 1 つの object で 2000 文字まで。
- 関係の書き込みは 1 回に 100 ページまで。
- Markdown でページを作るときは 5000 ブロックまで。
- ブロックの追加は 1 回に 100 個まで。

コネクターは、これらの上限を超える入力を自分で切り刻まない。Notion の `validation_error` の文を返す。`notion_update_block` の文字は、2000 文字ずつに分けた rich text を作る。200,000 文字を超える文字は断る。

### 結果の切り詰め

ツールの `maxResultChars` は、`notion_get_page_markdown` を 100,000、ほかを 64,000 にする。変更するツールの結果はもっと小さい。一覧の 1 項目と出来事の要約は 300 文字まで、プレビューの本文は 2000 文字までにする。

- `notion_get_page_markdown` は、文字数で切った本文と、全体の文字数と次に読む `offset` を返す。
- `notion_get_page_properties` は、全部のプロパティを読むと長くなることがある。長いプロパティは `property_id` を付けて 1 つずつ読む。
- `notion_list_blocks`、`notion_list_comments`、`notion_list_users`、`notion_query_data_source`、`notion_search` は、`next_cursor` を返して続きを読めるようにする。
- API の応答が 32 MiB を超えるときは、その要求を失敗にする。もっと小さく読むよう伝える。
- 要求のタイムアウトは 60 秒、検証は 30 秒にする。Notion は 60 秒を超える処理で 503 を返すことがある。

### ファイルと添付

ファイルの読み書きは入れない。ページの Markdown、プロパティ、コメントのファイルには、名前、外部 URL、Notion が発行した一時 URL と期限が入る。コネクターはその URL を勝手に開かない。一時 URL は期限が切れるので、保存や再利用をしない。

コメントへの添付、ファイルのアップロード、20 MB を超える分割アップロードは扱わない。画像をページに足したいときは、外部 URL を Markdown に書く。Notion がその URL を読みに行く。

## 実装の分け方

| 場所                                    | 内容                                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `src/notion-provider/index.ts`          | プロバイダーを登録する行。                                                              |
| `src/notion/index.ts`                   | コネクターを登録する行。                                                                |
| `src/notion/host/provider.ts`           | credential プロバイダー。検証、アカウントの表示、アクセスの作成。                       |
| `src/notion/host/access.ts`             | アカウントの事実（bot の ID、workspace）とクライアントを持つアクセス。                  |
| `src/notion/host/notion/api.ts`         | パス、ヘッダー、クエリ、本文を型で表す薄い API。                                        |
| `src/notion/host/notion/client.ts`      | ツールとイベントが使う操作。                                                            |
| `src/notion/host/notion/answers.ts`     | zod の厳しい schema で応答を読む。                                                      |
| `src/notion/host/notion/failure.ts`     | Notion の失敗の型と、人に返す文。                                                       |
| `src/notion/host/model/`                | ページの題名、プロパティ、ブロック、rich text、サイズ、カーソル、preview の純粋な関数。 |
| `src/notion/host/tools/`                | 読むツール、ページ、本文、コメント、ユーザーのツール。共通の `kit.ts`。                 |
| `src/notion/host/connector.ts`          | 定義、ツールの並び、イベント。                                                          |
| `rows/notion/`、`rows/notion-provider/` | アイコン、locale、README。                                                              |

プロバイダーの工場は、テストで偽のサーバーの URL を渡せるように、接続先の origin を引数で受ける。本番の行は `https://api.notion.com` だけを渡す。利用者の設定からは変えられない。接続先の URL は `https://api.notion.com` で固定し、API のパスに `/v1` を付ける。

Host のコードは `Date.now`、`setTimeout`、`Math.random` を使わない。イベントの最初のカーソルは検索結果の `last_edited_time` から作り、待ちは行わない。時刻は Notion が返す値をそのまま使う。新しい npm の依存は足さない。応答の検査には、既定のコネクターがすでに使っている zod を使う。

## テストの方針

実際の Notion のアカウントは使わない。テストは、既存の Outline と Redmine と同じ形で、偽の HTTP サーバーを `test/notion/support/fake-notion.ts` に作る。プロバイダーには偽のサーバーの origin を渡し、`connectionsSetup` のハーネスで接続とツールの実行を確かめる。固定の接続先は `http://127.0.0.1:<port>` のような HTTP の origin も受け付けるので、テストはローカルの偽サーバーに接続できる。偽のサーバーは `test/fakes` に置く共有のものではないので、テストのそばに置く。

偽のサーバーは次を持つ。

- メモリの workspace。ページ、data source、database、ブロック、コメント、ユーザーを置く。
- `Authorization` と `Notion-Version` の検査。必須ヘッダーがない要求と、違う版の要求を断る。
- 要求の記録。パス、メソッド、ヘッダー、本文を見られるようにする。
- ページネーション、検索の sort、data source の filter と sorts の最小限の再現。
- Markdown の読み書きの最小限の再現。`truncated` と `unknown_block_ids` を返す場合も作れる。
- 失敗の注入。401、403、404、400、406、409、429、500、503、529 と、`Retry-After`、`additional_data`。
- 上限の検査。100 個を超える children、2000 文字を超える rich text、版の違う要求など。

テストの種類は次のとおりにする。

- provider: 固定の接続先、トークンの検証、`bot.owner.type`、アカウントの表示、401 と 5xx。
- reading: 検索、Markdown の読み取り、プロパティ、ブロック、database、data source、クエリ、コメント、ユーザー。ページネーションと切り詰めを含む。
- writes: ページの作成、プロパティの更新、ブロックの追加、本文の更新、ブロックの更新、ブロックの削除、ページのゴミ箱への移動と復元、コメントの追加。
- approval: 権限の既定、読むツールが承認なしで動くこと、変更するツールが承認のあとだけ動くこと、preview の項目、snapshot の小ささ、`recheck` が変わった対象を断ること。
- events: 最初の poll がイベントを返さないこと、作成と変更の見分け、境目の ID、`own`、200 件を超えたときの `gap`、見張るページのコメントの基準と新しいコメント、コメントの `own`、同じ分のコメントの境目の ID、見張るページの上限と `gap`、外したページをカーソルから外すこと。
- errors: 上の表の対応、書き込みを 5xx でやり直さないこと、429 の待ち時間、秘密が文やログに出ないこと。
- model: 題名、プロパティの型ごとの表示、ブロックの要約、rich text、文字数の切り詰め、見張るページの ID と URL の読み方。
- connector: 定義の項目、ツールの名前、権限、`exclusive`、イベントの定義、`sessions`。

共有のファイルは最小限だけ変える。`packages/dsh-connectors-default/package.json` の exports、`cordis.patch.yml` の行、README、`test/rows.test.ts` の登録の確認である。その変更はほかのエージェントの分とぶつかるので、lead がまとめる。

実装の前に、テストを赤にしてから緑にする。偽のサーバーと偽の接続だけを使い、テストから実際のネットワークに出ない。最後に `pnpm build`、`pnpm typecheck`、`pnpm lint`、`pnpm test` を通す。

## 未確定のこととリスク

- **ページの本文の読み書き**。依頼では、ブロックを Markdown に変換する案だった。調べると Notion は `GET /v1/pages/{id}/markdown` と `PATCH /v1/pages/{id}/markdown` を提供し、v2 を勧めている。この設計では、変換を自前で作らずに Notion の口を使う。依頼の案と変えるので、確認したい。
- **コメントの履歴の上限**。コメントの一覧は古い順にしか読めない。1 ページに 1,000 件を超えるコメントがあるときは、新しいコメントまで届かず、`gap` を出す。見張るページが 20 を超えるときも、poll ごとに 20 ページずつしか見ない。
- **ページの削除のイベント**。検索でゴミ箱のページを読むには `in_trash` の filter が要る。削除の時刻が `last_edited_time` に反映されるかは確かめていない。今は作成と変更だけを見る。
- **パーソナルアクセストークン**。形式が同じで `/users/me` は通るが、`notion_list_users` は使えない。この設計では `bot.owner.type` を見て断る。パーソナルアクセストークンも受け付けたいなら、その差を画面で説明する必要がある。
- **API のバージョン**。`2026-12-01` に固定する。前のバージョンは `2026-03-11` である。すぐにバージョンを上げると、検索とクエリの `filter_properties`、Markdown v2、`in_trash` の扱いを試し直すことになる。固定でよいか確認したい。
- **時刻の精度**。`last_edited_time` と `created_time` は分に丸められる。ページのイベントは同じ分の 2 回目の変更を取りこぼす。同じページの同じ分の変更は同じキーになり、作成と変更の見分けも分単位になる。コメントは ID で境目を分けるので、同じ分に増えたコメントも見つけられる。`recheck` も同じ分の変更を見つけられない。本文の内容も比べるなど、別の確かめ方が要るか確認したい。
- **レート制限のやり直し**。429 と 529 は待ち時間を返すだけで、自動ではやり直さない。待ってやり直す仕組みを入れるなら、待つ関数を外から渡してテストできる形にする必要がある。今の案でよいか確認したい。
- **クエリの filter**。Notion の filter の JSON をそのまま受ける。型を細かく定義して、限られた filter だけを許す案もある。プロパティの型ごとの filter が多いので、まずは Notion に形を任せる。
- **`notion_update_block` で変えられるもの**。文字と to_do のチェックだけにする。色、コードの言語、アイコン、子の追加は入れない。書式付きの変更は `notion_update_content` で行う。
- **検索の限界**。検索は索引が遅れ、すべての内容を返すとは限らない。共有されたページの一覧も完全にはならない。イベントとツールの結果は、この限界を受ける。ページの外にある変更は取りこぼす。
- **トークンの期限**。内部接続のトークンは期限を付けられ、期限が切れると 401 になる。自動更新は入れない。利用者がトークンを入れ直す。
- **通知**。ページの作成やコメントの追加は、本文中のメンションなどで人に通知を送ることがある。承認のプレビューには本文を出すが、メンションを全部見つけて印を付けることはしない。書く内容を人が確かめられるようにする。
- **database と data source の ID**。Notion の画面の URL には database の ID が入る。ページを作るには data source の ID が要る。`notion_get_database` で解決するが、利用者が ID を混同する可能性は残る。
