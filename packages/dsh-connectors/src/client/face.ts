import { createContext, useContext } from "react"
import type { ConnectorText } from "../contract"
import type { Translate } from "./dsh"
import type { HubClient } from "./feeds"
import { createStore, type Observable } from "./observable"
import type { SlotSeats } from "./seats"
import type { ConnectorHubUi } from "./slot-contract"

export interface HubFace {
  readonly client: HubClient
  readonly seats: SlotSeats
  readonly ui: ConnectorHubUi
  readonly t: Translate
  text(text: ConnectorText): string
}

const active = createStore<HubFace | undefined>(undefined)

export const activeFace: Observable<HubFace | undefined> = active

export function publishFace(face: HubFace): () => void {
  active.set(face)
  return () => {
    if (active.getSnapshot() === face) active.set(undefined)
  }
}

export const FaceContext = createContext<HubFace | undefined>(undefined)

export function useFace(): HubFace {
  const face = useContext(FaceContext)
  if (face === undefined) throw new Error("connector-hub: a page is drawn outside its face")
  return face
}
