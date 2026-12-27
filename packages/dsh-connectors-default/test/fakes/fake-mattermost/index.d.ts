import type { Server } from "node:http"

export const BOT_TOKEN: string
export const ANN_TOKEN: string
export const BOB_TOKEN: string

export const BOT: {
  readonly id: string
  readonly username: string
  readonly first_name: string
  readonly last_name: string
  readonly nickname: string
  readonly email: string
}
export const ANN: typeof BOT
export const BOB: typeof BOT

export const TEAM: { readonly id: string; readonly name: string; readonly display_name: string }
export const TEAM_TWO: typeof TEAM
export const TOWN: {
  readonly id: string
  readonly team_id: string
  readonly type: string
  readonly name: string
  readonly display_name: string
}
export const RANDOM: typeof TOWN
export const SECRET: typeof TOWN
export const DIRECT: typeof TOWN
export const GROUP: typeof TOWN
export const TEAM_TWO_GENERAL: typeof TOWN

export interface FakeUser {
  readonly id: string
  username: string
  first_name: string
  last_name: string
  nickname: string
  email: string
  roles: string
  delete_at: number
  notify_props: {
    channel: string
    mention_keys: string
    first_name: string
    [key: string]: string
  }
}

export interface FakeTeam {
  readonly id: string
  name: string
  display_name: string
  description: string
  type: string
  delete_at: number
  allow_open_invite: boolean
}

export interface FakeChannel {
  readonly id: string
  team_id: string
  type: string
  name: string
  display_name: string
  header: string
  purpose: string
  create_at: number
  update_at: number
  delete_at: number
  last_post_at: number
  total_msg_count: number
  total_msg_count_root: number
  creator_id: string
}

export interface FakePost {
  readonly id: string
  create_at: number
  update_at: number
  delete_at: number
  edit_at: number
  readonly user_id: string
  readonly channel_id: string
  root_id: string
  original_id: string
  message: string
  type: string
  props: Record<string, unknown>
  hashtag: string
  file_ids: string[]
  pending_post_id: string
  metadata: {
    files: FakeFileInfo[]
    reactions: { user_id: string; post_id: string; emoji_name: string; create_at: number }[]
  }
  reply_count: number
  last_reply_at: number
}

export interface FakeFileInfo {
  readonly id: string
  readonly user_id: string
  post_id: string
  create_at: number
  update_at: number
  delete_at: number
  name: string
  extension: string
  size: number
  mime_type: string
  width: number
  height: number
  has_preview_image: boolean
}

export interface FakeFile {
  readonly id: string
  readonly user_id: string
  readonly channel_id: string
  name: string
  mime_type: string
  create_at: number
  post_id: string
  data: Uint8Array
}

export interface FakeRequest {
  readonly method: string
  readonly path: string
  readonly apiPath: string
  readonly query: Readonly<Record<string, string>>
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>
  readonly body: Buffer
}

export interface Injected {
  readonly status: number
  readonly id?: string
  readonly message?: string
  readonly body?: string
  readonly contentType?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly noDate?: boolean
}

export interface FakeMattermost {
  readonly users: Map<string, FakeUser>
  readonly teams: Map<string, FakeTeam>
  readonly channels: Map<string, FakeChannel>
  readonly posts: Map<string, FakePost>
  readonly files: Map<string, FakeFile>
  readonly tokens: Map<string, string>
  readonly seen: FakeRequest[]
  readonly url: string
  addUser(
    spec: Partial<FakeUser> & {
      readonly username: string
      readonly token?: string
      readonly notify_props?: Partial<FakeUser["notify_props"]>
    },
  ): FakeUser
  addTeam(spec: {
    readonly id?: string
    readonly name: string
    readonly display_name?: string
  }): FakeTeam
  addTeamMember(teamId: string, userId: string): void
  addChannel(spec: {
    readonly id?: string
    readonly team_id?: string
    readonly type?: string
    readonly name?: string
    readonly display_name?: string
    readonly header?: string
    readonly purpose?: string
    readonly delete_at?: number
  }): FakeChannel
  addChannelMember(channelId: string, userId: string): void
  follow(userId: string, rootId: string): void
  addPost(spec: {
    readonly id?: string
    readonly channel_id: string
    readonly user_id: string
    readonly message?: string
    readonly root_id?: string
    readonly type?: string
    readonly create_at?: number
    readonly file_ids?: readonly string[]
  }): FakePost
  addFile(spec: {
    readonly id?: string
    readonly channel_id: string
    readonly user_id: string
    readonly name: string
    readonly data: Uint8Array
    readonly mime_type?: string
    readonly create_at?: number
    readonly post_id?: string
  }): FakeFile
  fail(path: string, injected: Injected, method?: string): void
  calls(path: string): FakeRequest[]
  advance(ms: number): number
  readonly clock: {
    now(): number
    advance(ms: number): number
  }
  setVersion(value: string | undefined): void
  setEmptyChannels(value: "partial" | "not-found" | "empty"): void
  setNullLists(value: boolean): void
  setMaxFileSize(value: number): void
  listen(): Promise<string>
  close(): Promise<void>
}

export function createFakeMattermost(options?: {
  readonly now?: number
  readonly version?: string
  readonly basePath?: string
  readonly emptyChannels?: "partial" | "not-found" | "empty"
  readonly nullLists?: boolean
  readonly maxFileSize?: number
}): FakeMattermost

export type { Server }
