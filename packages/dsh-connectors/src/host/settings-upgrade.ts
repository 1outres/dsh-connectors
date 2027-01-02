import type {
  AnyConnectorDefinition,
  ConnectorEntry,
  ConnectorSettingValues,
  TargetOverride,
  TargetRef,
} from "../contract"
import { canonicalJson } from "../shared/json"
import { checkEntryValues, checkOverride } from "../shared/values"
import type { DefinitionResolver } from "./definitions"
import type { WriteQueue } from "./queue"
import type { ConnectorRepository } from "./repository"

export interface SettingsUpgradeDeps {
  readonly repository: ConnectorRepository
  readonly definitions: DefinitionResolver
  readonly upgradable: (entry: ConnectorEntry) => boolean
  readonly queue: WriteQueue
  readonly onChange: () => void
  readonly warn: (message: string) => void
}

export interface SettingsUpgrade {
  sync(): void
}

interface UpgradePlan {
  readonly overrides: readonly { readonly target: TargetRef; readonly override: TargetOverride }[]
  readonly entry?: ConnectorEntry
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const same = (left: ConnectorSettingValues, right: ConnectorSettingValues) =>
  canonicalJson(left) === canonicalJson(right)

export function createSettingsUpgrade(deps: SettingsUpgradeDeps): SettingsUpgrade {
  const warned = new Set<string>()

  const warnOnce = (entryId: string, connector: string, problem: string): void => {
    const key = JSON.stringify([entryId, problem])
    if (warned.has(key)) return
    warned.add(key)
    deps.warn(
      `connector-hub: could not upgrade the stored settings of "${connector}" (entry "${entryId}"): ${problem}`,
    )
  }

  const checkedPlan = (
    definition: AnyConnectorDefinition,
    upgrade: NonNullable<AnyConnectorDefinition["upgradeSettings"]>,
    entry: ConnectorEntry,
  ): UpgradePlan => {
    const overrides: { target: TargetRef; override: TargetOverride }[] = []
    for (const record of deps.repository.overridesOfEntry(entry.id)) {
      const settings = record.override.settings
      if (settings === undefined) continue
      const next = upgrade(settings, entry.base.settings)
      if (same(next, settings)) continue
      const checked = checkOverride(definition, { ...record.override, settings: next })
      if (!checked.ok) throw new Error(checked.problem)
      overrides.push({ target: record.target, override: checked.value })
    }
    const settings = upgrade(entry.base.settings)
    if (same(settings, entry.base.settings)) return { overrides }
    const checked = checkEntryValues(definition, { ...entry.base, settings })
    if (!checked.ok) throw new Error(checked.problem)
    return { overrides, entry: { ...entry, base: checked.values } }
  }

  const planOf = (entry: ConnectorEntry): UpgradePlan => {
    if (!deps.upgradable(entry)) return { overrides: [] }
    const resolved = deps.definitions.resolve(entry)
    if (resolved.state !== "built") return { overrides: [] }
    const { definition } = resolved
    const upgrade = definition.upgradeSettings?.bind(definition)
    if (upgrade === undefined) return { overrides: [] }
    try {
      return checkedPlan(definition, upgrade, entry)
    } catch (error) {
      warnOnce(entry.id, definition.id, messageOf(error))
      return { overrides: [] }
    }
  }

  const needed = (plan: UpgradePlan) => plan.entry !== undefined || plan.overrides.length > 0

  const upgradeAll = async (): Promise<void> => {
    let changed = false
    for (const entry of deps.repository.entries()) {
      const plan = planOf(entry)
      for (const { target, override } of plan.overrides) {
        await deps.repository.putOverride(target, entry.id, override)
      }
      if (plan.entry !== undefined) await deps.repository.putEntry(plan.entry)
      if (needed(plan)) changed = true
    }
    if (changed) deps.onChange()
  }

  return {
    sync() {
      if (!deps.repository.entries().some((entry) => needed(planOf(entry)))) return
      deps.queue.run(upgradeAll).catch((error: unknown) => {
        deps.warn(`connector-hub: could not store the upgraded settings: ${messageOf(error)}`)
      })
    },
  }
}
