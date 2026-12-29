import type {
  ConnectorJson,
  ConnectorJsonObject,
  ConnectorPreview,
  ConnectorTool,
} from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import type { LinearAccess } from "../access"
import { accessOf } from "../access"
import { approvedSnapshot, shownSnapshot, snapshotOf } from "../model/snapshot"
import { labelData } from "../model/text"
import {
  requiredText,
  TeamSnapshotSchema,
  teamChangeSince,
  teamOf,
  teamSnapshotOf,
  tool,
} from "./kit"

const CreateLabelSnapshotSchema = z
  .object({
    team: TeamSnapshotSchema,
  })
  .strip()

const COLOR_PATTERN = /^#[0-9a-f]{6}$/i

function labelNameOf(value: string): string {
  const name = requiredText(value, "name")
  if (name.length > 80) throw new Error("name must be at most 80 characters")
  return name
}

function labelColorOf(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  if (!COLOR_PATTERN.test(value)) throw new Error("color must be a hex color like #EB5757")
  return value
}

function labelDescriptionOf(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  if (value.length > 255) throw new Error("description must be at most 255 characters")
  return value
}

function createLabelPreview(
  args: {
    readonly name: string
    readonly color?: string
    readonly description?: string
  },
  snapshot: ConnectorJson | undefined,
): ConnectorPreview {
  const shown = snapshotOf(CreateLabelSnapshotSchema, snapshot)
  return {
    title: "Create a Linear label?",
    fields: [
      { label: "Name", value: oneLine(args.name) },
      {
        label: "Team",
        value: `${oneLine(shown.team.name)} (${shown.team.visibility})`,
      },
      { label: "Color", value: args.color ?? "Linear's default" },
      {
        label: "Description",
        value: args.description === undefined ? "none" : oneLine(args.description),
      },
    ],
  }
}

export function labelTools(): ConnectorTool<LinearAccess, undefined>[] {
  return [
    tool({
      name: "create_label",
      description: `Create a Linear label that belongs to one team. Asks the user first.`,
      parameters: {
        name: { type: "string", required: true, description: "The label's name." },
        team: { type: "string", required: true, description: "The team's id or key." },
        color: { type: "string", description: "The label's color, like #EB5757." },
        description: { type: "string", description: "A short description of the label." },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        labelNameOf(args.name)
        labelColorOf(args.color)
        labelDescriptionOf(args.description)
        const team = await teamOf(accessOf(run), args.team, run.signal)
        return { team: teamSnapshotOf(team) }
      },
      preview: createLabelPreview,
      async recheck(_args, run) {
        const shown = shownSnapshot(CreateLabelSnapshotSchema, run)
        const change = await teamChangeSince(accessOf(run), shown.team, run.signal)
        if (change.kind === "archived") {
          return {
            proceed: false,
            reason: "the team was archived since it was shown for approval",
          }
        }
        if (change.kind === "visibility") {
          return {
            proceed: false,
            reason:
              "who can see the team changed since it was shown for approval; who can see the label changed",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const approved = approvedSnapshot(CreateLabelSnapshotSchema, run)
        const team =
          approved === undefined ? await teamOf(access, args.team, run.signal) : approved.team
        const color = labelColorOf(args.color)
        const description = labelDescriptionOf(args.description)
        const input: ConnectorJsonObject = {
          name: labelNameOf(args.name),
          teamId: team.id,
          ...(color === undefined ? {} : { color }),
          ...(description === undefined ? {} : { description }),
        }
        const label = await access.client.labelCreate(input, run.signal)
        return {
          text: `Created the label ${oneLine(label.name)} in ${oneLine(team.name)}`,
          data: { label: labelData(label) },
        }
      },
    }),
  ]
}
