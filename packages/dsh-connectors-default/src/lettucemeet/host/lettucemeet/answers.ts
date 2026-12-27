import { z } from "zod"

const Id = z.string().min(1)

const DateTime = z.iso.datetime({ offset: true })

const DateOnly = z.iso.date()

const PollTime = z.string().regex(/^\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z$/u)

const TimeOfDay = z.string().regex(/^\d{2}:\d{2}$/u)

const AvailabilitySchema = z
  .object({
    start: DateTime,
    end: DateTime,
  })
  .strip()

const RespondentSchema = z.discriminatedUnion("__typename", [
  z
    .object({
      __typename: z.literal("User"),
      id: Id,
      name: z.string(),
    })
    .strip(),
  z
    .object({
      __typename: z.literal("AnonymousUser"),
      name: z.string(),
    })
    .strip(),
])

const PollResponseSchema = z
  .object({
    id: Id,
    user: RespondentSchema,
    availabilities: z.array(AvailabilitySchema),
  })
  .strip()

const FullEventSchema = z
  .object({
    id: Id,
    title: z.string(),
    description: z.string().nullable(),
    type: z.number().int(),
    pollStartTime: PollTime,
    pollEndTime: PollTime,
    maxScheduledDurationMins: z.number().int().nullable(),
    timeZone: z.string().nullable(),
    pollDates: z.array(DateOnly),
    start: DateTime.nullable(),
    end: DateTime.nullable(),
    isScheduled: z.boolean(),
    createdAt: DateTime,
    updatedAt: DateTime,
    editable: z.boolean(),
    user: z.object({ id: Id }).strip().nullable(),
    pollResponses: z.array(PollResponseSchema).nullable(),
  })
  .strip()

const ConciseEventSchema = z
  .object({
    id: Id,
    title: z.string(),
    type: z.number().int(),
    pollStartTime: PollTime,
    pollEndTime: PollTime,
    maxScheduledDurationMins: z.number().int().nullable(),
    timeZone: z.string().nullable(),
    pollDates: z.array(DateOnly),
    start: DateTime.nullable(),
    end: DateTime.nullable(),
    isScheduled: z.boolean(),
    createdAt: DateTime,
    updatedAt: DateTime,
    editable: z.boolean(),
  })
  .strip()

const WatchEventSchema = z
  .object({
    id: Id,
    title: z.string(),
    updatedAt: DateTime,
    timeZone: z.string().nullable(),
    start: DateTime.nullable(),
    end: DateTime.nullable(),
    isScheduled: z.boolean(),
    pollResponses: z.array(PollResponseSchema).nullable(),
  })
  .strip()

const ResponseEventSchema = z
  .object({
    id: Id,
    title: z.string(),
    type: z.number().int(),
    pollStartTime: PollTime,
    pollEndTime: PollTime,
    maxScheduledDurationMins: z.number().int().nullable(),
    timeZone: z.string().nullable(),
    pollDates: z.array(DateOnly),
    start: DateTime.nullable(),
    end: DateTime.nullable(),
    isScheduled: z.boolean(),
    updatedAt: DateTime,
    editable: z.boolean(),
    user: z.object({ id: Id }).strip().nullable(),
  })
  .strip()

const ResponseNodeSchema = z
  .object({
    __typename: z.literal("PollResponse"),
    id: Id,
    user: RespondentSchema,
    availabilities: z.array(AvailabilitySchema),
    event: ResponseEventSchema,
  })
  .strip()

const OtherNodeSchema = z
  .object({
    __typename: z.enum(["User", "Event"]),
  })
  .strip()

const ChangedEventSchema = z
  .object({
    id: Id,
    title: z.string(),
    type: z.number().int(),
    pollStartTime: PollTime,
    pollEndTime: PollTime,
    maxScheduledDurationMins: z.number().int().nullable(),
    timeZone: z.string().nullable(),
    pollDates: z.array(DateOnly),
    start: DateTime.nullable(),
    end: DateTime.nullable(),
    isScheduled: z.boolean(),
    updatedAt: DateTime,
  })
  .strip()

const MutationPollResponseSchema = z
  .object({
    id: Id,
    user: RespondentSchema,
    availabilities: z.array(AvailabilitySchema),
    event: z.object({ id: Id }).strip(),
  })
  .strip()

export const MeAnswerSchema = z
  .object({
    currentUser: z
      .object({
        id: Id,
        name: z.string(),
        email: z.string(),
      })
      .strip()
      .nullable(),
  })
  .strip()

export const PollsAnswerSchema = z
  .object({
    currentUser: z
      .object({
        id: Id,
        events: z.array(ConciseEventSchema).nullable(),
        eventsRespondedTo: z.array(ConciseEventSchema).nullable(),
      })
      .strip()
      .nullable(),
  })
  .strip()

export const WatchAnswerSchema = z
  .object({
    currentUser: z
      .object({
        id: Id,
        events: z.array(WatchEventSchema).nullable(),
      })
      .strip()
      .nullable(),
  })
  .strip()

export const PollAnswerSchema = z
  .object({
    event: FullEventSchema.nullable(),
  })
  .strip()

export const ResponseAnswerSchema = z
  .object({
    node: z.union([ResponseNodeSchema, OtherNodeSchema]).nullable(),
  })
  .strip()

export const CreatePollAnswerSchema = z
  .object({
    createEvent: z.object({ event: ChangedEventSchema }).strip(),
  })
  .strip()

export const UpdatePollAnswerSchema = z
  .object({
    updateEvent: z.object({ event: ChangedEventSchema }).strip(),
  })
  .strip()

export const DeletePollAnswerSchema = z
  .object({
    deleteEvent: z.object({ message: z.string() }).strip(),
  })
  .strip()

export const SchedulePollAnswerSchema = z
  .object({
    scheduleEvent: z.object({ event: ChangedEventSchema }).strip(),
  })
  .strip()

export const CreateResponseAnswerSchema = z
  .object({
    createPollResponse: z.object({ pollResponse: MutationPollResponseSchema }).strip(),
  })
  .strip()

export const UpdateResponseAnswerSchema = z
  .object({
    updatePollResponse: z.object({ pollResponse: MutationPollResponseSchema }).strip(),
  })
  .strip()

export const DeleteResponseAnswerSchema = z
  .object({
    deletePollResponse: z.object({ pollResponse: MutationPollResponseSchema }).strip(),
  })
  .strip()

export const GraphQLErrorSchema = z
  .object({
    message: z.string(),
    path: z.array(z.union([z.string(), z.number()])).optional(),
    extensions: z.record(z.string(), z.unknown()).optional(),
  })
  .strip()

export const AnswerEnvelopeSchema = z
  .object({
    data: z.unknown().optional(),
    errors: z.array(GraphQLErrorSchema).optional(),
  })
  .strip()

export type FullEvent = z.infer<typeof FullEventSchema>
export type ConciseEvent = z.infer<typeof ConciseEventSchema>
export type WatchEvent = z.infer<typeof WatchEventSchema>
export type PollResponse = z.infer<typeof PollResponseSchema>
export type Respondent = z.infer<typeof RespondentSchema>
export type ResponseNode = z.infer<typeof ResponseNodeSchema>
export type ChangedEvent = z.infer<typeof ChangedEventSchema>
export type MutationPollResponse = z.infer<typeof MutationPollResponseSchema>
export type MeUser = z.infer<typeof MeAnswerSchema>["currentUser"]
export type GraphQLError = z.infer<typeof GraphQLErrorSchema>

export { AvailabilitySchema, DateOnly, DateTime, PollTime, TimeOfDay }
