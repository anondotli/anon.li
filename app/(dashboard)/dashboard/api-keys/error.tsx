"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function ApiKeysError(props: RouteErrorProps) {
    return <RouteError {...props} scope="ApiKeysError" title="Failed to load API keys" />
}
