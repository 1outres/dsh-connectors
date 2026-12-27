import type { ConnectorPreviewField } from "@loutres/dsh-connectors/contract"

const LINEAR_URL = /https:\/\/linear\.app\/[^\s<>()]+/g

export function linearMentions(text: string | undefined): readonly string[] {
  if (text === undefined) return []
  const found = [...text.matchAll(LINEAR_URL)].map((match) => match[0].replace(/[.,;:!?]+$/, ""))
  return [...new Set(found)]
}

export function mentionFields(text: string | undefined): ConnectorPreviewField[] {
  const mentions = linearMentions(text)
  if (mentions.length === 0) return []
  return [{ label: "Mentions (notified)", value: mentions.join(", ") }]
}
