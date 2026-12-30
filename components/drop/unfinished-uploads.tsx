"use client"

import { useState } from "react"
import { toast } from "sonner"

import { deleteUnfinishedUploadAction } from "@/actions/drop"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { formatBytes, formatRelativeTime } from "@/lib/format"

export interface UnfinishedUpload {
    id: string
    startedAt: string
    reservedBytes: string
}

interface UnfinishedUploadsProps {
    uploads: UnfinishedUpload[]
    isTeam: boolean
    canDelete: boolean
    /** A newer list is loading, so an upload shown here may already be finished. */
    refreshing: boolean
    onRefresh: () => void
}

export function UnfinishedUploads({ uploads, isTeam, canDelete, refreshing, onRefresh }: UnfinishedUploadsProps) {
    const [selectedId, setSelectedId] = useState<string | null>(null)

    if (uploads.length === 0) return null

    // Looked up in the current list, so the dialog closes when the upload finishes.
    const selected = uploads.find((upload) => upload.id === selectedId)
    const elsewhere = isTeam ? "in another tab or for a teammate" : "in another tab or on another device"

    const openDialog = (id: string) => {
        setSelectedId(id)
        onRefresh()
    }

    const handleDelete = async (id: string) => {
        try {
            const result = await deleteUnfinishedUploadAction(id)
            if (result.error) {
                toast.error(result.error)
            } else {
                toast.success("Unfinished upload deleted")
            }
            onRefresh()
        } catch {
            toast.error("Failed to delete the upload")
        }
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Unfinished uploads</CardTitle>
                <CardDescription>
                    Started but not finished. Some may still be running {elsewhere}. They count towards the bandwidth
                    limit until {canDelete ? "you delete them" : "a team admin deletes them"}, or until we remove them
                    after at most 8 days.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <ul className="divide-y rounded-md border">
                    {uploads.map((upload) => {
                        const name = `Drop ${upload.id.slice(0, 8)}...`
                        return (
                            <li key={upload.id} className="flex items-center justify-between gap-4 px-4 py-3">
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">{name}</p>
                                    <p className="text-sm text-muted-foreground">
                                        Started {formatRelativeTime(upload.startedAt)} ·{" "}
                                        {formatBytes(upload.reservedBytes)} reserved
                                    </p>
                                </div>
                                {canDelete && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                        onClick={() => openDialog(upload.id)}
                                        aria-label={`Delete unfinished upload ${name}`}
                                    >
                                        Delete
                                    </Button>
                                )}
                            </li>
                        )
                    })}
                </ul>
            </CardContent>

            <AlertDialog open={selected !== undefined} onOpenChange={() => setSelectedId(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete this unfinished upload?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This frees its reserved bandwidth. If it is still running {elsewhere}, that upload will
                            fail.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => selected && handleDelete(selected.id)}
                            disabled={refreshing}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    )
}
