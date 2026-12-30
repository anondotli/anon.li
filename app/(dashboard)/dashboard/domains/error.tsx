"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function DomainsError(props: RouteErrorProps) {
    return <RouteError {...props} scope="DomainsError" title="Failed to load domains" />
}
