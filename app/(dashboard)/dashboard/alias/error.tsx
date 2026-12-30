"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function AliasError(props: RouteErrorProps) {
    return (
        <RouteError
            {...props}
            scope="AliasError"
            title="Failed to load aliases"
            back={{ href: "/dashboard/settings", label: "Settings" }}
        />
    )
}
