"use client"

import { Upload, RotateCcw, AlertCircle } from "lucide-react"

import { SlowKeyNotice } from "@/components/shared/slow-key-notice"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import type { UploadProgress as HookUploadProgress } from "@/hooks/use-drop-upload"

interface UploadProgressProps {
    progress: HookUploadProgress
    pct: number
    passwordProtected: boolean
    onCancel: () => void
    onRetry: () => void
    onReset: () => void
}

export function UploadProgress({ progress, pct, passwordProtected, onCancel, onRetry, onReset }: UploadProgressProps) {
    if (progress.phase === "error") {
        const isNetworkError =
            progress.error?.toLowerCase().includes("network") ||
            progress.error?.toLowerCase().includes("fetch") ||
            progress.error?.toLowerCase().includes("timeout")
        const isStorageError =
            progress.error?.toLowerCase().includes("storage") || progress.error?.toLowerCase().includes("quota")

        return (
            <div className="space-y-6 duration-300 animate-in fade-in">
                <div role="alert" className="rounded-2xl border border-destructive/10 bg-destructive/5 p-6">
                    <div className="flex items-start gap-3">
                        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
                        <div>
                            <p className="mb-2 font-serif text-lg text-destructive">Upload failed</p>
                            <p className="mb-3 text-sm text-muted-foreground">{progress.error}</p>
                            {isNetworkError && (
                                <p className="text-xs text-muted-foreground">
                                    Check your internet connection and try again.
                                </p>
                            )}
                            {isStorageError && (
                                <p className="text-xs text-muted-foreground">
                                    You may have exceeded your storage limit. Try uploading smaller files or upgrade
                                    your plan.
                                </p>
                            )}
                        </div>
                    </div>
                </div>
                <div className="flex gap-3">
                    <Button variant="outline" onClick={onReset} className="flex-1 rounded-full">
                        Start Over
                    </Button>
                    <Button onClick={onRetry} className="flex-1 rounded-full">
                        <RotateCcw className="mr-2 h-4 w-4" />
                        Retry
                    </Button>
                </div>
            </div>
        )
    }

    // Active progress
    return (
        <div className="space-y-6 duration-300 animate-in fade-in">
            <div className="text-center" role="status" aria-live="polite">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/5">
                    <Upload className="h-7 w-7 animate-pulse text-primary" />
                </div>
                <p className="mb-1 font-serif text-xl">
                    {progress.currentFileName}
                    {progress.totalFiles > 1 && ` (${progress.currentFileIndex + 1}/${progress.totalFiles})`}
                </p>
                <p className="text-sm text-muted-foreground">
                    {progress.phase === "encrypting" && "Encrypting your files..."}
                    {progress.phase === "uploading" && "Uploading securely..."}
                    {progress.phase === "finalizing" && "Almost done..."}
                </p>
            </div>
            {/* The password becomes a key before the first chunk is encrypted. */}
            <SlowKeyNotice
                active={passwordProtected && progress.phase === "encrypting" && progress.encryptedChunks === 0}
            />
            <div className="space-y-2">
                <Progress value={pct} className="h-1.5" />
                <p className="text-center text-xs text-muted-foreground">{pct}%</p>
            </div>
            <Button
                variant="ghost"
                size="sm"
                onClick={onCancel}
                className="w-full text-muted-foreground hover:text-foreground"
                aria-label="Cancel upload"
            >
                Cancel
            </Button>
        </div>
    )
}
