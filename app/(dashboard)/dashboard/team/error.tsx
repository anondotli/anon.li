"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function TeamError(props: RouteErrorProps) {
    return <RouteError {...props} scope="TeamError" title="Failed to load team" />
}
