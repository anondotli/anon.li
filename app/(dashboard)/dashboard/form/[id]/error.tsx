"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function FormResponsesError(props: RouteErrorProps) {
    return (
        <RouteError
            {...props}
            scope="FormResponsesError"
            title="Failed to load this form"
            description="Something went wrong loading the form or its responses. Please try again."
            back={{ href: "/dashboard/form", label: "All forms" }}
        />
    )
}
