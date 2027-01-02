# コネクター基盤の切り出し 設計

状態: 設計を確定した（2026-12-22）。実装はまだしていない。決めたことは末尾にまとめる。

この文書で「今」と書いたものは、dsh-bots（`1outres/dsh-bots` の `0cf08ec`）の実装と仕様（`docs/specs/bot-connectors.md`、`workspace-connectors.md`、`bot-connector-mcp.md`）を指す。

## 目的

dsh-bots のコネクターの仕組みを、ボットに関係なく DSH 全体で使える独立したプラグイン（以下「コネクター基盤」）にする。

- Workspace ごとにコネクターをオン・オフできる。全体でオンにしておき、Workspace ごとにオフで上書きもできる。
- コネクターはプラグインが登録する。基盤は個々のコネクターの実装に依存しない。
- 今の dsh-bots のコネクター（Gmail、カレンダー、Google ドライブ、Outline、Redmine、Proton Mail）は「既定のコネクター」として 1 つのプラグインにまとめる。既定のコネクターも、サードパーティーと同じ公開の口だけを使う。
- MCP サーバーは、MCP をラップする汎用の部品で、ほかのコネクターと同じものにする。
- 一覧は最初は空。右上の「+」を押すと「コネクター」と「MCP」が出る。「コネクター」は登録済みのコネクターから選んで足し、「MCP」は接続の方式などを入力して足す。
- 足したコネクターと足した MCP サーバーは、一覧でも、オン・オフ・権限・アカウント・ツールの扱いでも区別しない。
- dsh-bots はコネクター基盤に依存する。既存のユーザーはアップグレードで手間が増えず、基盤を先に使っていた人が dsh-bots を入れても壊れない。

## 1. 用語

| 用語                        | 意味                                                                                             | 例                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| コネクター                  | ツールの集まりの定義。プラグインが登録する（今の `BotConnector` にあたる）                       | `gmail`、`outline`、`desktop`                                   |
| MCP サーバー                | 人が「+」→「MCP」で入力したもの。基盤が MCP の部品でコネクターの定義にする                       | 「GitHub」（HTTP）、「filesystem」（stdio）                     |
| 作り方（source）            | 定義がどこから来るか。`catalog`（プラグインが登録したコネクター）と `mcp`（入力から作る）の 2 つ |                                                                 |
| 足したもの（entry）         | 一覧に並ぶ 1 行。コネクターか MCP サーバーを、ある置き場所に足したもの                           | 全体に足した Gmail                                              |
| 置き場所（scope）           | 足したものがどこに属し、どこから見えるか                                                         | 全体、ある Workspace、あるボット                                |
| 使い手（target）            | ツールを呼ぶセッションのまとまり                                                                 | Workspace、ボット                                               |
| 使い手の種類（target kind） | 使い手の作り方。基盤は Workspace だけを持ち、ほかはプラグインが登録する                          | `workspace`（基盤）、`bot`（dsh-bots）                          |
| 能力（capability）          | 使い手が実行の文脈に渡せるもの。コネクターやツールは要る能力を宣言する                           | `files.read`、`files.write`、`bot.environment`                  |
| プロバイダー（provider）    | アカウントのつなぎ方。コネクターのプラグインが登録する                                           | `google`（OAuth）、`proton`（managed）、`outline`（credential） |
| アカウント（connection）    | プロバイダーでつないだ 1 つのアカウント                                                          | `me@example.com`                                                |

- 「足したもの」は、作り方が違っても同じ記録・同じ画面・同じ実行の道を通る。作り方の違いは、定義を作るところ（5.1）と、足すときの入力の画面（9.2）だけにある。
- 1 つのコネクターは、1 つの使い手から見える範囲に 1 回だけ足せる（Gmail を全体と Workspace の両方に足すことはできない。5.3）。複数のアカウントは今のとおり `account` 引数で使い分ける。

## 2. パッケージ

| パッケージ                                            | 中身                                                                                                                                                                                                                                                                | 依存                             |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `@loutres/dsh-connectors`（基盤）                     | Host のサービス `connectorHub`、契約の型、コネクター・使い手の種類・プロバイダーの登録、足したものの保存、置き場所と有効化の解決、権限、実行、Workspace の使い手、アカウント（OAuth・credential・managed・secret）、MCP の部品と MCP サーバーの作り方、Remote、画面 | DSH だけ                         |
| `@loutres/dsh-connectors-default`（既定のコネクター） | `gmail`・`gcal`・`gdrive`・`outline`・`redmine`・`proton` とそのプロバイダー、メールの共通部品と送信元ポリシー。1 コネクター（または 1 プロバイダー）が 1 行                                                                                                        | 基盤                             |
| `@loutres/dsh-bot-core`                               | ボット。使い手の種類 `bot` を基盤に登録する                                                                                                                                                                                                                         | 基盤                             |
| `@loutres/dsh-bots`                                   | VM、Discord、Matrix など。`desktop`・`browser` はここに残す（ボットの VM の能力が要るため）                                                                                                                                                                         | 基盤、既定のコネクター、bot-core |

- サービスの名前は `connectorHub` にする。DSH 本体の実験的な `dsh-client-ui-connectors` が `connectors` というサービスを登録するため、同じ名前は使えない。
- 契約の型は `@loutres/dsh-connectors/contract` から出す。サードパーティーは型だけを import し、実行時の部品は `connectorHub` から受け取る。部品を直接 import してよいのは `@loutres/dsh-connectors/mcp`（MCP の部品）と `@loutres/dsh-connectors/kit`（ツールの定義の補助）だけにする。
- 基盤は `bot` という語を持たない。ボットにしか意味の無いもの（VM、Main、台帳、Discord のカード、ログインの保管庫）は、使い手の種類 `bot` と能力の中だけに出てくる。
- MCP の作り方は、基盤の中にあるが、公開の口（4.5）で登録する。基盤だけが使える近道は作らない。

### 2.1 リポジトリ

- 基盤と既定のコネクターは、新しいリポジトリ `1outres/dsh-connectors` に置く。`packages/dsh-connectors` と `packages/dsh-connectors-default` の 2 つの npm パッケージにする。
- dsh-bots（このリポジトリ）は、npm に出した基盤と既定のコネクターに、版の範囲を書いて依存する。`workspace:*` は使えなくなる。
- 契約を変えるときは、先に新しいリポジトリで出し、そのあと dsh-bots で版を上げる。手元で両方を試すときは、両方のリポジトリを `link-profile` で同じプロファイルに入れる。
- lint（biome、コメントの検査）、設計ルールのテスト、出し方（`infra/RELEASING.md`、CI）、`AGENTS.local.md` の作業ルールは、新しいリポジトリにも用意する。

## 3. 層

| 層                 | 内容                                                                                                                       | 持ち主                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 定義               | id、名前、アイコン、説明、使い手ごとの設定の項目、アカウントの種類、要る能力、ツール、準備、常駐リソース、イベント、パネル | コネクター（プラグイン）。MCP サーバーは基盤が入力から作る |
| 足したもの         | 作り方、置き場所、全体の値（オン・オフの初めの値、アカウント、設定値、権限）                                               | 基盤（人が画面で作る）                                     |
| 使い手ごとの上書き | オン・オフ、アカウント、設定値、権限                                                                                       | 基盤                                                       |
| 準備状態           | 使い手 × 足したものごとの状態（disabled / unavailable / preparing / ready / failed）                                       | 基盤。手順はコネクター、環境の世代は使い手の種類           |
| ツールの見せ方     | どのセッションにどのツールを出すか                                                                                         | 使い手の種類（Workspace は基盤が持つ）                     |
| 実行               | 引数の検査、権限、承認、直列化、結果の整形、画像                                                                           | 基盤。承認の方法は使い手の種類が選ぶ                       |
| アカウント         | プロバイダー、サインイン、トークン、秘密                                                                                   | 基盤。プロバイダーの定義はコネクターのプラグイン           |

## 4. 契約

型の形だけを示す。名前は実装で変えてよいが、層の分け方は変えない。

### 4.1 コネクター

今の `BotConnector` を、使い手によらない形にする。

```ts
interface ConnectorDefinition<Access> {
  readonly id: string
  readonly name: ConnectorText
  readonly description: ConnectorText
  readonly icon: ConnectorIcon
  readonly settings?: readonly ConnectorSettingField[]
  readonly accounts?: ConnectorAccountRule
  readonly requires?: ConnectorRequirements
  readonly sessions?: string
  readonly tools: readonly ConnectorToolDefinition<Access>[]
  readonly preparation?: ConnectorPreparation
  readonly attachment?: ConnectorAttachmentSource
  readonly events?: ConnectorEventSource<Access>
  readonly panel?: ConnectorPanel
  readonly status?: ConnectorStatusSource
}

interface ConnectorRequirements {
  readonly capabilities?: readonly CapabilityKey[]
  readonly connectors?: readonly string[]
  readonly targetKinds?: readonly string[]
}
```

- `id` はツール名の接頭辞（`<id>_<tool>`、64 文字まで）。今と同じなので、ツール名は変わらない。
- `requires.capabilities` は使い手が渡せる能力。足りない使い手では有効にできず、理由を出す。今の `subjects`（`bot` / `workspace`）と `BotOnlyConnector` は、この宣言に置き換える。
- `requires.connectors` は、同じ使い手で先に ready であるべきコネクター（今の `requires`。ブラウザ → デスクトップ）。
- `requires.targetKinds` は、特定の使い手でしか意味が無いコネクターのため（デスクトップは `["bot"]`）。能力で言える場合は使わない。
- `sessions` は使い手の中のセッションの区別（ボットの `main` / `working` / `bot`）。使い手の種類が宣言した値だけを受け付け、区別を持たない使い手（Workspace）では見ない。
- 今の `creationOption`、`minimumSpec` は基盤に持ち込まない。ボットを作るときに足すコネクターは dsh-bots が決め（9.4）、VM のスペックの下限は能力 `bot.environment` の条件として dsh-bots が検査する（4.4 の `admit`）。
- 登録は `connectorHub.registerConnector(definition)`。登録の検査は今の `host/connectors/catalog.ts` を移す。

### 4.2 ツール

今の `BotConnectorToolBase` をほぼそのまま使う（`permission`、`ask`、`exclusive`、`readOnly`、`maxResultChars`、`snapshot`、`preview`、`recheck`、`execute`、`parameters` / `inputSchema`）。変えるところは次のとおり。

- `files?: "write"` と `vault?: true` は、`requires: CapabilityKey[]` にまとめる（`["files.write"]`、`["vault"]`）。能力の無い使い手ではそのツールを出さない（今の Workspace の `files: "write"` と同じ扱い）。
- `permission` の `{ bot, workspace }` は、使い手の種類の id をキーにした表 `{ default, byTargetKind?: Record<string, Permission> }` にする。基盤は `bot` を知らないので、キーは文字列で受け、登録のときに知らない値を断る。
- 実行の文脈は 4.3。

### 4.3 実行の文脈と能力

```ts
interface ConnectorRun<Access> {
  readonly target: TargetView
  readonly entry: ConnectorEntryView
  readonly settings: ConnectorSettingValues
  readonly connection?: ConnectorConnection<Access>
  readonly trigger: ConnectorTrigger
  readonly caller?: ConnectorCaller
  readonly signal: AbortSignal
  capability<K extends CapabilityKey>(key: K): Capabilities[K]
}

interface Capabilities {
  "files.read": FilesRead
  "files.write": FilesWrite
  process: ProcessSpawn
}

interface CapabilityScope {
  readonly target: TargetRef
  readonly entry: ConnectorEntryView
  readonly signal: AbortSignal
  readonly lifetime: AbortSignal
  readonly sessionId?: string
  readonly tool?: string
}
```

- 能力は型の表 `Capabilities` に、TypeScript の interface の追加（module augmentation）で足す。基盤は `files.read`、`files.write`、`process` だけを定義する。dsh-bots は `bot.environment`（VM の exec / spawn / readFile / writeFile）、`bot.vault`（ログイン）、`bot.identity`（ボットの名前など）を足す。
- `process` はプロセスを起動する口（`spawn` で stdin / stdout / 終わりを受け取る）を定義する。どこで動くかは使い手の種類が決める。
  - Workspace: Host でその Workspace のディレクトリを作業ディレクトリにして動かす（12.1）。
  - ボット: そのボットの VM の中で、bot ユーザーとして動かす。中身は今の `environment.spawn`。
  - コネクターは `process` を要る能力に書くだけで、どこで動くかを知らない。stdio の MCP はこれを使うので、全体に足した 1 つの stdio の MCP も、Workspace では Host、ボットでは VM で動く。
- `capability(key)` は、コネクターかツールの `requires` に書いた能力だけを返す。書いていない能力を求めると例外にする（宣言と使い方がずれないようにする）。
- 能力を開くときは `CapabilityScope` を渡す。`signal` は呼び出しの取り消し、`lifetime` はその能力を開いた実行、準備、常駐リソースが終わったら abort される。`tool` はツールの短い名前で、準備と常駐リソースには無い。
- 今の `run.subject`、`run.environment`、`run.files`、`run.vault`、`run.attachment` はこの形に移す。`run.attachment` は `ConnectorRun` の型引数で残す。
- 送信元ポリシーの `run.senders` は、既定のコネクターのメールの部品に移す（8 章）。

### 4.4 使い手の種類

```ts
interface TargetKind {
  readonly id: string
  readonly name: ConnectorText
  readonly ownsScope: boolean
  readonly surface: "host" | "self"
  readonly approval: ApprovalStrategy
  list(): readonly TargetView[]
  subscribe(listener: () => void): () => void
  targetOfAgent?(agent: AgentRef): TargetRef | "refused" | undefined
  capabilities(target: TargetRef): CapabilitySet
  generation?(target: TargetRef): string | { readonly unavailable: string } | undefined
  admit?(target: TargetRef, entry: ConnectorEntryView, definition: ConnectorDefinition): AdmitResult
  escalate?(call: PendingCallView): Permission | undefined
  sessionClasses?: readonly SessionClass[]
}
```

- `ownsScope` が真の使い手は、コネクターの置き場所になれる（Workspace、ボット）。
- `surface: "host"` は、基盤が Host のツールとして登録し、`when` と `targetOfAgent` で出す相手を絞る（今の Workspace の仕組み）。`surface: "self"` は、使い手の種類のプラグインが `connectorHub.surface(target)` でツールの定義と `call` を受け取り、自分の範囲に登録する（ボットは isolation で Host のツールが見えないため）。
- `approval` は 5.4。
- `generation` は環境の世代（VM を作り直すと変わる）。`{ unavailable }` を返すと、その文字列を「利用できない」理由にする。`undefined` のときは「環境は準備できていません」になる。準備は「環境の世代 × 設定 × 要るコネクターが ready になった時刻」ごとに 1 回走る（今の規則のまま）。
- `admit` は使い手の種類だけが知る条件の検査（VM のスペックの下限など）。断る理由を返す。
- `escalate` は、使い手の種類が権限を強めるための口（仲間のボットの発言を受けたターンでは Allow も Ask にする、など）。弱めることはできない。
- 基盤は、使い手の種類の `list`、`capabilities` のキー、`admit`、セッションを渡さない `escalate` の答えを使い回し、ほかの状態が変わったときにだけ読み直す。使い手の種類は、これらの答えが変わったら `subscribe` で知らせる。
- `sessionClasses` は、使い手の中のセッションの区別（ボットの `main` / `working` / `bot`）。コネクターの `sessions`（4.1）はこの値に照らして検査する。区別 S のセッションは、コネクターが求める区別 R が S 自身か `S.within` にあるときに呼べる。登録のときに、知らない id と循環を断る。
- 使い手の種類を登録すると `TargetKindHandle` が返る。`withdraw(token)` は、その種類の承認待ちの記録だけを消す。無ければ何もしない。
- Workspace の使い手の種類は基盤の中にあるが、同じ `TargetKind` の契約で書く。基盤だけが使える近道は作らない。

### 4.5 作り方（source）

「+」のメニューに並ぶ「足し方」の口。基盤は 2 つを持つ。

```ts
interface ConnectorSource<Input> {
  readonly id: string
  readonly label: ConnectorText
  readonly input: ConnectorInputSchema<Input>
  validate(input: Input, signal: AbortSignal): Promise<SourceCheck>
  build(input: Input, state: SourceState): ConnectorDefinition<unknown> | SourceProblem
}
```

- `catalog`: 入力は「どのコネクターか」だけ。`build` は登録済みの定義をそのまま返す。
- `mcp`: 入力は MCP サーバーの設定（方式、URL かコマンド、認証、呼べるセッションなど。12 章）。`build` は固定したツール一覧（`state`）から定義を作る。
- `state` は作り方が足したものごとに持てる小さな保存場所（MCP の固定したツール一覧、OAuth の発見の結果）。書き込みは基盤の口を通す。秘密は置けない。入力か `state` が変わると、基盤は `build` を呼び直してツールを登録し直す。
- どちらの作り方で作った定義も、そのあとは同じに扱う。足したものの記録には作り方の id と入力だけが残る。
- 作り方を登録する口（`connectorHub.registerSource`）は公開する。MCP の作り方も基盤の中からこの口で登録する。サードパーティーも作り方を足せる（例: OpenAPI の定義から作る）。「+」のメニューは「コネクター」「MCP」を先に、そのあとに登録された作り方を名前の順に並べる。入力の画面は 9.3 の口で足す。

### 4.6 credential の HTTP

- サーバーの決まり `CredentialServerRule` の `asked` は、`default` を任意で持てる。登録のときに、`fixed` の `url` と同じ URL の検査をする。
- サインインの画面は、`default` があればサーバーの入力をその値で埋めて始める。人はこの値を変えられる。送るのは入力にある値だけにする。基盤は、空の入力に `default` を入れない。
- `CredentialRequest` には、`path` か `segments` のどちらか 1 つだけを渡す。`segments` は、サーバーの下のパスを区間の配列で表す。基盤は区間を 1 つずつ `encodeURIComponent` して `/` でつなぐ。
- 区間の空文字と `.` と `..` は断る。`\` を含む区間は、サーバーの URL のパスのベースが `/` のときだけ受け付ける。ベースが `/` なら、区間が解かれてもベースの外に出られない。`/` を含む区間は受け付ける（エンコードされる）。`path` の検査は今までどおり。
- `query` の値は、文字列か文字列の配列にする。配列は、同じ名前を値の数だけ順に付ける。空の配列、文字列でない値、1 つの名前につき 100 個を超える値は断る。

### 4.7 イベント

- コネクターは `events` でイベントの種類（`kinds`）、届け方（`urgency`）、間隔（`intervalMs`）と `poll` を宣言する。
- `poll` は、接続（`connection`）、取り消しの合図（`signal`）、設定の値（`settings`）と、前回のカーソルを受け取る。
- `settings` は、その足したものの値（`base.settings`）に、コネクターの `settings` の項目の既定値を入れ、項目に照らして検査した値である。ツールの実行に渡す設定の値と、足したものの値までは同じに作る。
- ストリームは、足したものとアカウントの組ごとに 1 つで、すべての使い手で共有する。そのため、使い手ごとの設定の上書きは poll に効かない。
- コネクターは `events.inScope(event, settings)` を任意で宣言できる。基盤は、使い手に渡すイベントを 1 件ずつこの関数で確かめ、false のものを渡さない。`settings` は、使い手ごとの上書きを入れた値である。宣言しないコネクターでは、すべてのイベントを渡す。
- `events.read(target, stream, afterSeq, limit)` は、使い手（`target`）の範囲に入るイベントだけを `limit` 件まで返す。`next` は範囲外のイベントも通り過ぎた位置になる。その使い手で足したものがオフなら、何も返さず、位置も進めない。
- 新しいイベントが来たら、購読に `EventBatch`（`target`、`stream`、`records`）を渡す。ほかの使い手の範囲にだけ入るイベントでも、`records` を空にして渡す。購読が既読の位置を進められるようにするため。
- poll が返したイベントのうち、そのとき受け取る使い手のどれの範囲にも入らないものは保存しない。受け取る使い手が分からないときと、範囲の確かめに失敗したときは保存する。
- 範囲の設定を変えても、すでに読み終えた位置より前のイベントは渡し直さない。
- 足したものの設定の値が変わると、基盤はそのストリームの poll を新しい値でやり直す。保存したカーソルはそのまま渡す。設定が変わっても、使い手ごとの上書きや権限を変えただけなら、poll をやり直さない。
- 前の設定で作ったカーソルをどう扱うかは、コネクターが決める。カーソルの中に項目ごとの状態を入れてもよい。

### 4.8 候補から選ぶ設定

- 設定の種類 `picks` は、外のもの（ルーム、チャンネルなど）を選ぶ。値は `{ mode, level, picks }` で、`mode` は `all`（すべて）か `picked`（選んだものだけ）。`picks` の 1 件は `id`、`level`、選んだときの名前 `name` を持つ。`mode` を `all` に変えても `picks` は残す。
- `level` は項目が `levels` で宣言する段階で、1 件ごとに決める。`mode` が `all` のときは、値の `level` を全体に使う。新しく選んだものには、項目の既定値の `level` を付ける。
- エージェントには変えさせない（`agent.change` は `never` だけ）。
- 候補は、コネクターが `settingChoices[key].load({ connection, signal })` で返す。画面を開いたときに、その画面のアカウントごとに読む。1 つのアカウントにつき 60 秒で打ち切る。失敗したアカウントは理由を出し、ほかのアカウントの候補はそのまま使える。
- 候補を読めないときも、`idPattern` に合う ID を検索欄に書けば追加できる。候補の名前が重なるときは ID も出す。
- ほかの項目は `onlyWhenPicked` で `picks` の項目の key を指せる。その項目の `mode` が `picked` のときだけ、画面に出す。
- コネクターは `upgradeSettings(settings, base)` で、保存してある古い設定を新しい形に直せる。基盤は、登録などで状態が変わるたびに確かめ、変わるものだけを保存する。上書きには、直す前の全体の値を `base` で渡す。直した値が検査に通らなければ保存せず、警告を出す。直るまで、そのコネクターは古い値のままで、読めない値なら動かない。

## 5. 足したもの、置き場所、有効化

### 5.1 足したものの記録

```ts
interface ConnectorEntry {
  readonly id: string
  readonly source: { readonly id: string; readonly input: ConnectorJson }
  readonly scope: ConnectorScope
  readonly base: EntryValues
  readonly initially: Readonly<Record<string, boolean>>
  readonly createdAt: number
}

interface EntryValues {
  readonly accounts: readonly string[]
  readonly settings: ConnectorSettingValues
  readonly permissions: Readonly<Record<string, Permission>>
}

interface TargetOverride {
  readonly enabled?: boolean
  readonly accounts?: readonly string[]
  readonly settings?: ConnectorSettingValues
  readonly permissions?: Readonly<Record<string, PermissionOverride>>
}

type ConnectorScope =
  | { readonly kind: "global" }
  | { readonly kind: "target"; readonly target: TargetRef }
```

- `id` は基盤が作る id で、変わらない。使い手ごとの上書きはこの id に付く。
- `source` は作り方（4.5）とその入力。カタログなら `{ id: "catalog", input: { connector: "gmail" } }`、MCP なら `{ id: "mcp", input: <サーバーの設定> }`。
- `base` は足したものの値（アカウント、設定値、既定の権限）。どの使い手でも、上書きが無ければこの値を使う。MCP の「足すときにツールごとに人が決める既定の権限」は `base.permissions` に入る。
- `initially` は全体の置き場所のものだけが持つ。使い手の種類ごとに、上書きが無いときオンかオフか（例 `{ workspace: true, bot: false }`）。
- `TargetOverride` は使い手 × 足したものごとに 1 つ。書いた項目だけが `base` を上書きする。権限の上書きはツールごと、またはツール × アカウントごと（今の「× 接続」）。

### 5.2 置き場所

| 置き場所 | どこに属するか             | どこから見えるか | 初めの状態                                 |
| -------- | -------------------------- | ---------------- | ------------------------------------------ |
| 全体     | DSH                        | すべての使い手   | `initially` の値。使い手ごとに上書きできる |
| 使い手   | ある Workspace、あるボット | その使い手だけ   | オン。オフにもできる                       |

- 「すべての Workspace で元からオン」は、全体に足して `initially.workspace = true` にすることで表す。Workspace ごとのオフは、その Workspace の上書きに書く。
- 置き場所はこの 2 つだけにする。DSH の Workspace はプロジェクトのディレクトリ 1 つに対応するので、プロジェクトごとのコネクターは Workspace の置き場所で表す。リポジトリの中のファイルで共有する置き場所（Claude Code の `.mcp.json` のようなもの）は作らない。
- 使い手の置き場所は、使い手の種類が `ownsScope` のときだけ作れる。使い手が消えたら、その置き場所のものと、その使い手の上書きを消す（今の「Workspace が消えたら記録を消す」と同じ）。

### 5.3 重なり

- 1 つの使い手から見える足したもののあいだで、定義の `id`（ツール名の接頭辞）は重ならない。作り方は問わない（MCP サーバーの id が `gmail` なら、そこから見える場所には Gmail を足せない）。
- 足すときに検査する。全体に足そうとしたものが、ある使い手の置き場所にすでにあるなら断り、その使い手を示す。画面は「全体に移す」（使い手の置き場所のものを全体に移し、その使い手での値を上書きとして残す）を出す。

### 5.4 有効かどうかの解決

使い手 T で足したもの E が有効かどうかは、次の順で決める。

1. E が T から見えないなら無効。
2. T の上書きに `enabled` があれば、その値。
3. E が全体の置き場所なら `E.initially[T の使い手の種類]`。無ければオフ。
4. それ以外（使い手の置き場所）ならオン。

有効にできるかの検査（保存は 1 本ずつ順に行い、その中で検査する。今の `connectorSwitchBlock` と同じ考え方）:

- 定義がある（カタログなら登録されている、MCP なら `build` が問題を返していない）。
- T が `requires.capabilities` と `requires.targetKinds` を満たす。
- `requires.connectors` のものが T で有効（今の requires の規則のまま。連鎖してオン・オフしない）。
- 使い手の種類の `admit` が断らない。

全体のものの `initially` を変えても、上の検査に通らない使い手ではオンにならず、その理由が使い手の一覧に出る（例: ボットでしか動かないデスクトップを Workspace でオンにする）。

### 5.5 アカウント

- 使うアカウントは、T の上書きの `accounts`、無ければ `base.accounts`。ツールの `account` 引数はこの中から選ぶ。
- 今の「使い手 × アカウント」の割り当て（`grants`、`workspace_grants`）は、この上書きに置き換える。全体の Gmail を個人のアカウントで足し、ある Workspace だけ仕事のアカウントにする、という使い方ができる。

### 5.6 権限

使い手 T、足したもの E、ツール t、アカウント c のときの権限は、次の順で最初に見つかったもの。

1. T の上書きの t × c
2. T の上書きの t
3. `E.base.permissions[t]`
4. 定義のツールの既定（`byTargetKind[T の種類]`、無ければ `default`）

そのあと使い手の種類の `escalate` が強めることがある。Allow / Ask / Disallow の意味と、Disallow と無効のツールを見せないことは今のまま。

## 6. 実行

今の bot-core の実行（`host/connectors/execution.ts`、`runs.ts`、`exclusive.ts`、`images.ts`、`preview.ts`、`arguments.ts`）を基盤に移す。

1. 呼んだ Agent から使い手を求める（`surface: "host"` は `targetOfAgent`、`self` は使い手の種類が渡す）。
2. 有効か、セッションの区別に合うか、権限、アカウントを確かめる。
3. Allow なら実行する。Ask なら使い手の種類の承認の方法（6.1）に渡す。Disallow なら断る。
4. `exclusive` は 使い手 × コネクター × キーで直列化する。
5. 結果（`text` / `data` / `images`）の切り詰めと画像の扱いは今のまま。

### 6.1 承認の方法

```ts
type ApprovalStrategy =
  | { readonly kind: "inline" }
  | { readonly kind: "deferred"; readonly broker: ApprovalBroker }

interface ApprovalBroker {
  submit(call: PendingCall): Promise<DeferredReply>
}

interface PendingCall {
  readonly token: ApprovalToken
  readonly target: TargetRef
  readonly entry: ConnectorEntryView
  readonly tool: string
  readonly args: ConnectorJson
  readonly connection?: ConnectorConnectionInfo
  readonly preview: ConnectorPreview
  readonly snapshot?: ConnectorJson
  readonly caller?: CallerView
}
```

- `inline`: 基盤がそのセッションで DSH の `approval` サービスに聞く（今の Workspace の第 2 段階）。承認カードに引数を出す仕組み（`conversation.approval.detail`）も基盤に移す。
- `deferred`: 使い手の種類のプラグインが待ちを保存し、人に見せ、後で決める（今のボットの台帳、Web のトレイ、Discord のカード）。決まったら `connectorHub.runApproved(token, decision)` を呼ぶ。基盤は、コネクター・ツール・アカウント（`pinned`）を引き直し、`recheck` と `execute` を走らせて結果を返す。台帳と通知は dsh-bots が持ち、基盤は持たない。
- `token` は、どのコネクターのどのツールをどのアカウントで呼んだかを基盤が検証できる値にする（使い手の種類のプラグインが作り替えられない）。

## 7. ツールの見せ方とセッション

- Workspace（`surface: "host"`）: 今の `host/workspace-connectors/` を基盤に移す。サブエージェントは親をたどる。ボットが管理するセッションも、その Workspace の設定がそのまま効く（今のまま）。
- ボット（`surface: "self"`）: bot-core の行 `env-bot-core-connectors` が `connectorHub.surface({ kind: "bot", id })` を購読し、ボットの範囲に登録する。セッションの区別（`main` / `working` / `bot`）による出し分けは bot-core が持つ。
- イベントのツール（`<id>_events_list` / `_events_ack`）と `connector_pending_list` / `_cancel` はボットだけの機能なので、bot-core が自分で足す（8 章）。
- `<id>_accounts` は基盤が足す（使い手によらない）。

## 8. ボットに寄っていた機能の行き先

| 機能                                                   | 行き先                                                                           | 理由                                                                    |
| ------------------------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 準備、常駐リソース、準備状態、`requires.connectors`    | 基盤                                                                             | Workspace でもローカルの MCP などで要る。環境の世代は使い手の種類が渡す |
| VM の口（exec / readFile / writeFile）、スペックの下限 | dsh-bots（能力 `bot.environment`、`admit`。spawn は基盤の `process` として渡す） | ボットだけのもの                                                        |
| ログイン（`vault`）                                    | dsh-bots（能力 `bot.vault`）                                                     | ボットだけのもの                                                        |
| パネルと stream（デスクトップの画面）                  | 基盤が stream の Remote と枠を持ち、出す場所は使い手の種類の画面が決める         | コネクターは使い手を知らずにパネルを宣言できる                          |
| イベント（poll、カーソル、記録）                       | 基盤が poll とカーソルと記録を持ち、購読の口を出す                               | コネクターの宣言は使い手によらない                                      |
| イベントの届け方（notify / queue、heartbeat、Main）    | bot-core（購読する側）                                                           | Main はボットだけ                                                       |
| 承認の台帳、Main への通知、トレイ、Discord のカード    | dsh-bots（`deferred` の broker）                                                 | 6.1                                                                     |
| 送信元ポリシー                                         | 既定のコネクターのメールの部品                                                   | メールのコネクターだけが使う。問い合わせは 8.1                          |
| ボットを作るときのコネクター（`workstation`）          | dsh-bots                                                                         | 9.4                                                                     |

### 8.1 人への問い合わせ

送信元ポリシーの問い合わせは、承認とは別に「人に選んでもらう」もの。基盤に汎用の「問い合わせ」（題、本文、選択肢、期限、決まったときの処理）を置き、送信元ポリシーはそれを使う。届ける先は「問い合わせの面」として登録する（Web の基盤の画面、dsh-bots の Discord / Matrix）。こうすると Discord は送信元ポリシーを知らずに、選択肢のカードを出すだけでよい。

## 9. 画面

### 9.1 入口

- DSH 全体の設定に「コネクター」を足す（スロットは実装の前に確かめる）。中身は「全体」と「Workspace」の 2 つ。
- 一覧は、作り方で分けずに 1 つに並べる。行はアイコン（MCP は既定のアイコン）、名前、`meta`（MCP なら URL かコマンド）、スイッチ。
- Workspace のページ: その Workspace から見えるものを、置き場所ごとのグループ（全体 / この Workspace）で並べる。全体のものはスイッチで上書きし、上書きしているときは「全体の値に戻す」を出す。
- 何も足していなければ一覧は空。

### 9.2 足す流れ

1. 右上の「+」→ メニュー「コネクター」「MCP」（作り方の一覧。4.5）。
2. 「コネクター」: 登録済みのコネクターの一覧（アイコン、名前、説明、どのプラグインか）。
   - この場所から見える範囲にもう足してあるものは「追加済み」で、押せない。
   - この使い手が `requires` を満たせないものは押せず、理由を出す（Workspace のページではデスクトップなど）。
3. 「MCP」: 名前、id、方式（HTTP / stdio）、方式ごとの欄、認証、呼べるセッション。「ツールを読み込む」でツールを読み、ツールごとに既定の権限を決める（12 章）。
4. どちらも、続けて置き場所（この Workspace / 全体。全体なら Workspace とボットでの初めのオン・オフ）とアカウント（要るとき。その場でサインインもできる）を選び、保存する。
5. 保存したあとは、どちらも同じ詳細ページ（オン・オフ、アカウント、設定、ツールの権限、準備状態）を開く。

### 9.3 画面を足す口

- 作り方は、足す流れの入力の画面（keyed Slot `connectorHub.source.input`、キーは作り方の id）を登録する。MCP の入力とツールの読み込みはこれを使う。カタログの一覧も、同じ口で基盤が登録する。
- コネクターと作り方は、詳細ページの節（keyed Slot `connectorHub.entry.section`、キーはコネクターの id か作り方の id）を登録できる。MCP のツールの固定と変わったときの受け入れ、Gmail の送信元ポリシーはこれを使う。
- 既定のコネクターもこの口だけを使う。基盤の画面はコネクターの id で分岐しない。

### 9.4 ボットの画面

- bot-core のボットの設定の「コネクター」欄は、基盤が出す使い手のページの部品（`@loutres/dsh-connectors/client` の export）に `{ kind: "bot", id }` を渡して描く。Workspace と同じ見た目と操作になる。
- ボットを作るときの「デスクトップとブラウザを有効にする」は bot-core が持ち、オンならそのボットの置き場所に `desktop` と `browser` を足す（基盤の公開の口で）。基盤に作成時のオプションの仕組みは置かない。

## 10. 既存のデータの移行

移行は bot-core が行う。古い保存の形を知っているのは bot-core だけで、基盤に古い形を持ち込まないため。

| 今                                                              | 新しい形                                                                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| ボットか Workspace で 1 回でも有効にしたコネクター              | 全体に足したもの（`initially` はすべてオフ）                                             |
| ボット × コネクターの有効化・設定値・権限                       | そのボットの上書き（`enabled: true` と設定値・権限）                                     |
| ボットへのアカウントの割り当て（`grants`）                      | そのボットの上書きの `accounts`                                                          |
| Workspace × コネクターの有効化・割り当て・権限（`workspace_*`） | その Workspace の上書き                                                                  |
| MCP サーバーの定義（`dsh_bot_mcp.servers`）                     | 全体に足した MCP（`initially` はすべてオフ、今それを有効にしている使い手は上書きでオン） |
| デスクトップとブラウザ                                          | 有効にしているボットの置き場所に足したもの（9.4 と同じ形）                               |
| アカウント、トークン、OAuth のクライアント、送信元ポリシー      | 基盤と既定のコネクターの保存に写す。秘密は `ctx.credentials` の中で写す                  |
| 承認待ちの action                                               | bot-core の台帳のまま（台帳は dsh-bots が持ち続ける）。`token` は移行のときに作り直す    |

- 今の「使い手 × コネクター」の記録は、「全体に足したもの + 使い手の上書き」にそのまま写せる。値を足したり変えたりしないので、ボットと Workspace の動きは移行の前と同じになる。
- 移行は基盤の `connectorHub.imports` の口を通す。1 回だけ走り、印を残す（何度起動しても同じ結果）。
- 古い保存は消さずに残し、読むだけにする。問題があれば戻せるように、次の版まで残す。
- 基盤を先に使っていて、同じコネクターがすでに全体にあるときは、その全体の値は変えず、使い手の上書きだけを写す。同じものがある使い手の置き場所にあるときは、その使い手の分は写さない。どちらも、何をしたかをログと dsh-bots の設定に出す。

## 11. 同梱と共存

- `@loutres/dsh-bots` は `dependencies` に基盤と既定のコネクターを入れ、`cordis.patch.yml` で両方の行を `insert` する（今の bot-core と同じ形）。行の id は、基盤と既定のコネクターのそれぞれの bundle が足す id と同じにする。DSH は 1 つの id に 1 行しか持たないので、先に基盤を入れていた人が dsh-bots を入れても 1 回しか読み込まれない。
- 既存のユーザーは `@loutres/dsh-bots` を上げるだけでよい。基盤と既定のコネクターは自動で入り、移行も起動時に走る。
- 基盤は `connectorHub.contract`（契約の版、semver）を出す。dsh-bots と既定のコネクターは読み込み時に範囲を確かめ、合わなければ理由を出して止まる（古い版で動かそうとしない）。
- 2 つの bundle が別の版の基盤を持ち込んだとき、どちらの行が読み込まれるかは実装の前に確かめる（確かめていない）。
- 基盤は別のリポジトリから npm で出すので、dsh-bots の `dependencies` は版の範囲で書く（2.1）。dsh-bots を出す前に、その範囲の基盤が npm にあることを出し方の検査で確かめる。

## 12. MCP

- 基盤の `@loutres/dsh-connectors/mcp` に MCP のクライアント（JSON-RPC、初期化、`tools/list`、`tools/call`、取り消し、stdio と Streamable HTTP、スキーマの変換）と、MCP サーバーを 1 つのコネクターの定義にする部品を置く。今の bot-core の `src/mcp` と dsh-bots の `connector-mcp` を移す。
- 部品は 2 通りに使う。
  - 作り方 `mcp`（4.5）: 人が「+」→「MCP」で入力した設定から定義を作る。
  - `mcpConnector(options)`: サードパーティーが、サーバーを固定したコネクターを登録するための補助（例 `mcpConnector({ id: "github", transport: { kind: "http", url: "…" }, auth: { kind: "oauth" } })`）。これは「+」→「コネクター」の一覧に Gmail と並んで出る。MCP サーバーがあるサービスなら、専用のツールを書かずにコネクターを 1 つ足せる。
- 入力の項目は今の `McpServerDefinition` のうち、`state` と `tools` 以外（id、名前、方式、認証、呼べるセッション）。ツール一覧の固定、`changed`、使えないツール、結果の扱いなど、bot-connector-mcp.md の決まりは部品に移す。固定したツール一覧は作り方の `state` に置く。`dsh_bot_mcp` は無くなる。
- stdio の MCP は要る能力に `process` を書く。どこで動くかは 12.1。

### 12.1 stdio の MCP が動く場所

- 同じ stdio の MCP でも、Workspace では Host で、ボットではそのボットの VM の中で動く（4.3 の `process`）。ボットで動かすときは今のとおり（VM の bot ユーザー、`setup` は準備で走らせる）。
- ボットの置き場所に足した stdio の MCP は、ボットからしか見えないので、Host では動かない。
- Host で動かすときの決まり:
  - Host のプロセスは人の権限で、サンドボックスの外で動く。DSH のサンドボックスはセッションごとのポリシーで包むが、MCP サーバーのプロセスはセッションをまたいで使い回すため、包むポリシーを 1 つに決められない（DSH 本体の MCP manager も同じ扱い）。
  - そのため、Host で動かす前に人に確かめる。確かめるのは、stdio の MCP を足すとき、コマンド・引数・環境変数・作業ディレクトリを変えたとき。確認は「足したもの × その 4 つの digest」ごとに 1 回で、Workspace ごとには聞き直さない。確かめていない間は、Workspace での準備状態を `unavailable`（理由つき）にし、プロセスを起動しない。
  - 作業ディレクトリは、その Workspace のディレクトリ。入力の `cwd` が相対パスなら、その下にする。
  - プロセスは Workspace × アカウントごとに 1 つ持つ（常駐リソース。今の VM の stdio と同じ）。
  - `setup` は Host では走らせない。入力の画面で、`setup` はボットの VM でだけ走ることを出す。
  - アカウントごとの環境変数（`accountEnv`）は、Host でも VM と同じく環境変数として渡し、出力から伏せる。

## 13. 段階

1. 新しいリポジトリを作り、lint・テスト・出し方を用意する（2.1）。
2. 契約の型と、基盤の骨組み（コネクター・作り方・使い手の種類・足したもの・置き場所・上書き・有効化の解決）。テストで、偽のコネクターと偽の使い手の種類だけを使って全部の規則を確かめる。
3. 実行・権限・`inline` の承認・Workspace の使い手・アカウント・`process`（Host）を bot-core から基盤へ移す。画面（全体と Workspace、「+」とカタログ）。
4. 既定のコネクターを作り、Gmail などを移す。送信元ポリシーと問い合わせ。
5. MCP（作り方 `mcp`、`mcpConnector`、Host の stdio）。ここまでで基盤と既定のコネクターを単独で出せる。
6. dsh-bots で、bot-core を使い手の種類 `bot` として基盤の上に載せ替える（`surface: "self"`、`deferred`、能力、VM の `process`、イベントの購読）。デスクトップとブラウザを載せ替える。移行（10 章）。
7. 古い保存と互換のコードを消す。

段階 6 が終わるまで、dsh-bots は出さない。基盤と既定のコネクターは段階 5 のあとに出してよい（dsh-bots を使わない人がそれだけで使える）。

## 決めたこと（2026-12-22）

- 「+」は「コネクター」と「MCP」。足したコネクターと足した MCP は同じに扱う（1 章、4.5、9.2）。
- 置き場所は全体と使い手（Workspace、ボット）の 2 つ。プロジェクトの置き場所は作らない（5.2）。
- 作り方を登録する口は公開し、サードパーティーも「+」の足し方を足せる（4.5）。
- Workspace で Host の stdio の MCP を動かしてよい。ボットで動かすときは今のとおり VM の中（12.1）。
- 基盤と既定のコネクターは新しいリポジトリ `1outres/dsh-connectors` に置き、2 つのパッケージにする（2.1）。
- Host の stdio の MCP は、確認を挟んだうえでサンドボックスの外で動かす（12.1）。
- 1 つのコネクターは、1 つの使い手から見える範囲に 1 回だけ足せる。複数のアカウントは `account` 引数で使い分ける（1 章、5.3）。
- DSH 本体の実験的な Connectors タブとは別のものとして作る。DSH の MCP の行は取り込まない。

## 決めたこと（2026-12-28）

- `asked` のサーバーは `default` を持てる。画面はその値で始まり、基盤は空の入力を補わない（4.6）。
- credential の HTTP の `query` は同じ名前の値を複数受け取れる。1 つの名前につき 100 個まで（4.6）。
- credential の HTTP のパスは、`path` か `segments` で渡す。区間は基盤がエンコードし、空と `.` と `..` と、ルート以外のサーバーでの `\` を断る（4.6）。
- イベントの poll は、足したものの設定の値を受け取る。使い手ごとの設定の上書きは使わない（4.7）。使い手ごとに絞るときは `events.inScope` を使う（2026-12-30 に追加）。
- 足したものの設定の値が変わったら、ストリームの poll をやり直す。カーソルは残す（4.7）。
