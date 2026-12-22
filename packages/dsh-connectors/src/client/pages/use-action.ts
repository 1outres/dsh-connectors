import { useState } from "react"
import type { HubResult } from "../../shared/hub-views"
import { useFace } from "../face"
import { failureText } from "./texts"

export interface Action {
  readonly busy: boolean
  readonly error: string | null
  run(work: () => Promise<HubResult>): Promise<boolean>
  clear(): void
}

export function useAction(): Action {
  const face = useFace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return {
    busy,
    error,
    async run(work) {
      setBusy(true)
      setError(null)
      try {
        const result = await work()
        if (!result.ok) setError(face.text(result.problem))
        return result.ok
      } catch (cause) {
        setError(failureText(face.t, cause))
        return false
      } finally {
        setBusy(false)
      }
    },
    clear: () => setError(null),
  }
}

export interface Attempt {
  readonly busy: boolean
  readonly error: string | null
  run<T>(work: () => Promise<T>): Promise<T | undefined>
  clear(): void
}

export function useAttempt(): Attempt {
  const face = useFace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return {
    busy,
    error,
    async run(work) {
      setBusy(true)
      setError(null)
      try {
        return await work()
      } catch (cause) {
        setError(failureText(face.t, cause))
        return undefined
      } finally {
        setBusy(false)
      }
    },
    clear: () => setError(null),
  }
}
