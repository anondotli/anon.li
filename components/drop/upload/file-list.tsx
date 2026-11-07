"use client"

import { X, Plus } from "lucide-react"
import { useRef } from "react"

import { Button } from "@/components/ui/button"
import { getUploadFilePath, prepareSelectedFiles } from "@/lib/drop/file-selection"
import { formatBytes } from "@/lib/format"
import { getFileIcon } from "@/lib/ui/file-icons"

interface FileListProps {
    files: File[]
    onRemove: (index: number) => void
    onAddMore: (files: File[]) => void
}

export function FileList({ files, onRemove, onAddMore }: FileListProps) {
    const fileInputRef = useRef<HTMLInputElement>(null)

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            onAddMore(prepareSelectedFiles(e.target.files))
        }
        // Reset input
        if (fileInputRef.current) {
            fileInputRef.current.value = ""
        }
    }

    return (
        <div className="space-y-2 duration-300 animate-in slide-in-from-bottom-2">
            {files.map((f, i) => {
                const displayName = getUploadFilePath(f)
                const Icon = getFileIcon(f.name, f.type)
                return (
                    <div
                        key={`${f.name}-${i}`}
                        className="group flex items-center gap-3 rounded-xl bg-secondary/50 p-4 transition-colors hover:bg-secondary/80"
                    >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-background">
                            <Icon className="h-5 w-5 text-muted-foreground" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium" title={displayName}>
                                {displayName}
                            </p>
                            <p className="text-xs text-muted-foreground">{formatBytes(f.size)}</p>
                        </div>
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => onRemove(i)}
                            aria-label={`Remove ${displayName}`}
                            className="h-8 w-8 opacity-100 transition-opacity focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </div>
                )
            })}

            <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border/50 p-3 text-sm text-muted-foreground transition-all hover:border-primary/30 hover:text-foreground"
            >
                <Plus className="h-4 w-4" /> Add more
            </button>
            <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileSelect} />
        </div>
    )
}
