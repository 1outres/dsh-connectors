import { createServer } from "node:http"

export const BOT_TOKEN = "bot-token"
export const ANN_TOKEN = "ann-token"
export const BOB_TOKEN = "bob-token"

export const BOT = {
  id: "user-bot",
  username: "bot",
  first_name: "Bot",
  last_name: "User",
  nickname: "",
  email: "bot@example.com",
}

export const ANN = {
  id: "user-ann",
  username: "ann",
  first_name: "Ann",
  last_name: "Example",
  nickname: "",
  email: "ann@example.com",
}

export const BOB = {
  id: "user-bob",
  username: "bob",
  first_name: "Bob",
  last_name: "Builder",
  nickname: "",
  email: "bob@example.com",
}

export const TEAM = { id: "team-1", name: "team1", display_name: "Team One" }
export const TEAM_TWO = { id: "team-2", name: "team2", display_name: "Team Two" }

export const TOWN = {
  id: "channel-town",
  team_id: TEAM.id,
  type: "O",
  name: "town-square",
  display_name: "Town Square",
}
export const RANDOM = {
  id: "channel-random",
  team_id: TEAM.id,
  type: "O",
  name: "random",
  display_name: "Random",
}
export const SECRET = {
  id: "channel-secret",
  team_id: TEAM.id,
  type: "P",
  name: "secret",
  display_name: "Secret",
}
export const DIRECT = {
  id: "channel-direct",
  team_id: "",
  type: "D",
  name: "bot__ann",
  display_name: "",
}
export const GROUP = {
  id: "channel-group",
  team_id: "",
  type: "G",
  name: "bot__ann__bob",
  display_name: "",
}
export const TEAM_TWO_GENERAL = {
  id: "channel-team2-general",
  team_id: TEAM_TWO.id,
  type: "O",
  name: "general",
  display_name: "General",
}

const JSON_TYPE = "application/json"

const errorOf = (status, id, message) => ({
  id,
  message,
  detailed_error: "",
  request_id: "fake-request",
  status_code: status,
})

const MIME_TYPES = {
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  pdf: "application/pdf",
  zip: "application/zip",
  csv: "text/csv",
}

const mimeTypeOf = (name) => {
  const match = /\.([A-Za-z0-9]+)$/.exec(name)
  const extension = match === null ? "" : match[1].toLowerCase()
  return MIME_TYPES[extension] ?? "application/octet-stream"
}

export function createFakeMattermost(options = {}) {
  let now = options.now ?? 1_700_000_000_000
  let version = options.version === undefined ? "10.6.0.1.abc.true" : options.version
  const basePath = options.basePath ?? ""
  let emptyChannels = options.emptyChannels ?? "partial"
  let nullLists = options.nullLists ?? false
  let maxFileSize = options.maxFileSize ?? 100 * 1024 * 1024
  let counter = 0
  let url = ""

  const users = new Map()
  const tokens = new Map()
  const teams = new Map()
  const teamMembers = new Map()
  const channels = new Map()
  const channelMembers = new Map()
  const posts = new Map()
  const files = new Map()
  const followed = new Map()
  const requests = []
  const failures = new Map()

  const nextId = (prefix) => `${prefix}-${++counter}`

  const memberSet = (map, id) => {
    let set = map.get(id)
    if (set === undefined) {
      set = new Set()
      map.set(id, set)
    }
    return set
  }

  const addUser = (spec) => {
    const user = {
      id: spec.id ?? nextId("user"),
      username: spec.username,
      first_name: spec.first_name ?? "",
      last_name: spec.last_name ?? "",
      nickname: spec.nickname ?? "",
      email: spec.email ?? "",
      roles: spec.roles ?? "system_user",
      delete_at: spec.delete_at ?? 0,
      notify_props: {
        channel: "true",
        mention_keys: "",
        first_name: "false",
        ...(spec.notify_props ?? {}),
      },
    }
    users.set(user.id, user)
    if (spec.token !== undefined) tokens.set(spec.token, user.id)
    return user
  }

  const addTeam = (spec) => {
    const team = {
      id: spec.id ?? nextId("team"),
      name: spec.name,
      display_name: spec.display_name ?? spec.name,
      description: spec.description ?? "",
      type: "O",
      delete_at: 0,
      allow_open_invite: true,
    }
    teams.set(team.id, team)
    teamMembers.set(team.id, new Set())
    return team
  }

  const addTeamMember = (teamId, userId) => memberSet(teamMembers, teamId).add(userId)

  const addChannel = (spec) => {
    const channel = {
      id: spec.id ?? nextId("channel"),
      team_id: spec.team_id ?? "",
      type: spec.type ?? "O",
      name: spec.name ?? "",
      display_name: spec.display_name ?? "",
      header: spec.header ?? "",
      purpose: spec.purpose ?? "",
      create_at: spec.create_at ?? now,
      update_at: spec.update_at ?? now,
      delete_at: spec.delete_at ?? 0,
      last_post_at: spec.last_post_at ?? 0,
      total_msg_count: 0,
      total_msg_count_root: 0,
      creator_id: spec.creator_id ?? "",
    }
    channels.set(channel.id, channel)
    channelMembers.set(channel.id, new Set())
    return channel
  }

  const addChannelMember = (channelId, userId) => memberSet(channelMembers, channelId).add(userId)

  const follow = (userId, rootId) => memberSet(followed, userId).add(rootId)

  const fileInfoOf = (file) => ({
    id: file.id,
    user_id: file.user_id,
    post_id: file.post_id,
    create_at: file.create_at,
    update_at: file.create_at,
    delete_at: 0,
    name: file.name,
    extension: file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1) : "",
    size: file.data.byteLength,
    mime_type: file.mime_type,
    width: 0,
    height: 0,
    has_preview_image: false,
  })

  const addFile = (spec) => {
    const file = {
      id: spec.id ?? nextId("file"),
      user_id: spec.user_id,
      channel_id: spec.channel_id,
      name: spec.name,
      mime_type: spec.mime_type ?? mimeTypeOf(spec.name),
      create_at: spec.create_at ?? now,
      post_id: spec.post_id ?? "",
      data: spec.data,
    }
    files.set(file.id, file)
    return file
  }

  const addPost = (spec) => {
    const channel = channels.get(spec.channel_id)
    if (channel === undefined) throw new Error(`no fake channel ${spec.channel_id}`)
    const rootId = spec.root_id ?? ""
    if (rootId !== "") {
      const root = posts.get(rootId)
      if (root === undefined || root.root_id !== "")
        throw new Error(`no fake thread root ${rootId}`)
    }
    const id = spec.id ?? nextId("post")
    const createAt = spec.create_at ?? now
    const post = {
      id,
      create_at: createAt,
      update_at: createAt,
      delete_at: 0,
      edit_at: 0,
      user_id: spec.user_id,
      channel_id: spec.channel_id,
      root_id: rootId,
      original_id: "",
      message: spec.message ?? "",
      type: spec.type ?? "",
      props: {},
      hashtag: "",
      file_ids: [],
      pending_post_id: "",
      metadata: { files: [], reactions: [] },
      reply_count: 0,
      last_reply_at: 0,
    }
    posts.set(post.id, post)
    for (const fileId of spec.file_ids ?? []) {
      const file = files.get(fileId)
      if (file === undefined) continue
      file.post_id = post.id
      post.file_ids.push(fileId)
      post.metadata.files.push(fileInfoOf(file))
    }
    channel.last_post_at = Math.max(channel.last_post_at, createAt)
    channel.total_msg_count += 1
    if (rootId === "") {
      channel.total_msg_count_root += 1
      follow(spec.user_id, post.id)
    } else {
      const root = posts.get(rootId)
      root.reply_count += 1
      root.last_reply_at = Math.max(root.last_reply_at, createAt)
      follow(spec.user_id, rootId)
    }
    return post
  }

  const canSeeTeam = (userId, teamId) => {
    if (teamId === "") return true
    return teamMembers.get(teamId)?.has(userId) === true
  }

  const isChannelMember = (userId, channel) => channelMembers.get(channel.id)?.has(userId) === true

  const canReadChannel = (userId, channel) => {
    if (channel.delete_at !== 0) return false
    if (isChannelMember(userId, channel)) return true
    return channel.type === "O" && canSeeTeam(userId, channel.team_id)
  }

  const canWriteChannel = (userId, channel) =>
    channel.delete_at === 0 && isChannelMember(userId, channel)

  const canReadFile = (userId, file) => {
    if (file.user_id === userId) return true
    if (file.post_id === "") return false
    const post = posts.get(file.post_id)
    if (post === undefined || post.delete_at !== 0) return false
    const channel = channels.get(post.channel_id)
    return channel !== undefined && canReadChannel(userId, channel)
  }

  const postView = (post) => ({
    ...post,
    metadata: {
      files: post.metadata.files.map((file) => ({ ...file })),
      reactions: post.metadata.reactions.map((reaction) => ({ ...reaction })),
    },
  })

  const postList = (selected, { hasNext = false, nextPostId = "", prevPostId = "" } = {}) => {
    const byId = {}
    for (const post of selected) byId[post.id] = postView(post)
    return {
      order: selected.map((post) => post.id),
      posts: byId,
      next_post_id: nextPostId,
      prev_post_id: prevPostId,
      has_next: hasNext,
    }
  }

  const channelPosts = (channelId, query) => {
    const all = [...posts.values()].filter(
      (post) => post.channel_id === channelId && post.delete_at === 0,
    )
    const sinceText = query.get("since")
    if (sinceText !== null && sinceText !== "") {
      const since = Number(sinceText)
      const selected = all
        .filter((post) => post.update_at > since)
        .sort((left, right) => left.create_at - right.create_at || left.id.localeCompare(right.id))
      const page = selected.slice(0, 1000)
      return postList(page, {
        hasNext: selected.length > page.length,
        nextPostId: page.length > 0 ? page[page.length - 1].id : "",
      })
    }
    const before = query.get("before")
    const after = query.get("after")
    const page = Number(query.get("page") ?? "0")
    const perPage = Number(query.get("per_page") ?? "60")
    let selected = [...all].sort(
      (left, right) => right.create_at - left.create_at || right.id.localeCompare(left.id),
    )
    if (before !== null && before !== "") {
      const ref = posts.get(before)
      if (ref !== undefined) {
        selected = selected.filter(
          (post) =>
            post.create_at < ref.create_at ||
            (post.create_at === ref.create_at && post.id < ref.id),
        )
      }
    }
    if (after !== null && after !== "") {
      const ref = posts.get(after)
      if (ref !== undefined) {
        selected = selected.filter(
          (post) =>
            post.create_at > ref.create_at ||
            (post.create_at === ref.create_at && post.id > ref.id),
        )
      }
    }
    const start = Math.max(0, page) * perPage
    const pageItems = selected.slice(start, start + perPage)
    const hasNext = selected.length > start + perPage
    return postList(pageItems, {
      hasNext,
      nextPostId: pageItems.length > 0 ? pageItems[pageItems.length - 1].id : "",
    })
  }

  const threadPagination = () => {
    const match = /^v?(\d+)\./.exec(version ?? "")
    return match === null || Number(match[1]) >= 7
  }

  const threadPosts = (postId, query) => {
    const focal = posts.get(postId)
    if (focal === undefined || focal.delete_at !== 0) return undefined
    const rootId = focal.root_id === "" ? focal.id : focal.root_id
    const root = posts.get(rootId)
    if (root === undefined || root.delete_at !== 0) return undefined
    const replies = [...posts.values()].filter(
      (post) => post.root_id === rootId && post.delete_at === 0,
    )
    if (!threadPagination()) {
      const selected = [root, ...replies].sort(
        (left, right) => left.create_at - right.create_at || left.id.localeCompare(right.id),
      )
      return postList(selected, { hasNext: false })
    }
    const fromCreateAtText = query.get("fromCreateAt")
    const fromCreateAt = fromCreateAtText === null ? 0 : Number(fromCreateAtText)
    const fromPost = query.get("fromPost") ?? ""
    let selected = [root, ...replies]
    if (fromCreateAt > 0) {
      selected = selected.filter(
        (post) =>
          post.create_at > fromCreateAt ||
          (post.create_at === fromCreateAt && fromPost !== "" && post.id > fromPost),
      )
    }
    const direction = query.get("direction")
    selected.sort((left, right) => {
      const order = left.create_at - right.create_at || left.id.localeCompare(right.id)
      return direction === "up" ? -order : order
    })
    const perPageText = query.get("perPage")
    const perPage = perPageText === null || perPageText === "" ? 200 : Number(perPageText)
    const pageItems = selected.slice(0, perPage)
    const responseItems = pageItems.some((post) => post.id === rootId)
      ? pageItems
      : [root, ...pageItems]
    return postList(responseItems, {
      hasNext: selected.length > pageItems.length,
      nextPostId: pageItems.length > 0 ? pageItems[pageItems.length - 1].id : "",
    })
  }

  const postSearch = (userId, body) => {
    const terms = String(body.terms ?? "")
      .split(/\s+/)
      .filter((term) => term !== "")
    const fromTerm = terms.find((term) => term.startsWith("from:"))
    const inTerm = terms.find((term) => term.startsWith("in:"))
    const plain = terms.filter((term) => !term.startsWith("from:") && !term.startsWith("in:"))
    const fromUser =
      fromTerm === undefined
        ? undefined
        : [...users.values()].find((user) => user.username === fromTerm.slice(5))
    const any = body.is_or_search === true
    const selected = [...posts.values()]
      .filter((post) => post.delete_at === 0)
      .filter((post) => {
        const channel = channels.get(post.channel_id)
        if (channel === undefined || !canReadChannel(userId, channel)) return false
        if (fromTerm !== undefined && post.user_id !== fromUser?.id) return false
        if (inTerm !== undefined && channel.name !== inTerm.slice(3)) return false
        if (plain.length === 0) return true
        const message = post.message.toLowerCase()
        const matches = plain.map((term) => message.includes(term.toLowerCase()))
        return any ? matches.some(Boolean) : matches.every(Boolean)
      })
      .sort((left, right) => right.create_at - left.create_at || right.id.localeCompare(left.id))
    const page = Number(body.page ?? 0)
    const perPage = Number(body.per_page ?? 60)
    const start = Math.max(0, page) * perPage
    const pageItems = selected.slice(start, start + perPage)
    return {
      ...postList(pageItems, {
        hasNext: selected.length > start + perPage,
        nextPostId: pageItems.length > 0 ? pageItems[pageItems.length - 1].id : "",
      }),
      matches: {},
    }
  }

  const searchUsers = (body) => {
    const term = String(body.term ?? "").toLowerCase()
    const teamId = body.team_id
    const inChannelId = body.in_channel_id
    const limit = body.limit === undefined ? 100 : Number(body.limit)
    return [...users.values()]
      .filter((user) => user.delete_at === 0)
      .filter((user) => {
        if (term === "") return true
        return [user.username, user.first_name, user.last_name, user.nickname, user.email].some(
          (value) =>
            String(value ?? "")
              .toLowerCase()
              .includes(term),
        )
      })
      .filter((user) => teamId === undefined || teamMembers.get(teamId)?.has(user.id) === true)
      .filter(
        (user) =>
          inChannelId === undefined || channelMembers.get(inChannelId)?.has(user.id) === true,
      )
      .slice(0, limit)
  }

  const userThreads = (userId, teamId, query) => {
    const since = Number(query.get("since") ?? "0")
    const page = Number(query.get("page") ?? "0")
    const perPage = Number(query.get("per_page") ?? "60")
    const list = [...(followed.get(userId) ?? [])]
      .map((rootId) => posts.get(rootId))
      .filter((root) => root !== undefined && root.delete_at === 0 && root.root_id === "")
      .filter((root) => {
        const channel = channels.get(root.channel_id)
        return (
          channel !== undefined &&
          channel.team_id === teamId &&
          canReadChannel(userId, channel) &&
          root.last_reply_at > since
        )
      })
      .map((root) => ({
        id: root.id,
        reply_count: root.reply_count,
        last_reply_at: root.last_reply_at,
        last_viewed_at: 0,
        participants: [],
        post: postView(root),
      }))
      .sort((left, right) => right.last_reply_at - left.last_reply_at)
    const start = Math.max(0, page) * perPage
    return { total: list.length, threads: list.slice(start, start + perPage) }
  }

  const currentUserOf = (request) => {
    const header = request.headers.authorization
    if (typeof header !== "string" || !header.startsWith("Bearer ")) return undefined
    const userId = tokens.get(header.slice("Bearer ".length))
    return userId === undefined ? undefined : users.get(userId)
  }

  const channelView = (channel) => ({ ...channel })
  const teamView = (team) => ({ ...team })
  const userView = (user) => ({
    id: user.id,
    username: user.username,
    first_name: user.first_name,
    last_name: user.last_name,
    nickname: user.nickname,
    email: user.email,
    roles: user.roles,
    delete_at: user.delete_at,
    notify_props: { ...user.notify_props },
  })

  const record = (request, apiPath, body) => {
    requests.push({
      method: request.method,
      path: new URL(request.url, "http://fake").pathname,
      apiPath,
      query: Object.fromEntries(new URL(request.url, "http://fake").searchParams),
      headers: Object.fromEntries(
        Object.entries(request.headers).map(([key, value]) => [key.toLowerCase(), value]),
      ),
      body,
    })
  }

  const writeHeaders = (response, omitDate = false) => {
    response.sendDate = false
    if (!omitDate) response.setHeader("date", new Date(now).toUTCString())
    if (version !== undefined) response.setHeader("x-version-id", version)
  }

  const sendJson = (response, status, value, headers = {}, omitDate = false) => {
    writeHeaders(response, omitDate)
    response.writeHead(status, { "content-type": JSON_TYPE, ...headers })
    response.end(JSON.stringify(value))
  }

  const sendError = (response, status, id, message, headers = {}) =>
    sendJson(response, status, errorOf(status, id, message), headers)

  const sendRaw = (response, status, contentType, body, headers = {}, omitDate = false) => {
    writeHeaders(response, omitDate)
    response.writeHead(status, { "content-type": contentType, ...headers })
    response.end(body)
  }

  const fail = (path, injected, method = "GET") => {
    failures.set(`${method} ${path}`, injected)
  }

  const sendInjected = (response, injected) => {
    if (injected.id !== undefined || injected.message !== undefined) {
      sendError(
        response,
        injected.status,
        injected.id ?? "api.error",
        injected.message ?? "Injected failure",
        injected.headers ?? {},
      )
      return true
    }
    if (injected.body !== undefined) {
      sendRaw(
        response,
        injected.status,
        injected.contentType ?? JSON_TYPE,
        injected.body,
        injected.headers ?? {},
        injected.noDate === true,
      )
      return true
    }
    sendRaw(response, injected.status, JSON_TYPE, "", injected.headers ?? {})
    return true
  }

  const handle = async (request, response, apiPath, body) => {
    const user = currentUserOf(request)
    if (user === undefined) {
      sendError(
        response,
        401,
        "api.context.session_expired.app_error",
        "Invalid or expired session, please login again.",
      )
      return
    }
    const urlValue = new URL(request.url, "http://fake")
    const query = urlValue.searchParams
    const method = request.method
    const path = apiPath

    let match
    if (method === "GET" && path === "/api/v4/users/me") {
      sendJson(response, 200, userView(user))
      return
    }
    if (method === "POST" && path === "/api/v4/users/ids") {
      const ids = JSON.parse(body.toString("utf8") || "[]")
      sendJson(
        response,
        200,
        ids
          .map((id) => users.get(id))
          .filter(Boolean)
          .map(userView),
      )
      return
    }
    if (method === "POST" && path === "/api/v4/users/search") {
      sendJson(response, 200, searchUsers(JSON.parse(body.toString("utf8") || "{}")).map(userView))
      return
    }
    if (method === "GET" && path === "/api/v4/users/me/teams") {
      const list = [...teams.values()]
        .filter((team) => teamMembers.get(team.id)?.has(user.id) === true)
        .map(teamView)
      sendJson(response, 200, nullLists && list.length === 0 ? null : list)
      return
    }
    if (method === "GET" && path === "/api/v4/users/me/channels") {
      const list = [...channels.values()]
        .filter((channel) => isChannelMember(user.id, channel) && channel.delete_at === 0)
        .map(channelView)
      if (list.length === 0) {
        if (emptyChannels === "not-found") {
          sendError(
            response,
            404,
            "app.channel.get_channels.not_found.app_error",
            "Unable to get the channels for the user.",
          )
          return
        }
        if (emptyChannels === "partial") {
          writeHeaders(response)
          response.writeHead(200, { "content-type": JSON_TYPE })
          response.end(
            `[${JSON.stringify(
              errorOf(
                404,
                "app.channel.get_channels.not_found.app_error",
                "Unable to get the channels for the user.",
              ),
            )}`,
          )
          return
        }
      }
      sendJson(response, 200, nullLists && list.length === 0 ? null : list)
      return
    }
    match = /^\/api\/v4\/users\/me\/teams\/([^/]+)\/channels$/.exec(path)
    if (method === "GET" && match !== null) {
      if (!canSeeTeam(user.id, match[1])) {
        sendError(
          response,
          403,
          "api.context.permissions.app_error",
          "You do not have the appropriate permissions.",
        )
        return
      }
      const list = [...channels.values()]
        .filter((channel) => channel.team_id === match[1] && isChannelMember(user.id, channel))
        .map(channelView)
      sendJson(response, 200, nullLists && list.length === 0 ? null : list)
      return
    }
    match = /^\/api\/v4\/users\/me\/teams\/([^/]+)\/threads$/.exec(path)
    if (method === "GET" && match !== null) {
      sendJson(response, 200, userThreads(user.id, match[1], query))
      return
    }
    match = /^\/api\/v4\/teams\/([^/]+)$/.exec(path)
    if (method === "GET" && match !== null) {
      const team = teams.get(match[1])
      if (team === undefined || !canSeeTeam(user.id, team.id)) {
        sendError(response, 404, "app.team.get.not_found.app_error", "Team not found.")
        return
      }
      sendJson(response, 200, teamView(team))
      return
    }
    match = /^\/api\/v4\/teams\/([^/]+)\/channels\/search$/.exec(path)
    if (method === "POST" && match !== null) {
      if (!canSeeTeam(user.id, match[1])) {
        sendError(
          response,
          403,
          "api.context.permissions.app_error",
          "You do not have the appropriate permissions.",
        )
        return
      }
      const term = String(JSON.parse(body.toString("utf8") || "{}").term ?? "").toLowerCase()
      const list = [...channels.values()]
        .filter((channel) => channel.team_id === match[1] && channel.type === "O")
        .filter(
          (channel) =>
            channel.name.toLowerCase().includes(term) ||
            channel.display_name.toLowerCase().includes(term) ||
            channel.purpose.toLowerCase().includes(term),
        )
        .map(channelView)
      sendJson(response, 201, nullLists && list.length === 0 ? null : list)
      return
    }
    match = /^\/api\/v4\/channels\/([^/]+)$/.exec(path)
    if (method === "GET" && match !== null) {
      const channel = channels.get(match[1])
      if (channel === undefined || !canReadChannel(user.id, channel)) {
        sendError(response, 404, "app.channel.get.existing.app_error", "Channel not found.")
        return
      }
      sendJson(response, 200, channelView(channel))
      return
    }
    match = /^\/api\/v4\/channels\/([^/]+)\/members$/.exec(path)
    if (method === "GET" && match !== null) {
      const channel = channels.get(match[1])
      if (channel === undefined || !canReadChannel(user.id, channel)) {
        sendError(response, 404, "app.channel.get.existing.app_error", "Channel not found.")
        return
      }
      const page = Number(query.get("page") ?? "0")
      const perPage = Number(query.get("per_page") ?? "60")
      const list = [...(channelMembers.get(channel.id) ?? [])]
        .slice(page * perPage, page * perPage + perPage)
        .map((userId) => ({
          channel_id: channel.id,
          user_id: userId,
          roles: "channel_user",
          last_viewed_at: 0,
          msg_count: 0,
          mention_count: 0,
        }))
      sendJson(response, 200, nullLists && list.length === 0 ? null : list)
      return
    }
    if (method === "POST" && match !== null) {
      const channel = channels.get(match[1])
      if (channel === undefined) {
        sendError(response, 404, "app.channel.get.existing.app_error", "Channel not found.")
        return
      }
      if (channel.type !== "O") {
        sendError(
          response,
          403,
          "api.channel.add_members.restricted_channel_type.app_error",
          "This channel cannot be joined.",
        )
        return
      }
      const payload = JSON.parse(body.toString("utf8") || "{}")
      const userId = payload.user_id
      if (userId !== user.id) {
        sendError(
          response,
          403,
          "api.context.permissions.app_error",
          "You do not have the appropriate permissions.",
        )
        return
      }
      addChannelMember(channel.id, user.id)
      sendJson(response, 201, {
        channel_id: channel.id,
        user_id: user.id,
        roles: "channel_user",
        last_viewed_at: 0,
      })
      return
    }
    match = /^\/api\/v4\/channels\/([^/]+)\/members\/([^/]+)$/.exec(path)
    if (method === "GET" && match !== null) {
      const channel = channels.get(match[1])
      if (channel === undefined || !channelMembers.get(channel.id)?.has(match[2])) {
        sendError(
          response,
          404,
          "app.channel.get_member.missing.app_error",
          "Channel member not found.",
        )
        return
      }
      sendJson(response, 200, {
        channel_id: channel.id,
        user_id: match[2],
        roles: "channel_user",
        last_viewed_at: 0,
      })
      return
    }
    if (method === "DELETE" && match !== null) {
      const channel = channels.get(match[1])
      if (channel === undefined) {
        sendError(response, 404, "app.channel.get.existing.app_error", "Channel not found.")
        return
      }
      if (channel.type !== "O" && channel.type !== "P") {
        sendError(
          response,
          400,
          "api.channel.remove_channel_member.type.app_error",
          "Channel members can only be removed from public or private channels.",
        )
        return
      }
      if (match[2] !== user.id) {
        sendError(
          response,
          403,
          "api.context.permissions.app_error",
          "You do not have the appropriate permissions.",
        )
        return
      }
      const members = channelMembers.get(channel.id)
      if (members === undefined || !members.has(match[2])) {
        sendError(
          response,
          404,
          "app.channel.get_member.missing.app_error",
          "Channel member not found.",
        )
        return
      }
      members.delete(match[2])
      sendJson(response, 200, { status: "ok" })
      return
    }
    match = /^\/api\/v4\/channels\/([^/]+)\/posts$/.exec(path)
    if (method === "GET" && match !== null) {
      const channel = channels.get(match[1])
      if (channel === undefined || !canReadChannel(user.id, channel)) {
        sendError(response, 404, "app.post.get_posts.app_error", "Unable to get the posts.")
        return
      }
      sendJson(response, 200, channelPosts(channel.id, query))
      return
    }
    if (method === "POST" && path === "/api/v4/channels/direct") {
      const ids = JSON.parse(body.toString("utf8") || "[]")
      if (!Array.isArray(ids) || ids.length !== 2 || !ids.includes(user.id)) {
        sendError(
          response,
          400,
          "api.channel.create_direct_channel.invalid_user_ids.app_error",
          "Invalid user ids.",
        )
        return
      }
      const key = [...ids].sort()
      const existing = [...channels.values()].find((channel) => {
        if (channel.type !== "D" || channel.delete_at !== 0) return false
        const members = [...(channelMembers.get(channel.id) ?? [])].sort()
        return members.length === 2 && members[0] === key[0] && members[1] === key[1]
      })
      if (existing !== undefined) {
        sendJson(response, 201, channelView(existing))
        return
      }
      const channel = addChannel({
        team_id: "",
        type: "D",
        name: ids.map((id) => users.get(id)?.username ?? id).join("__"),
        display_name: "",
        creator_id: user.id,
      })
      for (const id of ids) addChannelMember(channel.id, id)
      sendJson(response, 201, channelView(channel))
      return
    }
    if (method === "POST" && path === "/api/v4/channels/group") {
      const ids = JSON.parse(body.toString("utf8") || "[]")
      if (!Array.isArray(ids)) {
        sendError(
          response,
          400,
          "api.channel.create_group_channel.invalid_user_ids.app_error",
          "Invalid user ids.",
        )
        return
      }
      const members = [...new Set([...ids, user.id])]
      if (members.length < 3 || members.length > 8) {
        sendError(
          response,
          400,
          "api.channel.create_group_channel.invalid_user_ids.app_error",
          "Invalid user ids.",
        )
        return
      }
      const key = [...members].sort()
      const existing = [...channels.values()].find((channel) => {
        if (channel.type !== "G" || channel.delete_at !== 0) return false
        const current = [...(channelMembers.get(channel.id) ?? [])].sort()
        return current.length === key.length && current.every((id, index) => id === key[index])
      })
      if (existing !== undefined) {
        sendJson(response, 201, channelView(existing))
        return
      }
      const channel = addChannel({
        team_id: "",
        type: "G",
        name: members.map((id) => users.get(id)?.username ?? id).join("__"),
        display_name: "",
        creator_id: user.id,
      })
      for (const id of members) addChannelMember(channel.id, id)
      sendJson(response, 201, channelView(channel))
      return
    }
    if (method === "POST" && path === "/api/v4/posts") {
      const payload = JSON.parse(body.toString("utf8") || "{}")
      const channel = channels.get(payload.channel_id)
      if (channel === undefined || !canWriteChannel(user.id, channel)) {
        sendError(
          response,
          403,
          "api.context.permissions.app_error",
          "You do not have the appropriate permissions.",
        )
        return
      }
      if (payload.root_id !== undefined && payload.root_id !== "") {
        const root = posts.get(payload.root_id)
        if (
          root === undefined ||
          root.delete_at !== 0 ||
          root.root_id !== "" ||
          root.channel_id !== channel.id
        ) {
          sendError(response, 400, "api.post.create_post.root_id.app_error", "Invalid root id.")
          return
        }
      }
      const post = addPost({
        channel_id: channel.id,
        user_id: user.id,
        message: payload.message ?? "",
        root_id: payload.root_id ?? "",
        file_ids: payload.file_ids ?? [],
      })
      sendJson(response, 201, postView(post))
      return
    }
    if (method === "POST" && path === "/api/v4/posts/search") {
      sendJson(response, 200, postSearch(user.id, JSON.parse(body.toString("utf8") || "{}")))
      return
    }
    match = /^\/api\/v4\/posts\/([^/]+)\/thread$/.exec(path)
    if (method === "GET" && match !== null) {
      const list = threadPosts(match[1], query)
      if (list === undefined) {
        sendError(response, 404, "app.post.get.app_error", "Post not found.")
        return
      }
      sendJson(response, 200, list)
      return
    }
    match = /^\/api\/v4\/posts\/([^/]+)\/patch$/.exec(path)
    if (method === "PUT" && match !== null) {
      const post = posts.get(match[1])
      if (post === undefined || post.delete_at !== 0) {
        sendError(response, 404, "app.post.get.app_error", "Post not found.")
        return
      }
      if (post.user_id !== user.id) {
        sendError(
          response,
          403,
          "api.context.permissions.app_error",
          "You do not have the appropriate permissions.",
        )
        return
      }
      const payload = JSON.parse(body.toString("utf8") || "{}")
      if (typeof payload.message === "string") post.message = payload.message
      post.update_at = now
      post.edit_at = now
      sendJson(response, 200, postView(post))
      return
    }
    match = /^\/api\/v4\/posts\/([^/]+)$/.exec(path)
    if (method === "GET" && match !== null) {
      const post = posts.get(match[1])
      if (post === undefined || post.delete_at !== 0) {
        sendError(response, 404, "app.post.get.app_error", "Post not found.")
        return
      }
      const channel = channels.get(post.channel_id)
      if (channel === undefined || !canReadChannel(user.id, channel)) {
        sendError(response, 404, "app.post.get.app_error", "Post not found.")
        return
      }
      sendJson(response, 200, postView(post))
      return
    }
    if (method === "DELETE" && match !== null) {
      const post = posts.get(match[1])
      if (post === undefined || post.delete_at !== 0) {
        sendError(response, 404, "app.post.get.app_error", "Post not found.")
        return
      }
      if (post.user_id !== user.id) {
        sendError(
          response,
          403,
          "api.context.permissions.app_error",
          "You do not have the appropriate permissions.",
        )
        return
      }
      post.delete_at = now
      sendJson(response, 200, { status: "ok" })
      return
    }
    if (method === "POST" && path === "/api/v4/reactions") {
      const payload = JSON.parse(body.toString("utf8") || "{}")
      if (payload.user_id !== user.id) {
        sendError(
          response,
          403,
          "api.context.permissions.app_error",
          "You do not have the appropriate permissions.",
        )
        return
      }
      const post = posts.get(payload.post_id)
      if (post === undefined || post.delete_at !== 0) {
        sendError(response, 404, "app.post.get.app_error", "Post not found.")
        return
      }
      const channel = channels.get(post.channel_id)
      if (channel === undefined || !canReadChannel(user.id, channel)) {
        sendError(response, 404, "app.post.get.app_error", "Post not found.")
        return
      }
      const emoji = String(payload.emoji_name ?? "")
      if (emoji === "") {
        sendError(response, 400, "api.reaction.save.invalid_emoji.app_error", "Invalid emoji.")
        return
      }
      const existing = post.metadata.reactions.find(
        (reaction) => reaction.user_id === user.id && reaction.emoji_name === emoji,
      )
      if (existing === undefined) {
        post.metadata.reactions.push({
          user_id: user.id,
          post_id: post.id,
          emoji_name: emoji,
          create_at: now,
        })
      }
      sendJson(response, 201, {
        user_id: user.id,
        post_id: post.id,
        emoji_name: emoji,
        create_at: now,
      })
      return
    }
    if (method === "POST" && path === "/api/v4/files") {
      const channelId = query.get("channel_id") ?? ""
      const filename = query.get("filename") ?? ""
      const channel = channels.get(channelId)
      if (channel === undefined || !canWriteChannel(user.id, channel)) {
        sendError(
          response,
          400,
          "api.file.upload_file.get_channel.app_error",
          "Unable to get the channel.",
        )
        return
      }
      if (filename === "") {
        sendError(
          response,
          400,
          "api.file.upload_file.read_request.app_error",
          "Could not read the file.",
        )
        return
      }
      if (body.byteLength === 0) {
        sendError(
          response,
          400,
          "api.file.upload_file.read_request.app_error",
          "Content-Length should not be 0",
        )
        return
      }
      if (body.byteLength > maxFileSize) {
        sendError(
          response,
          413,
          "api.file.upload_file.too_large_detailed.app_error",
          "File is too large.",
        )
        return
      }
      const file = addFile({
        channel_id: channel.id,
        user_id: user.id,
        name: filename,
        data: body,
      })
      sendJson(response, 201, { file_infos: [fileInfoOf(file)], client_ids: [] })
      return
    }
    match = /^\/api\/v4\/files\/([^/]+)\/info$/.exec(path)
    if (method === "GET" && match !== null) {
      const file = files.get(match[1])
      if (file === undefined || !canReadFile(user.id, file)) {
        sendError(response, 404, "app.file_info.get.app_error", "File not found.")
        return
      }
      sendJson(response, 200, fileInfoOf(file))
      return
    }
    match = /^\/api\/v4\/files\/([^/]+)$/.exec(path)
    if (method === "GET" && match !== null) {
      const file = files.get(match[1])
      if (file === undefined || !canReadFile(user.id, file)) {
        sendError(response, 404, "app.file_info.get.app_error", "File not found.")
        return
      }
      sendRaw(response, 200, file.mime_type, Buffer.from(file.data))
      return
    }
    match = /^\/api\/v4\/users\/([^/]+)$/.exec(path)
    if (method === "GET" && match !== null) {
      const target = match[1] === "me" ? user : users.get(match[1])
      if (target === undefined || target.delete_at !== 0) {
        sendError(response, 404, "app.user.get.app_error", "User not found.")
        return
      }
      sendJson(response, 200, userView(target))
      return
    }
    sendError(response, 404, "api.context.not_found.app_error", "Not found.")
  }

  const server = createServer((request, response) => {
    const chunks = []
    request.on("data", (chunk) => chunks.push(chunk))
    request.on("end", () => {
      const body = Buffer.concat(chunks)
      const urlValue = new URL(request.url, "http://fake")
      const path = urlValue.pathname
      let apiPath = path
      if (basePath !== "") {
        if (path === basePath) apiPath = ""
        else if (path.startsWith(`${basePath}/`)) apiPath = path.slice(basePath.length)
        else {
          record(request, path, body)
          sendError(response, 404, "api.context.not_found.app_error", "Not found.")
          return
        }
      }
      record(request, apiPath, body)
      const injected = failures.get(`${request.method} ${apiPath}`)
      if (injected !== undefined) {
        sendInjected(response, injected)
        return
      }
      Promise.resolve(handle(request, response, apiPath, body)).catch(() => {
        if (!response.headersSent) {
          sendError(response, 500, "api.context.internal_error.app_error", "Internal server error.")
        } else response.end()
      })
    })
  })

  for (const user of [BOT, ANN, BOB]) {
    addUser({
      ...user,
      token: user.id === BOT.id ? BOT_TOKEN : user.id === ANN.id ? ANN_TOKEN : BOB_TOKEN,
    })
  }
  for (const team of [TEAM, TEAM_TWO]) addTeam(team)
  for (const userId of [BOT.id, ANN.id, BOB.id]) addTeamMember(TEAM.id, userId)
  addTeamMember(TEAM_TWO.id, BOT.id)

  for (const channel of [TOWN, RANDOM, SECRET, DIRECT, GROUP, TEAM_TWO_GENERAL]) addChannel(channel)
  for (const userId of [BOT.id, ANN.id, BOB.id]) addChannelMember(TOWN.id, userId)
  for (const userId of [BOT.id, ANN.id, BOB.id]) addChannelMember(RANDOM.id, userId)
  for (const userId of [ANN.id]) addChannelMember(SECRET.id, userId)
  for (const userId of [BOT.id, ANN.id]) addChannelMember(DIRECT.id, userId)
  for (const userId of [BOT.id, ANN.id, BOB.id]) addChannelMember(GROUP.id, userId)
  addChannelMember(TEAM_TWO_GENERAL.id, BOT.id)

  const fake = {
    users,
    teams,
    channels,
    posts,
    files,
    tokens,
    seen: requests,
    get url() {
      return url
    },
    addUser,
    addTeam,
    addTeamMember,
    addChannel,
    addChannelMember,
    follow,
    addPost,
    addFile,
    fail,
    calls: (path) => requests.filter((request) => request.apiPath === path),
    advance: (ms) => {
      now += ms
      return now
    },
    clock: {
      now: () => now,
      advance: (ms) => {
        now += ms
        return now
      },
    },
    setVersion: (value) => {
      version = value
    },
    setEmptyChannels: (value) => {
      emptyChannels = value
    },
    setNullLists: (value) => {
      nullLists = value
    },
    setMaxFileSize: (value) => {
      maxFileSize = value
    },
    async listen() {
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
      const address = server.address()
      url = `http://127.0.0.1:${address.port}`
      return url
    },
    async close() {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    },
  }
  return fake
}
