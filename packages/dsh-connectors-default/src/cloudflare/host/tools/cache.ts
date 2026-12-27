import { z } from "zod"
import { json } from "../../../mail/library"
import { accessOf } from "../access"
import { textOf, zoneIdOf } from "../model/ids"
import { shownSnapshot, snapshotOf } from "../model/snapshot"
import { DETAIL_RESULT_CHARS, UNTRUSTED } from "../model/text"
import { ASK_PERMISSION, tool } from "./kit"

const PurgeSnapshotSchema = z.object({
  zoneName: z.string(),
  plan: z.string().nullable(),
})

type PurgeMode = "files" | "tags" | "hosts" | "prefixes" | "everything"

interface PurgeInput {
  readonly mode: PurgeMode
  readonly items: readonly string[]
}

function itemsOf(
  value: readonly string[] | undefined,
  name: string,
): readonly string[] | undefined {
  if (value === undefined) return undefined
  if (value.length === 0) throw new Error(`${name} must have at least one item`)
  return value.map((item, index) => textOf(item, `${name}[${index}]`, 4096))
}

function purgeInputOf(args: {
  readonly files?: readonly string[]
  readonly tags?: readonly string[]
  readonly hosts?: readonly string[]
  readonly prefixes?: readonly string[]
  readonly purge_everything?: boolean
}): PurgeInput {
  if (args.purge_everything === false)
    throw new Error("purge_everything must be true when it is given")
  const files = itemsOf(args.files, "files")
  const tags = itemsOf(args.tags, "tags")
  const hosts = itemsOf(args.hosts, "hosts")
  const prefixes = itemsOf(args.prefixes, "prefixes")
  const everything = args.purge_everything === true
  const modes: (PurgeInput | undefined)[] = [
    files === undefined ? undefined : { mode: "files" as const, items: files },
    tags === undefined ? undefined : { mode: "tags" as const, items: tags },
    hosts === undefined ? undefined : { mode: "hosts" as const, items: hosts },
    prefixes === undefined ? undefined : { mode: "prefixes" as const, items: prefixes },
    everything ? { mode: "everything" as const, items: [] } : undefined,
  ]
  const picked = modes.filter((item): item is PurgeInput => item !== undefined)
  if (picked.length !== 1)
    throw new Error("give exactly one of files, tags, hosts, prefixes or purge_everything")
  return picked[0] as PurgeInput
}

function itemsText(items: readonly string[]): string {
  const shown = items.slice(0, 10)
  const more = items.length > shown.length ? `, ... (${items.length} total)` : ""
  return `${items.length} item(s): ${shown.join(", ")}${more}`
}

export function cacheTools() {
  return [
    tool({
      name: "purge_cache",
      description: `Purge cached content in a Cloudflare zone by URL, tag, hostname or URL prefix, or purge everything. The owner is asked first. The number of items Cloudflare accepts depends on its plan. ${UNTRUSTED}`,
      parameters: {
        zone_id: { type: "string", required: true, description: "The zone id." },
        files: { type: "array", items: { type: "string" }, description: "Full URLs to purge." },
        tags: { type: "array", items: { type: "string" }, description: "Cache tags to purge." },
        hosts: { type: "array", items: { type: "string" }, description: "Hostnames to purge." },
        prefixes: {
          type: "array",
          items: { type: "string" },
          description: "URL prefixes to purge.",
        },
        purge_everything: { type: "boolean", description: "Purge all cached content in the zone." },
      },
      permission: ASK_PERMISSION,
      exclusive: "cache-purge",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        purgeInputOf(args)
        const zone = await accessOf(run).client.zone(zoneIdOf(args.zone_id), run.signal)
        return json({ zoneName: zone.name, plan: zone.plan?.name ?? zone.plan?.id ?? null })
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(PurgeSnapshotSchema, snapshot)
        const input = purgeInputOf(args)
        const fields = [
          { label: "Zone", value: shown.zoneName },
          ...(shown.plan === null ? [] : [{ label: "Plan", value: shown.plan }]),
          {
            label: "Mode",
            value: input.mode === "everything" ? "everything" : input.mode,
          },
          {
            label: "Items",
            value:
              input.mode === "everything"
                ? "all cached content in the zone"
                : itemsText(input.items),
          },
          ...(input.mode === "everything"
            ? [{ label: "Warning", value: "This removes all cached content in the zone." }]
            : []),
        ]
        return { title: "Purge this zone's cache?", fields }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(PurgeSnapshotSchema, run)
        const zone = await accessOf(run).client.zone(zoneIdOf(args.zone_id), run.signal)
        const plan = zone.plan?.name ?? zone.plan?.id ?? null
        return zone.name === shown.zoneName && plan === shown.plan
          ? { proceed: true }
          : {
              proceed: false,
              reason: "the zone changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const shown = shownSnapshot(PurgeSnapshotSchema, run)
        const input = purgeInputOf(args)
        const body = json(
          input.mode === "everything"
            ? { purge_everything: true }
            : { [input.mode]: [...input.items] },
        )
        await accessOf(run).client.purgeCache(zoneIdOf(args.zone_id), body, run.signal)
        return {
          text:
            input.mode === "everything"
              ? `Purged all cached content in ${shown.zoneName}.`
              : `Purged ${itemsText(input.items)} in ${shown.zoneName}.`,
          data: {
            zone: args.zone_id,
            mode: input.mode,
            ...(input.mode === "everything" ? {} : { items: [...input.items] }),
          },
        }
      },
    }),
  ] as const
}
