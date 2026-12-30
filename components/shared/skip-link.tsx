"use client"

import type { MouseEvent } from "react"

/**
 * Moves focus to the page's main area. The address is left alone, because on
 * Drop pages following "#main-content" would replace the key in the fragment.
 */
function skipToContent(event: MouseEvent<HTMLAnchorElement>) {
    const main = document.getElementById("main-content")
    if (!main) return
    event.preventDefault()
    main.tabIndex = -1
    main.classList.add("outline-none")
    main.focus()
}

export function SkipLink() {
    return (
        <a
            href="#main-content"
            onClick={skipToContent}
            className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground focus:outline-none"
        >
            Skip to content
        </a>
    )
}
