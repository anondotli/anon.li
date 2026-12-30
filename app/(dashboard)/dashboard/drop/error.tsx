"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function DropError(props: RouteErrorProps) {
    return <RouteError {...props} scope="DropError" title="Failed to load drops" />
}
