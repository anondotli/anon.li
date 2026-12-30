"use client"

import { Upload } from "lucide-react"
import { useState, useCallback, useMemo, useEffect } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Turnstile } from "@/components/ui/turnstile"
import { UpgradeRequiredDialog } from "@/components/upgrade/upgrade-required-dialog"
import { useDropUpload } from "@/hooks/use-drop-upload"
import { useFileDrop } from "@/hooks/use-file-drop"
import { DROP_PASSWORD_MIN_LENGTH } from "@/lib/constants"
import { getUploadFilePath } from "@/lib/drop/file-selection"
import type { UpgradeRequiredDetails } from "@/lib/errors"
import { formatBytes } from "@/lib/format"
import { publicEnv } from "@/lib/public-env"

import { DropSettings, type DropConfig } from "./upload/drop-settings"
import { DropZone } from "./upload/drop-zone"
import { FileList } from "./upload/file-list"
import { SuccessView } from "./upload/success-view"
import { UploadProgress } from "./upload/upload-progress"

interface FileUploaderProps {
    onUploadComplete?: (fileId: string, shareUrl: string) => void
    onDropStarted?: (dropId: string) => void
    onDropDiscarded?: (dropId: string) => void
    userTier?: string | null
    maxStorage?: bigint
    usedStorage?: bigint
    guest?: boolean
}

const turnstileSiteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY

export function FileUploader({
    onUploadComplete,
    onDropStarted,
    onDropDiscarded,
    userTier,
    maxStorage,
    usedStorage,
    guest = false,
}: FileUploaderProps) {
    const { droppedFiles, setDroppedFiles } = useFileDrop()

    const [config, setConfig] = useState<DropConfig>({
        title: "",
        message: "",
        protectionMode: "key",
        password: "",
        expiryDays: null,
        maxDownloads: "",
        hideBranding: false,
        notifyOnDownload: false,
    })

    const updateConfig = useCallback((updates: Partial<DropConfig>) => {
        setConfig((prev) => ({ ...prev, ...updates }))
    }, [])

    const [upgradeDetails, setUpgradeDetails] = useState<UpgradeRequiredDetails | null>(null)
    const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
    const [turnstileRequested, setTurnstileRequested] = useState(false)
    const [turnstileRenderKey, setTurnstileRenderKey] = useState(0)

    const remainingBandwidth =
        maxStorage !== undefined && usedStorage !== undefined ? Number(maxStorage - usedStorage) : undefined

    const {
        files,
        setFiles,
        progress,
        shareUrl,
        dropMeta,
        features,
        maxFileSize,
        maxFiles,
        maxExpiry,
        isUploading,
        hasPendingFinalization,
        upload,
        cancel,
        prepareRetry,
        retryFinalization,
        reset: resetUploadState,
    } = useDropUpload({
        userTier,
        remainingStorage: remainingBandwidth,
        guest,
        onComplete: onUploadComplete,
        onDropStarted,
        onDropDiscarded,
        onUpgradeRequired: setUpgradeDetails,
    })

    const resetTurnstile = useCallback(() => {
        setTurnstileToken(null)
        setTurnstileRenderKey((key) => key + 1)
    }, [])

    // Compute effective expiry days
    const effectiveExpiryDays = config.expiryDays !== null ? config.expiryDays : (maxExpiry ?? "")

    const totalSize = useMemo(() => files.reduce((sum, f) => sum + f.size, 0), [files])
    const addFiles = useCallback(
        (newFiles: File[]) => {
            const valid: File[] = []
            const empty: File[] = []
            // Plan limits are plaintext limits. The server still reserves the exact
            // ciphertext bytes, with only the bounded per-part auth-tag allowance.
            let currentTotal = totalSize
            let currentCount = files.length
            let rejectedForCapacity = false

            for (const f of newFiles) {
                // Neither storage nor the download page accepts a zero-byte file.
                if (f.size === 0) {
                    empty.push(f)
                    continue
                }

                if (currentCount >= maxFiles) {
                    toast.error(`A drop can contain up to ${maxFiles} files`)
                    break
                }

                if (currentTotal + f.size > maxFileSize) {
                    rejectedForCapacity = true
                    continue
                }

                valid.push(f)
                currentTotal += f.size
                currentCount++
            }

            if (empty.length > 0) {
                const names = empty.slice(0, 3).map(getUploadFilePath).join(", ")
                toast.warning(
                    `Skipped ${empty.length} empty file${empty.length === 1 ? "" : "s"}: ${names}${empty.length > 3 ? "…" : ""}`,
                )
            }

            if (rejectedForCapacity) {
                toast.error(`The upload exceeds your remaining ${formatBytes(maxFileSize)} capacity`)
            }

            if (valid.length > 0) {
                setFiles((prev) => [...prev, ...valid])
            }
        },
        [files.length, totalSize, maxFileSize, maxFiles, setFiles],
    )

    const removeFile = useCallback(
        (index: number) => {
            setFiles((prev) => prev.filter((_, i) => i !== index))
        },
        [setFiles],
    )

    // Handle global drop
    useEffect(() => {
        if (!droppedFiles || droppedFiles.length === 0) return
        setDroppedFiles(null)

        // The running or finished upload holds its own copy of the file list, so
        // a file added now would be shown with the drop but never sent.
        if (shareUrl) {
            toast.error("This drop is already finished. Select New drop, then add your files.")
        } else if (isUploading) {
            toast.error("Finish or cancel this drop before adding more files")
        } else {
            addFiles(droppedFiles)
        }
    }, [droppedFiles, setDroppedFiles, addFiles, isUploading, shareUrl])

    // A reload or tab close destroys the in-memory encryption key and selected
    // File objects. Warn while work is active so a long transfer is not lost by
    // an accidental refresh; deliberate cancellation remains available in-app.
    useEffect(() => {
        if (!isUploading) return

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault()
            event.returnValue = ""
        }

        window.addEventListener("beforeunload", handleBeforeUnload)
        return () => window.removeEventListener("beforeunload", handleBeforeUnload)
    }, [isUploading])

    const reset = useCallback(() => {
        void cancel()
        resetUploadState()
        setConfig({
            title: "",
            message: "",
            protectionMode: "key",
            password: "",
            expiryDays: null,
            maxDownloads: "",
            hideBranding: false,
            notifyOnDownload: false,
        })
        setTurnstileRequested(false)
        resetTurnstile()
    }, [cancel, resetUploadState, resetTurnstile])

    const startUpload = useCallback(
        (verifiedTurnstileToken?: string) => {
            if (files.length === 0) return

            const tokenForSubmit = verifiedTurnstileToken ?? turnstileToken
            if (guest && !tokenForSubmit) {
                setTurnstileRequested(true)
                return
            }

            const expiryValue =
                typeof effectiveExpiryDays === "string"
                    ? parseInt(effectiveExpiryDays, 10) || undefined
                    : effectiveExpiryDays || undefined

            const maxDlValue = config.maxDownloads ? parseInt(config.maxDownloads, 10) : undefined

            void upload({
                title: config.title || undefined,
                message: config.message || undefined,
                expiryDays: expiryValue,
                maxDownloads: maxDlValue,
                password: config.protectionMode === "password" ? config.password : undefined,
                hideBranding: config.hideBranding,
                notifyOnDownload: config.notifyOnDownload,
                ...(guest && tokenForSubmit ? { turnstileToken: tokenForSubmit } : {}),
            })

            if (guest) {
                setTurnstileRequested(false)
                resetTurnstile()
            }
        },
        [files.length, guest, turnstileToken, upload, config, effectiveExpiryDays, resetTurnstile],
    )

    const retryUpload = useCallback(() => {
        if (hasPendingFinalization) {
            void retryFinalization()
            return
        }

        if (guest) {
            // Guest upload tokens and Turnstile responses are single-use. Return to
            // the file view and obtain a new challenge before creating a fresh drop.
            prepareRetry()
            setTurnstileRequested(true)
            resetTurnstile()
            return
        }

        startUpload()
    }, [guest, hasPendingFinalization, prepareRetry, resetTurnstile, retryFinalization, startUpload])

    // Calculate progress percentage
    const pct = progress
        ? Math.round(
              progress.totalChunks === 0
                  ? progress.phase === "encrypting"
                      ? 5
                      : progress.phase === "uploading"
                        ? 50
                        : 0
                  : progress.phase === "encrypting"
                    ? (progress.uploadedChunks / progress.totalChunks) * 30
                    : progress.phase === "uploading"
                      ? 30 + (progress.uploadedChunks / progress.totalChunks) * 65
                      : progress.phase === "finalizing"
                        ? 95
                        : progress.phase === "complete"
                          ? 100
                          : 0,
          )
        : 0

    // View States

    const upgradeDialog = (
        <UpgradeRequiredDialog
            open={upgradeDetails !== null}
            onOpenChange={(open) => {
                if (!open) setUpgradeDetails(null)
            }}
            details={upgradeDetails}
        />
    )

    if (shareUrl) {
        return (
            <>
                <SuccessView
                    shareUrl={shareUrl}
                    // Only claim password protection when the drop was actually
                    // created with one; a leftover password typed before switching back
                    // to key-in-link mode must not appear on the success screen.
                    password={dropMeta?.passwordProtected ? config.password : undefined}
                    fileCount={files.length || 1}
                    totalSize={totalSize}
                    expiresAt={dropMeta?.expiresAt ? new Date(dropMeta.expiresAt) : undefined}
                    maxDownloads={dropMeta?.maxDownloads}
                    onReset={reset}
                    isGuest={guest}
                />
                {upgradeDialog}
            </>
        )
    }

    if (progress && progress.phase !== "complete") {
        return (
            <>
                <UploadProgress
                    progress={progress}
                    pct={pct}
                    passwordProtected={config.protectionMode === "password"}
                    onCancel={cancel}
                    onRetry={retryUpload}
                    onReset={reset}
                />
                {upgradeDialog}
            </>
        )
    }

    if (files.length > 0) {
        return (
            <div className="space-y-6">
                <FileList files={files} onRemove={removeFile} onAddMore={addFiles} />

                <div className="grid gap-6">
                    {guest && turnstileRequested && (
                        <Turnstile
                            key={turnstileRenderKey}
                            siteKey={turnstileSiteKey}
                            onVerify={(token) => {
                                setTurnstileToken(token)
                                setTurnstileRequested(false)
                                startUpload(token)
                            }}
                            onError={() => setTurnstileToken(null)}
                            onExpire={() => setTurnstileToken(null)}
                        />
                    )}

                    <DropSettings
                        config={{
                            ...config,
                            expiryDays: effectiveExpiryDays,
                        }}
                        onUpdate={updateConfig}
                        showTitleInput={files.length > 1}
                        maxExpiry={maxExpiry}
                        features={features}
                    />

                    <Button
                        className="h-12 w-full rounded-full text-base font-medium shadow-lg shadow-primary/10 transition-all hover:scale-[1.02] hover:shadow-xl hover:shadow-primary/15"
                        onClick={() => startUpload()}
                        disabled={
                            (config.protectionMode === "password" &&
                                config.password.length < DROP_PASSWORD_MIN_LENGTH) ||
                            (guest && turnstileRequested && !turnstileToken)
                        }
                    >
                        <Upload className="mr-2 h-4 w-4" />
                        Create Drop
                    </Button>
                </div>
                {upgradeDialog}
            </div>
        )
    }

    return (
        <>
            <DropZone onFilesAdded={addFiles} maxFileSize={maxFileSize} />
            {upgradeDialog}
        </>
    )
}
