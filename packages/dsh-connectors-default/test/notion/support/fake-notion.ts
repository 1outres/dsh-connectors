import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

export const NOTION_KEY = "ntn_fake_workspace_token_000000000000000000000"
export const PAT_KEY = "ntn_fake_personal_token_00000000000000000000000"
export const NOTION_BOT = {
  id: "bot-1",
  name: "Notion Bot",
  workspaceName: "Acme Workspace",
}
export const ANN = { id: "user-1", name: "Ann", email: "ann@example.com" }
export const BOB = { id: "user-2", name: "Bob", email: "bob@example.com" }
export const NOTION_VERSION = "2026-12-01"

export interface FakeUser {
  readonly id: string
  name: string
  email?: string
  type: "person" | "bot"
}

export interface FakePropertySchema {
  readonly id: string
  readonly type: string
  readonly options?: readonly string[]
  readonly dataSourceId?: string
}

export interface FakeDataSource {
  readonly id: string
  title: string
  parent: Record<string, unknown>
  properties: Record<string, FakePropertySchema>
  lastEditedTime: string
  inTrash: boolean
}

export interface FakePage {
  readonly id: string
  readonly parent: Record<string, unknown>
  properties: Record<string, unknown>
  markdown: string
  createdTime: string
  lastEditedTime: string
  createdBy: string
  lastEditedBy: string
  inTrash: boolean
  truncated: boolean
  unknownBlockIds: string[]
}

export interface FakeBlock {
  readonly id: string
  type: string
  parentId: string
  content: Record<string, unknown>
  hasChildren: boolean
  inTrash: boolean
  createdTime: string
  lastEditedTime: string
  createdBy: string
  lastEditedBy: string
}

export interface FakeComment {
  readonly id: string
  readonly parent: Record<string, unknown>
  discussionId: string
  richText: readonly { readonly plain_text: string }[]
  createdBy: string
  createdTime: string
  lastEditedTime: string
}

export interface FakeFailure {
  readonly status: number
  readonly code: string
  readonly message: string
  readonly headers?: Readonly<Record<string, string>>
  readonly additionalData?: Readonly<Record<string, unknown>>
  readonly requestId?: string
}

export interface FakeCall {
  readonly method: string
  readonly path: string
  readonly query: Readonly<Record<string, string | readonly string[]>>
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly body: unknown
}

function queryOf(search: URLSearchParams): Record<string, string | readonly string[]> {
  const values: Record<string, string | string[]> = {}
  for (const [key, value] of search) {
    const current = values[key]
    if (current === undefined) values[key] = value
    else if (Array.isArray(current)) current.push(value)
    else values[key] = [current, value]
  }
  return values
}

const textOfRichText = (value: unknown): string => {
  if (!Array.isArray(value)) return ""
  return value
    .map((item) => {
      if (typeof item !== "object" || item === null) return ""
      const record = item as {
        readonly plain_text?: unknown
        readonly text?: { readonly content?: unknown }
      }
      if (typeof record.plain_text === "string") return record.plain_text
      if (typeof record.text?.content === "string") return record.text.content
      return ""
    })
    .join("")
}

const richTextOf = (text: string) => [{ type: "text", text: { content: text }, plain_text: text }]

const iso = (ms: number) => new Date(Math.floor(ms / 60_000) * 60_000).toISOString()

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const PROPERTY_TYPES = [
  "title",
  "rich_text",
  "number",
  "checkbox",
  "select",
  "status",
  "multi_select",
  "date",
  "people",
  "files",
  "relation",
  "rollup",
  "formula",
  "url",
  "email",
  "phone_number",
  "created_time",
  "last_edited_time",
  "created_by",
  "last_edited_by",
  "unique_id",
  "verification",
] as const

export function createFakeNotion() {
  const users = new Map<string, FakeUser>()
  const pages = new Map<string, FakePage>()
  const dataSources = new Map<string, FakeDataSource>()
  const databases = new Map<
    string,
    {
      readonly id: string
      title: string
      parent: Record<string, unknown>
      dataSourceIds: readonly string[]
    }
  >()
  const blocks = new Map<string, FakeBlock>()
  const comments = new Map<string, FakeComment>()
  const failures = new Map<string, FakeFailure>()
  const calls: FakeCall[] = []
  const state = {
    ownerType: "workspace" as "workspace" | "user",
    queryIncomplete: false,
  }
  let now = Date.parse("2026-12-28T02:00:00.000Z")
  let pageCounter = 0
  let dataSourceCounter = 0
  let databaseCounter = 0
  let blockCounter = 0
  let commentCounter = 0
  let discussionCounter = 0
  let server: ReturnType<typeof createServer>
  let origin = ""

  const time = () => iso(now)
  const next = (prefix: string, count: number) => `${prefix}-${count}`
  const bot = { ...NOTION_BOT }
  users.set(bot.id, { id: bot.id, name: bot.name, type: "bot" })
  users.set(ANN.id, { ...ANN, type: "person" })
  users.set(BOB.id, { ...BOB, type: "person" })

  const normalizeProperty = (
    _name: string,
    value: unknown,
    schema: FakePropertySchema | undefined,
  ): Record<string, unknown> | unknown => {
    if (!isRecord(value)) return value
    const type =
      (typeof value.type === "string" ? value.type : undefined) ??
      schema?.type ??
      PROPERTY_TYPES.find((candidate) => Object.hasOwn(value, candidate))
    if (type === undefined) return value
    const normalized = {
      ...value,
      ...(value.id === undefined && schema?.id !== undefined ? { id: schema.id } : {}),
      type,
    }
    return type === "title" || type === "rich_text"
      ? { ...normalized, [type]: richTextOf(textOfRichText(value[type])) }
      : normalized
  }

  const schemaForPage = (page: FakePage): Record<string, FakePropertySchema> => {
    const dataSourceId = page.parent.data_source_id
    return typeof dataSourceId === "string" ? (dataSources.get(dataSourceId)?.properties ?? {}) : {}
  }

  const propertiesOf = (page: FakePage): Record<string, unknown> => {
    const schema = schemaForPage(page)
    return Object.fromEntries(
      Object.entries(page.properties).map(([name, value]) => [
        name,
        normalizeProperty(name, value, schema[name]),
      ]),
    )
  }

  const titleOfProperties = (properties: Record<string, unknown>): string => {
    for (const value of Object.values(properties)) {
      if (isRecord(value) && value.type === "title") return textOfRichText(value.title)
    }
    return ""
  }

  const titleOf = (page: FakePage) => titleOfProperties(propertiesOf(page)) || "(untitled)"

  const pageView = (page: FakePage) => ({
    object: "page",
    id: page.id,
    created_time: page.createdTime,
    last_edited_time: page.lastEditedTime,
    in_trash: page.inTrash,
    url: `${origin}/pages/${page.id}`,
    public_url: null,
    icon: null,
    cover: null,
    parent: page.parent,
    properties: propertiesOf(page),
    created_by: { object: "user", id: page.createdBy },
    last_edited_by: { object: "user", id: page.lastEditedBy },
  })

  const presentDataSource = (source: FakeDataSource) => ({
    object: "data_source",
    id: source.id,
    title: richTextOf(source.title),
    properties: Object.fromEntries(
      Object.entries(source.properties).map(([name, property]) => [
        name,
        {
          id: property.id,
          type: property.type,
          ...(property.type === "select" ||
          property.type === "status" ||
          property.type === "multi_select"
            ? {
                [property.type]: {
                  options: (property.options ?? []).map((option) => ({ name: option })),
                },
              }
            : {}),
          ...(property.type === "relation" && property.dataSourceId !== undefined
            ? { relation: { data_source_id: property.dataSourceId } }
            : {}),
        },
      ]),
    ),
    parent: source.parent,
    database_parent: { type: "page_id", page_id: "parent-page" },
    database_type: null,
    created_time: source.lastEditedTime,
    created_by: { object: "user", id: bot.id },
    last_edited_time: source.lastEditedTime,
    last_edited_by: { object: "user", id: bot.id },
    in_trash: source.inTrash,
  })

  const pagePropertiesForSearch = (
    page: FakePage,
    filterProperties: readonly string[],
  ): Record<string, unknown> => {
    const properties = propertiesOf(page)
    const titleKey = Object.entries(properties).find(
      ([, value]) => isRecord(value) && value.type === "title",
    )?.[0]
    const wanted = filterProperties.map((name) => (name === "title" ? (titleKey ?? "title") : name))
    if (wanted.length === 0) {
      return titleKey === undefined ? {} : { [titleKey]: properties[titleKey] }
    }
    return Object.fromEntries(
      wanted.flatMap((name) => (Object.hasOwn(properties, name) ? [[name, properties[name]]] : [])),
    )
  }

  const pageForList = (page: FakePage, filterProperties: readonly string[]) => ({
    ...pageView(page),
    properties: pagePropertiesForSearch(page, filterProperties),
  })

  const blockView = (block: FakeBlock) => ({
    object: "block",
    id: block.id,
    parent: pages.has(block.parentId)
      ? { type: "page_id", page_id: block.parentId }
      : { type: "block_id", block_id: block.parentId },
    type: block.type,
    created_time: block.createdTime,
    last_edited_time: block.lastEditedTime,
    created_by: { object: "user", id: block.createdBy },
    last_edited_by: { object: "user", id: block.lastEditedBy },
    has_children: block.hasChildren,
    in_trash: block.inTrash,
    [block.type]: block.content,
  })

  const commentView = (comment: FakeComment) => ({
    object: "comment",
    id: comment.id,
    parent: comment.parent,
    discussion_id: comment.discussionId,
    created_time: comment.createdTime,
    last_edited_time: comment.lastEditedTime,
    created_by: { object: "user", id: comment.createdBy },
    rich_text: comment.richText,
    display_name: {
      type: "user",
      resolved_name: users.get(comment.createdBy)?.name ?? null,
    },
    original_content_deleted: false,
    has_pending_attachments: false,
    attachments: [],
  })

  const userView = (user: FakeUser) =>
    user.type === "bot"
      ? {
          object: "user",
          id: user.id,
          name: user.name,
          avatar_url: null,
          type: "bot",
          bot: {
            owner: {
              type: state.ownerType,
              ...(state.ownerType === "workspace"
                ? { workspace: true }
                : { user: { id: ANN.id, object: "user" } }),
            },
            workspace_name: bot.workspaceName,
            workspace_id: "workspace-1",
            workspace_limits: { max_file_upload_size_in_bytes: 20 * 1024 * 1024 },
          },
        }
      : {
          object: "user",
          id: user.id,
          name: user.name,
          avatar_url: null,
          type: "person",
          person: { email: user.email ?? "" },
        }

  const paginate = <T>(items: readonly T[], pageSize: number, startCursor: string | undefined) => {
    const offset = startCursor === undefined ? 0 : Number(startCursor)
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("invalid start_cursor")
    const results = items.slice(offset, offset + pageSize)
    const nextOffset = offset + results.length
    return {
      object: "list" as const,
      results,
      next_cursor: nextOffset < items.length ? String(nextOffset) : null,
      has_more: nextOffset < items.length,
    }
  }

  const sortValue = (page: FakePage, property: string): string | number | boolean | null => {
    if (property === "created_time") return page.createdTime
    if (property === "last_edited_time") return page.lastEditedTime
    const properties = propertiesOf(page)
    const value = Object.entries(properties).find(
      ([name, item]) => name === property || (isRecord(item) && item.id === property),
    )?.[1]
    if (!isRecord(value)) return null
    const type = value.type
    if (type === "title" || type === "rich_text") return textOfRichText(value[type])
    if (type === "number") return typeof value.number === "number" ? value.number : null
    if (type === "checkbox") return value.checkbox === true
    if (type === "select" || type === "status")
      return isRecord(value[type]) ? String(value[type].name ?? "") : ""
    if (type === "date") return isRecord(value.date) ? String(value.date.start ?? "") : ""
    return null
  }

  const compare = (
    left: string | number | boolean | null,
    right: string | number | boolean | null,
  ) => {
    if (left === right) return 0
    if (left === null) return 1
    if (right === null) return -1
    return left < right ? -1 : 1
  }

  const propertyValue = (page: FakePage, name: string): Record<string, unknown> | undefined => {
    const properties = propertiesOf(page)
    const found = Object.entries(properties).find(
      ([key, item]) => key === name || (isRecord(item) && item.id === name),
    )
    return found !== undefined && isRecord(found[1])
      ? (found[1] as Record<string, unknown>)
      : undefined
  }

  const matchCondition = (
    value: unknown,
    type: string,
    condition: Record<string, unknown>,
  ): boolean => {
    if (type === "checkbox") return value === condition.equals
    if (type === "number") {
      if (typeof value !== "number") return false
      if (typeof condition.equals === "number") return value === condition.equals
      if (typeof condition.greater_than === "number") return value > condition.greater_than
      if (typeof condition.less_than === "number") return value < condition.less_than
      return true
    }
    const text = textOfRichText(value)
    if (typeof condition.equals === "string") return text === condition.equals
    if (typeof condition.contains === "string") return text.includes(condition.contains)
    if (typeof condition.does_not_contain === "string")
      return !text.includes(condition.does_not_contain)
    return true
  }

  const matchesFilter = (page: FakePage, filter: Record<string, unknown>): boolean => {
    if (Array.isArray(filter.and)) {
      return filter.and.every((entry) => isRecord(entry) && matchesFilter(page, entry))
    }
    if (Array.isArray(filter.or)) {
      return filter.or.some((entry) => isRecord(entry) && matchesFilter(page, entry))
    }
    if (typeof filter.timestamp === "string") {
      const condition = filter[filter.timestamp]
      if (!isRecord(condition)) return true
      const value = filter.timestamp === "created_time" ? page.createdTime : page.lastEditedTime
      if (typeof condition.after === "string" && value <= condition.after) return false
      if (typeof condition.on_or_after === "string" && value < condition.on_or_after) return false
      if (typeof condition.before === "string" && value >= condition.before) return false
      if (typeof condition.on_or_before === "string" && value > condition.on_or_before) return false
      return true
    }
    const property =
      typeof filter.property === "string" ? propertyValue(page, filter.property) : undefined
    if (property === undefined) return false
    const type = typeof property.type === "string" ? property.type : ""
    if (type === "select" || type === "status") {
      const option = isRecord(property[type]) ? property[type].name : undefined
      return matchCondition(
        option,
        "rich_text",
        isRecord(filter[type]) ? (filter[type] as Record<string, unknown>) : {},
      )
    }
    if (type === "multi_select") {
      if (!Array.isArray(property.multi_select)) return false
      const names = property.multi_select.map((item) =>
        isRecord(item) && typeof item.name === "string" ? item.name : "",
      )
      const condition = isRecord(filter.multi_select) ? filter.multi_select : {}
      if (typeof condition.contains === "string") return names.includes(condition.contains)
      if (typeof condition.does_not_contain === "string")
        return !names.includes(condition.does_not_contain)
      return true
    }
    if (type === "relation") {
      const ids = Array.isArray(property.relation)
        ? property.relation.map((item) =>
            isRecord(item) && typeof item.id === "string" ? item.id : "",
          )
        : []
      const condition = isRecord(filter.relation) ? filter.relation : {}
      return typeof condition.contains === "string" ? ids.includes(condition.contains) : true
    }
    if (type === "date") {
      const date = isRecord(property.date) ? property.date.start : undefined
      if (typeof date !== "string") return false
      const condition = isRecord(filter.date) ? filter.date : {}
      if (typeof condition.after === "string" && date <= condition.after) return false
      if (typeof condition.before === "string" && date >= condition.before) return false
      if (typeof condition.on_or_after === "string" && date < condition.on_or_after) return false
      if (typeof condition.on_or_before === "string" && date > condition.on_or_before) return false
      return true
    }
    return matchCondition(
      property[type],
      type,
      isRecord(filter[type]) ? (filter[type] as Record<string, unknown>) : {},
    )
  }

  const applyFilterProperties = (
    page: FakePage,
    filterProperties: readonly string[],
  ): Record<string, unknown> => {
    const properties = propertiesOf(page)
    const titleKey = Object.entries(properties).find(
      ([, value]) => isRecord(value) && value.type === "title",
    )?.[0]
    const wanted = filterProperties.map((name) => (name === "title" ? (titleKey ?? "title") : name))
    if (wanted.length === 0) {
      return titleKey === undefined ? {} : { [titleKey]: properties[titleKey] }
    }
    return Object.fromEntries(
      wanted.flatMap((name) => (Object.hasOwn(properties, name) ? [[name, properties[name]]] : [])),
    )
  }

  const parseBody = async (request: IncomingMessage): Promise<unknown> => {
    const chunks: Buffer[] = []
    for await (const chunk of request)
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    const text = Buffer.concat(chunks).toString("utf8")
    if (text === "") return undefined
    return JSON.parse(text)
  }

  const send = (
    response: ServerResponse,
    status: number,
    body: unknown,
    headers: Readonly<Record<string, string>> = {},
  ) => {
    const payload = JSON.stringify(body)
    response.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      ...headers,
    })
    response.end(payload)
  }

  const error = (
    response: ServerResponse,
    status: number,
    code: string,
    message: string,
    extra: {
      readonly headers?: Readonly<Record<string, string>>
      readonly additionalData?: Readonly<Record<string, unknown>>
      readonly requestId?: string
    } = {},
  ) =>
    send(
      response,
      status,
      {
        object: "error",
        status,
        code,
        message,
        ...(extra.requestId === undefined ? {} : { request_id: extra.requestId }),
        ...(extra.additionalData === undefined ? {} : { additional_data: extra.additionalData }),
      },
      extra.headers ?? {},
    )

  const normalizeId = (value: string) => decodeURIComponent(value)

  const route = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const method = request.method ?? "GET"
    const url = new URL(request.url ?? "/", origin)
    const path = url.pathname
    const query: Record<string, string> = {}
    for (const [key, value] of url.searchParams) {
      if (!Object.hasOwn(query, key)) query[key] = value
    }
    const filterProperties = url.searchParams.getAll("filter_properties")
    let body: unknown
    try {
      body = await parseBody(request)
    } catch {
      error(response, 400, "invalid_json", "Error parsing JSON body.")
      return
    }
    calls.push({
      method,
      path,
      query: queryOf(url.searchParams),
      headers: { ...request.headers },
      body,
    })
    const authorization = request.headers.authorization
    const token =
      typeof authorization === "string" && authorization.startsWith("Bearer ")
        ? authorization.slice("Bearer ".length)
        : undefined
    if (token === undefined || (token !== NOTION_KEY && token !== PAT_KEY)) {
      error(response, 401, "unauthorized", "API token is invalid.")
      return
    }
    if (request.headers["notion-version"] !== NOTION_VERSION) {
      error(response, 400, "missing_version", "Notion-Version header is missing or wrong.")
      return
    }
    const failure = failures.get(`${method} ${path}`) ?? failures.get(path)
    if (failure !== undefined) {
      error(response, failure.status, failure.code, failure.message, {
        ...(failure.headers === undefined ? {} : { headers: failure.headers }),
        ...(failure.additionalData === undefined ? {} : { additionalData: failure.additionalData }),
        ...(failure.requestId === undefined ? {} : { requestId: failure.requestId }),
      })
      return
    }
    if (method === "GET" && path === "/v1/users/me") {
      send(response, 200, userView({ id: bot.id, name: bot.name, type: "bot" }))
      return
    }
    if (method === "GET" && path === "/v1/users") {
      const pageSize = Number(query.page_size ?? "100")
      const list = paginate([...users.values()].map(userView), pageSize, query.start_cursor)
      send(response, 200, { ...list, type: "user", user: {} })
      return
    }
    if (method === "POST" && path === "/v1/search") {
      const input = isRecord(body) ? body : {}
      const filter = isRecord(input.filter) ? input.filter : {}
      const queryText = typeof input.query === "string" ? input.query.toLowerCase() : ""
      const wanted = typeof filter.value === "string" ? filter.value : undefined
      const trashed = typeof filter.in_trash === "boolean" ? filter.in_trash : false
      const pageSize = Number(input.page_size ?? "25")
      const pageResults =
        wanted === "data_source"
          ? []
          : [...pages.values()].filter(
              (page) =>
                page.inTrash === trashed &&
                (queryText === "" || titleOf(page).toLowerCase().includes(queryText)),
            )
      const sourceResults =
        wanted === "page"
          ? []
          : [...dataSources.values()].filter(
              (source) =>
                source.inTrash === trashed &&
                (queryText === "" || source.title.toLowerCase().includes(queryText)),
            )
      const results = [
        ...pageResults.map((page) => pageForList(page, filterProperties)),
        ...sourceResults.map(presentDataSource),
      ].sort((left, right) => {
        const leftTime = isRecord(left) ? String(left.last_edited_time ?? "") : ""
        const rightTime = isRecord(right) ? String(right.last_edited_time ?? "") : ""
        return leftTime < rightTime ? 1 : leftTime > rightTime ? -1 : 0
      })
      const list = paginate(
        results,
        pageSize,
        typeof input.start_cursor === "string" ? input.start_cursor : undefined,
      )
      send(response, 200, { ...list, type: "page_or_data_source", page_or_data_source: {} })
      return
    }
    const sourceMatch = /^\/v1\/data_sources\/([^/]+)$/.exec(path)
    if (method === "GET" && sourceMatch !== null) {
      const source = dataSources.get(normalizeId(sourceMatch[1] ?? ""))
      if (source === undefined) {
        error(response, 404, "object_not_found", "Could not find data source.")
        return
      }
      send(response, 200, presentDataSource(source))
      return
    }
    const databaseMatch = /^\/v1\/databases\/([^/]+)$/.exec(path)
    if (method === "GET" && databaseMatch !== null) {
      const database = databases.get(normalizeId(databaseMatch[1] ?? ""))
      if (database === undefined) {
        error(response, 404, "object_not_found", "Could not find database.")
        return
      }
      send(response, 200, {
        object: "database",
        id: database.id,
        title: richTextOf(database.title),
        parent: database.parent,
        data_sources: database.dataSourceIds.map((id) => {
          const source = dataSources.get(id)
          return { id, name: source?.title ?? "", title: richTextOf(source?.title ?? "") }
        }),
        last_edited_time: time(),
        in_trash: false,
      })
      return
    }
    const queryMatch = /^\/v1\/data_sources\/([^/]+)\/query$/.exec(path)
    if (method === "POST" && queryMatch !== null) {
      const id = normalizeId(queryMatch[1] ?? "")
      const source = dataSources.get(id)
      if (source === undefined) {
        error(response, 404, "object_not_found", "Could not find data source.")
        return
      }
      const input = isRecord(body) ? body : {}
      const pageSize = Number(input.page_size ?? "25")
      let matches = [...pages.values()].filter((page) => {
        const dataSourceId = page.parent.data_source_id
        if (dataSourceId !== id) return false
        if (page.inTrash) return false
        const filter = isRecord(input.filter) ? input.filter : undefined
        return filter === undefined || matchesFilter(page, filter)
      })
      const sorts = Array.isArray(input.sorts) ? input.sorts : []
      for (const sort of [...sorts].reverse()) {
        if (!isRecord(sort)) continue
        const property = typeof sort.property === "string" ? sort.property : undefined
        const timestamp = typeof sort.timestamp === "string" ? sort.timestamp : undefined
        const direction = sort.direction === "descending" ? -1 : 1
        const key = property ?? timestamp
        if (key === undefined) continue
        matches = matches.sort(
          (left, right) => direction * compare(sortValue(left, key), sortValue(right, key)),
        )
      }
      const filterProperties = url.searchParams.getAll("filter_properties")
      const results = matches.map((page) => ({
        ...pageForList(page, filterProperties),
        properties: applyFilterProperties(page, filterProperties),
      }))
      if (input.result_type === "data_source") {
        send(response, 200, {
          object: "list",
          results: [],
          next_cursor: null,
          has_more: false,
          request_status: { type: "complete" },
        })
        return
      }
      const list = paginate(
        results,
        pageSize,
        typeof input.start_cursor === "string" ? input.start_cursor : undefined,
      )
      send(response, 200, {
        ...list,
        type: "page_or_data_source",
        page_or_data_source: {},
        request_status: state.queryIncomplete
          ? { type: "incomplete", incomplete_reason: "query_result_limit_reached" }
          : { type: "complete" },
      })
      return
    }
    const pageMatch = /^\/v1\/pages\/([^/]+)$/.exec(path)
    if (method === "GET" && pageMatch !== null) {
      const page = pages.get(normalizeId(pageMatch[1] ?? ""))
      if (page === undefined) {
        error(response, 404, "object_not_found", "Could not find page.")
        return
      }
      send(response, 200, pageView(page))
      return
    }
    if (method === "PATCH" && pageMatch !== null) {
      const page = pages.get(normalizeId(pageMatch[1] ?? ""))
      if (page === undefined) {
        error(response, 404, "object_not_found", "Could not find page.")
        return
      }
      const input = isRecord(body) ? body : {}
      if (isRecord(input.properties)) {
        page.properties = { ...page.properties, ...input.properties }
      }
      if (typeof input.in_trash === "boolean") page.inTrash = input.in_trash
      page.lastEditedTime = time()
      page.lastEditedBy = bot.id
      send(response, 200, pageView(page))
      return
    }
    if (method === "POST" && path === "/v1/pages") {
      const input = isRecord(body) ? body : {}
      const parent = isRecord(input.parent) ? input.parent : {}
      let parentObject: Record<string, unknown>
      if (typeof parent.page_id === "string") {
        const parentPage = pages.get(parent.page_id)
        if (parentPage === undefined) {
          error(response, 404, "object_not_found", "Could not find parent page.")
          return
        }
        parentObject = { type: "page_id", page_id: parentPage.id }
      } else if (typeof parent.data_source_id === "string") {
        const source = dataSources.get(parent.data_source_id)
        if (source === undefined) {
          error(response, 404, "object_not_found", "Could not find parent data source.")
          return
        }
        parentObject = { type: "data_source_id", data_source_id: source.id }
      } else {
        error(
          response,
          400,
          "validation_error",
          "parent.page_id or parent.data_source_id is required",
        )
        return
      }
      const properties = isRecord(input.properties) ? { ...input.properties } : {}
      if (Object.keys(properties).length === 0) {
        properties.title = { title: richTextOf("Untitled") }
      }
      const id = next("page", ++pageCounter)
      const created = time()
      const page: FakePage = {
        id,
        parent: parentObject,
        properties,
        markdown: typeof input.markdown === "string" ? input.markdown : "",
        createdTime: created,
        lastEditedTime: created,
        createdBy: bot.id,
        lastEditedBy: bot.id,
        inTrash: false,
        truncated: false,
        unknownBlockIds: [],
      }
      pages.set(id, page)
      send(response, 200, pageView(page))
      return
    }
    const markdownMatch = /^\/v1\/pages\/([^/]+)\/markdown$/.exec(path)
    if (markdownMatch !== null) {
      const page = pages.get(normalizeId(markdownMatch[1] ?? ""))
      if (page === undefined) {
        error(response, 404, "object_not_found", "Could not find page.")
        return
      }
      if (method === "GET") {
        send(response, 200, {
          object: "page_markdown",
          id: page.id,
          markdown: page.markdown,
          truncated: page.truncated,
          unknown_block_ids: page.unknownBlockIds,
        })
        return
      }
      if (method === "PATCH") {
        const input = isRecord(body) ? body : {}
        const type = input.type
        if (type === "insert_content") {
          const insert = isRecord(input.insert_content) ? input.insert_content : {}
          const content = typeof insert.content === "string" ? insert.content : ""
          const position = isRecord(insert.position) ? insert.position : {}
          const kind = position.type
          if (kind === "start") {
            page.markdown = page.markdown === "" ? content : `${content}\n\n${page.markdown}`
          } else if (kind === "end" || kind === undefined) {
            page.markdown = page.markdown === "" ? content : `${page.markdown}\n\n${content}`
          } else if (kind === "after_content" || kind === "before_content") {
            const anchor = typeof position.anchor === "string" ? position.anchor : ""
            const at = page.markdown.indexOf(anchor)
            if (anchor === "" || at < 0) {
              error(response, 400, "validation_error", "The anchor was not found.")
              return
            }
            if (kind === "after_content") {
              const lineEnd = page.markdown.indexOf("\n", at + anchor.length)
              const insertAt = lineEnd < 0 ? page.markdown.length : lineEnd
              page.markdown = `${page.markdown.slice(0, insertAt)}\n${content}${page.markdown.slice(insertAt)}`
            } else {
              page.markdown = `${page.markdown.slice(0, at)}${content}\n${page.markdown.slice(at)}`
            }
          } else {
            error(response, 400, "validation_error", "Unknown insert position.")
            return
          }
          page.lastEditedTime = time()
          page.lastEditedBy = bot.id
          send(response, 200, {
            object: "page_markdown",
            id: page.id,
            markdown: page.markdown,
            truncated: page.truncated,
            unknown_block_ids: page.unknownBlockIds,
          })
          return
        }
        if (type === "update_content") {
          const update = isRecord(input.update_content) ? input.update_content : {}
          const updates = Array.isArray(update.content_updates) ? update.content_updates : []
          const warnings: { code: string; message: string }[] = []
          let changed = false
          for (const entry of updates) {
            if (!isRecord(entry)) continue
            const oldStr = typeof entry.old_str === "string" ? entry.old_str : ""
            const newStr = typeof entry.new_str === "string" ? entry.new_str : ""
            const count = page.markdown.split(oldStr).length - 1
            if (oldStr === "" || count === 0) {
              warnings.push({ code: "no_match", message: "The text was not found." })
              continue
            }
            if (count > 1 && entry.replace_all_matches !== true) {
              error(response, 400, "validation_error", "The text matches more than one place.")
              return
            }
            page.markdown =
              entry.replace_all_matches === true
                ? page.markdown.split(oldStr).join(newStr)
                : page.markdown.replace(oldStr, newStr)
            changed = true
          }
          if (!changed) {
            error(response, 400, "validation_error", "No content update changed the page.")
            return
          }
          page.lastEditedTime = time()
          page.lastEditedBy = bot.id
          send(response, 200, {
            object: "page_markdown",
            id: page.id,
            markdown: page.markdown,
            truncated: page.truncated,
            unknown_block_ids: page.unknownBlockIds,
            warnings,
          })
          return
        }
        error(response, 400, "validation_error", "Unknown markdown update.")
      }
    }
    const propertyMatch = /^\/v1\/pages\/([^/]+)\/properties\/([^/]+)$/.exec(path)
    if (method === "GET" && propertyMatch !== null) {
      const page = pages.get(normalizeId(propertyMatch[1] ?? ""))
      const propertyId = normalizeId(propertyMatch[2] ?? "")
      if (page === undefined) {
        error(response, 404, "object_not_found", "Could not find page.")
        return
      }
      const properties = propertiesOf(page)
      const found = Object.entries(properties).find(
        ([name, value]) => name === propertyId || (isRecord(value) && value.id === propertyId),
      )
      if (found === undefined || !isRecord(found[1])) {
        error(response, 404, "object_not_found", "Could not find property.")
        return
      }
      const property = found[1]
      const type = typeof property.type === "string" ? property.type : "rich_text"
      send(response, 200, {
        object: "property_item",
        id: typeof property.id === "string" ? property.id : propertyId,
        type,
        [type]: property[type],
        next_cursor: null,
        has_more: false,
      })
      return
    }
    const blockMatch = /^\/v1\/blocks\/([^/]+)$/.exec(path)
    if (blockMatch !== null) {
      const block = blocks.get(normalizeId(blockMatch[1] ?? ""))
      if (block === undefined) {
        error(response, 404, "object_not_found", "Could not find block.")
        return
      }
      if (method === "GET") {
        send(response, 200, blockView(block))
        return
      }
      if (method === "PATCH") {
        const input = isRecord(body) ? body : {}
        const type = typeof input.type === "string" ? input.type : block.type
        const content = isRecord(input[type]) ? input[type] : {}
        if (type !== block.type) {
          error(response, 400, "validation_error", "The block type is wrong.")
          return
        }
        if (Array.isArray(content.rich_text)) {
          block.content = {
            ...block.content,
            rich_text: richTextOf(textOfRichText(content.rich_text)),
          }
        }
        if (typeof content.checked === "boolean") {
          block.content = { ...block.content, checked: content.checked }
        }
        block.lastEditedTime = time()
        block.lastEditedBy = bot.id
        send(response, 200, blockView(block))
        return
      }
      if (method === "DELETE") {
        block.inTrash = true
        block.lastEditedTime = time()
        block.lastEditedBy = bot.id
        send(response, 200, blockView(block))
        return
      }
    }
    const childrenMatch = /^\/v1\/blocks\/([^/]+)\/children$/.exec(path)
    if (method === "GET" && childrenMatch !== null) {
      const parentId = normalizeId(childrenMatch[1] ?? "")
      const pageSize = Number(query.page_size ?? "100")
      const children = [...blocks.values()].filter(
        (block) => block.parentId === parentId && !block.inTrash,
      )
      const list = paginate(children.map(blockView), pageSize, query.start_cursor)
      send(response, 200, { ...list, type: "block", block: {} })
      return
    }
    if (method === "GET" && path === "/v1/comments") {
      const blockId = query.block_id
      const pageSize = Number(query.page_size ?? "100")
      const found = [...comments.values()]
        .filter((comment) => {
          if (blockId === undefined) return false
          return comment.parent.page_id === blockId || comment.parent.block_id === blockId
        })
        .sort((left, right) =>
          left.createdTime > right.createdTime ? 1 : left.createdTime < right.createdTime ? -1 : 0,
        )
      const list = paginate(found.map(commentView), pageSize, query.start_cursor)
      send(response, 200, { ...list, type: "comment", comment: {} })
      return
    }
    if (method === "POST" && path === "/v1/comments") {
      const input = isRecord(body) ? body : {}
      const parentInput = isRecord(input.parent) ? input.parent : undefined
      let parent: Record<string, unknown>
      let discussionId: string
      if (typeof input.discussion_id === "string") {
        const existing = [...comments.values()].find(
          (comment) => comment.discussionId === input.discussion_id,
        )
        if (existing === undefined) {
          error(response, 404, "object_not_found", "Could not find discussion.")
          return
        }
        parent = existing.parent
        discussionId = existing.discussionId
      } else if (parentInput !== undefined && typeof parentInput.page_id === "string") {
        if (!pages.has(parentInput.page_id)) {
          error(response, 404, "object_not_found", "Could not find page.")
          return
        }
        parent = { type: "page_id", page_id: parentInput.page_id }
        discussionId = next("discussion", ++discussionCounter)
      } else if (parentInput !== undefined && typeof parentInput.block_id === "string") {
        if (!blocks.has(parentInput.block_id)) {
          error(response, 404, "object_not_found", "Could not find block.")
          return
        }
        parent = { type: "block_id", block_id: parentInput.block_id }
        discussionId = next("discussion", ++discussionCounter)
      } else {
        error(response, 400, "validation_error", "A parent or discussion_id is required.")
        return
      }
      const markdown = typeof input.markdown === "string" ? input.markdown : ""
      const id = next("comment", ++commentCounter)
      const created = time()
      const comment: FakeComment = {
        id,
        parent,
        discussionId,
        richText: richTextOf(markdown),
        createdBy: bot.id,
        createdTime: created,
        lastEditedTime: created,
      }
      comments.set(id, comment)
      send(response, 200, commentView(comment))
      return
    }
    error(response, 404, "object_not_found", "This route is not part of the fake Notion API.")
  }

  server = createServer((request, response) => {
    void route(request, response).catch((problem: unknown) => {
      error(
        response,
        500,
        "internal_server_error",
        problem instanceof Error ? problem.message : String(problem),
      )
    })
  })

  return {
    users,
    pages,
    dataSources,
    databases,
    blocks,
    comments,
    state,
    get url() {
      return origin
    },
    get now() {
      return now
    },
    setNow(ms: number) {
      now = ms
    },
    advance(ms: number) {
      now += ms
    },
    fail(path: string, failure: FakeFailure) {
      failures.set(path, failure)
    },
    clearFailures() {
      failures.clear()
    },
    calls(path?: string) {
      return path === undefined ? calls : calls.filter((call) => call.path === path)
    },
    addUser(user: { readonly id: string; readonly name: string; readonly email?: string }) {
      const created: FakeUser = { ...user, type: "person" }
      users.set(created.id, created)
      return created
    },
    addDataSource(input: {
      readonly id?: string
      readonly title: string
      readonly parent?: Record<string, unknown>
      readonly properties?: Record<string, FakePropertySchema>
      readonly inTrash?: boolean
    }) {
      const id = input.id ?? next("ds", ++dataSourceCounter)
      const source: FakeDataSource = {
        id,
        title: input.title,
        parent: input.parent ?? { type: "database_id", database_id: "db-1" },
        properties: input.properties ?? {},
        lastEditedTime: time(),
        inTrash: input.inTrash ?? false,
      }
      dataSources.set(id, source)
      return source
    },
    addDatabase(input: {
      readonly id?: string
      readonly title: string
      readonly dataSourceIds: readonly string[]
      readonly parent?: Record<string, unknown>
    }) {
      const id = input.id ?? next("db", ++databaseCounter)
      const database = {
        id,
        title: input.title,
        dataSourceIds: input.dataSourceIds,
        parent: input.parent ?? { type: "workspace", workspace: true },
      }
      databases.set(id, database)
      return database
    },
    addPage(input: {
      readonly id?: string
      readonly title: string
      readonly parent: Record<string, unknown>
      readonly properties?: Record<string, unknown>
      readonly markdown?: string
      readonly createdTime?: string
      readonly lastEditedTime?: string
      readonly inTrash?: boolean
      readonly truncated?: boolean
      readonly unknownBlockIds?: readonly string[]
      readonly createdBy?: string
      readonly lastEditedBy?: string
    }) {
      const id = input.id ?? next("page", ++pageCounter)
      const created = input.createdTime ?? time()
      const page: FakePage = {
        id,
        parent: input.parent,
        properties: input.properties ?? {
          title: { id: "title", title: richTextOf(input.title) },
        },
        markdown: input.markdown ?? "",
        createdTime: created,
        lastEditedTime: input.lastEditedTime ?? created,
        createdBy: input.createdBy ?? bot.id,
        lastEditedBy: input.lastEditedBy ?? bot.id,
        inTrash: input.inTrash ?? false,
        truncated: input.truncated ?? false,
        unknownBlockIds: [...(input.unknownBlockIds ?? [])],
      }
      pages.set(id, page)
      return page
    },
    addBlock(input: {
      readonly id?: string
      readonly type?: string
      readonly parentId: string
      readonly text?: string
      readonly checked?: boolean
      readonly hasChildren?: boolean
      readonly content?: Record<string, unknown>
    }) {
      const id = input.id ?? next("block", ++blockCounter)
      const type = input.type ?? "paragraph"
      const content = input.content ?? {
        rich_text: richTextOf(input.text ?? ""),
        ...(type === "to_do" ? { checked: input.checked ?? false } : {}),
      }
      const created = time()
      const block: FakeBlock = {
        id,
        type,
        parentId: input.parentId,
        content,
        hasChildren: input.hasChildren ?? false,
        inTrash: false,
        createdTime: created,
        lastEditedTime: created,
        createdBy: bot.id,
        lastEditedBy: bot.id,
      }
      blocks.set(id, block)
      return block
    },
    addComment(input: {
      readonly id?: string
      readonly pageId?: string
      readonly blockId?: string
      readonly discussionId?: string
      readonly text: string
      readonly author?: string
      readonly createdTime?: string
    }) {
      const id = input.id ?? next("comment", ++commentCounter)
      const parent =
        input.pageId !== undefined
          ? { type: "page_id", page_id: input.pageId }
          : { type: "block_id", block_id: input.blockId ?? "" }
      const created = input.createdTime ?? time()
      const comment: FakeComment = {
        id,
        parent,
        discussionId: input.discussionId ?? next("discussion", ++discussionCounter),
        richText: richTextOf(input.text),
        createdBy: input.author ?? ANN.id,
        createdTime: created,
        lastEditedTime: created,
      }
      comments.set(id, comment)
      return comment
    },
    async listen() {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
      const address = server.address() as AddressInfo
      origin = `http://127.0.0.1:${address.port}`
      return origin
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

export type FakeNotion = ReturnType<typeof createFakeNotion>
