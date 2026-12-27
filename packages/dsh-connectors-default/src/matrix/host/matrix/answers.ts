import { z } from "zod"

const ContentSchema = z.record(z.string(), z.unknown())

export const EventSchema = z.looseObject({
  type: z.string(),
  sender: z.string(),
  content: ContentSchema,
  room_id: z.string().optional(),
  event_id: z.string().optional(),
  origin_server_ts: z.number().optional(),
  state_key: z.string().optional(),
  unsigned: ContentSchema.optional(),
})

const AccountDataEventSchema = z.looseObject({
  type: z.string(),
  content: ContentSchema,
})

const TimelineSchema = z.looseObject({
  events: z.array(EventSchema),
  limited: z.boolean().optional(),
  prev_batch: z.string().optional(),
})

const StateSchema = z.looseObject({
  events: z.array(EventSchema),
})

const SummarySchema = z.looseObject({
  "m.heroes": z.array(z.string()).optional(),
  "m.joined_member_count": z.number().optional(),
  "m.invited_member_count": z.number().optional(),
})

const JoinedRoomSchema = z.looseObject({
  timeline: TimelineSchema.optional(),
  state: StateSchema.optional(),
  summary: SummarySchema.optional(),
})

const InvitedRoomSchema = z.looseObject({
  invite_state: z
    .looseObject({
      events: z.array(EventSchema),
    })
    .optional(),
})

const LeftRoomSchema = z.looseObject({})

export const SyncSchema = z.looseObject({
  next_batch: z.string(),
  rooms: z
    .looseObject({
      join: z.record(z.string(), JoinedRoomSchema).optional(),
      invite: z.record(z.string(), InvitedRoomSchema).optional(),
      leave: z.record(z.string(), LeftRoomSchema).optional(),
    })
    .optional(),
  account_data: z
    .looseObject({
      events: z.array(AccountDataEventSchema),
    })
    .optional(),
})

export const WhoamiSchema = z.looseObject({
  user_id: z.string(),
  device_id: z.string().optional(),
  is_guest: z.boolean().optional(),
})

export const MessagesSchema = z.looseObject({
  start: z.string(),
  end: z.string().optional(),
  chunk: z.array(EventSchema),
  state: z.array(EventSchema).optional(),
})

export const RelationsSchema = z.looseObject({
  chunk: z.array(EventSchema),
  next_batch: z.string().optional(),
  prev_batch: z.string().optional(),
})

export const ThreadsSchema = z.looseObject({
  chunk: z.array(EventSchema),
  next_batch: z.string().optional(),
})

const SearchResultSchema = z.looseObject({
  rank: z.number().optional(),
  result: EventSchema,
  context: z.unknown().optional(),
})

export const SearchSchema = z.looseObject({
  search_categories: z
    .looseObject({
      room_events: z
        .looseObject({
          count: z.number().optional(),
          results: z.array(SearchResultSchema).optional(),
          next_batch: z.string().optional(),
          highlights: z.array(z.string()).optional(),
        })
        .optional(),
    })
    .optional(),
})

export const JoinedMembersSchema = z.looseObject({
  joined: z.record(
    z.string(),
    z.looseObject({
      display_name: z.string().optional(),
      avatar_url: z.string().optional(),
    }),
  ),
})

export const ProfileSchema = z.looseObject({
  displayname: z.string().optional(),
  avatar_url: z.string().optional(),
})

export const SendEventSchema = z.looseObject({ event_id: z.string() })

export const CreateRoomSchema = z.looseObject({ room_id: z.string() })

export const UploadSchema = z.looseObject({ content_uri: z.string() })

export const AccountDataSchema = z.record(z.string(), z.unknown())

export type Sync = z.infer<typeof SyncSchema>
export type SyncJoinedRoom = z.infer<typeof JoinedRoomSchema>
export type SyncEvent = z.infer<typeof EventSchema>
export type SyncInvitedRoom = z.infer<typeof InvitedRoomSchema>
export type Messages = z.infer<typeof MessagesSchema>
export type Relations = z.infer<typeof RelationsSchema>
export type Threads = z.infer<typeof ThreadsSchema>
export type Search = z.infer<typeof SearchSchema>
export type SearchResult = z.infer<typeof SearchResultSchema>
export type JoinedMembers = z.infer<typeof JoinedMembersSchema>
export type Profile = z.infer<typeof ProfileSchema>
