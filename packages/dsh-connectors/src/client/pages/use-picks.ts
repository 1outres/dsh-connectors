import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { SettingPicks } from "../../contract"
import type { PageSubject, SettingChoicesAccount } from "../../shared/hub-views"
import { canonicalJson } from "../../shared/json"
import { useFace } from "../face"
import { createLatestSaver } from "../models/latest-saver"
import { usePendingEdit } from "../ui/pending-edits"
import { failureText } from "./texts"

export interface PicksDraft {
  readonly value: SettingPicks
  change(value: SettingPicks): void
}

export function usePicksDraft(
  stored: SettingPicks,
  write: (value: SettingPicks) => Promise<boolean>,
): PicksDraft {
  const [draft, setDraft] = useState<SettingPicks | null>(null)
  const [saving, setSaving] = useState(false)
  const latest = useRef({ stored, write })
  latest.current = { stored, write }
  const settledAt = useRef<string | null>(null)
  const saver = useMemo(
    () =>
      createLatestSaver<SettingPicks>({
        write: (value) => latest.current.write(value),
        started: () => setSaving(true),
        finished: (ok) => {
          settledAt.current = canonicalJson(latest.current.stored)
          setSaving(false)
          if (!ok) setDraft(null)
        },
      }),
    [],
  )
  const storedText = canonicalJson(stored)
  useEffect(() => {
    if (saving || draft === null) return
    if (storedText === canonicalJson(draft) || storedText !== settledAt.current) setDraft(null)
  }, [storedText, saving, draft])
  usePendingEdit(saving)
  const change = useCallback(
    (value: SettingPicks) => {
      setDraft(value)
      saver.save(value)
    },
    [saver],
  )
  return { value: draft ?? stored, change }
}

export type ChoicesState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "ready"; readonly accounts: readonly SettingChoicesAccount[] }

export interface SettingChoicesFeed {
  readonly state: ChoicesState
  load(): void
}

export function useSettingChoices(options: {
  readonly subject: PageSubject
  readonly entryId: string
  readonly settingKey: string
  readonly accounts: readonly string[]
  readonly wanted: boolean
}): SettingChoicesFeed {
  const face = useFace()
  const [state, setState] = useState<ChoicesState>({ status: "idle" })
  const turn = useRef(0)
  const { subject, entryId, settingKey, wanted } = options
  const page = JSON.stringify([subject, entryId, settingKey, options.accounts])
  const load = useCallback(() => {
    turn.current += 1
    const mine = turn.current
    const settle = (next: ChoicesState) => {
      if (turn.current === mine) setState(next)
    }
    setState({ status: "loading" })
    face.client.entries.settingChoices(subject, entryId, settingKey).then(
      (view) => settle({ status: "ready", accounts: view.accounts }),
      (cause: unknown) => settle({ status: "failed", message: failureText(face.t, cause) }),
    )
  }, [page, face])
  useEffect(() => {
    if (wanted) load()
    return () => {
      turn.current += 1
    }
  }, [wanted, load])
  return { state, load }
}
