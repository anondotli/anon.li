"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function DashboardError(props: RouteErrorProps) {
    return (
        <RouteError
            {...props}
            scope="DashboardError"
            title="Failed to load your dashboard"
            description="Something went wrong. Please try again, or use the menu to navigate elsewhere."
            back={null}
        />
    )
}
