"use client"

import { Eye, EyeOff, Loader2, Play } from "lucide-react"
import { useState, useCallback, useEffect, createElement } from "react"

import { Button } from "@/components/ui/button"
import {
    MAX_IMAGE_PREVIEW_SIZE,
    MAX_VIDEO_PREVIEW_SIZE,
    MAX_AUDIO_PREVIEW_SIZE,
    MAX_TEXT_PREVIEW_SIZE,
} from "@/lib/constants"
import { cryptoService } from "@/lib/crypto/service.client"
import { fetchAuthorizedDropFile } from "@/lib/drop/download.client"
import { getPreviewIcon } from "@/lib/ui/file-icons"

interface FilePreviewProps {
    dropId: string
    fileId: string
    filename: string
    mimeType: string
    keyString: string
    ivString: string
    size: number
    encryptedSize: number
    chunkSize: number
    chunkCount: number
    recipientToken?: string | null
    disabled?: boolean
    children?: React.ReactNode
}

function canPreview(mimeType: string, size: number): boolean {
    if (mimeType.startsWith("image/") && size <= MAX_IMAGE_PREVIEW_SIZE) return true
    if (mimeType.startsWith("video/") && size <= MAX_VIDEO_PREVIEW_SIZE) return true
    if (mimeType.startsWith("audio/") && size <= MAX_AUDIO_PREVIEW_SIZE) return true
    if ((mimeType.startsWith("text/") || mimeType === "application/json") && size <= MAX_TEXT_PREVIEW_SIZE) return true
    return false
}

export function FilePreview({
    dropId,
    fileId,
    filename,
    mimeType,
    keyString,
    ivString,
    size,
    encryptedSize,
    chunkSize,
    chunkCount,
    recipientToken = null,
    disabled = false,
    children,
}: FilePreviewProps) {
    const [loading, setLoading] = useState(false)
    const [previewUrl, setPreviewUrl] = useState<string | null>(null)
    const [textContent, setTextContent] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [showPreview, setShowPreview] = useState(false)

    // Cleanup blob URL on unmount
    useEffect(() => {
        return () => {
            if (previewUrl) URL.revokeObjectURL(previewUrl)
        }
    }, [previewUrl])

    const loadPreview = useCallback(async () => {
        if (!canPreview(mimeType, size)) {
            setError("File too large for preview")
            return
        }

        setLoading(true)
        setError(null)

        try {
            // Fetch encrypted file via proxy to avoid CORS
            const response = await fetchAuthorizedDropFile(dropId, fileId, {
                recipientToken,
                preview: true,
            })
            if (!response.ok) throw new Error("Failed to fetch file")

            const encryptedData = await response.arrayBuffer()
            if (encryptedData.byteLength !== encryptedSize) {
                throw new Error("Encrypted file size mismatch")
            }

            // Import key and decrypt
            const key = await cryptoService.importKey(keyString)
            const iv = new Uint8Array(cryptoService.base64UrlToArrayBuffer(ivString))

            // Decrypt all chunks
            const decryptedChunks: ArrayBuffer[] = []
            for (let i = 0; i < chunkCount; i++) {
                const start = i * (chunkSize + 16) // +16 for GCM auth tag
                const end = Math.min(start + chunkSize + 16, encryptedData.byteLength)
                const chunk = encryptedData.slice(start, end)
                const decrypted = await cryptoService.decryptChunk(chunk, key, iv, i)
                decryptedChunks.push(decrypted)
            }

            // Combine chunks
            const totalSize = decryptedChunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
            if (totalSize !== size) {
                throw new Error("Decrypted file size mismatch")
            }
            const combined = new Uint8Array(totalSize)
            let offset = 0
            for (const chunk of decryptedChunks) {
                combined.set(new Uint8Array(chunk), offset)
                offset += chunk.byteLength
            }

            // Handle different file types
            if (mimeType.startsWith("text/") || mimeType === "application/json") {
                const decoder = new TextDecoder()
                setTextContent(decoder.decode(combined))
            } else {
                const blob = new Blob([combined], { type: mimeType })
                const url = URL.createObjectURL(blob)
                setPreviewUrl(url)
            }

            setShowPreview(true)
        } catch {
            setError("Failed to load preview")
        } finally {
            setLoading(false)
        }
    }, [mimeType, size, encryptedSize, fileId, dropId, keyString, ivString, chunkSize, chunkCount, recipientToken])

    const closePreview = useCallback(() => {
        setShowPreview(false)
        if (previewUrl) {
            URL.revokeObjectURL(previewUrl)
            setPreviewUrl(null)
        }
        setTextContent(null)
    }, [previewUrl])

    // Can't preview
    if (disabled || !canPreview(mimeType, size)) {
        return children ?? null
    }

    if (loading) {
        return (
            <div className="mt-4 flex items-center justify-center gap-2 rounded-lg bg-muted/50 p-4">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                <span className="text-sm text-muted-foreground">Decrypting preview...</span>
            </div>
        )
    }

    if (error) {
        return (
            <div className="mt-4 rounded-lg bg-destructive/10 p-4 text-center">
                <p className="text-sm text-destructive">{error}</p>
            </div>
        )
    }

    // Preview button (or custom trigger)
    if (!showPreview) {
        if (children) {
            return (
                <div
                    role="button"
                    tabIndex={0}
                    aria-label={`Preview ${filename}`}
                    onClick={loadPreview}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault()
                            void loadPreview()
                        }
                    }}
                    className="group relative cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                    {children}
                    {/* Hover overlay hint */}
                    <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                        <Eye className="h-8 w-8 text-white" />
                    </div>
                </div>
            )
        }

        return (
            <Button variant="outline" size="sm" onClick={loadPreview} className="mt-4 w-full">
                <Eye className="mr-2 h-4 w-4" />
                Preview{" "}
                {mimeType.startsWith("image/")
                    ? "Image"
                    : mimeType.startsWith("video/")
                      ? "Video"
                      : mimeType.startsWith("audio/")
                        ? "Audio"
                        : "File"}
            </Button>
        )
    }

    // Actual preview content
    return (
        <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    {createElement(getPreviewIcon(mimeType), { className: "w-4 h-4" })}
                    <span>{filename}</span>
                </div>
                <Button variant="ghost" size="sm" onClick={closePreview}>
                    <EyeOff className="mr-1 h-4 w-4" />
                    Hide
                </Button>
            </div>

            <div className="overflow-hidden rounded-lg border bg-muted/20">
                {/* Image preview */}
                {mimeType.startsWith("image/") && previewUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewUrl} alt={filename} className="mx-auto max-h-[400px] max-w-full object-contain" />
                )}

                {/* Video preview */}
                {mimeType.startsWith("video/") && previewUrl && (
                    // eslint-disable-next-line jsx-a11y/media-has-caption -- Previews of the sender's own encrypted files; no caption track exists.
                    <video src={previewUrl} controls className="mx-auto max-h-[400px] max-w-full">
                        Your browser does not support video playback.
                    </video>
                )}

                {/* Audio preview */}
                {mimeType.startsWith("audio/") && previewUrl && (
                    <div className="flex flex-col items-center gap-4 p-6">
                        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                            <Play className="h-8 w-8 text-primary" />
                        </div>
                        {/* eslint-disable-next-line jsx-a11y/media-has-caption -- Previews of the sender's own encrypted files; no caption track exists. */}
                        <audio src={previewUrl} controls className="w-full max-w-md" />
                    </div>
                )}

                {/* Text preview */}
                {textContent && (
                    <pre className="max-h-[400px] overflow-auto p-4 font-mono text-sm break-words whitespace-pre-wrap">
                        {textContent}
                    </pre>
                )}
            </div>
        </div>
    )
}
