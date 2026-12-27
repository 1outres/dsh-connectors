import { z } from "zod"

const Identifier = z.string().min(1)
const Name = z.string().min(1)

export const UserSchema = z
  .object({
    id: Identifier,
    username: Name,
    first_name: z.string().nullish(),
    last_name: z.string().nullish(),
    nickname: z.string().nullish(),
    email: z.string().nullish(),
    delete_at: z.number().optional(),
    notify_props: z
      .object({
        channel: z.string().optional(),
        mention_keys: z.string().optional(),
        first_name: z.string().optional(),
      })
      .strip()
      .nullish(),
  })
  .strip()

export const TeamSchema = z
  .object({
    id: Identifier,
    name: Name,
    display_name: Name,
    description: z.string().nullish(),
    type: z.string().nullish(),
    delete_at: z.number().optional(),
  })
  .strip()

export const ChannelSchema = z
  .object({
    id: Identifier,
    team_id: z.string().nullish(),
    type: z.string(),
    name: z.string().nullish(),
    display_name: z.string().nullish(),
    header: z.string().nullish(),
    purpose: z.string().nullish(),
    create_at: z.number().optional(),
    update_at: z.number().optional(),
    delete_at: z.number().optional(),
    last_post_at: z.number().nullish(),
  })
  .strip()

export const ChannelMemberSchema = z
  .object({
    channel_id: Identifier,
    user_id: Identifier,
    roles: z.string().nullish(),
    last_viewed_at: z.number().nullish(),
    msg_count: z.number().optional(),
    mention_count: z.number().optional(),
  })
  .strip()

export const FileInfoSchema = z
  .object({
    id: Identifier,
    user_id: z.string().nullish(),
    post_id: z.string().nullish(),
    create_at: z.number().optional(),
    update_at: z.number().optional(),
    delete_at: z.number().optional(),
    name: Name,
    extension: z.string().nullish(),
    size: z.number(),
    mime_type: z.string(),
    width: z.number().optional(),
    height: z.number().optional(),
    has_preview_image: z.boolean().optional(),
  })
  .strip()

export const ReactionSchema = z
  .object({
    user_id: Identifier,
    post_id: Identifier,
    emoji_name: Name,
    create_at: z.number().optional(),
  })
  .strip()

export const PostMetadataSchema = z
  .object({
    embeds: z.array(z.unknown()).nullish(),
    emojis: z.array(z.unknown()).nullish(),
    files: z.array(FileInfoSchema).nullish(),
    images: z.record(z.string(), z.unknown()).nullish(),
    reactions: z.array(ReactionSchema).nullish(),
  })
  .strip()

export const PostSchema = z
  .object({
    id: Identifier,
    create_at: z.number(),
    update_at: z.number(),
    delete_at: z.number().optional(),
    edit_at: z.number().optional(),
    user_id: Identifier,
    channel_id: Identifier,
    root_id: z.string().nullish(),
    original_id: z.string().nullish(),
    message: z.string().nullish(),
    type: z.string().nullish(),
    props: z.record(z.string(), z.unknown()).nullish(),
    hashtag: z.string().nullish(),
    file_ids: z.array(z.string()).nullish(),
    metadata: PostMetadataSchema.nullish(),
    reply_count: z.number().optional(),
    last_reply_at: z.number().optional(),
  })
  .strip()

export const PostListSchema = z
  .object({
    order: z.array(z.string()).nullish(),
    posts: z.record(z.string(), PostSchema).nullish(),
    next_post_id: z.string().nullish(),
    prev_post_id: z.string().nullish(),
    has_next: z.boolean().nullish(),
  })
  .strip()

export const PostSearchSchema = z
  .object({
    order: z.array(z.string()).nullish(),
    posts: z.record(z.string(), PostSchema).nullish(),
    next_post_id: z.string().nullish(),
    prev_post_id: z.string().nullish(),
    has_next: z.boolean().nullish(),
    matches: z.record(z.string(), z.array(z.string())).nullish(),
  })
  .strip()

export const UserThreadSchema = z
  .object({
    id: Identifier,
    reply_count: z.number().optional(),
    last_reply_at: z.number().optional(),
    last_viewed_at: z.number().optional(),
    participants: z.array(z.unknown()).nullish(),
    post: PostSchema.nullish(),
  })
  .strip()

export const UserThreadsSchema = z
  .object({
    total: z.number().optional(),
    threads: z.array(UserThreadSchema).nullish(),
  })
  .strip()

export const FileUploadResponseSchema = z
  .object({
    file_infos: z.array(FileInfoSchema).nullish(),
    client_ids: z.array(z.string()).nullish(),
  })
  .strip()

export type MattermostUser = z.infer<typeof UserSchema>
export type MattermostTeam = z.infer<typeof TeamSchema>
export type MattermostChannel = z.infer<typeof ChannelSchema>
export type MattermostChannelMember = z.infer<typeof ChannelMemberSchema>
export type MattermostFileInfo = z.infer<typeof FileInfoSchema>
export type MattermostPost = z.infer<typeof PostSchema>
export type MattermostPostList = z.infer<typeof PostListSchema>
export type MattermostUserThread = z.infer<typeof UserThreadSchema>
export type MattermostUserThreads = z.infer<typeof UserThreadsSchema>
