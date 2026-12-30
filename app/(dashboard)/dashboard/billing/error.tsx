"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function BillingError(props: RouteErrorProps) {
    return (
        <RouteError
            {...props}
            scope="BillingError"
            title="Failed to load billing"
            description="Something went wrong loading your subscription details. Trying again never charges you. If it keeps happening, email hi@anon.li."
        />
    )
}
