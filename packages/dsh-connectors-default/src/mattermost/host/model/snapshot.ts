import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import type { MattermostRun } from "../access"

export const UserFactsSchema = z
  .object({
    id: z.string(),
    username: z.string(),
    name: z.string(),
    nickname: z.string().optional(),
  })
  .strip()

export const FileFactsSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    size: z.number(),
    mimeType: z.string(),
    userId: z.string().nullable(),
  })
  .strip()

export const PostFactsSchema = z
  .object({
    id: z.string(),
    channelId: z.string(),
    rootId: z.string().nullable(),
    userId: z.string(),
    author: z.string(),
    message: z.string(),
    createdAt: z.number(),
    updatedAt: z.number(),
    deleteAt: z.number(),
    type: z.string(),
    replyCount: z.number(),
    files: z.array(FileFactsSchema),
  })
  .strip()

export const ChannelFactsSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    displayName: z.string(),
    type: z.string(),
    teamId: z.string(),
    teamName: z.string().nullable(),
    teamDeleteAt: z.number().nullable(),
    deleteAt: z.number(),
    audience: z.array(UserFactsSchema),
  })
  .strip()

export const PostSnapshotSchema = z
  .object({
    post: PostFactsSchema,
    channel: ChannelFactsSchema,
  })
  .strip()

export const PostMessageSnapshotSchema = z
  .object({
    channel: ChannelFactsSchema,
    root: PostFactsSchema.nullable(),
    files: z.array(FileFactsSchema),
    channelMentions: z.array(z.string()),
  })
  .strip()

export const ChannelMembershipSnapshotSchema = z
  .object({
    channel: ChannelFactsSchema,
    member: z.boolean(),
  })
  .strip()

export const DirectChannelSnapshotSchema = z
  .object({
    user: UserFactsSchema,
  })
  .strip()

export const GroupChannelSnapshotSchema = z
  .object({
    users: z.array(UserFactsSchema),
  })
  .strip()

export function snapshotOf<S extends z.ZodType>(
  schema: S,
  snapshot: ConnectorJson | undefined,
): z.infer<S> {
  if (snapshot === undefined) throw new Error("the action has no snapshot of what it acts on")
  const parsed = schema.safeParse(snapshot)
  if (!parsed.success) throw new Error("the action's snapshot is not one this connector made")
  return parsed.data
}

export function approvedSnapshot<S extends z.ZodType>(
  schema: S,
  run: MattermostRun,
): z.infer<S> | undefined {
  switch (run.trigger.kind) {
    case "call":
      return undefined
    case "approval":
      return snapshotOf(schema, run.trigger.snapshot)
  }
}

export function shownSnapshot<S extends z.ZodType>(schema: S, run: MattermostRun): z.infer<S> {
  switch (run.trigger.kind) {
    case "call":
      throw new Error("only an approved action has a snapshot to check")
    case "approval":
      return snapshotOf(schema, run.trigger.snapshot)
  }
}
