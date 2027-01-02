import type {
  ConnectorHub,
  ConnectorText,
  Disposer,
  EntryChange,
  OverrideChange,
  TargetRef,
} from "../../contract"
import { planEdit } from "../../shared/edits"
import { sameTarget } from "../../shared/entries"
import { entryRefusalText, switchRefusalText, type TextLabels } from "../../shared/hub-texts"
import type {
  HubOverview,
  HubPage,
  HubResult,
  PageSubject,
  SettingChoicesView,
} from "../../shared/hub-views"
import { createWriteQueue } from "../queue"
import type { SettingChoicesLoader } from "../setting-choices"
import { type RemoteCaller, requireOwner } from "./caller"
import { overviewOf, type PageDeps, pageOf } from "./pages"
import {
  digest,
  entryEdit,
  entryId,
  json,
  newEntry,
  pageSubject,
  parsed,
  settingKey,
  targetRef,
} from "./schemas"

export interface EntriesHandlerDeps extends PageDeps {
  readonly hub: PageDeps["hub"] & Pick<ConnectorHub, "entries">
  readonly choices: SettingChoicesLoader
}

export interface EntriesHandlers {
  overview(caller: RemoteCaller | undefined): () => HubOverview
  page(caller: RemoteCaller | undefined, subject: unknown): () => HubPage
  subscribe(listener: () => void): Disposer
  addEntry(caller: RemoteCaller | undefined, request: unknown): Promise<HubResult>
  removeEntry(caller: RemoteCaller | undefined, entry: unknown): Promise<HubResult>
  setInput(caller: RemoteCaller | undefined, entry: unknown, input: unknown): Promise<HubResult>
  editEntry(
    caller: RemoteCaller | undefined,
    subject: unknown,
    entry: unknown,
    edit: unknown,
  ): Promise<HubResult>
  settingChoices(
    caller: RemoteCaller | undefined,
    subject: unknown,
    entry: unknown,
    key: unknown,
  ): Promise<SettingChoicesView>
  retry(caller: RemoteCaller | undefined, target: unknown, entry: unknown): Promise<HubResult>
  grantConsent(
    caller: RemoteCaller | undefined,
    entry: unknown,
    consent: unknown,
  ): Promise<HubResult>
  revokeConsent(caller: RemoteCaller | undefined, entry: unknown): Promise<HubResult>
}

const MANAGES = "manages connectors"

const problem = (text: ConnectorText): HubResult => ({ ok: false, problem: text })

const REMOVED: ConnectorText = {
  en: "This entry was removed.",
  ja: "このコネクターは外されました。",
}

export function createEntriesHandlers(deps: EntriesHandlerDeps): EntriesHandlers {
  const { hub, insight } = deps
  const edits = createWriteQueue()
  const labels: TextLabels = {
    kind: (kindId) => insight.kinds().find((kind) => kind.id === kindId)?.name ?? { en: kindId },
    connector: (connectorId) =>
      insight.connectors().find((definition) => definition.id === connectorId)?.name ?? {
        en: connectorId,
      },
    target: (target: TargetRef) =>
      hub.targets().find((candidate) => sameTarget(candidate, target))?.title ??
      `${target.kind}/${target.id}`,
  }
  const entryResult = (change: EntryChange): HubResult =>
    change.ok
      ? { ok: true, entryId: change.entry.id }
      : problem(entryRefusalText(change.refusal, labels))
  const overrideResult = (id: string, change: OverrideChange): HubResult =>
    change.ok ? { ok: true, entryId: id } : problem(switchRefusalText(change.refusal, labels))
  const accountsOn = (subject: PageSubject, id: string): readonly string[] => {
    if (subject.kind === "global") return hub.entries.get(id)?.base.accounts ?? []
    return (
      hub.entries.resolve(subject.target).entries.find((item) => item.entry.id === id)?.values
        .accounts ?? []
    )
  }
  return {
    overview(caller) {
      requireOwner(caller, MANAGES)
      return () => overviewOf(deps)
    },
    page(caller, rawSubject) {
      requireOwner(caller, MANAGES)
      const subject = parsed(pageSubject, rawSubject, "the page")
      pageOf(deps, subject)
      return () => pageOf(deps, subject)
    },
    subscribe(listener) {
      const offs = [hub.entries.subscribe(listener), hub.readiness.subscribe(() => listener())]
      return () => {
        for (const off of offs) off()
      }
    },
    async addEntry(caller, rawRequest) {
      requireOwner(caller, MANAGES)
      const request = parsed(newEntry, rawRequest, "the new entry")
      return entryResult(
        await hub.entries.add({
          source: request.source,
          scope: request.scope,
          base: {
            accounts: request.accounts,
            settings: request.settings,
            permissions: request.permissions,
          },
          ...(request.initially === undefined ? {} : { initially: request.initially }),
        }),
      )
    },
    async removeEntry(caller, rawEntry) {
      requireOwner(caller, MANAGES)
      const id = parsed(entryId, rawEntry, "the entry")
      if (hub.entries.get(id) === undefined) return problem(REMOVED)
      await hub.entries.remove(id)
      return { ok: true, entryId: id }
    },
    async setInput(caller, rawEntry, rawInput) {
      requireOwner(caller, MANAGES)
      const id = parsed(entryId, rawEntry, "the entry")
      return entryResult(await hub.entries.setInput(id, parsed(json, rawInput, "the input")))
    },
    async editEntry(caller, rawSubject, rawEntry, rawEdit) {
      requireOwner(caller, MANAGES)
      const subject = parsed(pageSubject, rawSubject, "the page")
      const id = parsed(entryId, rawEntry, "the entry")
      const edit = parsed(entryEdit, rawEdit, "the change")
      return edits.run(async () => {
        const entry = hub.entries.get(id)
        if (entry === undefined) return problem(REMOVED)
        const override =
          subject.kind === "target" ? hub.entries.override(subject.target, id) : undefined
        const plan = planEdit({ subject, entry, override, edit })
        switch (plan.kind) {
          case "refused":
            return problem(plan.problem)
          case "base":
            return entryResult(await hub.entries.setBase(id, plan.base))
          case "initially":
            return entryResult(await hub.entries.setInitially(id, plan.initially))
          case "override":
            return overrideResult(id, await hub.entries.setOverride(plan.target, id, plan.override))
        }
      })
    },
    async settingChoices(caller, rawSubject, rawEntry, rawKey) {
      requireOwner(caller, MANAGES)
      const subject = parsed(pageSubject, rawSubject, "the page")
      const id = parsed(entryId, rawEntry, "the entry")
      const key = parsed(settingKey, rawKey, "the setting")
      const entry = hub.entries.get(id)
      if (entry === undefined) throw new Error(REMOVED.en)
      const resolved = insight.resolve(entry)
      const definition = resolved.state === "built" ? resolved.definition : undefined
      const choices = definition?.settingChoices
      const source = choices !== undefined && Object.hasOwn(choices, key) ? choices[key] : undefined
      const rule = definition?.accounts
      if (source === undefined || rule === undefined) {
        throw new Error(`the setting "${key}" has no choices to load`)
      }
      return {
        accounts: await deps.choices.load({ source, rule, accounts: accountsOn(subject, id) }),
      }
    },
    async retry(caller, rawTarget, rawEntry) {
      requireOwner(caller, MANAGES)
      const target = parsed(targetRef, rawTarget, "the target")
      const id = parsed(entryId, rawEntry, "the entry")
      if (hub.entries.get(id) === undefined) return problem(REMOVED)
      await hub.readiness.retry(target, id)
      return { ok: true, entryId: id }
    },
    async grantConsent(caller, rawEntry, rawDigest) {
      requireOwner(caller, MANAGES)
      const id = parsed(entryId, rawEntry, "the entry")
      const wanted = parsed(digest, rawDigest, "the consent")
      const asked = hub.consents
        .pending()
        .some((request) => request.entryId === id && request.digest === wanted)
      if (!asked) {
        return problem({
          en: "This program is no longer waiting for your agreement.",
          ja: "このプログラムは、もう同意を待っていません。",
        })
      }
      await hub.consents.grant(id, wanted)
      return { ok: true, entryId: id }
    },
    async revokeConsent(caller, rawEntry) {
      requireOwner(caller, MANAGES)
      const id = parsed(entryId, rawEntry, "the entry")
      if (hub.entries.get(id) === undefined) return problem(REMOVED)
      await hub.consents.revoke(id)
      return { ok: true, entryId: id }
    },
  }
}
