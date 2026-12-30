"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function FormError(props: RouteErrorProps) {
    return <RouteError {...props} scope="FormError" title="Failed to load forms" />
}
