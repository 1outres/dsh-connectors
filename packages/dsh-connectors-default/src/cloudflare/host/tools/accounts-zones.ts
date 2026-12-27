import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { json } from "../../../mail/library"
import { accessOf } from "../access"
import type {
  CloudflareAccount,
  CloudflareZone,
  CloudflareZoneSetting,
} from "../cloudflare/answers"
import {
  accountIdOf,
  nameOf,
  pageOf,
  perPageOf,
  settingIdOf,
  ZONE_STATUSES,
  zoneIdOf,
  zoneStatusOf,
} from "../model/ids"
import {
  DETAIL_RESULT_CHARS,
  LIST_RESULT_CHARS,
  pageData,
  pageNote,
  settingValueText,
  untrustedText,
} from "../model/text"
import { pageParameter, perPageParameter, READ_PERMISSION, tool, UNTRUSTED } from "./kit"

function accountData(account: CloudflareAccount): ConnectorJson {
  return {
    id: account.id,
    name: account.name,
    ...(account.type === undefined ? {} : { type: account.type }),
  }
}

function accountLine(account: CloudflareAccount): string {
  return `- ${account.name} · id ${account.id}${account.type === undefined ? "" : ` · ${account.type}`}`
}

function zoneData(zone: CloudflareZone): ConnectorJson {
  return {
    id: zone.id,
    name: zone.name,
    ...(zone.status === undefined ? {} : { status: zone.status }),
    account: {
      ...(zone.account.id === undefined ? {} : { id: zone.account.id }),
      ...(zone.account.name === undefined ? {} : { name: zone.account.name }),
    },
    ...(zone.plan === undefined
      ? {}
      : {
          plan: {
            ...(zone.plan.id === undefined ? {} : { id: zone.plan.id }),
            ...(zone.plan.name === undefined ? {} : { name: zone.plan.name }),
          },
        }),
    ...(zone.name_servers === undefined ? {} : { nameServers: zone.name_servers }),
    ...(zone.type === undefined ? {} : { type: zone.type }),
    ...(zone.created_on === undefined ? {} : { createdAt: zone.created_on }),
    ...(zone.modified_on === undefined ? {} : { modifiedAt: zone.modified_on }),
    ...(zone.activated_on === undefined ? {} : { activatedAt: zone.activated_on }),
    ...(zone.paused === undefined ? {} : { paused: zone.paused }),
    ...(zone.development_mode === undefined ? {} : { developmentMode: zone.development_mode }),
  }
}

function zoneLine(zone: CloudflareZone): string {
  const account = zone.account.name ?? zone.account.id ?? "unknown account"
  const plan = zone.plan?.name ?? zone.plan?.id ?? "unknown plan"
  return `- ${zone.name} · ${zone.status ?? "unknown status"} · account ${account} · plan ${plan} · id ${zone.id}`
}

function zoneDetailLines(zone: CloudflareZone): string[] {
  const lines = [
    `- Name: ${zone.name}`,
    `- Id: ${zone.id}`,
    `- Status: ${zone.status ?? "unknown"}`,
    `- Account: ${zone.account.name ?? "unknown"} (${zone.account.id ?? "unknown"})`,
    `- Plan: ${zone.plan?.name ?? zone.plan?.id ?? "unknown"}`,
    `- Type: ${zone.type ?? "unknown"}`,
    `- Name servers: ${zone.name_servers?.join(", ") ?? "unknown"}`,
  ]
  if (zone.created_on !== undefined) lines.push(`- Created: ${zone.created_on}`)
  if (zone.modified_on !== undefined) lines.push(`- Modified: ${zone.modified_on}`)
  if (zone.activated_on !== undefined) lines.push(`- Activated: ${zone.activated_on ?? "not yet"}`)
  if (zone.paused !== undefined) lines.push(`- Paused: ${zone.paused ? "yes" : "no"}`)
  if (zone.development_mode !== undefined)
    lines.push(`- Development mode: ${zone.development_mode}`)
  return lines
}

function settingData(setting: CloudflareZoneSetting): ConnectorJson {
  return json({
    id: setting.id,
    ...(setting.value === undefined ? {} : { value: setting.value }),
    ...(setting.enabled === undefined ? {} : { enabled: setting.enabled }),
    ...(setting.editable === undefined ? {} : { editable: setting.editable }),
    ...(setting.modified_on === undefined ? {} : { modifiedAt: setting.modified_on }),
  })
}

function settingLines(setting: CloudflareZoneSetting): string[] {
  const lines = [`- Setting: ${setting.id}`, `- Value: ${settingValueText(setting)}`]
  if (setting.editable !== undefined) lines.push(`- Editable: ${setting.editable ? "yes" : "no"}`)
  if (setting.modified_on !== undefined)
    lines.push(`- Modified: ${setting.modified_on ?? "unknown"}`)
  return lines
}

export function accountZoneTools() {
  return [
    tool({
      name: "list_accounts",
      description: `List the Cloudflare accounts this token can see. Each account has an id, name and type. ${UNTRUSTED}`,
      parameters: {
        name: { type: "string", description: "Part of an account name to look for." },
        page: pageParameter,
        per_page: perPageParameter(50, 20, 5),
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Cloudflare accounts?",
        fields: args.name === undefined ? [] : [{ label: "Name", value: args.name }],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.accounts(
          {
            page: pageOf(args.page),
            perPage: perPageOf(args.per_page, 5, 50, 20),
            ...(args.name === undefined ? {} : { name: nameOf(args.name, "name") }),
          },
          run.signal,
        )
        const accounts = result.items.map(accountData)
        return {
          text: untrustedText(
            "Cloudflare accounts",
            result.items.map(accountLine),
            "No accounts.",
            pageNote(result.info, result.items.length),
          ),
          data: { accounts, ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "list_zones",
      description: `List the Cloudflare zones this token can see. Filter by account_id, name or status. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", description: "Only zones in this account." },
        name: { type: "string", description: "A zone name, such as example.com." },
        status: { type: "string", enum: [...ZONE_STATUSES], description: "A zone status." },
        page: pageParameter,
        per_page: perPageParameter(50, 20, 5),
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Cloudflare zones?",
        fields: [
          ...(args.account_id === undefined ? [] : [{ label: "Account", value: args.account_id }]),
          ...(args.name === undefined ? [] : [{ label: "Name", value: args.name }]),
          ...(args.status === undefined ? [] : [{ label: "Status", value: args.status }]),
        ],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.zones(
          {
            page: pageOf(args.page),
            perPage: perPageOf(args.per_page, 5, 50, 20),
            ...(args.account_id === undefined ? {} : { accountId: accountIdOf(args.account_id) }),
            ...(args.name === undefined ? {} : { name: nameOf(args.name, "name") }),
            ...(args.status === undefined ? {} : { status: zoneStatusOf(args.status) }),
          },
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare zones",
            result.items.map(zoneLine),
            "No zones.",
            pageNote(result.info, result.items.length),
          ),
          data: { zones: result.items.map(zoneData), ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "get_zone",
      description: `Read one Cloudflare zone: its status, plan, name servers, account and dates. ${UNTRUSTED}`,
      parameters: {
        zone_id: { type: "string", required: true, description: "The zone id." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: DETAIL_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Cloudflare zone?",
        fields: [{ label: "Zone", value: args.zone_id }],
      }),
      async execute(args, run) {
        const zone = await accessOf(run).client.zone(zoneIdOf(args.zone_id), run.signal)
        return {
          text: untrustedText("Cloudflare zone", zoneDetailLines(zone), "The zone was not found."),
          data: zoneData(zone),
        }
      },
    }),
    tool({
      name: "get_zone_setting",
      description: `Read one zone setting by its setting id. Common ids include ssl, always_use_https, min_tls_version, security_level, cache_level, browser_cache_ttl, development_mode and automatic_https_rewrites. Any setting id the API accepts can be used. ${UNTRUSTED}`,
      parameters: {
        zone_id: { type: "string", required: true, description: "The zone id." },
        setting_id: {
          type: "string",
          required: true,
          description: "The setting id, such as ssl or min_tls_version.",
        },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: DETAIL_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Cloudflare zone setting?",
        fields: [
          { label: "Zone", value: args.zone_id },
          { label: "Setting", value: args.setting_id },
        ],
      }),
      async execute(args, run) {
        const setting = await accessOf(run).client.zoneSetting(
          zoneIdOf(args.zone_id),
          settingIdOf(args.setting_id),
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare zone setting",
            settingLines(setting),
            "The setting was not found.",
          ),
          data: settingData(setting),
        }
      },
    }),
  ] as const
}
