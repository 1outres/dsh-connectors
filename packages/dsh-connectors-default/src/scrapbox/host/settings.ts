import type { TextSettingField } from "@loutres/dsh-connectors/contract"

export const PROJECTS_SETTING: TextSettingField<"projects"> = {
  key: "projects",
  kind: "text",
  label: { en: "Projects", ja: "プロジェクト" },
  description: {
    en: "The Cosense project names this connector may use, separated by commas. Example: help-jp, my-project.",
    ja: "このコネクターが使う Cosense のプロジェクト名を、カンマで区切って書きます。例: help-jp, my-project。",
  },
  maxLength: 4096,
  pattern: "^[A-Za-z0-9_-]{3,32}(?:[\\s,]+[A-Za-z0-9_-]{3,32})*$",
  default: "",
  agent: {
    note: "The owner picks the Cosense projects this connector may use.",
    change: "never",
  },
}
