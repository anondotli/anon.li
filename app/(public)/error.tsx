"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function PublicError(props: RouteErrorProps) {
    return (
        <RouteError
            {...props}
            scope="PublicError"
            description="An error occurred while loading this page. Please try again."
            back={{ href: "/", label: "Go home" }}
            fullPage
        />
    )
}
