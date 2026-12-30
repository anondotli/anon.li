"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function AdminError(props: RouteErrorProps) {
    return (
        <RouteError
            {...props}
            scope="AdminError"
            description="An error occurred in the admin panel. Please try again."
            back={{ href: "/admin", label: "Back to Admin" }}
            fullPage
        />
    )
}
