import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { useLayer } from "./layers"
import type { DataMarks } from "./marks"
import { type Placement, placeUnder } from "./placement"

export interface MenuItem {
  readonly id: string
  readonly label: string
  readonly detail?: string
  readonly leading?: ReactNode
  readonly disabled?: boolean
  run(): void
}

export interface MenuProps {
  readonly label: string
  readonly trigger: ReactNode
  readonly items: readonly MenuItem[]
  readonly width?: number
  readonly disabled?: boolean
  readonly marks?: DataMarks
}

export function Menu({ label, trigger, items, width = 260, disabled, marks }: MenuProps) {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<Placement | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const id = useId()
  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }, [])
  useLayer(menuRef, { active: open, trap: false, onEscape: () => close(true) })

  useEffect(() => {
    if (!open || triggerRef.current === null) return
    const anchor = triggerRef.current
    const place = () => setPlacement(placeUnder(anchor, width))
    place()
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (menuRef.current?.contains(target) || anchor.contains(target)) return
      close(false)
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    return () => {
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", place, true)
      document.removeEventListener("pointerdown", onPointerDown, true)
    }
  }, [open, close, width])

  useEffect(() => {
    if (!open || placement === null) return
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
  }, [open, placement])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      close(false)
      return
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    const entries = [
      ...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []),
    ]
    const at = entries.indexOf(document.activeElement as HTMLElement)
    const step = event.key === "ArrowDown" ? 1 : -1
    entries[(at + step + entries.length) % entries.length]?.focus()
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="dshc-ui-button"
        data-variant="icon"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : setOpen(true))}
        {...marks}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={menuRef}
          id={id}
          role="menu"
          aria-label={label}
          className="dshc-ui-popover dshc-ui-menu"
          style={placement === null ? { visibility: "hidden" } : placement}
          onKeyDown={onKeyDown}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="dshc-ui-menu-item dshc-ui-menu-rich"
              disabled={item.disabled}
              data-dshc-menu-item={item.id}
              onClick={() => {
                close(true)
                item.run()
              }}
            >
              {item.leading !== undefined && (
                <span className="dshc-ui-menu-leading">{item.leading}</span>
              )}
              <span className="dshc-ui-menu-text">
                <span className="dshc-ui-menu-label">{item.label}</span>
                {item.detail !== undefined && (
                  <span className="dshc-ui-menu-detail">{item.detail}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
