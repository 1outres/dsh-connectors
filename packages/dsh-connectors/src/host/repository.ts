import type { ConnectorEntry, ConnectorJson, TargetOverride, TargetRef } from "../contract"
import { sameTarget } from "../shared/entries"
import type { EntryOverrideRecord, EntryStateRecord } from "./domain"

export interface ConnectorTable<V> {
  get(key: string): V | undefined
  entries(): Iterable<[string, V]>
  put(key: string, value: V): Promise<void>
  delete(key: string): Promise<boolean>
}

export interface ConnectorTables {
  readonly entries: ConnectorTable<ConnectorEntry>
  readonly states: ConnectorTable<EntryStateRecord>
  readonly overrides: ConnectorTable<EntryOverrideRecord>
}

export interface ConnectorRepository {
  entries(): readonly ConnectorEntry[]
  entry(entryId: string): ConnectorEntry | undefined
  putEntry(entry: ConnectorEntry): Promise<void>
  deleteEntry(entryId: string): Promise<void>
  state(entryId: string): ConnectorJson | undefined
  putState(entryId: string, state: ConnectorJson): Promise<void>
  deleteState(entryId: string): Promise<void>
  override(target: TargetRef, entryId: string): TargetOverride | undefined
  putOverride(target: TargetRef, entryId: string, override: TargetOverride): Promise<void>
  deleteOverride(target: TargetRef, entryId: string): Promise<void>
  deleteOverridesOfEntry(entryId: string): Promise<void>
  deleteOverridesOfTarget(target: TargetRef): Promise<void>
}

export function overrideKey(target: TargetRef, entryId: string): string {
  return JSON.stringify([target.kind, target.id, entryId])
}

export function createConnectorRepository(tables: ConnectorTables): ConnectorRepository {
  const deleteOverridesWhere = async (
    matches: (record: EntryOverrideRecord, key: string) => boolean,
  ): Promise<void> => {
    for (const [key, record] of [...tables.overrides.entries()]) {
      if (matches(record, key)) await tables.overrides.delete(key)
    }
  }
  return {
    entries() {
      return [...tables.entries.entries()].map(([, entry]) => entry)
    },
    entry(entryId) {
      return tables.entries.get(entryId)
    },
    putEntry(entry) {
      return tables.entries.put(entry.id, entry)
    },
    async deleteEntry(entryId) {
      await tables.entries.delete(entryId)
    },
    state(entryId) {
      return tables.states.get(entryId)?.state
    },
    putState(entryId, state) {
      return tables.states.put(entryId, { entryId, state })
    },
    async deleteState(entryId) {
      await tables.states.delete(entryId)
    },
    override(target, entryId) {
      return tables.overrides.get(overrideKey(target, entryId))?.override
    },
    putOverride(target, entryId, override) {
      return tables.overrides.put(overrideKey(target, entryId), {
        target: { kind: target.kind, id: target.id },
        entryId,
        override,
      })
    },
    async deleteOverride(target, entryId) {
      await tables.overrides.delete(overrideKey(target, entryId))
    },
    async deleteOverridesOfEntry(entryId) {
      await deleteOverridesWhere((record) => record.entryId === entryId)
    },
    async deleteOverridesOfTarget(target) {
      await deleteOverridesWhere((record) => sameTarget(record.target, target))
    },
  }
}
