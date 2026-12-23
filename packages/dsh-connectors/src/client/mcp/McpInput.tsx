import { useState } from "react"
import type { TargetKindView } from "../../shared/hub-views"
import { MCP_SERVER_NAME_MAX } from "../../shared/mcp-server"
import type { Translate } from "../dsh"
import { FaceContext, type HubFace, useFace } from "../face"
import { useObservable } from "../hooks"
import type { SourceInputProps } from "../slot-contract"
import { Button, Group, NoteRow, Row, Segmented, Select } from "../ui"
import {
  ANY_SESSION,
  EMPTY_MCP_DRAFT,
  MCP_AUTHS,
  MCP_HEADER_KINDS,
  MCP_TRANSPORTS,
  type McpDraft,
  type McpDraftField,
  type McpDraftIssue,
  mcpDraftIssue,
  mcpInputOf,
  suggestedMcpId,
} from "./draft"
import { LineField, LinesField } from "./fields"

export interface McpInputFace {
  readonly face: HubFace
}

type Change = (change: Partial<McpDraft>) => void

const EMPTY_KINDS: readonly McpDraftIssue["kind"][] = ["id-empty", "name-empty", "command-empty"]

export function issueText(t: Translate, issue: McpDraftIssue): string {
  return t(`mcp.issue.${issue.kind}`)
}

export function takenIds(page: SourceInputProps["page"]): readonly string[] {
  const ids = new Set<string>(page.catalog.map((choice) => choice.id))
  for (const entry of page.entries) if (entry.connector !== undefined) ids.add(entry.connector)
  return [...ids]
}

export function McpInput(props: SourceInputProps & McpInputFace) {
  return (
    <FaceContext.Provider value={props.face}>
      <McpForm {...props} />
    </FaceContext.Provider>
  )
}

function McpForm(props: SourceInputProps) {
  const face = useFace()
  const { t } = face
  const overview = useObservable(face.client.overview)
  const [draft, setDraft] = useState<McpDraft>(EMPTY_MCP_DRAFT)
  const [idEdited, setIdEdited] = useState(false)
  const change: Change = (next) => setDraft((current) => ({ ...current, ...next }))
  const issue = mcpDraftIssue(draft, takenIds(props.page))
  const problemOf = (field: McpDraftField, value: string): string | undefined =>
    issue?.field === field && value.trim() !== "" ? issueText(t, issue) : undefined
  const kinds =
    overview.status === "ready"
      ? overview.value.kinds.filter((kind) => (kind.sessionClasses?.length ?? 0) > 0)
      : []
  return (
    <div className="dshc-form" data-dshc-mcp-form="">
      <Group title={t("mcp.group.server")}>
        <LineField
          label={t("mcp.field.name")}
          value={draft.name}
          maxLength={MCP_SERVER_NAME_MAX}
          placeholder="Notes"
          problem={problemOf("name", draft.name)}
          marks={{ "data-dshc-mcp-field": "name" }}
          onChange={(name) => change(idEdited ? { name } : { name, id: suggestedMcpId(name) })}
        />
        <LineField
          label={t("mcp.field.id")}
          value={draft.id}
          placeholder="notes"
          meta={draft.id.trim() === "" ? undefined : t("mcp.field.idMeta", { id: draft.id.trim() })}
          problem={problemOf("id", draft.id)}
          marks={{ "data-dshc-mcp-field": "id" }}
          onChange={(id) => {
            setIdEdited(true)
            change({ id })
          }}
        />
      </Group>
      <Group title={t("mcp.group.connection")}>
        <Row
          label={t("mcp.field.transport")}
          trailing={
            <Segmented
              label={t("mcp.field.transport")}
              value={draft.transport}
              choices={MCP_TRANSPORTS.map((kind) => ({
                value: kind,
                label: t(`mcp.transport.${kind}`),
              }))}
              onChange={(transport) => change({ transport })}
              marks={{ "data-dshc-mcp-field": "transport" }}
            />
          }
        />
        {draft.transport === "http" ? (
          <HttpFields draft={draft} change={change} problemOf={problemOf} />
        ) : (
          <StdioFields draft={draft} change={change} problemOf={problemOf} />
        )}
      </Group>
      {draft.transport === "http" && (
        <AuthGroup draft={draft} change={change} problemOf={problemOf} />
      )}
      {kinds.length > 0 && <SessionsGroup kinds={kinds} draft={draft} change={change} />}
      <FormActions
        issue={issue}
        onCancel={props.cancel}
        onContinue={() => props.choose(mcpInputOf(draft))}
      />
    </div>
  )
}

interface FieldsProps {
  readonly draft: McpDraft
  readonly change: Change
  problemOf(field: McpDraftField, value: string): string | undefined
}

function HttpFields({ draft, change, problemOf }: FieldsProps) {
  const { t } = useFace()
  return (
    <>
      <LineField
        label={t("mcp.field.url")}
        value={draft.url}
        placeholder="https://"
        problem={problemOf("url", draft.url)}
        marks={{ "data-dshc-mcp-field": "url" }}
        onChange={(url) => change({ url })}
      />
      <LinesField
        label={t("mcp.field.headers")}
        meta={t("mcp.field.headersMeta")}
        value={draft.headers}
        placeholder="X-Team: blue"
        rows={2}
        problem={problemOf("headers", draft.headers)}
        marks={{ "data-dshc-mcp-field": "headers" }}
        onChange={(headers) => change({ headers })}
      />
    </>
  )
}

function StdioFields({ draft, change, problemOf }: FieldsProps) {
  const { t } = useFace()
  return (
    <>
      <LineField
        label={t("mcp.field.command")}
        value={draft.command}
        placeholder="npx"
        problem={problemOf("command", draft.command)}
        marks={{ "data-dshc-mcp-field": "command" }}
        onChange={(command) => change({ command })}
      />
      <LinesField
        label={t("mcp.field.args")}
        meta={t("mcp.field.argsMeta")}
        value={draft.args}
        placeholder={"-y\n@acme/mcp-server"}
        problem={problemOf("args", draft.args)}
        marks={{ "data-dshc-mcp-field": "args" }}
        onChange={(args) => change({ args })}
      />
      <LinesField
        label={t("mcp.field.env")}
        meta={t("mcp.field.envMeta")}
        value={draft.env}
        placeholder="NAME=value"
        rows={2}
        problem={problemOf("env", draft.env)}
        marks={{ "data-dshc-mcp-field": "env" }}
        onChange={(env) => change({ env })}
      />
      <LinesField
        label={t("mcp.field.accountEnv")}
        meta={t("mcp.field.accountEnvMeta")}
        value={draft.accountEnv}
        placeholder="API_TOKEN"
        rows={2}
        problem={problemOf("accountEnv", draft.accountEnv)}
        marks={{ "data-dshc-mcp-field": "accountEnv" }}
        onChange={(accountEnv) => change({ accountEnv })}
      />
      <LineField
        label={t("mcp.field.cwd")}
        meta={t("mcp.field.cwdMeta")}
        value={draft.cwd}
        placeholder="tools"
        problem={problemOf("cwd", draft.cwd)}
        marks={{ "data-dshc-mcp-field": "cwd" }}
        onChange={(cwd) => change({ cwd })}
      />
      <LinesField
        label={t("mcp.field.setup")}
        meta={t("mcp.field.setupMeta")}
        value={draft.setup}
        placeholder="npm install -g @acme/mcp-server"
        marks={{ "data-dshc-mcp-field": "setup" }}
        onChange={(setup) => change({ setup })}
      />
      <NoteRow text={t("mcp.stdio.setupNote")} marks={{ "data-dshc-mcp-setup-note": "" }} />
      <NoteRow
        text={t("mcp.stdio.hostNote")}
        tone="warning"
        marks={{ "data-dshc-mcp-host-note": "" }}
      />
    </>
  )
}

function AuthGroup({ draft, change, problemOf }: FieldsProps) {
  const { t } = useFace()
  return (
    <Group title={t("mcp.group.signIn")}>
      <Row
        label={t("mcp.field.auth")}
        trailing={
          <Segmented
            label={t("mcp.field.auth")}
            value={draft.auth}
            choices={MCP_AUTHS.map((kind) => ({ value: kind, label: t(`mcp.auth.${kind}`) }))}
            onChange={(auth) => change({ auth })}
            marks={{ "data-dshc-mcp-field": "auth" }}
          />
        }
      />
      {draft.auth === "header" && (
        <>
          <Row
            label={t("mcp.field.header")}
            trailing={
              <Segmented
                label={t("mcp.field.header")}
                value={draft.header}
                choices={MCP_HEADER_KINDS.map((kind) => ({
                  value: kind,
                  label: t(`mcp.header.${kind}`),
                }))}
                onChange={(header) => change({ header })}
                marks={{ "data-dshc-mcp-field": "header" }}
              />
            }
          />
          {draft.header === "header" && (
            <LineField
              label={t("mcp.field.headerName")}
              value={draft.headerName}
              placeholder="X-Api-Key"
              problem={problemOf("headerName", draft.headerName)}
              marks={{ "data-dshc-mcp-field": "headerName" }}
              onChange={(headerName) => change({ headerName })}
            />
          )}
        </>
      )}
      {draft.auth === "oauth" && (
        <LinesField
          label={t("mcp.field.scopes")}
          meta={t("mcp.field.scopesMeta")}
          value={draft.scopes}
          rows={2}
          problem={problemOf("scopes", draft.scopes)}
          marks={{ "data-dshc-mcp-field": "scopes" }}
          onChange={(scopes) => change({ scopes })}
        />
      )}
      {draft.auth !== "none" && <NoteRow text={t("mcp.auth.later")} />}
    </Group>
  )
}

function SessionsGroup(props: {
  readonly kinds: readonly TargetKindView[]
  readonly draft: McpDraft
  readonly change: Change
}) {
  const face = useFace()
  const { t } = face
  const { draft, change } = props
  return (
    <Group title={t("mcp.group.sessions")} marks={{ "data-dshc-mcp-sessions": "" }}>
      {props.kinds.map((kind) => (
        <Row
          key={kind.id}
          label={face.text(kind.name)}
          trailing={
            <Select
              label={face.text(kind.name)}
              value={draft.sessions[kind.id] ?? ANY_SESSION}
              choices={[
                { value: ANY_SESSION, label: t("mcp.sessions.any") },
                ...(kind.sessionClasses ?? []).map((session) => ({
                  value: session.id,
                  label: face.text(session.label),
                })),
              ]}
              onChange={(value) => change({ sessions: { ...draft.sessions, [kind.id]: value } })}
              marks={{ "data-dshc-mcp-session": kind.id }}
            />
          }
        />
      ))}
    </Group>
  )
}

function FormActions(props: {
  readonly issue: McpDraftIssue | undefined
  onCancel(): void
  onContinue(): void
}) {
  const { t } = useFace()
  const { issue } = props
  return (
    <>
      <Group>
        <NoteRow
          text={issue === undefined ? t("mcp.form.next") : issueText(t, issue)}
          tone={issue === undefined || EMPTY_KINDS.includes(issue.kind) ? undefined : "warning"}
          marks={{ "data-dshc-mcp-issue": issue?.kind ?? "" }}
        />
      </Group>
      <div className="dshc-actions dshc-actions-page">
        <Button variant="secondary" onClick={props.onCancel}>
          {t("mcp.form.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={issue !== undefined}
          onClick={props.onContinue}
          marks={{ "data-dshc-mcp-continue": "" }}
        >
          {t("mcp.form.continue")}
        </Button>
      </div>
    </>
  )
}
