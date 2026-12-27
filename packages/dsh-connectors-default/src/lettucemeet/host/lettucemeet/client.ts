import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import type { z } from "zod"
import { json } from "../../../mail/library"
import {
  type ChangedEvent,
  type ConciseEvent,
  CreatePollAnswerSchema,
  CreateResponseAnswerSchema,
  DeletePollAnswerSchema,
  DeleteResponseAnswerSchema,
  type FullEvent,
  MeAnswerSchema,
  type MutationPollResponse,
  PollAnswerSchema,
  PollsAnswerSchema,
  ResponseAnswerSchema,
  type ResponseNode,
  SchedulePollAnswerSchema,
  UpdatePollAnswerSchema,
  UpdateResponseAnswerSchema,
  WatchAnswerSchema,
  type WatchEvent,
} from "./answers"
import type { LettuceMeetApi } from "./api"
import { LettuceMeetError } from "./failure"

const RESPONDENT_FIELDS = `
  __typename
  ... on User { id name }
  ... on AnonymousUser { name }
`

const AVAILABILITIES_FIELDS = "availabilities { start end }"

const FULL_EVENT_FIELDS = `
  id
  title
  description
  type
  pollStartTime
  pollEndTime
  maxScheduledDurationMins
  timeZone
  pollDates
  start
  end
  isScheduled
  createdAt
  updatedAt
  editable
  user { id }
  pollResponses {
    id
    user { ${RESPONDENT_FIELDS} }
    ${AVAILABILITIES_FIELDS}
  }
`

const CONCISE_EVENT_FIELDS = `
  id
  title
  type
  pollStartTime
  pollEndTime
  maxScheduledDurationMins
  timeZone
  pollDates
  start
  end
  isScheduled
  createdAt
  updatedAt
  editable
`

const WATCH_EVENT_FIELDS = `
  id
  title
  updatedAt
  timeZone
  start
  end
  isScheduled
  pollResponses {
    id
    user { ${RESPONDENT_FIELDS} }
    ${AVAILABILITIES_FIELDS}
  }
`

const RESPONSE_EVENT_FIELDS = `
  id
  title
  type
  pollStartTime
  pollEndTime
  maxScheduledDurationMins
  timeZone
  pollDates
  start
  end
  isScheduled
  updatedAt
  editable
  user { id }
`

const CHANGED_EVENT_FIELDS = `
  id
  title
  type
  pollStartTime
  pollEndTime
  maxScheduledDurationMins
  timeZone
  pollDates
  start
  end
  isScheduled
  updatedAt
`

const POLL_RESPONSE_FIELDS = `
  id
  user { ${RESPONDENT_FIELDS} }
  ${AVAILABILITIES_FIELDS}
  event { id }
`

const ME_QUERY = `
  query LettuceMeetMe {
    currentUser { id name email }
  }
`

const POLLS_QUERY = `
  query LettuceMeetPolls {
    currentUser {
      id
      events { ${CONCISE_EVENT_FIELDS} }
      eventsRespondedTo { ${CONCISE_EVENT_FIELDS} }
    }
  }
`

const WATCH_QUERY = `
  query LettuceMeetWatch {
    currentUser {
      id
      events { ${WATCH_EVENT_FIELDS} }
    }
  }
`

const POLL_QUERY = `
  query LettuceMeetPoll($id: ID!) {
    event(id: $id) { ${FULL_EVENT_FIELDS} }
  }
`

const RESPONSE_QUERY = `
  query LettuceMeetResponse($id: ID!) {
    node(id: $id) {
      __typename
      ... on PollResponse {
        id
        user { ${RESPONDENT_FIELDS} }
        ${AVAILABILITIES_FIELDS}
        event { ${RESPONSE_EVENT_FIELDS} }
      }
    }
  }
`

const CREATE_POLL_MUTATION = `
  mutation LettuceMeetCreatePoll($input: CreateEventInput!) {
    createEvent(input: $input) { event { ${CHANGED_EVENT_FIELDS} } }
  }
`

const UPDATE_POLL_MUTATION = `
  mutation LettuceMeetUpdatePoll($input: UpdateEventInput!) {
    updateEvent(input: $input) { event { ${CHANGED_EVENT_FIELDS} } }
  }
`

const DELETE_POLL_MUTATION = `
  mutation LettuceMeetDeletePoll($input: DeleteEventInput!) {
    deleteEvent(input: $input) { message }
  }
`

const SCHEDULE_POLL_MUTATION = `
  mutation LettuceMeetSchedulePoll($input: ScheduleEventInput!) {
    scheduleEvent(input: $input) { event { ${CHANGED_EVENT_FIELDS} } }
  }
`

const CREATE_RESPONSE_MUTATION = `
  mutation LettuceMeetCreateResponse($input: CreatePollResponseInput!) {
    createPollResponse(input: $input) {
      pollResponse { ${POLL_RESPONSE_FIELDS} }
    }
  }
`

const UPDATE_RESPONSE_MUTATION = `
  mutation LettuceMeetUpdateResponse($input: UpdatePollResponseInput!) {
    updatePollResponse(input: $input) {
      pollResponse { ${POLL_RESPONSE_FIELDS} }
    }
  }
`

const DELETE_RESPONSE_MUTATION = `
  mutation LettuceMeetDeleteResponse($input: DeletePollResponseInput!) {
    deletePollResponse(input: $input) {
      pollResponse { ${POLL_RESPONSE_FIELDS} }
    }
  }
`

function parsed<S extends z.ZodType>(path: string, schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const [issue] = result.error.issues
  const where = issue === undefined || issue.path.length === 0 ? "" : `${issue.path.join(".")}: `
  throw new LettuceMeetError({
    kind: "unexpected",
    path,
    problem: `${where}${issue?.code ?? "invalid"}`,
  })
}

export interface LettuceMeetUser {
  readonly id: string
  readonly name: string
  readonly email: string
}

export interface LettuceMeetPollRef {
  readonly id: string
  readonly title: string
}

export interface PollUpdateInput {
  readonly id: string
  readonly title?: string
  readonly description?: string
  readonly timeZone?: string
  readonly pollStartTime?: string
  readonly pollEndTime?: string
  readonly pollDates?: readonly string[]
  readonly maxScheduledDurationMins?: number
}

export interface NewPollInput {
  readonly title: string
  readonly description?: string
  readonly pollType: number
  readonly pollStartTime: string
  readonly pollEndTime: string
  readonly pollDates: readonly string[]
  readonly maxScheduledDurationMins: number
  readonly timeZone: string
}

export interface NewResponseInput {
  readonly eventId: string
  readonly availabilities: readonly { readonly start: string; readonly end: string }[]
}

export interface UpdateResponseInput {
  readonly id: string
  readonly availabilities: readonly { readonly start: string; readonly end: string }[]
}

export interface ScheduleInput {
  readonly id: string
  readonly start: string | null
  readonly end: string | null
}

export interface LettuceMeetClient {
  me(signal: AbortSignal): Promise<LettuceMeetUser>
  polls(signal: AbortSignal): Promise<{
    readonly events: readonly ConciseEvent[]
    readonly responded: readonly ConciseEvent[]
  }>
  watch(signal: AbortSignal): Promise<readonly WatchEvent[]>
  poll(id: string, signal: AbortSignal): Promise<FullEvent | null>
  response(id: string, signal: AbortSignal): Promise<ResponseNode | null>
  createPoll(input: NewPollInput, signal: AbortSignal): Promise<ChangedEvent>
  updatePoll(input: PollUpdateInput, signal: AbortSignal): Promise<ChangedEvent>
  deletePoll(id: string, signal: AbortSignal): Promise<string>
  schedulePoll(input: ScheduleInput, signal: AbortSignal): Promise<ChangedEvent>
  createResponse(input: NewResponseInput, signal: AbortSignal): Promise<MutationPollResponse>
  updateResponse(input: UpdateResponseInput, signal: AbortSignal): Promise<MutationPollResponse>
  deleteResponse(id: string, signal: AbortSignal): Promise<MutationPollResponse>
}

const NEW_POLL_FIELDS: readonly string[] = [
  "title",
  "description",
  "pollType",
  "pollStartTime",
  "pollEndTime",
  "pollDates",
  "maxScheduledDurationMins",
  "timeZone",
]

const UPDATE_POLL_FIELDS: readonly string[] = [
  "title",
  "description",
  "timeZone",
  "pollStartTime",
  "pollEndTime",
  "pollDates",
  "maxScheduledDurationMins",
]

function definedFields(
  input: Readonly<Record<string, unknown>>,
  fields: readonly string[],
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const field of fields) {
    if (input[field] !== undefined) result[field] = input[field]
  }
  return result
}

export function createLettuceMeetClient(api: LettuceMeetApi): LettuceMeetClient {
  const call = (
    operationName: string,
    query: string,
    variables: ConnectorJson | undefined,
    signal: AbortSignal,
  ) =>
    api.call(
      {
        query,
        operationName,
        ...(variables === undefined ? {} : { variables }),
      },
      signal,
    )

  return {
    async me(signal) {
      const data = await call("LettuceMeetMe", ME_QUERY, undefined, signal)
      const parsedData = parsed("LettuceMeetMe", MeAnswerSchema, data)
      if (parsedData.currentUser === null) {
        throw new LettuceMeetError({ kind: "unauthenticated", status: 200 })
      }
      return parsedData.currentUser
    },
    async polls(signal) {
      const data = await call("LettuceMeetPolls", POLLS_QUERY, undefined, signal)
      const parsedData = parsed("LettuceMeetPolls", PollsAnswerSchema, data)
      if (parsedData.currentUser === null) {
        throw new LettuceMeetError({ kind: "unauthenticated", status: 200 })
      }
      return {
        events: parsedData.currentUser.events ?? [],
        responded: parsedData.currentUser.eventsRespondedTo ?? [],
      }
    },
    async watch(signal) {
      const data = await call("LettuceMeetWatch", WATCH_QUERY, undefined, signal)
      const parsedData = parsed("LettuceMeetWatch", WatchAnswerSchema, data)
      if (parsedData.currentUser === null) {
        throw new LettuceMeetError({ kind: "unauthenticated", status: 200 })
      }
      return parsedData.currentUser.events ?? []
    },
    async poll(id, signal) {
      const data = await call("LettuceMeetPoll", POLL_QUERY, json({ id }), signal)
      return parsed("LettuceMeetPoll", PollAnswerSchema, data).event
    },
    async response(id, signal) {
      const data = await call("LettuceMeetResponse", RESPONSE_QUERY, json({ id }), signal)
      const parsedData = parsed("LettuceMeetResponse", ResponseAnswerSchema, data)
      if (parsedData.node === null || parsedData.node.__typename !== "PollResponse") return null
      return parsedData.node
    },
    async createPoll(input, signal) {
      const data = await call(
        "LettuceMeetCreatePoll",
        CREATE_POLL_MUTATION,
        json({ input: definedFields({ ...input }, NEW_POLL_FIELDS) }),
        signal,
      )
      return parsed("LettuceMeetCreatePoll", CreatePollAnswerSchema, data).createEvent.event
    },
    async updatePoll(input, signal) {
      const data = await call(
        "LettuceMeetUpdatePoll",
        UPDATE_POLL_MUTATION,
        json({ input: { id: input.id, ...definedFields({ ...input }, UPDATE_POLL_FIELDS) } }),
        signal,
      )
      return parsed("LettuceMeetUpdatePoll", UpdatePollAnswerSchema, data).updateEvent.event
    },
    async deletePoll(id, signal) {
      const data = await call(
        "LettuceMeetDeletePoll",
        DELETE_POLL_MUTATION,
        json({ input: { id } }),
        signal,
      )
      return parsed("LettuceMeetDeletePoll", DeletePollAnswerSchema, data).deleteEvent.message
    },
    async schedulePoll(input, signal) {
      const data = await call(
        "LettuceMeetSchedulePoll",
        SCHEDULE_POLL_MUTATION,
        json({ input: { id: input.id, start: input.start, end: input.end } }),
        signal,
      )
      return parsed("LettuceMeetSchedulePoll", SchedulePollAnswerSchema, data).scheduleEvent.event
    },
    async createResponse(input, signal) {
      const data = await call(
        "LettuceMeetCreateResponse",
        CREATE_RESPONSE_MUTATION,
        json({ input: { eventId: input.eventId, availabilities: input.availabilities } }),
        signal,
      )
      return parsed("LettuceMeetCreateResponse", CreateResponseAnswerSchema, data)
        .createPollResponse.pollResponse
    },
    async updateResponse(input, signal) {
      const data = await call(
        "LettuceMeetUpdateResponse",
        UPDATE_RESPONSE_MUTATION,
        json({ input: { id: input.id, availabilities: input.availabilities } }),
        signal,
      )
      return parsed("LettuceMeetUpdateResponse", UpdateResponseAnswerSchema, data)
        .updatePollResponse.pollResponse
    },
    async deleteResponse(id, signal) {
      const data = await call(
        "LettuceMeetDeleteResponse",
        DELETE_RESPONSE_MUTATION,
        json({ input: { id } }),
        signal,
      )
      return parsed("LettuceMeetDeleteResponse", DeleteResponseAnswerSchema, data)
        .deletePollResponse.pollResponse
    },
  }
}

export type { ChangedEvent, ConciseEvent, FullEvent, PollUpdateInput as PollUpdate }
