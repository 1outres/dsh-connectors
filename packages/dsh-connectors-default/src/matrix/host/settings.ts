import type { TextSettingField, ToggleSettingField } from "@loutres/dsh-connectors/contract"

export const ROOMS_SETTING: TextSettingField<"rooms"> = {
  key: "rooms",
  kind: "text",
  label: { en: "Rooms", ja: "対象のルーム" },
  description: {
    en: "The Matrix rooms the tools and events may use, as room ids separated by commas or spaces. Example: !abc:example.org, !def:example.org. Newer rooms have ids without a server name, such as !abc. A room id is in the room settings of your client, under Advanced. When this is empty, every room of the account can be used.",
    ja: "ツールとイベントの対象にする Matrix のルームを、ルーム ID で書きます。カンマか空白で区切ります。例: !abc:example.org, !def:example.org。新しいルームの ID には、!abc のようにサーバー名が付きません。ルーム ID は、クライアントのルーム設定の「詳細」などにあります。空なら、アカウントのすべてのルームが対象です。",
  },
  maxLength: 4096,
  pattern: "![^\\s,]+(?:[\\s,]+![^\\s,]+)*",
  default: "",
  agent: {
    note: "The owner picks the Matrix rooms this connector may use. Empty means every room.",
    change: "never",
  },
}

export const DIRECT_SETTING: ToggleSettingField<"directRooms"> = {
  key: "directRooms",
  kind: "toggle",
  label: { en: "Also use direct chats", ja: "DM も対象にする" },
  description: {
    en: "Use every direct chat of the account in addition to the rooms above. This has an effect only when rooms are set.",
    ja: "上のルームに加えて、アカウントのすべての DM を対象にします。「対象のルーム」を書いたときだけ効きます。",
  },
  default: false,
  agent: {
    note: "The owner decides if direct chats can be used when rooms are set.",
    change: "never",
  },
}

export const INVITES_SETTING: ToggleSettingField<"invites"> = {
  key: "invites",
  kind: "toggle",
  label: { en: "Also use invites and new rooms", ja: "招待と新しいルームも対象にする" },
  description: {
    en: "Send events for invites to other rooms, and let the tools join and make other rooms. A room joined this way can be read and written only after you add it above. This has an effect only when rooms are set.",
    ja: "上にないルームへの招待をイベントで知らせ、ほかのルームへの参加と、ルームの作成をできるようにします。参加したルームを読み書きするには、上の「対象のルーム」に足してください。「対象のルーム」を書いたときだけ効きます。",
  },
  default: false,
  agent: {
    note: "The owner decides if other rooms can be joined or made when rooms are set.",
    change: "never",
  },
}

export const MESSAGES_SETTING: ToggleSettingField<"allMessages"> = {
  key: "allMessages",
  kind: "toggle",
  label: { en: "Send every message as an event", ja: "すべての発言も届ける" },
  description: {
    en: "Send an event for every message in the rooms this connector may use, not only for mentions, direct messages and replies in your threads. Busy rooms send many events, and a bot that is told of each one uses its model more often.",
    ja: "メンション、DM、関わっているスレッドの返信だけでなく、対象のルームのすべての発言をイベントで知らせます。発言の多いルームではイベントも多くなり、そのたびに知らせる設定のボットは、モデルを使う回数が増えます。",
  },
  default: false,
  agent: {
    note: "The owner decides if every message of the rooms is sent as an event.",
    change: "never",
  },
}

export const MATRIX_SETTINGS = [
  ROOMS_SETTING,
  DIRECT_SETTING,
  INVITES_SETTING,
  MESSAGES_SETTING,
] as const
