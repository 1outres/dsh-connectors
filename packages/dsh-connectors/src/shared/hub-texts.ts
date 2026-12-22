import type {
  CapabilityKey,
  ConnectorText,
  EntryBlock,
  EntryRefusal,
  SwitchRefusal,
  TargetRef,
} from "../contract"

export interface TextLabels {
  kind(kindId: string): ConnectorText
  connector(connectorId: string): ConnectorText
  target(target: TargetRef): string
}

const CAPABILITY_TEXT: Readonly<Record<string, ConnectorText>> = {
  "files.read": { en: "reading files", ja: "ファイルを読むこと" },
  "files.write": { en: "writing files", ja: "ファイルを書くこと" },
  process: { en: "running programs", ja: "プログラムを動かすこと" },
}

type Language = "en" | "ja"

const inLanguage = (text: ConnectorText, language: Language): string =>
  language === "ja" ? (text.ja ?? text.en) : text.en

function joined(texts: readonly ConnectorText[], language: Language): string {
  return texts.map((text) => inLanguage(text, language)).join(language === "ja" ? "、" : ", ")
}

function both(make: (language: Language) => string): ConnectorText {
  return { en: make("en"), ja: make("ja") }
}

export function capabilityText(key: CapabilityKey): ConnectorText {
  return CAPABILITY_TEXT[key] ?? { en: key }
}

export function blockText(block: EntryBlock, labels: TextLabels): ConnectorText {
  switch (block.kind) {
    case "source-missing":
      return both((l) =>
        l === "en"
          ? `The plugin that adds "${block.source}" entries is not installed.`
          : `「${block.source}」を足すプラグインが入っていません。`,
      )
    case "build-problem":
      return block.problem
    case "target-kind": {
      const kinds = block.allowed.map((id) => labels.kind(id))
      return both((l) =>
        l === "en" ? `Works only in: ${joined(kinds, l)}.` : `${joined(kinds, l)}でだけ使えます。`,
      )
    }
    case "capabilities": {
      const missing = block.missing.map(capabilityText)
      return both((l) =>
        l === "en"
          ? `Needs ${joined(missing, l)}, which this place does not allow.`
          : `${joined(missing, l)}が要りますが、ここではできません。`,
      )
    }
    case "requirements-missing": {
      const names = block.connectors.map((id) => labels.connector(id))
      return both((l) =>
        l === "en"
          ? `Needs ${joined(names, l)}; add it here first.`
          : `${joined(names, l)}が要ります。先にここへ足してください。`,
      )
    }
    case "requirements-off": {
      const names = block.connectors.map((id) => labels.connector(id))
      return both((l) =>
        l === "en"
          ? `Turn on ${joined(names, l)} first.`
          : `先に${joined(names, l)}をオンにしてください。`,
      )
    }
    case "session-class":
      return both((l) =>
        l === "en"
          ? `Needs sessions of the class "${block.sessionClass}", which this place does not have.`
          : `「${block.sessionClass}」のセッションが要りますが、ここにはありません。`,
      )
    case "admission":
      return block.reason
    case "conflict":
      return both((l) =>
        l === "en"
          ? "Another entry with the same id is added here; remove one of them."
          : "同じ id のものがほかにも足してあります。どちらかを外してください。",
      )
  }
}

export function entryRefusalText(refusal: EntryRefusal, labels: TextLabels): ConnectorText {
  switch (refusal.kind) {
    case "source-missing":
      return blockText({ kind: "source-missing", source: refusal.source }, labels)
    case "invalid-input":
    case "invalid-values":
      return refusal.problem
    case "scope":
      return refusal.reason
    case "duplicate": {
      const name = labels.connector(refusal.connector)
      const places = refusal.targets.map((target) => labels.target(target)).join(", ")
      return both((l) =>
        l === "en"
          ? `${inLanguage(name, l)} is already added where it would be seen${places === "" ? "" : `: ${places}`}.`
          : `${inLanguage(name, l)}は、見える範囲にもう足してあります${places === "" ? "" : `（${places}）`}。`,
      )
    }
    case "not-found":
      return both((l) =>
        l === "en" ? "This entry was removed." : "このコネクターは外されました。",
      )
  }
}

export function switchRefusalText(refusal: SwitchRefusal, labels: TextLabels): ConnectorText {
  switch (refusal.kind) {
    case "not-found":
      return both((l) =>
        l === "en" ? "This entry was removed." : "このコネクターは外されました。",
      )
    case "not-visible":
      return both((l) =>
        l === "en"
          ? "This place cannot see the entry."
          : "ここからは、このコネクターが見えません。",
      )
    case "invalid-values":
      return refusal.problem
    case "blocked":
      return both((l) =>
        refusal.blocks.map((block) => inLanguage(blockText(block, labels), l)).join(" "),
      )
    case "required": {
      const names = refusal.connectors.map((id) => labels.connector(id))
      return both((l) =>
        l === "en"
          ? `${joined(names, l)} needs it; turn that off first.`
          : `${joined(names, l)}がこれを使っています。先にそちらをオフにしてください。`,
      )
    }
  }
}
