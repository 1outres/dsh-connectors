import type { TextSettingField } from "@loutres/dsh-connectors/contract"
import { WATCHED_PAGES_PATTERN } from "./model/watch"

export const PAGES_SETTING: TextSettingField<"pages"> = {
  key: "pages",
  kind: "text",
  label: { en: "Watched pages", ja: "見張るページ" },
  description: {
    en: "The Notion pages whose comments this connector watches. List page IDs or page URLs, separated by commas or new lines. Events use this setting for every target; a target's override does not change them. With no pages, no comment events are sent.",
    ja: "このコネクターがコメントを見張る Notion のページです。ページの ID か URL を、カンマか改行で区切って書きます。イベントはすべての使い手でこの設定を使い、使い手ごとの上書きは効きません。空ならコメントのイベントは届きません。",
  },
  maxLength: 4096,
  pattern: WATCHED_PAGES_PATTERN,
  default: "",
  agent: {
    note: "The owner picks the Notion pages whose comments this connector watches.",
    change: "never",
  },
}
