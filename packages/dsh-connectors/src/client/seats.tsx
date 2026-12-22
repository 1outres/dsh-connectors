import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { RenderSlot } from "./dsh"
import { useObservable } from "./hooks"
import { createStore, derive, type Observable } from "./observable"

export interface SeatRequest {
  readonly slot: string
  readonly entryKey: string
  readonly owner: object
  readonly fallback: ReactNode
}

export interface Seat extends SeatRequest {
  readonly id: number
  readonly element: HTMLElement
}

export interface SeatTicket {
  update(seat: Omit<Seat, "id">): void
  leave(): void
}

export interface SlotSeats extends Observable<readonly Seat[]> {
  readonly hosted: Observable<boolean>
  take(seat: Omit<Seat, "id">): SeatTicket
  host(): () => void
}

export function createSlotSeats(): SlotSeats {
  const store = createStore<readonly Seat[]>([])
  const hosts = createStore(0)
  const hosted = derive([hosts], (count) => count > 0)
  let next = 0
  return {
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
    hosted,
    host() {
      hosts.update((count) => count + 1)
      let left = false
      return () => {
        if (left) return
        left = true
        hosts.update((count) => count - 1)
      }
    },
    take(seat) {
      const id = ++next
      store.update((seats) => [...seats, { ...seat, id }])
      return {
        update: (changed) =>
          store.update((seats) =>
            seats.map((item) => (item.id === id ? { ...changed, id } : item)),
          ),
        leave: () => store.update((seats) => seats.filter((item) => item.id !== id)),
      }
    },
  }
}

export function seatBody(seat: Seat, renderSlot: RenderSlot): ReactNode {
  return renderSlot(seat.slot, seat.owner, { entryKey: seat.entryKey, fallback: seat.fallback })
}

export interface SeatHostFace {
  readonly seats: SlotSeats
}

export function SeatHost(props: SeatHostFace & { readonly renderSlot: RenderSlot }) {
  const seats = useObservable(props.seats)
  useLayoutEffect(() => props.seats.host(), [props.seats])
  return (
    <>
      {seats.map((seat) =>
        createPortal(seatBody(seat, props.renderSlot), seat.element, String(seat.id)),
      )}
    </>
  )
}

export function SlotSeat(props: SeatRequest & { readonly seats: SlotSeats }) {
  const { seats, slot, entryKey, owner, fallback } = props
  const ref = useRef<HTMLDivElement>(null)
  const [ticket, setTicket] = useState<SeatTicket | undefined>(undefined)
  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    const taken = seats.take({ element, slot, entryKey, owner, fallback })
    setTicket(taken)
    return () => taken.leave()
  }, [seats])
  useLayoutEffect(() => {
    const element = ref.current
    if (ticket === undefined || element === null) return
    ticket.update({ element, slot, entryKey, owner, fallback })
  }, [ticket, slot, entryKey, owner, fallback])
  const hosted = useObservable(seats.hosted)
  return (
    <div ref={ref} className="dshc-seat" data-dshc-seat={slot}>
      {hosted ? null : fallback}
    </div>
  )
}
