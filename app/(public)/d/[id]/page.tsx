import type { Metadata } from "next"

import { DropDownloadPage } from "@/components/drop"
import { siteConfig } from "@/config/site"
import { ApiError } from "@/lib/api-error-utils"
import { getPublicDropMetadata } from "@/lib/drop-metadata"

interface PageProps {
    params: Promise<{ id: string }>
}

export default async function DropPage({ params }: PageProps) {
    const { id } = await params
    let initialDrop = null
    let initialError: string | null = null

    try {
        initialDrop = await getPublicDropMetadata(id)
        if (!initialDrop) {
            initialError = "Drop not found"
        }
    } catch (error) {
        // Typed client errors (taken down, disabled, expired) carry visitor-facing
        // messages; anything else must not leak internals to the page.
        initialError = error instanceof ApiError && error.statusCode < 500 ? error.message : "Failed to load drop"
    }

    return <DropDownloadPage key={id} fileId={id} initialDrop={initialDrop} initialError={initialError} />
}

// Drops are zero-knowledge, so the share preview is generic and branded — no
// per-drop data. The opengraph-image.tsx / twitter-image.tsx files in this
// segment supply the image; metadataBase (root layout) makes the URL absolute.
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { id } = await params
    // Plain string so the parent "%s | anon.li" template appends cleanly.
    const ogTitle = "Someone shared encrypted files with you"
    const ogDescription =
        "A private, end-to-end encrypted file transfer. Only people with the link can decrypt the files."
    return {
        title: { absolute: "Download | anon.li Drop" },
        description: "Download your encrypted files securely with anon.li Drop",
        openGraph: {
            type: "website",
            siteName: siteConfig.default.name,
            title: ogTitle,
            description: ogDescription,
            url: `${siteConfig.default.url}/d/${id}`,
        },
        twitter: {
            card: "summary_large_image",
            title: ogTitle,
            description: ogDescription,
        },
        // Private, ephemeral links — keep them out of search engines. Social
        // crawlers ignore robots meta, so previews still unfurl.
        robots: { index: false, follow: false },
        // Defense in depth for legacy `?r=` links: never leak the recipient token
        // (or the URL) to R2 or any third party via the Referer header.
        referrer: "no-referrer",
    }
}
