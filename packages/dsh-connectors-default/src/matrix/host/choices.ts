import type {
  ConnectorSettingChoiceSource,
  SettingChoice,
  SettingChoiceGroup,
  SettingChoices,
} from "@loutres/dsh-connectors/contract"
import type { MatrixAccess } from "./access"
import type { Sync, SyncJoinedRoom } from "./matrix/answers"
import { directRoomsOf, parseDirect } from "./model/direct"
import {
  isSpace,
  roomAliasesOfState,
  roomHasEncryption,
  roomNameOfState,
  spaceChildrenOf,
  stateEventsOf,
} from "./model/rooms"

const ROOM_CHOICES_FILTER = JSON.stringify({
  presence: { not_types: ["*"] },
  account_data: { types: ["m.direct"] },
  room: {
    timeline: { not_types: ["*"] },
    state: {
      types: [
        "m.room.create",
        "m.room.name",
        "m.room.canonical_alias",
        "m.room.encryption",
        "m.space.child",
      ],
      lazy_load_members: true,
    },
    ephemeral: { not_types: ["*"] },
    account_data: { not_types: ["*"] },
  },
})

const DIRECT_GROUP: SettingChoiceGroup = {
  id: "direct",
  label: { en: "Direct chats", ja: "DM" },
}

const OTHER_GROUP: SettingChoiceGroup = {
  id: "other",
  label: { en: "Other rooms", ja: "Space に入っていないルーム" },
}

interface Space {
  readonly id: string
  readonly name: string
  readonly children: readonly string[]
}

const byText = (left: string, right: string) => left.localeCompare(right, "en")

function nameOf(roomId: string, room: SyncJoinedRoom): string {
  const name = roomNameOfState(stateEventsOf(room))
  if (name !== undefined) return name
  const heroes = room.summary?.["m.heroes"] ?? []
  return heroes.length === 0 ? roomId : heroes.join(", ")
}

function spacePath(space: Space, spaces: readonly Space[]): string {
  const names = [space.name]
  const seen = new Set([space.id])
  let current = space
  for (;;) {
    const parent = spaces.find(
      (candidate) => candidate.children.includes(current.id) && !seen.has(candidate.id),
    )
    if (parent === undefined) return names.join(" › ")
    seen.add(parent.id)
    names.unshift(parent.name)
    current = parent
  }
}

function choiceOf(roomId: string, room: SyncJoinedRoom, groups: readonly string[]): SettingChoice {
  const events = stateEventsOf(room)
  const { canonical, alt } = roomAliasesOfState(events)
  const keywords = [...(canonical === undefined ? [] : [canonical]), ...alt]
  const members = room.summary?.["m.joined_member_count"]
  return {
    id: roomId,
    name: nameOf(roomId, room),
    groups,
    ...(members === undefined
      ? {}
      : {
          detail: { en: `${members} ${members === 1 ? "member" : "members"}`, ja: `${members} 人` },
        }),
    ...(keywords.length === 0 ? {} : { keywords }),
    ...(roomHasEncryption(events)
      ? {
          warning: {
            en: "End-to-end encrypted: its messages cannot be read or sent.",
            ja: "暗号化されているため、メッセージは読み書きできません。",
          },
        }
      : {}),
  }
}

export function roomChoicesOf(sync: Sync): SettingChoices {
  const joined = Object.entries(sync.rooms?.join ?? {})
  const spaces = joined.flatMap(([id, room]): Space[] => {
    const events = stateEventsOf(room)
    return isSpace(events)
      ? [{ id, name: nameOf(id, room), children: spaceChildrenOf(events) }]
      : []
  })
  const spaceIds = new Set(spaces.map((space) => space.id))
  const directEvent = sync.account_data?.events.find((event) => event.type === "m.direct")
  const direct = new Set(
    directRoomsOf((directEvent === undefined ? undefined : parseDirect(directEvent.content)) ?? {}),
  )
  const groupsOf = (roomId: string): readonly string[] => {
    if (direct.has(roomId)) return [DIRECT_GROUP.id]
    const inside = spaces.filter((space) => space.children.includes(roomId))
    return inside.length === 0 ? [OTHER_GROUP.id] : inside.map((space) => space.id)
  }
  const choices = joined
    .filter(([id]) => !spaceIds.has(id))
    .map(([id, room]) => choiceOf(id, room, groupsOf(id)))
    .sort((left, right) => byText(left.name, right.name) || byText(left.id, right.id))
  const used = new Set(choices.flatMap((choice) => choice.groups))
  const spaceGroups = spaces
    .map((space): SettingChoiceGroup => ({ id: space.id, label: { en: spacePath(space, spaces) } }))
    .sort((left, right) => byText(left.label.en, right.label.en))
  return {
    groups: [...spaceGroups, DIRECT_GROUP, OTHER_GROUP].filter((group) => used.has(group.id)),
    choices,
  }
}

export const matrixRoomChoices: ConnectorSettingChoiceSource<MatrixAccess> = {
  async load({ connection, signal }) {
    return roomChoicesOf(
      await connection.access.client.sync({ filter: ROOM_CHOICES_FILTER }, signal),
    )
  },
}
