"use client"

import { useRouter } from "next/navigation"
import { useCallback, useState, useTransition } from "react"

import type { DropData, StorageData } from "@/actions/drop"
import { DropList } from "@/components/drop/drop-list"
import { FileUploader } from "@/components/drop/file-uploader"
import { UnfinishedUploads, type UnfinishedUpload } from "@/components/drop/unfinished-uploads"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

interface DropDashboardClientProps {
    userTier?: "free" | "plus" | "pro" | string | null
    initialDrops: DropData[]
    initialStorage: StorageData
    unfinishedUploads: UnfinishedUpload[]
    isTeam: boolean
    /** False for plain team members: deleting a team drop is admin+ on the server. */
    canDeleteUploads: boolean
}

export function DropDashboardClient({
    userTier,
    initialDrops,
    initialStorage,
    unfinishedUploads,
    isTeam,
    canDeleteUploads,
}: DropDashboardClientProps) {
    const drops = initialDrops
    const storage = initialStorage
    const [refreshing, startTransition] = useTransition()
    const router = useRouter()
    // Uploads of this page have their own progress view, and a list that was
    // loaded meanwhile still calls them unfinished after they complete.
    const [ownDropIds, setOwnDropIds] = useState<string[]>([])

    const refreshData = useCallback(() => {
        startTransition(() => {
            router.refresh()
        })
    }, [router])

    const handleUploadComplete = useCallback(() => {
        refreshData()
    }, [refreshData])

    const handleDropsChange = useCallback(() => {
        refreshData()
    }, [refreshData])

    const handleDropStarted = useCallback((dropId: string) => {
        setOwnDropIds((ids) => [...ids, dropId])
    }, [])

    const handleDropDiscarded = useCallback(
        (dropId: string) => {
            setOwnDropIds((ids) => ids.filter((id) => id !== dropId))
            refreshData()
        },
        [refreshData],
    )

    const storageUsed = BigInt(storage.used)
    const storageLimit = BigInt(storage.limit)

    return (
        <div className="space-y-8">
            {/* Upload section */}
            <Card>
                <CardHeader>
                    <CardTitle>Create a Drop</CardTitle>
                    <CardDescription>
                        Your files are encrypted in your browser before uploading. Only you and people with the link can
                        access them.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <FileUploader
                        userTier={userTier}
                        onUploadComplete={handleUploadComplete}
                        onDropStarted={handleDropStarted}
                        onDropDiscarded={handleDropDiscarded}
                        maxStorage={storageLimit}
                        usedStorage={storageUsed}
                    />
                </CardContent>
            </Card>

            <UnfinishedUploads
                uploads={unfinishedUploads.filter((upload) => !ownDropIds.includes(upload.id))}
                isTeam={isTeam}
                canDelete={canDeleteUploads}
                refreshing={refreshing}
                onRefresh={refreshData}
            />

            {/* Drop list section */}
            <Card>
                <CardHeader>
                    <CardTitle>Your Drops</CardTitle>
                    <CardDescription>Manage your drops and get shareable links</CardDescription>
                </CardHeader>
                <CardContent>
                    <DropList
                        initialDrops={drops}
                        storage={storage}
                        onDropsChange={handleDropsChange}
                        userTier={userTier}
                    />
                </CardContent>
            </Card>
        </div>
    )
}
