"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function UsageError(props: RouteErrorProps) {
    return <RouteError {...props} scope="UsageError" title="Failed to load usage" />
}
