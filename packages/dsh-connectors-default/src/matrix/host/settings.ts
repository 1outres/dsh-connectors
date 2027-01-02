import type { PicksSettingField, ToggleSettingField } from "@loutres/dsh-connectors/contract"

export const MENTIONS = "mentions"
export const EVERY_MESSAGE = "all"

export type RoomLevel = typeof MENTIONS | typeof EVERY_MESSAGE

export const MAX_ROOMS = 300

export const ROOMS_SETTING: PicksSettingField<"rooms"> = {
  key: "rooms",
  kind: "picks",
  label: { en: "Rooms", ja: "対象のルーム" },
  description: {
    en: "The Matrix rooms the tools and events may use. For each room, choose if only mentions and replies in your threads are sent as events, or every message. Direct messages are always sent.",
    ja: "ツールとイベントの対象にする Matrix のルームです。メンションと関わっているスレッドの返信だけを知らせるか、すべての発言を知らせるかを、ルームごとに選べます。DM の発言はいつも知らせます。",
  },
  levels: [
    { value: MENTIONS, label: { en: "Mentions and replies", ja: "メンションと返信" } },
    { value: EVERY_MESSAGE, label: { en: "Every message", ja: "すべての発言" } },
  ],
  idPattern: "![^\\s,]+",
  maxPicks: MAX_ROOMS,
  texts: {
    all: { en: "Every room", ja: "すべてのルーム" },
    picked: { en: "Picked rooms", ja: "選んだルームだけ" },
    add: { en: "Add rooms", ja: "ルームを追加" },
    search: { en: "Search by name, alias or room ID", ja: "名前、別名、ルーム ID で検索" },
    none: {
      en: "No room is picked, so only what you turn on below can be used.",
      ja: "ルームが選ばれていません。下でオンにしたもの以外は使えません。",
    },
    missing: {
      en: "The account is not in this room.",
      ja: "アカウントはこのルームに参加していません。",
    },
  },
  default: { mode: "all", level: MENTIONS, picks: [] },
  agent: {
    note: "The owner picks the Matrix rooms this connector may use and which messages are sent as events.",
    change: "never",
  },
}

export const DIRECT_SETTING: ToggleSettingField<"directRooms"> = {
  key: "directRooms",
  kind: "toggle",
  label: { en: "Also use direct chats", ja: "DM も対象にする" },
  description: {
    en: "Use every direct chat of the account in addition to the picked rooms.",
    ja: "選んだルームに加えて、アカウントのすべての DM を対象にします。",
  },
  default: false,
  onlyWhenPicked: ROOMS_SETTING.key,
  agent: {
    note: "The owner decides if direct chats can be used when rooms are picked.",
    change: "never",
  },
}

export const INVITES_SETTING: ToggleSettingField<"invites"> = {
  key: "invites",
  kind: "toggle",
  label: { en: "Also use invites and new rooms", ja: "招待と新しいルームも対象にする" },
  description: {
    en: "Send events for invites to other rooms, and let the tools join and make rooms. Add a new room above to read and write in it.",
    ja: "選んでいないルームへの招待を知らせ、ルームへの参加と作成をできるようにします。新しいルームを読み書きするには、上の一覧に追加してください。",
  },
  default: false,
  onlyWhenPicked: ROOMS_SETTING.key,
  agent: {
    note: "The owner decides if other rooms can be joined or made when rooms are picked.",
    change: "never",
  },
}

export const MATRIX_SETTINGS = [ROOMS_SETTING, DIRECT_SETTING, INVITES_SETTING] as const
