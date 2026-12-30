"use client"

import { RouteError, type RouteErrorProps } from "@/components/shared/route-error"

export default function DropUploadError(props: RouteErrorProps) {
    return (
        <RouteError
            {...props}
            scope="DropUploadError"
            title="Upload failed"
            description="Something went wrong while encrypting or uploading your files. Check your connection and try again."
            back={{ href: "/drop", label: "Back to Drop" }}
            fullPage
        />
    )
}
