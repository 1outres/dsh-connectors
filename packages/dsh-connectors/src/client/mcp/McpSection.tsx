import { useEffect, useRef, useState } from "react"
import { type ConnectorAccountRule, PERMISSIONS } from "../../contract"
import type { EntryView, PageSubject } from "../../shared/hub-views"
import type { McpToolDifference } from "../../shared/mcp-tools"
import {
  isMcpToolViewUsable,
  type McpEntryView,
  type McpLoadRequest,
  type McpToolView,
} from "../../shared/mcp-views"
import { AccountsChooser } from "../accounts/AccountsChooser"
import { FaceContext, type HubFace, useFace } from "../face"
import { useObservable } from "../hooks"
import { REVEAL_TARGET, reveal } from "../models/readiness"
import { useAction, useAttempt } from "../pages/use-action"
import type { EntrySectionProps } from "../slot-contract"
import {
  Button,
  Group,
  NoteRow,
  type PillTone,
  Row,
  Segmented,
  Select,
  StatusPill,
  Tag,
} from "../ui"
import {
  choicesKey,
  initialChoices,
  type LoadPlan,
  loadPlanOf,
  pinPermissionsOf,
  type ToolChoices,
  toolsStageOf,
} from "./plan"

export interface McpSectionFace {
  readonly face: HubFace
}

const PHASE_TONE: Readonly<Record<McpEntryView["phase"], PillTone>> = {
  draft: "warning",
  active: "success",
  changed: "warning",
}

export function McpSection(props: EntrySectionProps & McpSectionFace) {
  return (
    <FaceContext.Provider value={props.face}>
      <McpSectionBody subject={props.subject} entry={props.entry} />
    </FaceContext.Provider>
  )
}

interface BodyProps {
  readonly subject: PageSubject
  readonly entry: EntryView
}

function McpSectionBody(props: BodyProps) {
  const face = useFace()
  const watched = useObservable(face.client.mcp(props.entry.id))
  if (watched.status === "loading") return null
  if (watched.status === "failed") {
    return (
      <Group title={face.t("mcp.section.title")}>
        <NoteRow text={face.t("page.unavailable", { message: watched.message })} tone="danger" />
      </Group>
    )
  }
  if (watched.value.kind === "missing") return null
  const view = watched.value.view
  return (
    <div className="dshc-form" data-dshc-mcp-section={view.phase}>
      <ServerGroup view={view} entry={props.entry} />
      {(view.auth !== "none" || view.provider !== undefined) && (
        <SignInGroup {...props} view={view} />
      )}
      <ToolsPart {...props} view={view} />
    </div>
  )
}

function ServerGroup(props: { readonly view: McpEntryView; readonly entry: EntryView }) {
  const { t } = useFace()
  const { view, entry } = props
  return (
    <Group
      title={t("mcp.section.title")}
      tag={<StatusPill tone={PHASE_TONE[view.phase]} label={t(`mcp.phase.${view.phase}`)} />}
      marks={{ "data-dshc-mcp-server": view.serverId }}
    >
      <Row
        label={t("mcp.connection")}
        meta={entry.summary}
        trailing={<Tag>{t(`mcp.transport.${view.transport}`)}</Tag>}
      />
    </Group>
  )
}

function accountRuleOf(view: McpEntryView): ConnectorAccountRule | undefined {
  if (view.provider === undefined) return undefined
  if (view.transport === "stdio") return { kind: "secret", provider: view.provider }
  if (view.auth === "oauth") {
    return view.oauth === undefined
      ? undefined
      : { kind: "oauth", provider: view.provider, scopes: view.oauth.scopes }
  }
  return { kind: "credential", provider: view.provider }
}

function SignInGroup(props: BodyProps & { readonly view: McpEntryView }) {
  const face = useFace()
  const { t } = face
  const { view, entry, subject } = props
  const discover = useAttempt()
  const accounts = useAction()
  const rule = accountRuleOf(view)
  return (
    <>
      {view.auth === "oauth" && (
        <Group title={t("mcp.group.signIn")} marks={{ "data-dshc-mcp-oauth": "" }}>
          {view.oauth === undefined ? (
            <NoteRow text={t("mcp.oauth.missing")} tone="warning" />
          ) : (
            <Row
              label={t("mcp.oauth.found", { server: view.oauth.authorizationServer })}
              meta={t("mcp.oauth.scopes", { scopes: view.oauth.scopes.join(" ") })}
            />
          )}
          <Row
            label=""
            trailing={
              <Button
                variant="row"
                disabled={discover.busy}
                onClick={() => void discover.run(() => face.client.mcpActions.discover(entry.id))}
                marks={{ "data-dshc-mcp-discover": "" }}
              >
                {discover.busy
                  ? t("mcp.oauth.finding")
                  : view.oauth === undefined
                    ? t("mcp.oauth.find")
                    : t("mcp.oauth.again")}
              </Button>
            }
          />
          {discover.error !== null && <NoteRow text={discover.error} tone="danger" />}
        </Group>
      )}
      {rule !== undefined && entry.state.kind !== "built" && (
        <AccountsChooser
          rule={rule}
          connector={view.serverId}
          selected={entry.values.accounts}
          busy={accounts.busy}
          error={accounts.error}
          onChange={(selected) =>
            void accounts.run(() =>
              face.client.entries.editEntry(subject, entry.id, {
                kind: "accounts",
                accounts: selected,
              }),
            )
          }
        />
      )}
    </>
  )
}

function ToolsPart(props: BodyProps & { readonly view: McpEntryView }) {
  const { view } = props
  const stage = toolsStageOf(view)
  switch (stage) {
    case "load":
      return <DraftTools {...props} tools={undefined} />
    case "review":
      return <DraftTools key={choicesKey(view.tools ?? [])} {...props} tools={view.tools ?? []} />
    case "changed":
      return <ChangedTools {...props} />
    case "active":
      return <ActiveTools tools={view.tools ?? []} />
  }
}

function DraftTools(
  props: BodyProps & {
    readonly view: McpEntryView
    readonly tools: readonly McpToolView[] | undefined
  },
) {
  const face = useFace()
  const { t } = face
  const { view, tools } = props
  const [choices, setChoices] = useState<ToolChoices>(() => initialChoices(tools ?? []))
  const save = useAttempt()
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (tools !== undefined) return
    const element = frame.current
    element?.scrollIntoView({ block: "center" })
    element?.querySelector<HTMLButtonElement>("[data-dshc-mcp-load]")?.focus()
  }, [tools])
  return (
    <div ref={frame}>
      <Group
        title={t("mcp.tools.title")}
        marks={{ "data-dshc-mcp-tools": tools === undefined ? "load" : "review" }}
      >
        <NoteRow
          text={tools === undefined ? t("mcp.draft.noTools") : t("mcp.draft.review")}
          marks={{ "data-dshc-mcp-draft": "" }}
        />
        <LoadRow {...props} mode={tools === undefined ? "load" : "reload"} />
        {tools !== undefined && (
          <>
            <ToolRows
              tools={tools}
              choices={choices}
              disabled={save.busy}
              onChoose={(mcpName, permission) => setChoices({ ...choices, [mcpName]: permission })}
            />
            <Row
              label=""
              trailing={
                <Button
                  variant="primary"
                  disabled={save.busy}
                  onClick={() =>
                    void save.run(() =>
                      face.client.mcpActions.pinTools(
                        view.entryId,
                        pinPermissionsOf(tools, choices),
                      ),
                    )
                  }
                  marks={{ "data-dshc-mcp-save": "" }}
                >
                  {save.busy ? t("mcp.tools.saving") : t("mcp.tools.save")}
                </Button>
              }
            />
          </>
        )}
        {save.error !== null && <NoteRow text={save.error} tone="danger" />}
      </Group>
    </div>
  )
}

function ChangedTools(props: BodyProps & { readonly view: McpEntryView }) {
  const { t } = useFace()
  const [differences, setDifferences] = useState<readonly McpToolDifference[] | undefined>()
  return (
    <>
      <Group title={t("mcp.tools.title")} marks={{ "data-dshc-mcp-tools": "changed" }}>
        <NoteRow text={t("mcp.changed.note")} tone="warning" />
        <LoadRow {...props} mode="accept" onAccepted={setDifferences} />
      </Group>
      {differences !== undefined && <DifferencesGroup differences={differences} />}
    </>
  )
}

function ActiveTools(props: { readonly tools: readonly McpToolView[] }) {
  const { t } = useFace()
  const unused = props.tools.filter((tool) => !isMcpToolViewUsable(tool))
  const total = props.tools.length
  const usable = total - unused.length
  const count =
    unused.length === 0
      ? t("mcp.tools.count", { total })
      : t("mcp.tools.countUnused", { total, usable })
  return (
    <Group title={t("mcp.tools.title")} marks={{ "data-dshc-mcp-tools": "active" }}>
      <NoteRow text={count} />
      {unused.map((tool) => (
        <Row
          key={tool.mcpName}
          label={tool.mcpName}
          meta={"unusable" in tool ? tool.unusable : undefined}
          metaTone="warning"
          density="compact"
          trailing={<Tag>{t("mcp.tools.unused")}</Tag>}
          marks={{ "data-dshc-mcp-tool": tool.mcpName }}
        />
      ))}
    </Group>
  )
}

function DifferencesGroup(props: { readonly differences: readonly McpToolDifference[] }) {
  const { t } = useFace()
  return (
    <Group title={t("mcp.changes.title")} marks={{ "data-dshc-mcp-differences": "" }}>
      {props.differences.length === 0 ? (
        <Row label={t("mcp.changes.none")} />
      ) : (
        props.differences.map((difference) => (
          <Row
            key={`${difference.kind}:${difference.mcpName}`}
            label={difference.mcpName}
            density="compact"
            trailing={<Tag>{t(`mcp.changes.${difference.kind}`)}</Tag>}
          />
        ))
      )}
    </Group>
  )
}

type LoadMode = "load" | "reload" | "accept"

const LOAD_LABEL = {
  load: "mcp.tools.load",
  reload: "mcp.tools.reload",
  accept: "mcp.tools.accept",
} as const

function missingText(t: (key: string) => string, plan: LoadPlan): string | undefined {
  if (plan.place === "server" || plan.request !== undefined) return undefined
  if (plan.place === "target" && plan.missing === "account") return t("mcp.tools.needAccount")
  return plan.place === "account" ? t("mcp.tools.needAccount") : t("mcp.tools.needTarget")
}

function LoadRow(
  props: BodyProps & {
    readonly view: McpEntryView
    readonly mode: LoadMode
    onAccepted?(differences: readonly McpToolDifference[]): void
  },
) {
  const face = useFace()
  const { t } = face
  const { view, entry, subject, mode } = props
  const overview = useObservable(face.client.overview)
  const accounts = useObservable(face.client.accounts)
  const [picked, setPicked] = useState<string | undefined>()
  const [pickedAccount, setPickedAccount] = useState<string | undefined>()
  const attempt = useAttempt()
  const plan = loadPlanOf(
    view,
    {
      subject,
      targets: overview.status === "ready" ? overview.value.targets : [],
      connections: accounts.status === "ready" ? accounts.value.connections : [],
      selected: entry.values.accounts,
    },
    picked,
    pickedAccount,
  )
  const request: McpLoadRequest | undefined = plan.request
  const run = async () => {
    if (request === undefined) return
    if (mode === "accept") {
      const result = await attempt.run(() =>
        face.client.mcpActions.acceptChanges(view.entryId, request),
      )
      if (result !== undefined) props.onAccepted?.(result.differences)
      return
    }
    await attempt.run(() => face.client.mcpActions.loadTools(view.entryId, request))
  }
  const missing = missingText(t, plan)
  const busyLabel = mode === "accept" ? t("mcp.tools.accepting") : t("mcp.tools.loading")
  return (
    <>
      <Row
        label={t(LOAD_LABEL[mode])}
        {...(missing === undefined ? {} : { meta: missing, metaTone: "warning" as const })}
        trailing={
          <>
            {plan.place !== "server" && plan.choices.length > 1 && plan.chosen !== undefined && (
              <Select
                label={plan.place === "account" ? t("mcp.tools.account") : t("mcp.tools.target")}
                value={plan.chosen}
                choices={plan.choices}
                disabled={attempt.busy}
                onChange={setPicked}
                marks={{ "data-dshc-mcp-pick": plan.place }}
              />
            )}
            {plan.place === "target" &&
              plan.accountChoices !== undefined &&
              plan.accountChoices.length > 1 &&
              plan.chosenAccount !== undefined && (
                <Select
                  label={t("mcp.tools.account")}
                  value={plan.chosenAccount}
                  choices={plan.accountChoices}
                  disabled={attempt.busy}
                  onChange={setPickedAccount}
                  marks={{ "data-dshc-mcp-pick": "account" }}
                />
              )}
            <Button
              variant={mode === "reload" ? "secondary" : "primary"}
              disabled={attempt.busy || request === undefined}
              onClick={() => void run()}
              marks={{ "data-dshc-mcp-load": mode }}
            >
              {attempt.busy ? busyLabel : t(LOAD_LABEL[mode])}
            </Button>
          </>
        }
      />
      {entry.consents.length > 0 ? (
        <ConsentNote />
      ) : (
        attempt.error !== null && <NoteRow text={attempt.error} tone="danger" />
      )}
    </>
  )
}

function ConsentNote() {
  const { t } = useFace()
  const anchor = useRef<HTMLSpanElement>(null)
  return (
    <NoteRow
      text={t("mcp.tools.consent")}
      tone="warning"
      marks={{ "data-dshc-mcp-consent": "" }}
      trailing={
        <span ref={anchor} className="dshc-fix">
          <Button
            variant="row"
            onClick={() => {
              if (anchor.current !== null) reveal(anchor.current, REVEAL_TARGET.consent)
            }}
            marks={{ "data-dshc-fix": "consent" }}
          >
            {t("mcp.tools.review")}
          </Button>
        </span>
      }
    />
  )
}

function ToolRows(props: {
  readonly tools: readonly McpToolView[]
  readonly choices: ToolChoices
  readonly disabled: boolean
  onChoose(mcpName: string, permission: (typeof PERMISSIONS)[number]): void
}) {
  const { t } = useFace()
  if (props.tools.length === 0) return <Row label={t("mcp.tools.none")} />
  return (
    <>
      {props.tools.map((tool) =>
        isMcpToolViewUsable(tool) ? (
          <Row
            key={tool.mcpName}
            label={tool.name}
            meta={
              tool.name === tool.mcpName
                ? tool.description
                : `${tool.mcpName} · ${tool.description}`
            }
            density="compact"
            marks={{ "data-dshc-mcp-tool": tool.mcpName }}
            trailing={
              <>
                {tool.readOnly && <Tag>{t("mcp.tools.readOnly")}</Tag>}
                <Segmented
                  label={t("mcp.tools.permission", { tool: tool.name })}
                  value={props.choices[tool.mcpName] ?? tool.permission}
                  choices={PERMISSIONS.map((permission) => ({
                    value: permission,
                    label: t(`permission.${permission}`),
                  }))}
                  disabled={props.disabled}
                  onChange={(permission) => props.onChoose(tool.mcpName, permission)}
                  marks={{ "data-dshc-mcp-permission": tool.mcpName }}
                />
              </>
            }
          />
        ) : (
          <Row
            key={tool.mcpName}
            label={tool.mcpName}
            meta={tool.unusable}
            metaTone="warning"
            density="compact"
            trailing={<Tag>{t("mcp.tools.unused")}</Tag>}
            marks={{ "data-dshc-mcp-tool": tool.mcpName }}
          />
        ),
      )}
    </>
  )
}
