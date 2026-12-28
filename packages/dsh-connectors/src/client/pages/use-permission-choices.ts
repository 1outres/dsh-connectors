import { useCallback, useEffect, useReducer, useRef } from "react"
import type { Permission } from "../../contract"
import {
  initialPermissionChoices,
  type PermissionChoiceKey,
  type PermissionChoicesState,
  type PermissionServerValues,
  permissionChoicesReducer,
} from "../models/permission-choices"

export interface PermissionChoicesOptions {
  readonly page: unknown
  readonly values: PermissionServerValues
}

export interface PermissionChoices {
  readonly state: PermissionChoicesState
  choose(
    key: PermissionChoiceKey,
    permission: Permission,
    save: () => Promise<boolean>,
  ): Promise<void>
  reset(key: PermissionChoiceKey): void
}

export function usePermissionChoices(options: PermissionChoicesOptions): PermissionChoices {
  const [state, dispatch] = useReducer(permissionChoicesReducer, initialPermissionChoices)
  const currentPage = useRef<unknown>(undefined)
  const pageCount = useRef(0)
  const latest = useRef<{ readonly page: number; readonly values: PermissionServerValues }>({
    page: 0,
    values: options.values,
  })
  if (currentPage.current !== options.page) {
    currentPage.current = options.page
    pageCount.current += 1
  }
  latest.current = { page: pageCount.current, values: options.values }
  const page = pageCount.current
  const values = options.values
  useEffect(() => {
    dispatch({ kind: "page", page, values })
  }, [options.page])
  const clicks = useRef(0)
  const choose = useCallback(
    (key: PermissionChoiceKey, permission: Permission, save: () => Promise<boolean>) => {
      const click = ++clicks.current
      dispatch({ kind: "choose", key, permission, click })
      return save().then((ok) => {
        dispatch({
          kind: "answer",
          key,
          click,
          ok,
          page: latest.current.page,
          values: latest.current.values,
        })
      })
    },
    [],
  )
  const reset = useCallback((key: PermissionChoiceKey) => dispatch({ kind: "reset", key }), [])
  return { state, choose, reset }
}
