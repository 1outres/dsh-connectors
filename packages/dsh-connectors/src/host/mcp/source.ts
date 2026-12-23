import {
  type AnyConnectorSource,
  type ConnectorContext,
  type ConnectorJson,
  type ConnectorText,
  defineSource,
  type Parsed,
  type SourceBuild,
  type SourceCatalogView,
} from "../../contract"
import { buildMcpDefinition } from "../../mcp/definition"
import type { McpFetch } from "../../mcp/fetch"
import type { McpAccountValues } from "../../mcp/session-pool"
import type { McpOAuthDiscovery } from "../../shared/mcp-oauth"
import {
  initialMcpState,
  MCP_SOURCE_ID,
  type McpServerInput,
  type McpSourceState,
  mcpConfigOf,
  mcpServerSummary,
  parseMcpServerInput,
  parseMcpSourceState,
  reviseMcpState,
} from "../../shared/mcp-server"
import { sameMcpValue } from "../../shared/mcp-tools"

export interface McpSourceDeps {
  readonly fetch: McpFetch
  readonly deadline: (ms: number) => AbortSignal
  readonly readState: (entryId: string) => ConnectorJson | undefined
  readonly writeState: (entryId: string, state: ConnectorJson) => Promise<void>
  readonly warn?: (message: string) => void
  readonly openAccount?: (context: ConnectorContext) => Promise<McpAccountValues>
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const problem = (en: string, ja: string): ConnectorText => ({ en, ja })

function draftProblem(): SourceBuild {
  return {
    kind: "problem",
    unfinished: true,
    problem: problem(
      "the tools of this MCP server are not ready yet; load and save them first",
      "この MCP サーバーのツールはまだ使えません。ツールを読み込んで保存してください",
    ),
  }
}

function mismatchProblem(): SourceBuild {
  return {
    kind: "problem",
    problem: problem(
      "the stored state of this MCP server belongs to another configuration",
      "この MCP サーバーの保存された状態は別の設定のものです",
    ),
  }
}

function conflictProblem(id: string): SourceBuild {
  return {
    kind: "problem",
    problem: problem(
      `a connector with the id "${id}" is already registered`,
      `id が "${id}" のコネクターはすでに登録されています`,
    ),
  }
}

function markChanged(deps: McpSourceDeps, entryId: string): Promise<void> {
  return (async () => {
    const raw = deps.readState(entryId)
    if (raw === undefined) return
    const parsed = parseMcpSourceState(raw)
    if (!parsed.ok) {
      deps.warn?.(
        `connector-hub: could not mark MCP entry "${entryId}" as changed: ${parsed.problem.en}`,
      )
      return
    }
    if (parsed.value.phase === "changed") return
    await deps.writeState(entryId, { ...parsed.value, phase: "changed" })
  })()
}

export function createMcpSource(deps: McpSourceDeps): AnyConnectorSource {
  return defineSource<McpServerInput, McpSourceState>({
    id: MCP_SOURCE_ID,
    label: { en: "MCP", ja: "MCP" },
    description: { en: "Add an MCP server.", ja: "MCP サーバーを足す。" },
    icon: { kind: "builtin", name: "mcp" },
    parseInput(raw): Parsed<McpServerInput> {
      return parseMcpServerInput(raw)
    },
    parseState(raw): Parsed<McpSourceState> {
      return parseMcpSourceState(raw)
    },
    initialState(input): McpSourceState {
      return initialMcpState(input)
    },
    reviseState(previous, input): McpSourceState {
      return reviseMcpState(previous, input)
    },
    connectorOf(input): string {
      return input.id
    },
    summary(input): string {
      return mcpServerSummary(input)
    },
    title(input): ConnectorText {
      return { en: input.name }
    },
    build(input, state, catalog: SourceCatalogView): SourceBuild {
      if (!sameMcpValue(state.config, mcpConfigOf(input))) return mismatchProblem()
      if (state.phase === "draft") return draftProblem()
      if (catalog.connector(input.id) !== undefined) return conflictProblem(input.id)
      const oauth: McpOAuthDiscovery | undefined = state.oauth
      try {
        const definition = buildMcpDefinition({
          server: input,
          pinned: state.tools ?? [],
          phase: state.phase,
          fetch: deps.fetch,
          deadline: deps.deadline,
          ...(oauth === undefined ? {} : { oauth }),
          ...(deps.warn === undefined ? {} : { warn: deps.warn }),
          ...(deps.openAccount === undefined ? {} : { openAccount: deps.openAccount }),
          markChanged: (entryId) => markChanged(deps, entryId),
        })
        return { kind: "definition", definition }
      } catch (error) {
        return {
          kind: "problem",
          problem: problem(messageOf(error), "この MCP サーバーの定義を作れませんでした"),
        }
      }
    },
  })
}
