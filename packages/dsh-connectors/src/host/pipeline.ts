import type {
  AnyConnectorDefinition,
  ApprovedRun,
  ConnectorCaller,
  ConnectorEntries,
  ConnectorJson,
  ConnectorPreview,
  ConnectorTrigger,
  EntryValues,
  Permission,
  ResolvedEntry,
  TargetKind,
  TargetOverride,
  TargetRef,
  TargetView,
  ToolJsonSchema,
  ToolOutcome,
} from "../contract"
import { chooseAccount } from "../shared/accounts"
import { accountsDescription, approvalMissing, connectionName } from "../shared/approval"
import { sameTarget } from "../shared/entries"
import { approvedCallTime } from "../shared/pending-imports"
import { effectivePermission } from "../shared/permissions"
import { previewProblem } from "../shared/preview"
import { sessionClassMatches, sessionClassOffered } from "../shared/session-classes"
import { askInline, type InlineApprovals } from "./approval"
import type { ApprovalAsks } from "./approval-asks"
import type { ConnectorAttachments } from "./attachments"
import type { ConnectionGateway } from "./connection-gateway"
import type { ConnectorRegistry } from "./connectors"
import type { DefinitionResolver } from "./definitions"
import type { ExclusiveRuns } from "./exclusive"
import { executeTool, takeSnapshot } from "./execution"
import type { TargetKindRegistry } from "./kinds"
import type { Memo } from "./memo"
import type { PendingCalls } from "./pending-calls"
import type { ConnectorRepository } from "./repository"
import { prepareRun } from "./run"
import { type CompiledTool, compiledToolNamed, compiledTools } from "./tools"

export interface Offer {
  readonly name: string
  readonly entryId: string
  readonly description: string
  readonly mayAsk: boolean
  readonly inputSchema: ToolJsonSchema
  readonly readOnly: boolean
  readonly accounts: boolean
}

export interface SurfaceCallRequest {
  readonly target: TargetRef
  readonly toolName: string
  readonly args: ConnectorJson
  readonly sessionId: string
  readonly sessionClass?: string
  readonly signal: AbortSignal
  readonly caller?: ConnectorCaller
}

export interface Pipeline {
  offers(target: TargetRef, sessionClass?: string): readonly Offer[]
  call(request: SurfaceCallRequest): Promise<ToolOutcome>
  runApproved(kindId: string, run: ApprovedRun): Promise<ToolOutcome>
}

export interface PipelineDeps {
  readonly repository: ConnectorRepository
  readonly definitions: DefinitionResolver
  readonly connectors: ConnectorRegistry
  readonly kinds: TargetKindRegistry
  readonly entries: ConnectorEntries
  readonly connections: ConnectionGateway
  readonly attachments: ConnectorAttachments
  readonly exclusive: ExclusiveRuns
  readonly pending: PendingCalls
  readonly inlineApprovals: () => InlineApprovals | undefined
  readonly asks: ApprovalAsks
  readonly memo: Memo
  readonly newId: () => string
  readonly now: () => number
  readonly log: (message: string) => void
  readonly warn: (message: string) => void
}

interface CallTarget {
  readonly target: TargetView
  readonly kind: TargetKind
  readonly entry: ResolvedEntry
  readonly definition: AnyConnectorDefinition
}

type ToolCall = CallTarget & { readonly mode: "tool"; readonly tool: CompiledTool }
type AccountsCall = CallTarget & { readonly mode: "accounts" }
type ResolvedCall = ToolCall | AccountsCall

type Resolution =
  | { readonly ok: true; readonly value: ResolvedCall }
  | { readonly ok: false; readonly reason: string }

type AccountSelection =
  | { readonly ok: true; readonly account?: string; readonly accountName?: string }
  | { readonly ok: false; readonly reason: string }

interface RequestContext {
  readonly sessionId?: string
  readonly signal: AbortSignal
  readonly caller?: ConnectorCaller
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function accountsSchema(): ToolJsonSchema {
  return { type: "object", properties: {}, additionalProperties: false }
}

export function createPipeline(deps: PipelineDeps): Pipeline {
  const targetViewOf = (target: TargetRef): { view: TargetView; kind: TargetKind } | undefined => {
    const kind = deps.kinds.get(target.kind)
    if (kind === undefined) return undefined
    const view = kind.list().find((candidate) => sameTarget(candidate, target))
    return view === undefined ? undefined : { view, kind }
  }

  const builtOf = (entry: ResolvedEntry): AnyConnectorDefinition | undefined => {
    const stored = deps.repository.entry(entry.entry.id)
    if (stored === undefined) return undefined
    const resolved = deps.definitions.resolve(stored)
    return resolved.state === "built" ? resolved.definition : undefined
  }

  const resolveEntry = (
    targetRef: TargetRef,
    toolName: string,
    sessionClass: string | undefined,
  ): Resolution => {
    const located = targetViewOf(targetRef)
    if (located === undefined) return { ok: false, reason: `${toolName} is not available now` }
    const { view, kind } = located
    const resolved = deps.entries.resolve(targetRef)
    const capabilityKeys = kind.capabilities(targetRef).keys
    for (const candidate of resolved.entries) {
      if (!candidate.active) continue
      const definition = builtOf(candidate)
      if (definition === undefined) continue
      const base = { target: view, kind, entry: candidate, definition }
      if (definition.accounts !== undefined && `${definition.id}_accounts` === toolName) {
        if (
          !sessionClassMatches(
            kind.sessionClasses ?? [],
            sessionClass,
            definition.sessions?.[targetRef.kind],
          )
        ) {
          return {
            ok: false,
            reason: `${toolName} works only in the "${definition.sessions?.[targetRef.kind] ?? ""}" session of ${view.title}`,
          }
        }
        return { ok: true, value: { ...base, mode: "accounts" } }
      }
      const compiled = compiledToolNamed(definition, toolName)
      if (compiled === undefined) continue
      const missing = (compiled.tool.requires ?? []).filter((key) => !capabilityKeys.includes(key))
      if (missing.length > 0) {
        return { ok: false, reason: `${toolName} is not available for ${view.title} now` }
      }
      if (
        !sessionClassMatches(
          kind.sessionClasses ?? [],
          sessionClass,
          definition.sessions?.[targetRef.kind],
        )
      ) {
        return {
          ok: false,
          reason: `${toolName} works only in the "${definition.sessions?.[targetRef.kind] ?? ""}" session of ${view.title}`,
        }
      }
      return { ok: true, value: { ...base, mode: "tool", tool: compiled } }
    }
    return { ok: false, reason: `${toolName} is not available for ${view.title} now` }
  }

  const storedEntry = (
    resolved: CallTarget,
  ): {
    readonly base: EntryValues
    readonly override: TargetOverride | undefined
  } => {
    const stored = deps.repository.entry(resolved.entry.entry.id)
    if (stored === undefined) throw new Error("the connector entry is gone")
    const targetRef: TargetRef = { kind: resolved.target.kind, id: resolved.target.id }
    return {
      base: stored.base,
      override: deps.repository.override(targetRef, stored.id),
    }
  }

  const permissionOf = (
    resolved: CallTarget,
    tool: CompiledTool,
    account: string | undefined,
    sessionId: string | undefined,
  ): Permission => {
    const { base, override } = storedEntry(resolved)
    const targetRef: TargetRef = { kind: resolved.target.kind, id: resolved.target.id }
    const escalation = resolved.kind.escalate
    return effectivePermission({
      tool: tool.tool,
      targetKind: resolved.target.kind,
      ...(account === undefined ? {} : { account }),
      base,
      ...(override === undefined ? {} : { override }),
      ...(escalation === undefined
        ? {}
        : {
            escalate: (request) =>
              escalation.call(resolved.kind, {
                target: targetRef,
                entry: resolved.entry.entry,
                tool: tool.toolName,
                ...(sessionId === undefined ? {} : { sessionId }),
                permission: request.permission,
              }),
          }),
    })
  }

  const permissionForOffers = (
    resolved: CallTarget,
    tool: CompiledTool,
    account: string | undefined,
  ): Permission => {
    const { base, override } = storedEntry(resolved)
    const targetRef: TargetRef = { kind: resolved.target.kind, id: resolved.target.id }
    const escalation = resolved.kind.escalate
    return effectivePermission({
      tool: tool.tool,
      targetKind: resolved.target.kind,
      ...(account === undefined ? {} : { account }),
      base,
      ...(override === undefined ? {} : { override }),
      ...(escalation === undefined
        ? {}
        : {
            escalate: (request) =>
              escalation.call(resolved.kind, {
                target: targetRef,
                entry: resolved.entry.entry,
                tool: tool.toolName,
                permission: request.permission,
              }),
          }),
    })
  }

  const disallowedMessage = (
    resolved: CallTarget,
    toolName: string,
    accountName?: string,
  ): string =>
    accountName === undefined
      ? `${toolName} is not available for ${resolved.target.title}: the user disallowed it`
      : `${toolName} is not available for ${resolved.target.title} as ${accountName}: the user disallowed it for that account`

  const accountOf = (resolved: ToolCall, args: ConnectorJson): AccountSelection => {
    const { definition, entry, tool } = resolved
    if (definition.accounts === undefined) return { ok: true }
    const split = tool.split(args)
    if (split.account === undefined) {
      return { ok: false, reason: "invalid arguments: account is missing" }
    }
    const ids = entry.values.accounts
    const usable = deps.connections.usable(definition.accounts, ids)
    const choice = chooseAccount(
      definition.accounts,
      {
        ids,
        usable,
        info: (id) => deps.connections.info(id),
      },
      split.account,
    )
    if (!choice.ok) return { ok: false, reason: choice.reason }
    const info = deps.connections.info(choice.id)
    return {
      ok: true,
      account: choice.id,
      ...(info === undefined ? {} : { accountName: connectionName(info) }),
    }
  }

  const listAccounts = (resolved: AccountsCall, args: ConnectorJson): ToolOutcome => {
    if (
      typeof args !== "object" ||
      args === null ||
      Array.isArray(args) ||
      Object.keys(args).length > 0
    ) {
      return { kind: "refused", reason: "invalid arguments: the accounts tool takes no arguments" }
    }
    const rule = resolved.definition.accounts
    if (rule === undefined) {
      return { kind: "refused", reason: "this connector has no accounts" }
    }
    const ids = resolved.entry.values.accounts
    const usable = new Set(deps.connections.usable(rule, ids))
    const rows = ids.map((id) => {
      const info = deps.connections.info(id)
      const label = info?.label ?? id
      const account = info?.account.email ?? label
      return {
        connectionId: id,
        account,
        label,
        usable: usable.has(id),
      }
    })
    const name = resolved.definition.name.en
    const text =
      rows.length === 0
        ? `No ${name} account is assigned to ${resolved.target.title}.`
        : [
            `${name} accounts of ${resolved.target.title} (pass one as "account"):`,
            ...rows.map(
              (row) =>
                `- ${row.account}${row.label === row.account ? "" : ` ("${row.label}")`}${row.usable ? "" : " — not usable"}`,
            ),
          ].join("\n")
    return { kind: "result", result: { text, data: { accounts: rows } } }
  }

  const executeCall = async (
    resolved: ToolCall,
    args: ConnectorJson,
    trigger: ConnectorTrigger,
    request: RequestContext,
    account: string | undefined,
  ): Promise<ToolOutcome> => {
    const work = async (): Promise<ToolOutcome> => {
      let prepared: Awaited<ReturnType<typeof prepareRun>> | undefined
      try {
        prepared = await prepareRun(deps, {
          kind: resolved.kind,
          target: resolved.target,
          entry: resolved.entry.entry,
          definition: resolved.definition,
          settings: resolved.entry.values.settings,
          tool: resolved.tool,
          trigger,
          ...(request.caller === undefined ? {} : { caller: request.caller }),
          ...(request.sessionId === undefined ? {} : { sessionId: request.sessionId }),
          ...(account === undefined ? {} : { account }),
          signal: request.signal,
        })
      } catch (error) {
        if (request.signal.aborted) throw error
        return { kind: "refused", reason: messageOf(error) }
      }
      try {
        return await executeTool(resolved.tool, args, trigger, prepared)
      } finally {
        try {
          await prepared.release()
        } catch (error) {
          deps.warn(`connector-hub: could not release a connection: ${messageOf(error)}`)
        }
      }
    }
    const key = resolved.tool.tool.exclusive
    const exclusiveKey =
      key === undefined
        ? undefined
        : `${resolved.target.kind}\u0000${resolved.target.id}\u0000${resolved.entry.entry.id}\u0000${key}`
    try {
      return exclusiveKey === undefined
        ? await work()
        : await deps.exclusive.run(exclusiveKey, request.signal, work)
    } catch (error) {
      if (request.signal.aborted) throw error
      return { kind: "refused", reason: messageOf(error) }
    }
  }

  const readSnapshot = async (
    resolved: ToolCall,
    args: ConnectorJson,
    request: RequestContext,
    account: string | undefined,
  ): Promise<ConnectorJson | undefined> => {
    if (resolved.tool.tool.snapshot === undefined) return undefined
    const prepared = await prepareRun(deps, {
      kind: resolved.kind,
      target: resolved.target,
      entry: resolved.entry.entry,
      definition: resolved.definition,
      settings: resolved.entry.values.settings,
      tool: resolved.tool,
      trigger: { kind: "call" },
      ...(request.caller === undefined ? {} : { caller: request.caller }),
      ...(request.sessionId === undefined ? {} : { sessionId: request.sessionId }),
      ...(account === undefined ? {} : { account }),
      signal: request.signal,
    })
    try {
      return await takeSnapshot(resolved.tool, args, prepared)
    } finally {
      try {
        await prepared.release()
      } catch (error) {
        deps.warn(`connector-hub: could not release a connection: ${messageOf(error)}`)
      }
    }
  }

  const describe = (
    resolved: ToolCall,
    args: ConnectorJson,
    snapshot: ConnectorJson | undefined,
  ): unknown => resolved.tool.preview(args, snapshot)

  const revalidate = (
    initial: ToolCall,
    request: {
      readonly sessionId: string
      readonly sessionClass?: string
      readonly toolName: string
    },
    account: string | undefined,
  ):
    | {
        readonly ok: true
        readonly value: ToolCall
        readonly accountName?: string
      }
    | { readonly ok: false; readonly reason: string } => {
    const targetRef: TargetRef = { kind: initial.target.kind, id: initial.target.id }
    const located = targetViewOf(targetRef)
    if (located === undefined) {
      return { ok: false, reason: `${request.toolName} is not available now` }
    }
    if (located.kind.surface.kind === "host") {
      const lookup = located.kind.surface.targetOfSession(request.sessionId)
      if (lookup.kind !== "target" || !sameTarget(lookup.target, targetRef)) {
        return { ok: false, reason: `${request.toolName} is not available now` }
      }
    }
    const current = resolveEntry(targetRef, request.toolName, request.sessionClass)
    if (!current.ok) return { ok: false, reason: current.reason }
    if (current.value.mode !== "tool") {
      return { ok: false, reason: `${request.toolName} is not available now` }
    }
    if (
      current.value.entry.entry.id !== initial.entry.entry.id ||
      current.value.tool !== initial.tool
    ) {
      return { ok: false, reason: `${request.toolName} is not available now` }
    }
    let accountName: string | undefined
    if (current.value.definition.accounts !== undefined) {
      const rule = current.value.definition.accounts
      if (account === undefined) {
        return {
          ok: false,
          reason: "the account it was made as is no longer assigned to this target",
        }
      }
      const ids = current.value.entry.values.accounts
      if (!ids.includes(account)) {
        return {
          ok: false,
          reason: `the account it was made as is no longer assigned to ${current.value.target.title}`,
        }
      }
      const usable = deps.connections.usable(rule, ids)
      if (!usable.includes(account)) {
        return { ok: false, reason: "the account it was made as cannot be used now" }
      }
      const info = deps.connections.info(account)
      accountName = info === undefined ? undefined : connectionName(info)
    }
    if (
      permissionOf(current.value, current.value.tool, account, request.sessionId) === "disallow"
    ) {
      return {
        ok: false,
        reason: disallowedMessage(current.value, request.toolName, accountName),
      }
    }
    return {
      ok: true,
      value: current.value,
      ...(accountName === undefined ? {} : { accountName }),
    }
  }

  const inlineCall = async (
    resolved: ToolCall,
    request: SurfaceCallRequest,
    account: string | undefined,
    accountName: string | undefined,
  ): Promise<ToolOutcome> => {
    const approvals = deps.inlineApprovals()
    if (approvals === undefined) {
      return { kind: "refused", reason: approvalMissing(resolved.tool.name) }
    }
    let result: Awaited<ReturnType<typeof askInline>>
    try {
      result = await askInline(
        {
          approvals,
          asks: deps.asks,
          newId: deps.newId,
          now: deps.now,
          log: deps.log,
        },
        {
          toolName: resolved.tool.name,
          connectorName: resolved.definition.name,
          ...(accountName === undefined ? {} : { account: accountName }),
          args: request.args,
          sessionId: request.sessionId,
          signal: request.signal,
          readSnapshot: () =>
            readSnapshot(
              resolved,
              request.args,
              {
                sessionId: request.sessionId,
                signal: request.signal,
                ...(request.caller === undefined ? {} : { caller: request.caller }),
              },
              account,
            ),
          preview: (args, snapshot) => describe(resolved, args, snapshot),
        },
      )
    } catch (error) {
      if (request.signal.aborted) throw error
      return { kind: "refused", reason: messageOf(error) }
    }
    if (result.kind === "not-run") {
      return { kind: "result", result: { text: result.text, data: result.data } }
    }
    request.signal.throwIfAborted()
    const current = revalidate(
      resolved,
      {
        sessionId: request.sessionId,
        ...(request.sessionClass === undefined ? {} : { sessionClass: request.sessionClass }),
        toolName: resolved.tool.name,
      },
      account,
    )
    if (!current.ok) return { kind: "refused", reason: current.reason }
    return executeCall(
      current.value,
      request.args,
      {
        kind: "approval",
        approvedAt: result.approvedAt,
        ...(result.snapshot === undefined ? {} : { snapshot: result.snapshot }),
      },
      {
        sessionId: request.sessionId,
        signal: request.signal,
        ...(request.caller === undefined ? {} : { caller: request.caller }),
      },
      account,
    )
  }

  const deferredCall = async (
    resolved: ToolCall,
    request: SurfaceCallRequest,
    account: string | undefined,
  ): Promise<ToolOutcome> => {
    if (resolved.kind.approval.kind !== "deferred") {
      return { kind: "refused", reason: "the target kind has no deferred approval broker" }
    }
    const broker = resolved.kind.approval.broker
    let snapshot: ConnectorJson | undefined
    let preview: ConnectorPreview
    try {
      snapshot = await readSnapshot(
        resolved,
        request.args,
        {
          sessionId: request.sessionId,
          signal: request.signal,
          ...(request.caller === undefined ? {} : { caller: request.caller }),
        },
        account,
      )
      const described = describe(resolved, request.args, snapshot)
      const problem = previewProblem(described)
      if (problem !== undefined) {
        return { kind: "refused", reason: `${resolved.tool.name}: ${problem}` }
      }
      preview = described as ConnectorPreview
    } catch (error) {
      if (request.signal.aborted) throw error
      return { kind: "refused", reason: `${resolved.tool.name}: ${messageOf(error)}` }
    }
    const record = await deps.pending.create({
      target: { kind: resolved.target.kind, id: resolved.target.id },
      entryId: resolved.entry.entry.id,
      toolName: resolved.tool.name,
      args: request.args,
      ...(account === undefined ? {} : { account }),
      preview,
      ...(snapshot === undefined ? {} : { snapshot }),
      sessionId: request.sessionId,
      ...(request.sessionClass === undefined ? {} : { sessionClass: request.sessionClass }),
      waitMs: resolved.tool.waitMs,
      ttlMs: resolved.tool.ttlMs,
    })
    let outcome: ToolOutcome
    try {
      outcome = await broker.submit(
        {
          token: { value: record.token },
          target: resolved.target,
          entry: resolved.entry.entry,
          tool: resolved.tool.toolName,
          toolName: resolved.tool.name,
          args: request.args,
          ...(account === undefined ? {} : { account }),
          preview,
          ...(snapshot === undefined ? {} : { snapshot }),
          sessionId: request.sessionId,
          ask: { waitMs: record.waitMs, ttlMs: record.ttlMs },
        },
        request.signal,
      )
    } catch (error) {
      await deps.pending.delete(record.token)
      if (request.signal.aborted) throw error
      return {
        kind: "refused",
        reason: `${resolved.tool.name} could not submit the approval: ${messageOf(error)}`,
      }
    }
    if (outcome.kind !== "pending") await deps.pending.delete(record.token)
    return outcome
  }

  const offersOf = (target: TargetRef, sessionClass: string | undefined): readonly Offer[] => {
    const located = targetViewOf(target)
    if (located === undefined) return []
    const { view, kind } = located
    const resolved = deps.entries.resolve(target)
    const targetRef: TargetRef = { kind: view.kind, id: view.id }
    const toolOffers: Offer[] = []
    const accountOffers: Offer[] = []
    const capabilityKeys = kind.capabilities(targetRef).keys
    for (const candidate of resolved.entries) {
      if (!candidate.active) continue
      const definition = builtOf(candidate)
      if (definition === undefined) continue
      if (
        !sessionClassOffered(
          kind.sessionClasses ?? [],
          sessionClass,
          definition.sessions?.[targetRef.kind],
        )
      ) {
        continue
      }
      const callTarget: CallTarget = { target: view, kind, entry: candidate, definition }
      for (const compiled of compiledTools(definition)) {
        const missing = (compiled.tool.requires ?? []).filter(
          (key) => !capabilityKeys.includes(key),
        )
        if (missing.length > 0) continue
        let accountIds: readonly (string | undefined)[]
        if (definition.accounts === undefined) {
          accountIds = [undefined]
        } else {
          const usable = deps.connections.usable(definition.accounts, candidate.values.accounts)
          accountIds = usable.length === 0 ? [undefined] : usable
        }
        const permissions = accountIds.map((account) =>
          permissionForOffers(callTarget, compiled, account),
        )
        if (permissions.every((permission) => permission === "disallow")) continue
        toolOffers.push({
          name: compiled.name,
          entryId: candidate.entry.id,
          description: `${compiled.tool.description} (${definition.name.en})`,
          mayAsk: permissions.includes("ask"),
          inputSchema: compiled.schema as ToolJsonSchema,
          readOnly: compiled.tool.readOnly === true,
          accounts: false,
        })
      }
      if (definition.accounts !== undefined) {
        accountOffers.push({
          name: `${definition.id}_accounts`,
          entryId: candidate.entry.id,
          description: accountsDescription(definition),
          mayAsk: false,
          inputSchema: accountsSchema(),
          readOnly: true,
          accounts: true,
        })
      }
    }
    return [...toolOffers, ...accountOffers]
  }

  return {
    offers(target, sessionClass) {
      return deps.memo.get(
        `offers:${JSON.stringify([target.kind, target.id, sessionClass ?? null])}`,
        () => offersOf(target, sessionClass),
      )
    },
    async call(request) {
      const resolved = resolveEntry(request.target, request.toolName, request.sessionClass)
      if (!resolved.ok) return { kind: "refused", reason: resolved.reason }
      if (resolved.value.mode === "accounts") {
        return listAccounts(resolved.value, request.args)
      }
      const problems = resolved.value.tool.check(request.args)
      if (problems.length > 0) {
        return { kind: "refused", reason: `invalid arguments: ${problems.join("; ")}` }
      }
      const selection = accountOf(resolved.value, request.args)
      if (!selection.ok) return { kind: "refused", reason: selection.reason }
      const permission = permissionOf(
        resolved.value,
        resolved.value.tool,
        selection.account,
        request.sessionId,
      )
      if (permission === "disallow") {
        return {
          kind: "refused",
          reason: disallowedMessage(
            resolved.value,
            resolved.value.tool.name,
            selection.accountName,
          ),
        }
      }
      if (permission === "allow") {
        return executeCall(
          resolved.value,
          request.args,
          { kind: "call" },
          {
            sessionId: request.sessionId,
            signal: request.signal,
            ...(request.caller === undefined ? {} : { caller: request.caller }),
          },
          selection.account,
        )
      }
      if (resolved.value.kind.approval.kind === "inline") {
        return inlineCall(resolved.value, request, selection.account, selection.accountName)
      }
      return deferredCall(resolved.value, request, selection.account)
    },
    async runApproved(kindId, run) {
      const record = deps.pending.get(run.token.value)
      if (record === undefined) {
        return { kind: "refused", reason: "the approval token is not known" }
      }
      if (record.target.kind !== kindId) {
        return { kind: "refused", reason: "the approval token belongs to another target kind" }
      }
      if (record.usedAt !== undefined) {
        return { kind: "refused", reason: "the approval token was already used" }
      }
      if (deps.now() >= record.createdAt + record.ttlMs) {
        await deps.pending.delete(record.token)
        return { kind: "refused", reason: "the approval has expired" }
      }
      if (run.decision.kind === "reject") {
        await deps.pending.delete(record.token)
        return {
          kind: "result",
          result: {
            text:
              run.decision.reason ?? `${record.toolName} did not run: the user did not approve it.`,
            data: { status: "not-run", reason: "rejected" },
          },
        }
      }
      await deps.pending.put({ ...record, usedAt: deps.now() })
      try {
        const resolved = resolveEntry(record.target, record.toolName, record.sessionClass)
        if (!resolved.ok) return { kind: "refused", reason: resolved.reason }
        if (resolved.value.mode !== "tool") {
          return { kind: "refused", reason: `${record.toolName} is not available now` }
        }
        if (resolved.value.entry.entry.id !== record.entryId) {
          return {
            kind: "refused",
            reason: `${record.toolName} is not available now: the connector entry is gone`,
          }
        }
        const problems = resolved.value.tool.check(record.args)
        if (problems.length > 0) {
          return { kind: "refused", reason: `invalid arguments: ${problems.join("; ")}` }
        }
        const selection = accountOf(resolved.value, record.args)
        if (!selection.ok) return { kind: "refused", reason: selection.reason }
        if (resolved.value.definition.accounts !== undefined) {
          if (record.account === undefined) {
            return { kind: "refused", reason: "the approved call names no account" }
          }
          if (selection.account !== record.account) {
            return { kind: "refused", reason: "the account it was made as is no longer available" }
          }
        }
        if (
          permissionOf(resolved.value, resolved.value.tool, selection.account, record.sessionId) ===
          "disallow"
        ) {
          return {
            kind: "refused",
            reason: disallowedMessage(resolved.value, record.toolName, selection.accountName),
          }
        }
        return await executeCall(
          resolved.value,
          record.args,
          {
            kind: "approval",
            approvedAt: approvedCallTime(record.approvedAt, run.decision.at),
            ...(record.snapshot === undefined ? {} : { snapshot: record.snapshot }),
          },
          {
            ...(record.sessionId === undefined ? {} : { sessionId: record.sessionId }),
            signal: run.signal,
          },
          selection.account,
        )
      } finally {
        await deps.pending.delete(record.token)
      }
    },
  }
}
