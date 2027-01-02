import type { ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import matrixSvg from "../../../rows/matrix/icon.svg"
import { svgIcon } from "../../kit/icons"
import type { MatrixAccess } from "./access"
import { matrixRoomChoices } from "./choices"
import { matrixEvents } from "./events"
import { MATRIX_PROVIDER } from "./provider"
import { MATRIX_SETTINGS, ROOMS_SETTING } from "./settings"
import { mediaTools } from "./tools/media"
import { messageTools } from "./tools/messages"
import { readingTools } from "./tools/reading"
import { roomTools } from "./tools/rooms"
import { upgradeMatrixSettings } from "./upgrade"

export const MATRIX_CONNECTOR = "matrix"

export interface MatrixConnectorOptions {
  readonly maxUploadBytes: number
  readonly maxDownloadBytes: number
  readonly now: () => number
  readonly newId: () => string
}

export function matrixConnector(
  options: MatrixConnectorOptions,
): ConnectorDefinition<MatrixAccess, undefined> {
  return {
    id: MATRIX_CONNECTOR,
    name: { en: "Matrix" },
    description: {
      en: "Read Matrix rooms, threads, members and profiles, and search messages with the connected accounts. Sending messages and files, editing, redacting, reacting, joining and leaving rooms, and creating rooms and direct chats ask you first. End-to-end encrypted rooms are listed, but their messages are not read or sent as events.",
      ja: "接続した Matrix アカウントで、ルーム、スレッド、メンバー、プロフィールを読み、メッセージを検索します。メッセージとファイルの送信、編集、削除、リアクション、ルームの参加と退出、ルームと DM の作成は先に確認します。エンドツーエンド暗号化のルームは一覧に出しますが、メッセージは読みませんし、イベントにもしません。",
    },
    icon: svgIcon(matrixSvg),
    settings: MATRIX_SETTINGS,
    settingChoices: { [ROOMS_SETTING.key]: matrixRoomChoices },
    upgradeSettings: upgradeMatrixSettings,
    sessions: { bot: "main" },
    accounts: { kind: "credential", provider: MATRIX_PROVIDER },
    tools: [
      ...readingTools(),
      ...messageTools({ newId: options.newId }),
      ...mediaTools({
        maxUploadBytes: options.maxUploadBytes,
        maxDownloadBytes: options.maxDownloadBytes,
        newId: options.newId,
      }),
      ...roomTools(),
    ],
    events: matrixEvents({ now: options.now }),
  }
}
