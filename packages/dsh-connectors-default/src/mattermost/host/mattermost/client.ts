import type { ConnectorJson, CredentialHttp } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import {
  ChannelMemberSchema,
  ChannelSchema,
  FileInfoSchema,
  FileUploadResponseSchema,
  type MattermostChannel,
  type MattermostChannelMember,
  type MattermostFileInfo,
  type MattermostPost,
  type MattermostTeam,
  type MattermostUser,
  type MattermostUserThreads,
  PostListSchema,
  PostSchema,
  PostSearchSchema,
  ReactionSchema,
  TeamSchema,
  UserSchema,
  UserThreadsSchema,
} from "./answers"
import {
  createMattermostApi,
  jsonOf,
  type MattermostAnswer,
  type MattermostApi,
  type MattermostBody,
  type MattermostDownload,
  type MattermostRequest,
  replyOf,
} from "./api"
import { MattermostError } from "./failure"

export interface PostPage {
  readonly items: readonly MattermostPost[]
  readonly hasNext: boolean
  readonly nextPostId?: string
  readonly prevPostId?: string
}

export interface ChannelPostsRequest {
  readonly since?: number
  readonly before?: string
  readonly after?: string
  readonly page?: number
  readonly perPage?: number
}

export interface ThreadPostsRequest {
  readonly perPage?: number
  readonly fromPost?: string
  readonly fromCreateAt?: number
  readonly direction?: "up" | "down"
}

export interface SearchPostsRequest {
  readonly terms: string
  readonly isOrSearch: boolean
  readonly page: number
  readonly perPage: number
}

export interface SearchUsersRequest {
  readonly term: string
  readonly teamId?: string
  readonly channelId?: string
  readonly limit?: number
}

export interface CreatePostRequest {
  readonly channelId: string
  readonly message: string
  readonly rootId?: string
  readonly fileIds?: readonly string[]
}

export interface UploadFileRequest {
  readonly channelId: string
  readonly filename: string
  readonly data: Uint8Array
}

export interface FileDownload {
  readonly body: Uint8Array
  readonly truncated: boolean
  readonly contentType: string | undefined
}

export interface MattermostClient {
  me(signal: AbortSignal): Promise<{
    readonly user: MattermostUser
    readonly headers: Readonly<Record<string, string>>
  }>
  teams(signal: AbortSignal): Promise<readonly MattermostTeam[]>
  channels(signal: AbortSignal): Promise<readonly MattermostChannel[]>
  teamChannels(teamId: string, signal: AbortSignal): Promise<readonly MattermostChannel[]>
  searchChannels(
    teamId: string,
    term: string,
    signal: AbortSignal,
  ): Promise<readonly MattermostChannel[]>
  channel(channelId: string, signal: AbortSignal): Promise<MattermostChannel>
  team(teamId: string, signal: AbortSignal): Promise<MattermostTeam>
  channelMember(
    channelId: string,
    userId: string,
    signal: AbortSignal,
  ): Promise<MattermostChannelMember | undefined>
  channelMembers(
    channelId: string,
    signal: AbortSignal,
  ): Promise<readonly MattermostChannelMember[]>
  channelPosts(
    channelId: string,
    request: ChannelPostsRequest,
    signal: AbortSignal,
  ): Promise<PostPage>
  post(postId: string, signal: AbortSignal): Promise<MattermostPost>
  threadPosts(postId: string, request: ThreadPostsRequest, signal: AbortSignal): Promise<PostPage>
  searchPosts(request: SearchPostsRequest, signal: AbortSignal): Promise<PostPage>
  createPost(request: CreatePostRequest, signal: AbortSignal): Promise<MattermostPost>
  patchPost(postId: string, message: string, signal: AbortSignal): Promise<MattermostPost>
  deletePost(postId: string, signal: AbortSignal): Promise<void>
  addReaction(postId: string, userId: string, emojiName: string, signal: AbortSignal): Promise<void>
  joinChannel(channelId: string, userId: string, signal: AbortSignal): Promise<void>
  leaveChannel(channelId: string, userId: string, signal: AbortSignal): Promise<void>
  createDirectChannel(
    userIds: readonly [string, string],
    signal: AbortSignal,
  ): Promise<MattermostChannel>
  createGroupChannel(userIds: readonly string[], signal: AbortSignal): Promise<MattermostChannel>
  searchUsers(request: SearchUsersRequest, signal: AbortSignal): Promise<readonly MattermostUser[]>
  usersByIds(userIds: readonly string[], signal: AbortSignal): Promise<readonly MattermostUser[]>
  userThreads(
    teamId: string,
    since: number,
    page: number,
    perPage: number,
    signal: AbortSignal,
  ): Promise<MattermostUserThreads>
  fileInfo(fileId: string, signal: AbortSignal): Promise<MattermostFileInfo>
  downloadFile(fileId: string, maxBytes: number, signal: AbortSignal): Promise<FileDownload>
  uploadFile(request: UploadFileRequest, signal: AbortSignal): Promise<MattermostFileInfo>
}

const CHANNELS_NOT_FOUND = "app.channel.get_channels.not_found.app_error"

const segment = (value: string) => encodeURIComponent(value)

function parsed<S extends z.ZodType>(path: string, schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const [issue] = result.error.issues
  const where = issue === undefined || issue.path.length === 0 ? "" : `${issue.path.join(".")}: `
  throw new MattermostError({
    kind: "unexpected",
    path,
    problem: `${where}${issue?.code ?? "invalid"}`,
  })
}

function answerValue(path: string, answer: MattermostAnswer): unknown {
  switch (answer.kind) {
    case "answer":
      return answer.value
    case "empty":
      throw new MattermostError({ kind: "unexpected", path, problem: "it has no content" })
  }
}

function postPageOf(path: string, list: z.infer<typeof PostListSchema>): PostPage {
  const order = list.order ?? []
  const posts = list.posts ?? {}
  const items: MattermostPost[] = []
  for (const id of order) {
    const post = posts[id]
    if (post === undefined) {
      throw new MattermostError({
        kind: "unexpected",
        path,
        problem: `the order names ${id}, but the answer has no post`,
      })
    }
    items.push(post)
  }
  return {
    items,
    hasNext: list.has_next === true,
    ...(list.next_post_id === undefined || list.next_post_id === null || list.next_post_id === ""
      ? {}
      : { nextPostId: list.next_post_id }),
    ...(list.prev_post_id === undefined || list.prev_post_id === null || list.prev_post_id === ""
      ? {}
      : { prevPostId: list.prev_post_id }),
  }
}

function isChannelsNotFound(response: {
  readonly status: number
  readonly body: Uint8Array
}): boolean {
  if (response.status === 404) {
    const value = jsonOf(response.body)
    return (
      typeof value === "object" &&
      value !== null &&
      (value as { readonly id?: unknown }).id === CHANNELS_NOT_FOUND
    )
  }
  if (response.status >= 200 && response.status < 300) {
    const text = new TextDecoder().decode(response.body)
    return text.startsWith("[") && text.includes(CHANNELS_NOT_FOUND)
  }
  return false
}

export function createMattermostClient(http: CredentialHttp): MattermostClient {
  const api: MattermostApi = createMattermostApi(http)

  const answerOf = async (
    request: MattermostRequest,
    signal: AbortSignal,
  ): Promise<MattermostAnswer> => api.call(request, signal)

  const data = async <S extends z.ZodType>(
    request: MattermostRequest,
    schema: S,
    signal: AbortSignal,
  ): Promise<z.infer<S>> => {
    const answer = await answerOf(request, signal)
    return parsed(request.path, schema, answerValue(request.path, answer))
  }

  const list = async <S extends z.ZodType>(
    request: MattermostRequest,
    element: S,
    signal: AbortSignal,
  ): Promise<z.infer<S>[]> => {
    const answer = await data(request, z.array(element).nullable(), signal)
    return answer ?? []
  }

  const json = (value: ConnectorJson): MattermostBody => ({
    kind: "json",
    value,
  })

  const write = async (request: MattermostRequest, signal: AbortSignal) => api.call(request, signal)

  return {
    async me(signal) {
      const answer = await answerOf({ method: "GET", path: "/api/v4/users/me" }, signal)
      return {
        user: parsed("/api/v4/users/me", UserSchema, answerValue("/api/v4/users/me", answer)),
        headers: answer.headers,
      }
    },
    teams(signal) {
      return list({ method: "GET", path: "/api/v4/users/me/teams" }, TeamSchema, signal)
    },
    async channels(signal) {
      const request: MattermostRequest = { method: "GET", path: "/api/v4/users/me/channels" }
      const response = await api.raw(request, signal)
      if (isChannelsNotFound(response)) return []
      const answer = replyOf(request.path, response)
      const value = answerValue(request.path, answer)
      const channels = parsed(request.path, z.array(ChannelSchema).nullable(), value)
      return channels ?? []
    },
    teamChannels(teamId, signal) {
      return list(
        {
          method: "GET",
          path: `/api/v4/users/me/teams/${segment(teamId)}/channels`,
        },
        ChannelSchema,
        signal,
      )
    },
    searchChannels(teamId, term, signal) {
      return list(
        {
          method: "POST",
          path: `/api/v4/teams/${segment(teamId)}/channels/search`,
          body: json({ term }),
        },
        ChannelSchema,
        signal,
      )
    },
    channel(channelId, signal) {
      return data(
        { method: "GET", path: `/api/v4/channels/${segment(channelId)}` },
        ChannelSchema,
        signal,
      )
    },
    team(teamId, signal) {
      return data({ method: "GET", path: `/api/v4/teams/${segment(teamId)}` }, TeamSchema, signal)
    },
    async channelMember(channelId, userId, signal) {
      try {
        return await data(
          {
            method: "GET",
            path: `/api/v4/channels/${segment(channelId)}/members/${segment(userId)}`,
          },
          ChannelMemberSchema,
          signal,
        )
      } catch (error) {
        if (error instanceof MattermostError && error.failure.kind === "not-found") {
          return undefined
        }
        throw error
      }
    },
    channelMembers(channelId, signal) {
      return list(
        {
          method: "GET",
          path: `/api/v4/channels/${segment(channelId)}/members`,
          query: { page: "0", per_page: "60" },
        },
        ChannelMemberSchema,
        signal,
      )
    },
    async channelPosts(channelId, request, signal) {
      if (
        request.since !== undefined &&
        (request.before !== undefined ||
          request.after !== undefined ||
          request.page !== undefined ||
          request.perPage !== undefined)
      ) {
        throw new Error("since cannot be used with before, after, page or perPage")
      }
      const query: Record<string, string> = {}
      if (request.since !== undefined) query.since = String(request.since)
      if (request.before !== undefined) query.before = request.before
      if (request.after !== undefined) query.after = request.after
      if (request.page !== undefined) query.page = String(request.page)
      if (request.since === undefined) query.per_page = String(request.perPage ?? 60)
      const path = `/api/v4/channels/${segment(channelId)}/posts`
      const listValue = await data(
        { method: "GET", path, ...(Object.keys(query).length === 0 ? {} : { query }) },
        PostListSchema,
        signal,
      )
      return postPageOf(path, listValue)
    },
    post(postId, signal) {
      return data({ method: "GET", path: `/api/v4/posts/${segment(postId)}` }, PostSchema, signal)
    },
    async threadPosts(postId, request, signal) {
      const query: Record<string, string> = {}
      if (request.perPage !== undefined) query.perPage = String(request.perPage)
      if (request.direction !== undefined) query.direction = request.direction
      if (request.fromPost !== undefined) query.fromPost = request.fromPost
      if (request.fromCreateAt !== undefined) query.fromCreateAt = String(request.fromCreateAt)
      const path = `/api/v4/posts/${segment(postId)}/thread`
      const listValue = await data(
        { method: "GET", path, ...(Object.keys(query).length === 0 ? {} : { query }) },
        PostListSchema,
        signal,
      )
      return postPageOf(path, listValue)
    },
    async searchPosts(request, signal) {
      const path = "/api/v4/posts/search"
      const listValue = await data(
        {
          method: "POST",
          path,
          body: json({
            terms: request.terms,
            is_or_search: request.isOrSearch,
            page: request.page,
            per_page: request.perPage,
          }),
        },
        PostSearchSchema,
        signal,
      )
      return postPageOf(path, listValue)
    },
    createPost(request, signal) {
      return data(
        {
          method: "POST",
          path: "/api/v4/posts",
          body: json({
            channel_id: request.channelId,
            message: request.message,
            ...(request.rootId === undefined || request.rootId === ""
              ? {}
              : { root_id: request.rootId }),
            ...(request.fileIds === undefined ? {} : { file_ids: [...request.fileIds] }),
          }),
        },
        PostSchema,
        signal,
      )
    },
    patchPost(postId, message, signal) {
      return data(
        {
          method: "PUT",
          path: `/api/v4/posts/${segment(postId)}/patch`,
          body: json({ message }),
        },
        PostSchema,
        signal,
      )
    },
    async deletePost(postId, signal) {
      await write({ method: "DELETE", path: `/api/v4/posts/${segment(postId)}` }, signal)
    },
    async addReaction(postId, userId, emojiName, signal) {
      await data(
        {
          method: "POST",
          path: "/api/v4/reactions",
          body: json({
            user_id: userId,
            post_id: postId,
            emoji_name: emojiName,
          }),
        },
        ReactionSchema,
        signal,
      )
    },
    async joinChannel(channelId, userId, signal) {
      await write(
        {
          method: "POST",
          path: `/api/v4/channels/${segment(channelId)}/members`,
          body: json({ user_id: userId }),
        },
        signal,
      )
    },
    async leaveChannel(channelId, userId, signal) {
      await write(
        {
          method: "DELETE",
          path: `/api/v4/channels/${segment(channelId)}/members/${segment(userId)}`,
        },
        signal,
      )
    },
    createDirectChannel(userIds, signal) {
      return data(
        {
          method: "POST",
          path: "/api/v4/channels/direct",
          body: json([...userIds]),
        },
        ChannelSchema,
        signal,
      )
    },
    createGroupChannel(userIds, signal) {
      return data(
        {
          method: "POST",
          path: "/api/v4/channels/group",
          body: json([...userIds]),
        },
        ChannelSchema,
        signal,
      )
    },
    searchUsers(request, signal) {
      return list(
        {
          method: "POST",
          path: "/api/v4/users/search",
          body: json({
            term: request.term,
            ...(request.teamId === undefined ? {} : { team_id: request.teamId }),
            ...(request.channelId === undefined ? {} : { in_channel_id: request.channelId }),
            ...(request.limit === undefined ? {} : { limit: request.limit }),
          }),
        },
        UserSchema,
        signal,
      )
    },
    usersByIds(userIds, signal) {
      return list(
        {
          method: "POST",
          path: "/api/v4/users/ids",
          body: json([...userIds]),
        },
        UserSchema,
        signal,
      )
    },
    userThreads(teamId, since, page, perPage, signal) {
      return data(
        {
          method: "GET",
          path: `/api/v4/users/me/teams/${segment(teamId)}/threads`,
          query: { since: String(since), page: String(page), per_page: String(perPage) },
        },
        UserThreadsSchema,
        signal,
      )
    },
    fileInfo(fileId, signal) {
      return data(
        { method: "GET", path: `/api/v4/files/${segment(fileId)}/info` },
        FileInfoSchema,
        signal,
      )
    },
    async downloadFile(fileId, maxBytes, signal): Promise<FileDownload> {
      const downloaded: MattermostDownload = await api.download(
        `/api/v4/files/${segment(fileId)}`,
        maxBytes,
        signal,
      )
      return {
        body: downloaded.body,
        truncated: downloaded.truncated,
        contentType: downloaded.contentType,
      }
    },
    async uploadFile(request, signal) {
      const response = await data(
        {
          method: "POST",
          path: "/api/v4/files",
          query: { channel_id: request.channelId, filename: request.filename },
          body: { kind: "bytes", type: "application/octet-stream", data: request.data },
          timeoutMs: 120_000,
        },
        FileUploadResponseSchema,
        signal,
      )
      const [file] = response.file_infos ?? []
      if (file === undefined) {
        throw new MattermostError({
          kind: "unexpected",
          path: "/api/v4/files",
          problem: "the answer has no file",
        })
      }
      return file
    },
  }
}

export type MattermostHttp = CredentialHttp
