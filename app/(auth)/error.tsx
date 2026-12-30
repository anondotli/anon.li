"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function AuthError(props: RouteErrorProps) {
    return (
        <RouteError
            {...props}
            scope="AuthError"
            description="An error occurred while loading this page. Please try again."
            back={{ href: "/", label: "Go home" }}
            fullPage
        />
    )
}
