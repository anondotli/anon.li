"use client"

import { ChevronDown } from "lucide-react"
import { useId, useRef, useState, type MouseEvent, type ReactNode } from "react"

import { cn } from "@/lib/utils"

/**
 * Hover/focus-driven dropdown. Visibility stays CSS-based (works before
 * hydration); state only tracks it for `aria-expanded` and lets a link click
 * or Escape dismiss the panel, which `:focus-within`/`:hover` would otherwise
 * keep open after a client-side navigation.
 */
export function NavDropdown({ trigger, children }: { trigger: string; children: ReactNode }) {
  const panelId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [hovered, setHovered] = useState(false)
  const [focusWithin, setFocusWithin] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const expanded = (hovered || focusWithin) && !dismissed

  const handlePanelClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target as HTMLElement).closest("a")) return
    // Drop focus so :focus-within releases the panel, then keep it hidden
    // until the pointer leaves (hover would otherwise re-show it).
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setDismissed(true)
  }

  return (
    <div
      role="presentation"
      className="group relative flex items-center"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false)
        setDismissed(false)
      }}
      onFocus={() => setFocusWithin(true)}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setFocusWithin(false)
        setDismissed(false)
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && expanded) {
          setDismissed(true)
          triggerRef.current?.focus()
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setDismissed(false)}
        className="inline-flex items-center gap-1 text-sm font-medium transition-colors hover:text-primary"
      >
        {trigger}
        <ChevronDown
          className={cn(
            "h-3 w-3 transition-transform duration-200",
            !dismissed && "group-focus-within:rotate-180 group-hover:rotate-180",
          )}
        />
      </button>
      <div
        id={panelId}
        role="presentation"
        onClick={handlePanelClick}
        className={cn(
          "absolute top-full left-0 z-50 hidden pt-1.5",
          !dismissed && "group-focus-within:block group-hover:block",
        )}
      >
        <div className="w-[200px] rounded-md border bg-popover p-2 text-popover-foreground shadow-lg">{children}</div>
      </div>
    </div>
  )
}
