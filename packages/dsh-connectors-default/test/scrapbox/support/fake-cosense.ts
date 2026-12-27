import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

export interface FakeUser {
  readonly id: string
  readonly name: string
  readonly displayName: string
  readonly email: string
}

export interface FakeLine {
  id: string
  text: string
  created: number
  updated: number
  userId: string
}

export interface FakePage {
  readonly id: string
  readonly project: string
  title: string
  lines: FakeLine[]
  created: number
  updated: number
  commitId: string
  readonly createdBy: string
  lastUpdateUserId: string
}

export interface FakeProject {
  readonly id: string
  readonly name: string
  displayName: string
  publicVisible: boolean
  readonly members: string[]
  readonly created: number
  updated: number
}

export interface SeenRequest {
  readonly method: string
  readonly path: string
  readonly apiPath: string
  readonly query: Readonly<Record<string, string>>
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly body: Buffer
}

export interface Injected {
  readonly status: number
  readonly body?: string
  readonly contentType?: string
  readonly headers?: Readonly<Record<string, string>>
}

export const ANN: FakeUser = {
  id: "user-ann",
  name: "ann",
  displayName: "Ann",
  email: "ann@example.com",
}

export const BOB: FakeUser = {
  id: "user-bob",
  name: "bob",
  displayName: "Bob",
  email: "bob@example.com",
}

export const ANN_PAT = `pat_${"a".repeat(64)}`
export const BOB_PAT = `pat_${"b".repeat(64)}`
export const ODD_PAT = "not-a-pat-token"

const titleLc = (title: string) => title.toLowerCase().replace(/ /g, "_")

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isString = (value: unknown): value is string => typeof value === "string"

const booleanOf = (query: URLSearchParams, name: string): boolean => query.get(name) === "true"

const integerOf = (query: URLSearchParams, name: string, fallback: number): number => {
  const value = query.get(name)
  if (value === null || value === "") return fallback
  if (!/^\d+$/.test(value)) throw new Refusal(422, undefined, `${name} is not a number`)
  return Number(value)
}

class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    message = "Refused",
  ) {
    super(message)
  }
}

type Answer =
  | {
      readonly status: number
      readonly kind: "json"
      readonly value: unknown
      readonly headers?: Record<string, string>
    }
  | {
      readonly status: number
      readonly kind: "text"
      readonly text: string
      readonly contentType: string
      readonly headers?: Record<string, string>
    }
  | { readonly status: number; readonly kind: "empty"; readonly headers?: Record<string, string> }

interface Preview {
  readonly id: string
  readonly project: string
  readonly pageId?: string
  readonly baseCommitId?: string
  readonly changes: readonly RawChange[]
  readonly createTitle?: string
  readonly title: string
  readonly delete: boolean
  readonly expiresAt: number
  used: boolean
}

type RawChange =
  | { readonly _insert: string; readonly lines: { readonly id: string; readonly text: string } }
  | { readonly _update: string; readonly lines: { readonly text: string } }
  | { readonly _delete: string }
  | { readonly deleted: true }

const changeOff = (change: unknown, index: number): RawChange => {
  if (!isRecord(change)) throw new Refusal(422, undefined, `change ${index} is not an object`)
  if (change.deleted === true) return { deleted: true }
  if (isString(change._insert)) {
    if (!isRecord(change.lines) || !isString(change.lines.id) || !isString(change.lines.text)) {
      throw new Refusal(422, undefined, `change ${index} has no inserted line`)
    }
    return {
      _insert: change._insert,
      lines: { id: change.lines.id, text: change.lines.text },
    }
  }
  if (isString(change._update)) {
    if (!isRecord(change.lines) || !isString(change.lines.text)) {
      throw new Refusal(422, undefined, `change ${index} has no updated line`)
    }
    return { _update: change._update, lines: { text: change.lines.text } }
  }
  if (isString(change._delete)) return { _delete: change._delete }
  throw new Refusal(422, undefined, `change ${index} has an unknown operation`)
}

const changesOf = (value: unknown): readonly RawChange[] => {
  if (!Array.isArray(value)) throw new Refusal(422, undefined, "changes is not a list")
  const changes = value.map(changeOff)
  if (changes.some((change) => "deleted" in change) && changes.length !== 1) {
    throw new Refusal(422, undefined, "a page delete must be the only change")
  }
  return changes
}

const linksOfText = (text: string): readonly string[] => {
  const found: string[] = []
  for (const match of text.matchAll(/\[([^\]\n]+)\]/g)) {
    const inner = match[1] ?? ""
    const first = inner.trim().split(/\s+/)[0] ?? ""
    if (first === "" || first.includes("://") || first.startsWith("/")) continue
    const name = first.endsWith(".icon") ? first.slice(0, -5) : first
    if (name !== "" && !found.includes(name)) found.push(name)
  }
  return found
}

const iconsOfText = (text: string): readonly string[] => {
  const found: string[] = []
  for (const match of text.matchAll(/\[([^\]\n]+)\]/g)) {
    const first = (match[1] ?? "").trim().split(/\s+/)[0] ?? ""
    if (!first.endsWith(".icon")) continue
    const name = first.slice(0, -5)
    if (name !== "" && !found.includes(name)) found.push(name)
  }
  return found
}

const filesOfText = (text: string): readonly string[] => {
  const found: string[] = []
  for (const match of text.matchAll(/\/files\/([0-9a-f]{24})/g)) {
    const id = match[1] ?? ""
    if (id !== "" && !found.includes(id)) found.push(id)
  }
  return found
}

export function createFakeCosense(options: { readonly base?: string } = {}) {
  const base = options.base ?? ""
  let serial = 0
  let seconds = 1_700_000_000
  let previewClock = Date.parse("2026-12-01T00:00:00.000Z")
  let origin = ""
  const users = new Map<string, FakeUser>([
    [ANN.id, ANN],
    [BOB.id, BOB],
  ])
  const tokens = new Map<string, FakeUser>([
    [ANN_PAT, ANN],
    [BOB_PAT, BOB],
    [ODD_PAT, ANN],
  ])
  const projects = new Map<string, FakeProject>()
  const pages = new Map<string, FakePage>()
  const previews = new Map<string, Preview>()
  const renames = new Map<string, string>()
  const seen: SeenRequest[] = []
  const failures = new Map<string, Injected>()

  const nextSerial = () => {
    serial += 1
    return serial
  }

  const nowSeconds = () => {
    seconds += 1
    return seconds
  }

  const pageId = () => `page-${nextSerial()}`
  const commitId = () => `commit-${nextSerial()}`
  const lineId = () => nextSerial().toString(16).padStart(24, "0")

  const projectOf = (name: string): FakeProject => {
    const project = projects.get(name)
    if (project === undefined) throw new Refusal(404, "NotFoundError", "Project not found")
    return project
  }

  const memberOf = (project: FakeProject, user: FakeUser): boolean =>
    project.members.includes(user.id)

  const readable = (project: FakeProject, user: FakeUser | undefined): void => {
    if (project.publicVisible) return
    if (user === undefined) throw new Refusal(401, "NotLoggedInError", "Not logged in")
    if (!memberOf(project, user)) throw new Refusal(403, "NotMemberError", "Not a member")
  }

  const writable = (project: FakeProject, user: FakeUser | undefined): FakeUser => {
    if (user === undefined) throw new Refusal(401, "NotLoggedInError", "Not logged in")
    if (!memberOf(project, user)) throw new Refusal(403, "NotMemberError", "Not a member")
    return user
  }

  const pagesOf = (project: FakeProject): FakePage[] =>
    [...pages.values()].filter((page) => page.project === project.name)

  const pageById = (project: FakeProject, id: string): FakePage | undefined =>
    pagesOf(project).find((page) => page.id === id)

  const pageByTitle = (project: FakeProject, title: string): FakePage | undefined =>
    pagesOf(project).find((page) => titleLc(page.title) === titleLc(title))

  const renameKey = (project: string, title: string) => `${project}\u0000${titleLc(title)}`

  const linkedCount = (project: FakeProject, page: FakePage): number =>
    pagesOf(project).filter(
      (other) =>
        other.id !== page.id &&
        linksOfText(other.lines.map((line) => line.text).join("\n")).some(
          (title) => titleLc(title) === titleLc(page.title),
        ),
    ).length

  const presentUser = (user: FakeUser) => ({
    id: user.id,
    name: user.name,
    displayName: user.displayName,
  })

  const presentLine = (line: FakeLine) => ({
    id: line.id,
    text: line.text,
    created: line.created,
    updated: line.updated,
    userId: line.userId,
  })

  const linkList = (page: FakePage) => {
    const text = page.lines.map((line) => line.text).join("\n")
    return { links: linksOfText(text), icons: iconsOfText(text), files: filesOfText(text) }
  }

  const descriptionsOf = (page: FakePage) =>
    page.lines
      .slice(1, 6)
      .map((line) => line.text)
      .filter((text) => text !== "")

  const presentPage = (page: FakePage) => {
    const project = projectOf(page.project)
    const { links, icons, files } = linkList(page)
    const creator = users.get(page.createdBy)
    const editor = users.get(page.lastUpdateUserId)
    const editors = [...new Set(page.lines.map((line) => line.userId))]
    return {
      id: page.id,
      title: page.title,
      image: null,
      descriptions: descriptionsOf(page),
      pin: 0,
      views: 0,
      linked: linkedCount(project, page),
      commitId: page.commitId,
      created: page.created,
      updated: page.updated,
      accessed: page.updated,
      lastAccessed: null,
      snapshotCreated: null,
      snapshotCount: 0,
      pageRank: linkedCount(project, page),
      persistent: true,
      lines: page.lines.map(presentLine),
      links,
      linksLc: links.map(titleLc),
      projectLinks: [],
      projectLinksLc: [],
      icons,
      iconsLc: icons.map(titleLc),
      files,
      helpfeels: [],
      infoboxDefinition: [],
      infoboxResult: [],
      infoboxDisableLinks: [],
      user: creator === undefined ? null : presentUser(creator),
      lastUpdateUser: editor === undefined ? null : presentUser(editor),
      users: editors.flatMap((id) => {
        const user = users.get(id)
        return user === undefined ? [] : [presentUser(user)]
      }),
    }
  }

  const presentSummary = (page: FakePage) => {
    const project = projectOf(page.project)
    const creator = users.get(page.createdBy)
    const editor = users.get(page.lastUpdateUserId)
    const editors = [...new Set(page.lines.map((line) => line.userId))]
    return {
      id: page.id,
      title: page.title,
      image: null,
      descriptions: descriptionsOf(page),
      user: creator === undefined ? null : presentUser(creator),
      lastUpdateUser: editor === undefined ? null : presentUser(editor),
      users: editors.flatMap((id) => {
        const user = users.get(id)
        return user === undefined ? [] : [presentUser(user)]
      }),
      pin: 0,
      views: 0,
      linked: linkedCount(project, page),
      created: page.created,
      updated: page.updated,
      accessed: page.updated,
      lastAccessed: null,
      snapshotCreated: null,
      pageRank: linkedCount(project, page),
      linesCount: page.lines.length,
      charsCount: page.lines.reduce((sum, line) => sum + line.text.length, 0),
    }
  }

  const presentRelated = (page: FakePage) => {
    const project = projectOf(page.project)
    const { links, icons } = linkList(page)
    const creator = users.get(page.createdBy)
    const editor = users.get(page.lastUpdateUserId)
    return {
      id: page.id,
      title: page.title,
      titleLc: titleLc(page.title),
      image: null,
      descriptions: descriptionsOf(page),
      linksLc: links.map(titleLc),
      linked: linkedCount(project, page),
      pageRank: linkedCount(project, page),
      created: page.created,
      updated: page.updated,
      accessed: page.updated,
      charsCount: page.lines.reduce((sum, line) => sum + line.text.length, 0),
      user: creator === undefined ? null : presentUser(creator),
      lastUpdateUser: editor === undefined ? null : presentUser(editor),
      users: [],
      infoboxDisableLinks: [],
      iconsLc: icons.map(titleLc),
    }
  }

  const presentProject = (project: FakeProject) => ({
    id: project.id,
    name: project.name,
    displayName: project.displayName,
    publicVisible: project.publicVisible,
    loginStrategies: [],
    additionalPlans: {},
    theme: "blue",
    gyazoTeamsName: null,
    image: null,
    translation: false,
    infobox: false,
    disableRealtimeCollaboration: false,
    created: project.created,
    updated: project.updated,
    users: project.members.flatMap((id) => {
      const user = users.get(id)
      return user === undefined ? [] : [presentUser(user)]
    }),
    isMember: true,
  })

  const uniqueTitle = (project: FakeProject, title: string): string => {
    if (pageByTitle(project, title) === undefined) return title
    for (let index = 2; index < 10_000; index += 1) {
      const candidate = `${title} (${index})`
      if (pageByTitle(project, candidate) === undefined) return candidate
    }
    throw new Refusal(409, "DuplicateTitle", "Title is taken")
  }

  const applyChanges = (
    base: readonly FakeLine[],
    changes: readonly RawChange[],
    user: FakeUser,
    time: number,
  ): FakeLine[] => {
    const lines = base.map((line) => ({ ...line }))
    for (const change of changes) {
      if ("deleted" in change)
        throw new Refusal(422, undefined, "a page delete cannot change lines")
      if ("_insert" in change) {
        const anchor = change._insert
        const at = anchor === "_end" ? lines.length : lines.findIndex((line) => line.id === anchor)
        if (at < 0) throw new Refusal(422, undefined, "the insert anchor is not on the page")
        lines.splice(at, 0, {
          id: change.lines.id,
          text: change.lines.text,
          created: time,
          updated: time,
          userId: user.id,
        })
        continue
      }
      if ("_update" in change) {
        const line = lines.find((item) => item.id === change._update)
        if (line === undefined)
          throw new Refusal(422, undefined, "the line to change is not on the page")
        line.text = change.lines.text
        line.updated = time
        line.userId = user.id
        continue
      }
      const at = lines.findIndex((line) => line.id === change._delete)
      if (at < 0) throw new Refusal(422, undefined, "the line to delete is not on the page")
      lines.splice(at, 1)
    }
    return lines
  }

  const authOf = (request: IncomingMessage) => {
    const header = request.headers["x-personal-access-token"]
    const token = Array.isArray(header) ? header[0] : header
    if (token === undefined || token === "") return { kind: "guest" as const }
    const user = tokens.get(token)
    if (user === undefined) return { kind: "invalid" as const }
    return { kind: "user" as const, user }
  }

  const pageForText = (
    project: FakeProject,
    title: string,
    followRename: boolean,
  ): FakePage | undefined => {
    const found = pageByTitle(project, title)
    if (found !== undefined) return found
    if (!followRename) return undefined
    const id = renames.get(renameKey(project.name, title))
    return id === undefined ? undefined : pageById(project, id)
  }

  const pageList = (
    project: FakeProject,
    query: URLSearchParams,
  ): {
    readonly count: number
    readonly skip: number
    readonly limit: number
    readonly pages: FakePage[]
  } => {
    const limit = integerOf(query, "limit", 100)
    if (limit < 1 || limit > 1000) throw new Refusal(422, undefined, "limit is from 1 to 1000")
    const skip = integerOf(query, "skip", 0)
    const sort = query.get("sort") ?? "updated"
    const all = pagesOf(project)
    const ordered = [...all]
    if (sort === "title") ordered.sort((a, b) => a.title.localeCompare(b.title))
    else if (sort === "created") ordered.sort((a, b) => b.created - a.created)
    else if (sort === "accessed") ordered.sort((a, b) => b.updated - a.updated)
    else if (sort === "linked")
      ordered.sort((a, b) => linkedCount(project, b) - linkedCount(project, a))
    else if (sort === "views") ordered.sort((a, b) => a.title.localeCompare(b.title))
    else ordered.sort((a, b) => b.updated - a.updated)
    return { count: all.length, skip, limit, pages: ordered.slice(skip, skip + limit) }
  }

  const searchQuery = (text: string) => {
    const words: string[] = []
    const excludes: string[] = []
    for (const match of text.matchAll(/-?"[^"]*"|-?\S+/g)) {
      const raw = match[0]
      const negative = raw.startsWith("-")
      const without = negative ? raw.slice(1) : raw
      const word = without.replace(/^"|"$/g, "")
      if (word === "") continue
      if (negative) excludes.push(word)
      else words.push(word)
    }
    return { words, excludes }
  }

  const includesWord = (text: string, word: string) =>
    text.toLowerCase().includes(word.toLowerCase())

  const matchesAll = (texts: readonly string[], words: readonly string[], any: boolean) => {
    if (words.length === 0) return false
    const check = (word: string) => texts.some((text) => includesWord(text, word))
    return any ? words.some(check) : words.every(check)
  }

  const search = (project: FakeProject, query: URLSearchParams) => {
    const q = query.get("q") ?? ""
    if (q.trim() === "") throw new Refusal(422, undefined, "the search query is empty")
    const { words, excludes } = searchQuery(q)
    const field = query.get("field") === "lines" ? "lines" : "title"
    const any = query.get("op") === "or"
    const limit = integerOf(query, "limit", 20)
    if (limit < 1 || limit > 100) throw new Refusal(422, undefined, "limit is from 1 to 100")
    const skip = integerOf(query, "skip", 0)
    const sort = query.get("sort") ?? "pageRank"
    const found = pagesOf(project).flatMap((page) => {
      const pageLines = page.lines.map((line) => line.text)
      const allTexts = field === "title" ? [page.title] : pageLines
      if (!matchesAll(allTexts, words, any)) return []
      if (excludes.some((word) => allTexts.some((text) => includesWord(text, word)))) return []
      const matchedWords = words.filter((word) => allTexts.some((text) => includesWord(text, word)))
      const matchingLines =
        field === "title"
          ? page.lines.slice(1, 2).map((line) => line.text)
          : (() => {
              const lines = page.lines.filter((line) =>
                words.some((word) => includesWord(line.text, word)),
              )
              return lines.length === 0
                ? page.lines.slice(1, 2).map((line) => line.text)
                : lines.map((line) => line.text)
            })()
      return [{ page, words: matchedWords, lines: matchingLines }]
    })
    const ordered = [...found]
    if (sort === "updated") ordered.sort((a, b) => b.page.updated - a.page.updated)
    else ordered.sort((a, b) => linkedCount(project, b.page) - linkedCount(project, a.page))
    return {
      projectName: project.name,
      searchQuery: q,
      query: { words, excludes },
      limit,
      count: found.length,
      existsExactTitleMatch: found.some((item) => titleLc(item.page.title) === titleLc(q)),
      field,
      backend: "fake",
      pages: ordered.slice(skip, skip + limit).map((item) => ({
        id: item.page.id,
        title: item.page.title,
        image: "",
        words: item.words,
        lines: item.lines,
      })),
    }
  }

  const related = (project: FakeProject, target: FakePage, hop: 1 | 2, query: URLSearchParams) => {
    const perPage = integerOf(query, "perPage", 20)
    if (perPage < 1 || perPage > 1000)
      throw new Refusal(422, undefined, "perPage is from 1 to 1000")
    const all = pagesOf(project).filter((page) => page.id !== target.id)
    const linkTitles = (page: FakePage) =>
      linksOfText(page.lines.map((line) => line.text).join("\n")).map(titleLc)
    const first = all.filter((page) => linkTitles(page).includes(titleLc(target.title)))
    const firstIds = new Set(first.map((page) => page.id))
    const firstTitles = new Set(first.map((page) => titleLc(page.title)))
    const second =
      hop === 2
        ? all.filter(
            (page) =>
              !firstIds.has(page.id) && linkTitles(page).some((title) => firstTitles.has(title)),
          )
        : first
    const candidates = hop === 1 ? first : second
    const ranks = new Map(candidates.map((page) => [page.id, linkedCount(project, page)]))
    const sorted = [...candidates].sort((a, b) => {
      const rank = (ranks.get(b.id) ?? 0) - (ranks.get(a.id) ?? 0)
      return rank !== 0 ? rank : a.title.localeCompare(b.title)
    })
    const cursor = query.get("nextId")
    const start =
      cursor === null
        ? 0
        : (() => {
            const at = sorted.findIndex((page) => page.id === cursor)
            return at < 0 ? 0 : at + 1
          })()
    const slice = sorted.slice(start, start + perPage)
    const hasNext = start + slice.length < sorted.length
    const nextId = hasNext ? (slice.at(-1)?.id ?? null) : null
    const key = hop === 1 ? "links1hop" : "links2hop"
    return {
      [key]: slice.map(presentRelated),
      charsCount: target.lines.reduce((sum, line) => sum + line.text.length, 0),
      hasBackLinksOrIcons:
        first.length > 0 ||
        iconsOfText(target.lines.map((line) => line.text).join("\n")).length > 0,
      kcsControlTagsLc: [],
      searchBackend: "fake",
      synonyms: [],
      ...(hop === 2 ? { hiddenHeadwordsLc: [] } : {}),
      pagination: {
        perPage,
        total: sorted.length,
        hasNext,
        nextId,
        totalExceedsLimit: false,
        totalLimit: 100000,
      },
    }
  }

  const previewPage = (project: FakeProject, body: unknown, user: FakeUser): Answer => {
    if (!isRecord(body)) throw new Refusal(400, undefined, "the body is not an object")
    const changes = changesOf(body.changes)
    const pageDelete = changes.length === 1 && changes[0] !== undefined && "deleted" in changes[0]
    const requestedPageId = isString(body.pageId) ? body.pageId : undefined
    if (pageDelete && requestedPageId === undefined) {
      throw new Refusal(422, undefined, "a page delete needs a page id")
    }
    if (requestedPageId === undefined) {
      if (pageDelete) throw new Refusal(422, undefined, "a page delete needs a page id")
      if (changes.length === 0) throw new Refusal(422, undefined, "a new page needs lines")
      const time = nowSeconds()
      const lines = applyChanges([], changes, user, time)
      const first = lines[0]?.text ?? ""
      if (first.trim() === "") throw new Refusal(422, undefined, "a new page needs a title")
      const title = uniqueTitle(project, first)
      const previewId = `preview-${nextSerial()}`
      const expiresAt = previewClock + 300_000
      previews.set(previewId, {
        id: previewId,
        project: project.name,
        changes,
        createTitle: title,
        title,
        delete: false,
        expiresAt,
        used: false,
      })
      const finalLines = lines.map((line, index) => (index === 0 ? { ...line, text: title } : line))
      return {
        status: 200,
        kind: "json",
        value: {
          previewId,
          expireAt: new Date(expiresAt).toISOString(),
          pagePreview: {
            title,
            persistent: false,
            lines: finalLines.map(presentLine),
          },
        },
      }
    }
    const page = pageById(project, requestedPageId)
    if (page === undefined) throw new Refusal(404, "NotFoundError", "Page not found")
    if (pageDelete) {
      const previewId = `preview-${nextSerial()}`
      const expiresAt = previewClock + 300_000
      previews.set(previewId, {
        id: previewId,
        project: project.name,
        pageId: page.id,
        baseCommitId: page.commitId,
        changes,
        title: page.title,
        delete: true,
        expiresAt,
        used: false,
      })
      return {
        status: 200,
        kind: "json",
        value: {
          previewId,
          expireAt: new Date(expiresAt).toISOString(),
          pagePreview: null,
          pageDelete: true,
        },
      }
    }
    const time = nowSeconds()
    const lines = applyChanges(page.lines, changes, user, time)
    const title = lines[0]?.text ?? page.title
    const previewId = `preview-${nextSerial()}`
    const expiresAt = previewClock + 300_000
    previews.set(previewId, {
      id: previewId,
      project: project.name,
      pageId: page.id,
      baseCommitId: page.commitId,
      changes,
      title,
      delete: false,
      expiresAt,
      used: false,
    })
    return {
      status: 200,
      kind: "json",
      value: {
        previewId,
        expireAt: new Date(expiresAt).toISOString(),
        pagePreview: {
          title,
          commitId: page.commitId,
          persistent: true,
          lines: lines.map(presentLine),
        },
      },
    }
  }

  const submitPreview = (project: FakeProject, body: unknown, user: FakeUser): Answer => {
    if (!isRecord(body) || !isString(body.previewId)) {
      throw new Refusal(400, undefined, "previewId is needed")
    }
    const preview = previews.get(body.previewId)
    if (
      preview === undefined ||
      preview.project !== project.name ||
      preview.used ||
      previewClock > preview.expiresAt
    ) {
      throw new Refusal(404, "NotFoundError", "Preview not found")
    }
    if (preview.delete) {
      const page = preview.pageId === undefined ? undefined : pageById(project, preview.pageId)
      if (page === undefined) throw new Refusal(404, "NotFoundError", "Page not found")
      if (page.commitId !== preview.baseCommitId) {
        throw new Refusal(409, "NotFastForward", "Page changed")
      }
      const title = page.title
      pages.delete(page.id)
      preview.used = true
      project.updated = Math.max(project.updated, nowSeconds())
      return {
        status: 200,
        kind: "json",
        value: { commitId: commitId(), page: null, pageDeleted: { title } },
      }
    }
    if (preview.pageId === undefined) {
      const title = preview.createTitle ?? preview.title
      if (pageByTitle(project, title) !== undefined) {
        throw new Refusal(409, "DuplicateTitle", "Page title exists")
      }
      const time = nowSeconds()
      const lines = applyChanges([], preview.changes, user, time)
      if (lines[0] !== undefined) lines[0].text = title
      const page: FakePage = {
        id: pageId(),
        project: project.name,
        title,
        lines,
        created: time,
        updated: time,
        commitId: commitId(),
        createdBy: user.id,
        lastUpdateUserId: user.id,
      }
      pages.set(page.id, page)
      preview.used = true
      project.updated = Math.max(project.updated, time)
      return {
        status: 200,
        kind: "json",
        value: { commitId: page.commitId, page: { title } },
      }
    }
    const page = pageById(project, preview.pageId)
    if (page === undefined) throw new Refusal(404, "NotFoundError", "Page not found")
    if (page.commitId !== preview.baseCommitId) {
      throw new Refusal(409, "NotFastForward", "Page changed")
    }
    const oldTitle = page.title
    const time = nowSeconds()
    const lines = applyChanges(page.lines, preview.changes, user, time)
    const title = lines[0]?.text ?? page.title
    page.title = title
    page.lines = lines
    page.commitId = commitId()
    page.updated = time
    page.lastUpdateUserId = user.id
    if (titleLc(oldTitle) !== titleLc(title)) {
      renames.set(renameKey(project.name, oldTitle), page.id)
    }
    preview.used = true
    project.updated = Math.max(project.updated, time)
    return {
      status: 200,
      kind: "json",
      value: { commitId: page.commitId, page: { title } },
    }
  }

  const handle = async (request: IncomingMessage, body: Buffer): Promise<Answer> => {
    const target = new URL(request.url ?? "/", "http://fake.test")
    const path = target.pathname
    if (base !== "" && !path.startsWith(`${base}/`) && path !== base) {
      return { status: 404, kind: "json", value: { name: "NotFoundError", message: "Not found" } }
    }
    const apiPath = base === "" ? path : path.slice(base.length)
    const cleanPath = apiPath.length > 1 ? apiPath.replace(/\/+$/, "") : apiPath
    const method = request.method ?? "GET"
    seen.push({
      method,
      path,
      apiPath,
      query: Object.fromEntries(target.searchParams),
      headers: request.headers,
      body,
    })
    const injected = failures.get(`${method} ${cleanPath}`) ?? failures.get(cleanPath)
    if (injected !== undefined) {
      failures.delete(`${method} ${cleanPath}`)
      failures.delete(cleanPath)
      const headers = { ...(injected.headers ?? {}) }
      if (injected.body !== undefined) {
        return {
          status: injected.status,
          kind: "text",
          text: injected.body,
          contentType: injected.contentType ?? "text/plain",
          headers,
        }
      }
      return { status: injected.status, kind: "empty", headers }
    }
    const auth = authOf(request)
    if (apiPath === "/api/users/me") {
      if (auth.kind === "invalid") {
        throw new Refusal(401, "NotLoggedInError", "Not logged in")
      }
      if (auth.kind === "guest") {
        return {
          status: 200,
          kind: "json",
          value: { isGuest: true, csrfToken: "fake-csrf" },
        }
      }
      const user = auth.user
      return {
        status: 200,
        kind: "json",
        value: {
          isGuest: false,
          csrfToken: "fake-csrf",
          id: user.id,
          name: user.name,
          displayName: user.displayName,
          email: user.email,
          photo: "",
          provider: "google",
          pro: false,
          created: 1_600_000_000,
          updated: 1_600_000_000,
          config: { userScript: false, emacsBinding: false },
        },
      }
    }
    if (auth.kind === "invalid") {
      throw new Refusal(401, "NotLoggedInError", "Not logged in")
    }
    const user = auth.kind === "user" ? auth.user : undefined
    const query = target.searchParams
    if (apiPath === "/api/projects" && method === "GET") {
      if (user === undefined) throw new Refusal(401, "NotLoggedInError", "Not logged in")
      return {
        status: 200,
        kind: "json",
        value: {
          projects: [...projects.values()]
            .filter((project) => project.members.includes(user.id))
            .map(presentProject),
        },
      }
    }
    const preview = /^\/api\/pages\/v2\/([^/]+)\/page-edit-for-ai\/preview$/.exec(cleanPath)
    if (preview !== null && method === "POST") {
      const project = projectOf(decodeURIComponent(preview[1] ?? ""))
      const writer = writable(project, user)
      if (body.byteLength > 102_400) {
        return {
          status: 400,
          kind: "text",
          text: "request entity too large",
          contentType: "text/plain",
        }
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(body.toString("utf8"))
      } catch {
        throw new Refusal(400, undefined, "The body is not JSON")
      }
      return previewPage(project, parsed, writer)
    }
    const submit = /^\/api\/pages\/v2\/([^/]+)\/page-edit-for-ai\/submit$/.exec(cleanPath)
    if (submit !== null && method === "POST") {
      const project = projectOf(decodeURIComponent(submit[1] ?? ""))
      const writer = writable(project, user)
      if (body.byteLength > 102_400) {
        return {
          status: 400,
          kind: "text",
          text: "request entity too large",
          contentType: "text/plain",
        }
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(body.toString("utf8"))
      } catch {
        throw new Refusal(400, undefined, "The body is not JSON")
      }
      return submitPreview(project, parsed, writer)
    }
    const relatedMatch = /^\/api\/pages\/v2\/([^/]+)\/(.+)\/(links1hop|links2hop)$/.exec(cleanPath)
    if (relatedMatch !== null && method === "GET") {
      const project = projectOf(decodeURIComponent(relatedMatch[1] ?? ""))
      readable(project, user)
      const title = decodeURIComponent(relatedMatch[2] ?? "")
      const page = pageForText(project, title, true)
      if (page === undefined) throw new Refusal(404, "NotFoundError", "Page not found")
      return {
        status: 200,
        kind: "json",
        value: related(project, page, relatedMatch[3] === "links1hop" ? 1 : 2, query),
      }
    }
    const pageRead = /^\/api\/pages\/v2\/([^/]+)\/(.+)$/.exec(cleanPath)
    if (pageRead !== null && method === "GET") {
      const project = projectOf(decodeURIComponent(pageRead[1] ?? ""))
      readable(project, user)
      const title = decodeURIComponent(pageRead[2] ?? "")
      const page = pageForText(project, title, booleanOf(query, "followRename"))
      if (page !== undefined) {
        return { status: 200, kind: "json", value: presentPage(page) }
      }
      if (project.publicVisible) throw new Refusal(404, "NotFoundError", "Page not found")
      return {
        status: 200,
        kind: "json",
        value: {
          id: "not-a-page",
          title,
          commitId: "not-a-commit",
          persistent: false,
          lines: [{ id: "not-a-line", text: title, created: 0, updated: 0, userId: "" }],
          links: [],
          icons: [],
          files: [],
          descriptions: [],
          created: 0,
          updated: 0,
        },
      }
    }
    const searchMatch = /^\/api\/pages\/([^/]+)\/search\/query$/.exec(cleanPath)
    if (searchMatch !== null && method === "GET") {
      const project = projectOf(decodeURIComponent(searchMatch[1] ?? ""))
      readable(project, user)
      return { status: 200, kind: "json", value: search(project, query) }
    }
    const listMatch = /^\/api\/pages\/([^/]+)$/.exec(cleanPath)
    if (listMatch !== null && method === "GET") {
      const project = projectOf(decodeURIComponent(listMatch[1] ?? ""))
      readable(project, user)
      const page = pageList(project, query)
      return {
        status: 200,
        kind: "json",
        value: {
          projectName: project.name,
          skip: page.skip,
          limit: page.limit,
          count: page.count,
          pages: page.pages.map(presentSummary),
        },
      }
    }
    throw new Refusal(404, "NotFoundError", "Not found")
  }

  const answerOfRefusal = (refusal: Refusal): Answer => {
    if (refusal.status === 409) {
      return {
        status: refusal.status,
        kind: "json",
        value: {
          ...(refusal.code === undefined ? {} : { error: refusal.code }),
          message: refusal.message,
        },
      }
    }
    if (refusal.status === 422) {
      return { status: refusal.status, kind: "json", value: { message: refusal.message } }
    }
    return {
      status: refusal.status,
      kind: "json",
      value: {
        ...(refusal.code === undefined ? {} : { name: refusal.code }),
        message: refusal.message,
      },
    }
  }

  const send = (response: ServerResponse, answer: Answer): void => {
    if (answer.kind === "json") {
      response.writeHead(answer.status, {
        "content-type": "application/json",
        ...(answer.headers ?? {}),
      })
      response.end(JSON.stringify(answer.value))
      return
    }
    if (answer.kind === "text") {
      response.writeHead(answer.status, {
        "content-type": answer.contentType,
        ...(answer.headers ?? {}),
      })
      response.end(answer.text)
      return
    }
    response.writeHead(answer.status, answer.headers ?? {})
    response.end()
  }

  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => {
      handle(request, Buffer.concat(chunks)).then(
        (answer) => send(response, answer),
        (error: unknown) => {
          if (error instanceof Refusal) {
            send(response, answerOfRefusal(error))
            return
          }
          response.writeHead(500, { "content-type": "text/plain" })
          response.end(error instanceof Error ? error.message : String(error))
        },
      )
    })
  })

  const addProject = (input: {
    readonly name: string
    readonly displayName?: string
    readonly publicVisible?: boolean
    readonly members?: readonly string[]
    readonly updated?: number
  }) => {
    if (projects.has(input.name)) throw new Error(`project ${input.name} already exists`)
    const updated = input.updated ?? nowSeconds()
    const project: FakeProject = {
      id: `project-${nextSerial()}`,
      name: input.name,
      displayName: input.displayName ?? input.name,
      publicVisible: input.publicVisible ?? true,
      members: [...(input.members ?? [])],
      created: updated,
      updated,
    }
    projects.set(project.name, project)
    return project
  }

  const addPage = (
    projectName: string,
    title: string,
    body: readonly string[] = [],
    input: { readonly created?: number; readonly updated?: number; readonly userId?: string } = {},
  ) => {
    const project = projects.get(projectName)
    if (project === undefined) throw new Error(`no fake project ${projectName}`)
    const author = users.get(input.userId ?? ANN.id)
    if (author === undefined) throw new Error(`no fake user ${input.userId}`)
    const updated = input.updated ?? nowSeconds()
    const created = input.created ?? updated
    const page: FakePage = {
      id: pageId(),
      project: project.name,
      title,
      lines: [title, ...body].map((text, index) => ({
        id: lineId(),
        text,
        created: index === 0 ? created : updated,
        updated: index === 0 ? created : updated,
        userId: author.id,
      })),
      created,
      updated,
      commitId: commitId(),
      createdBy: author.id,
      lastUpdateUserId: author.id,
    }
    pages.set(page.id, page)
    project.updated = Math.max(project.updated, updated)
    return page
  }

  const fail = (apiPath: string, injected: Injected, method?: string) => {
    failures.set(method === undefined ? apiPath : `${method} ${apiPath}`, injected)
  }

  const calls = (apiPath: string, method?: string) =>
    seen.filter(
      (request) =>
        request.apiPath === apiPath && (method === undefined || request.method === method),
    )

  addProject({ name: "help-jp", publicVisible: true, members: [ANN.id] })
  addProject({ name: "private", publicVisible: false, members: [ANN.id] })
  addProject({ name: "other", publicVisible: true, members: [BOB.id] })

  return {
    users,
    tokens,
    projects,
    pages,
    previews,
    renames,
    seen,
    addProject,
    addPage,
    fail,
    calls,
    expirePreviews: () => {
      previewClock += 6 * 60_000
    },
    advancePreviews: (ms: number) => {
      previewClock += ms
    },
    get url() {
      return origin
    },
    listen: async () => {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}${base}`
      return origin
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

export type FakeCosense = ReturnType<typeof createFakeCosense>
