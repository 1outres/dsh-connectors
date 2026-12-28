import type { TextSettingField } from "@loutres/dsh-connectors/contract"

export const PROJECTS_SETTING: TextSettingField<"projects"> = {
  key: "projects",
  kind: "text",
  label: { en: "Projects", ja: "プロジェクト" },
  description: {
    en: "The Cosense projects this connector's tools and events use, separated by commas. Example: help-jp, my-project. Events use this setting for every target; a target's override does not change them. With no projects, tools do not work and no events are sent.",
    ja: "このコネクターのツールとイベントが使う Cosense のプロジェクト名を、カンマで区切って書きます。例: help-jp, my-project。イベントはすべての使い手でこの設定を使い、使い手ごとの上書きは効きません。空ならツールは動かず、イベントも届きません。",
  },
  maxLength: 4096,
  pattern: "^[A-Za-z0-9_-]{3,32}(?:[\\s,]+[A-Za-z0-9_-]{3,32})*$",
  default: "",
  agent: {
    note: "The owner picks the Cosense projects this connector may use.",
    change: "never",
  },
}
