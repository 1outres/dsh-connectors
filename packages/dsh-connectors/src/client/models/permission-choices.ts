import type { Permission } from "../../contract"
import type { EntryView } from "../../shared/hub-views"
import type { ToolPermissionRows } from "./tools"

export type PermissionChoiceKey = string

export const toolChoiceKey = (tool: string): PermissionChoiceKey => JSON.stringify([tool])

export const accountChoiceKey = (tool: string, account: string): PermissionChoiceKey =>
  JSON.stringify([tool, account])

export interface PermissionServerValues {
  readonly stored: Readonly<Record<PermissionChoiceKey, Permission | undefined>>
  readonly shown: Readonly<Record<PermissionChoiceKey, Permission>>
}

export interface PermissionChoice {
  readonly permission: Permission
  readonly click: number
  readonly answeredAt: number | null
}

export interface PermissionChoicesState {
  readonly choices: Readonly<Record<PermissionChoiceKey, PermissionChoice>>
}

export const initialPermissionChoices: PermissionChoicesState = { choices: {} }

export type PermissionChoicesAction =
  | {
      readonly kind: "choose"
      readonly key: PermissionChoiceKey
      readonly permission: Permission
      readonly click: number
    }
  | {
      readonly kind: "answer"
      readonly key: PermissionChoiceKey
      readonly click: number
      readonly ok: boolean
      readonly page: number
      readonly values: PermissionServerValues
    }
  | { readonly kind: "page"; readonly page: number; readonly values: PermissionServerValues }
  | { readonly kind: "reset"; readonly key: PermissionChoiceKey }

function without(
  choices: Readonly<Record<PermissionChoiceKey, PermissionChoice>>,
  key: PermissionChoiceKey,
): Record<PermissionChoiceKey, PermissionChoice> {
  const { [key]: _dropped, ...rest } = choices
  return rest
}

function agrees(
  key: PermissionChoiceKey,
  permission: Permission,
  values: PermissionServerValues,
): boolean {
  return values.stored[key] === permission || values.shown[key] === permission
}

export function permissionChoicesReducer(
  state: PermissionChoicesState,
  action: PermissionChoicesAction,
): PermissionChoicesState {
  switch (action.kind) {
    case "choose":
      return {
        choices: {
          ...state.choices,
          [action.key]: {
            permission: action.permission,
            click: action.click,
            answeredAt: null,
          },
        },
      }
    case "answer": {
      const choice = state.choices[action.key]
      if (choice === undefined || choice.click !== action.click || choice.answeredAt !== null) {
        return state
      }
      if (!action.ok || agrees(action.key, choice.permission, action.values)) {
        return { choices: without(state.choices, action.key) }
      }
      return {
        choices: {
          ...state.choices,
          [action.key]: { ...choice, answeredAt: action.page },
        },
      }
    }
    case "page": {
      const choices: Record<PermissionChoiceKey, PermissionChoice> = {}
      let changed = false
      for (const [key, choice] of Object.entries(state.choices)) {
        const clear =
          choice.answeredAt !== null &&
          (action.page > choice.answeredAt || agrees(key, choice.permission, action.values))
        if (clear) changed = true
        else choices[key] = choice
      }
      return changed ? { choices } : state
    }
    case "reset":
      if (state.choices[action.key] === undefined) return state
      return { choices: without(state.choices, action.key) }
  }
}

export function pendingPermission(
  state: PermissionChoicesState,
  key: PermissionChoiceKey,
): Permission | undefined {
  return state.choices[key]?.permission
}

export function shownPermission(
  state: PermissionChoicesState,
  key: PermissionChoiceKey,
  server: Permission,
): Permission {
  return pendingPermission(state, key) ?? server
}

export function shownToolPermission(
  state: PermissionChoicesState,
  tool: string,
  server: Permission,
): Permission {
  return shownPermission(state, toolChoiceKey(tool), server)
}

export function shownAccountPermission(
  state: PermissionChoicesState,
  tool: string,
  account: string,
  exception: Permission | undefined,
  toolServer: Permission,
): Permission {
  return (
    pendingPermission(state, accountChoiceKey(tool, account)) ??
    exception ??
    shownToolPermission(state, tool, toolServer)
  )
}

export function permissionServerValues(
  entry: EntryView,
  tools: readonly ToolPermissionRows[],
): PermissionServerValues {
  const stored: Record<PermissionChoiceKey, Permission | undefined> = {}
  const shown: Record<PermissionChoiceKey, Permission> = {}
  for (const { row, accounts } of tools) {
    const toolKey = toolChoiceKey(row.tool.name)
    stored[toolKey] = row.stored
    shown[toolKey] = row.effective
    for (const account of accounts) {
      const key = accountChoiceKey(row.tool.name, account.connectionId)
      stored[key] = entry.override?.permissions?.[row.tool.name]?.accounts?.[account.connectionId]
      shown[key] = account.effective
    }
  }
  return { stored, shown }
}
