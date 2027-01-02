import type {
  ConnectorText,
  PicksSettingField,
  SettingChoice,
  SettingPick,
  SettingPicks,
} from "../../contract"
import type { SettingChoicesAccount } from "../../shared/hub-views"
import { MAX_PICK_ID_LENGTH } from "../../shared/settings"

export const MAX_CHOICES_SHOWN = 300

export interface PickRow {
  readonly id: string
  readonly name: string
  readonly level: string
  readonly place?: ConnectorText
  readonly detail?: ConnectorText
  readonly warning?: ConnectorText
  readonly missing: boolean
}

export interface ChoiceSection {
  readonly key: string
  readonly label?: ConnectorText
  readonly choices: readonly SettingChoice[]
}

export interface ChoiceSections {
  readonly sections: readonly ChoiceSection[]
  readonly hidden: number
}

const folded = (text: string) => text.normalize("NFKC").toLowerCase()

const joined = (left: ConnectorText, right: ConnectorText): ConnectorText => ({
  en: `${left.en} › ${right.en}`,
  ja: `${left.ja ?? left.en} › ${right.ja ?? right.en}`,
})

const loadedOf = (accounts: readonly SettingChoicesAccount[]) =>
  accounts.flatMap((account) => (account.ok ? [account] : []))

export function pickRows(
  value: SettingPicks,
  accounts: readonly SettingChoicesAccount[] | undefined,
): readonly PickRow[] {
  const loaded = loadedOf(accounts ?? [])
  const complete = accounts !== undefined && loaded.length === accounts.length && loaded.length > 0
  return value.picks.map((pick) => {
    for (const { choices } of loaded) {
      const choice = choices.choices.find((candidate) => candidate.id === pick.id)
      if (choice === undefined) continue
      const place = choices.groups.find((group) => group.id === choice.groups[0])?.label
      return {
        id: pick.id,
        name: choice.name,
        level: pick.level,
        ...(place === undefined ? {} : { place }),
        ...(choice.detail === undefined ? {} : { detail: choice.detail }),
        ...(choice.warning === undefined ? {} : { warning: choice.warning }),
        missing: false,
      }
    }
    return { id: pick.id, name: pick.name ?? pick.id, level: pick.level, missing: complete }
  })
}

function matches(choice: SettingChoice, query: string): boolean {
  return [choice.name, choice.id, ...(choice.keywords ?? [])].some((text) =>
    folded(text).includes(query),
  )
}

export function choiceSections(
  accounts: readonly SettingChoicesAccount[],
  query: string,
): ChoiceSections {
  const wanted = folded(query.trim())
  const loaded = loadedOf(accounts)
  const sections: ChoiceSection[] = []
  let shown = 0
  let hidden = 0
  const add = (key: string, label: ConnectorText | undefined, found: readonly SettingChoice[]) => {
    const choices = found.slice(0, Math.max(0, MAX_CHOICES_SHOWN - shown))
    shown += choices.length
    hidden += found.length - choices.length
    if (choices.length > 0)
      sections.push({ key, ...(label === undefined ? {} : { label }), choices })
  }
  for (const { connectionId, label, choices } of loaded) {
    const account = loaded.length > 1 ? { en: label } : undefined
    const found = choices.choices.filter((choice) => matches(choice, wanted))
    for (const group of choices.groups) {
      add(
        JSON.stringify([connectionId, group.id]),
        account === undefined ? group.label : joined(account, group.label),
        found.filter((choice) => choice.groups.includes(group.id)),
      )
    }
    add(
      JSON.stringify([connectionId]),
      account,
      found.filter((choice) => choice.groups.length === 0),
    )
  }
  return { sections, hidden }
}

export function sharedNames(choices: readonly SettingChoice[]): ReadonlySet<string> {
  const idOf = new Map<string, string>()
  const shared = new Set<string>()
  for (const { id, name } of choices) {
    const known = idOf.get(name)
    if (known === undefined) idOf.set(name, id)
    else if (known !== id) shared.add(name)
  }
  return shared
}

export function withPicks(
  field: PicksSettingField,
  value: SettingPicks,
  choices: readonly { readonly id: string; readonly name?: string }[],
): SettingPicks {
  const known = new Set(value.picks.map((pick) => pick.id))
  const added: SettingPick[] = []
  for (const { id, name } of choices) {
    if (known.has(id)) continue
    known.add(id)
    added.push({ id, level: field.default.level, ...(name === undefined ? {} : { name }) })
  }
  return { ...value, picks: [...value.picks, ...added].slice(0, field.maxPicks) }
}

export function withoutPicks(value: SettingPicks, ids: readonly string[]): SettingPicks {
  return { ...value, picks: value.picks.filter((pick) => !ids.includes(pick.id)) }
}

export function withPickLevel(value: SettingPicks, id: string, level: string): SettingPicks {
  return {
    ...value,
    picks: value.picks.map((pick) => (pick.id === id ? { ...pick, level } : pick)),
  }
}

export function typedPick(
  field: PicksSettingField,
  value: SettingPicks,
  accounts: readonly SettingChoicesAccount[],
  query: string,
): string | undefined {
  const id = query.trim()
  if (id.length > MAX_PICK_ID_LENGTH) return undefined
  if (!new RegExp(`^(?:${field.idPattern})$`, "u").test(id)) return undefined
  if (value.picks.some((pick) => pick.id === id)) return undefined
  const listed = loadedOf(accounts).some(({ choices }) =>
    choices.choices.some((choice) => choice.id === id),
  )
  return listed ? undefined : id
}
