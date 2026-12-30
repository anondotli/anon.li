"use client"

import { Clock, Lock, Link2Off, ChevronRight, ChevronDown } from "lucide-react"
import { useState, useEffect, Fragment, useTransition, useCallback } from "react"
import { toast } from "sonner"

import { toggleDropAction, deleteDropAction, type DropData, type StorageData } from "@/actions/drop"
import { DropListActions } from "@/components/drop/drop-list-actions"
import { formatDropExpiry, getDropFileIcon, isDropExpired } from "@/components/drop/drop-list-utils"
import { RecipientsDialog, type ManagedDrop } from "@/components/drop/recipients-dialog"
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
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useVault } from "@/components/vault/vault-provider"
import { DROP_FEATURES } from "@/config/plans"
import { useTransientState } from "@/hooks/use-transient-state"
import { cryptoService } from "@/lib/crypto/service.client"
import { buildDropShareUrl } from "@/lib/drop/share-url"
import { formatBytes } from "@/lib/format"
import { cn } from "@/lib/utils"
import { isVaultRateLimited } from "@/lib/vault/api.client"
import { exportKeyBase64Url } from "@/lib/vault/crypto"
import { fetchWrappedDropKeys } from "@/lib/vault/drop-keys.client"

interface DropFileItem {
    id: string
    encryptedName: string
    size: string
    mimeType: string
    iv: string
    decryptedName?: string
}

interface DropItem extends Omit<DropData, "files"> {
    files: DropFileItem[]
    decryptedTitle?: string
    keyString: string | null
    keyError?: string
    keyUnavailable: boolean
}

interface ResolvedDropKeyMaterial {
    key: CryptoKey | null
    keyString: string | null
    /** Why the key could not be loaded, if waiting helps. */
    keyError?: string
}

const NO_KEY: ResolvedDropKeyMaterial = { key: null, keyString: null }

interface DropListProps {
    initialDrops: DropData[]
    storage: StorageData
    onDropsChange?: () => void
    userTier?: "free" | "plus" | "pro" | string | null
}

export function DropList({ initialDrops, storage, onDropsChange, userTier }: DropListProps) {
    const { unwrapDropKey, unwrapOrgManagedKey } = useVault()
    const [drops, setDrops] = useState<DropItem[]>([])
    const [loading, setLoading] = useState(true)
    const [detailsFailed, setDetailsFailed] = useState(false)
    const [loadAttempt, setLoadAttempt] = useState(0)
    const [deleteItem, setDeleteItem] = useState<DropItem | null>(null)
    const [recipientsDrop, setRecipientsDrop] = useState<ManagedDrop | null>(null)
    const [expandedDrops, setExpandedDrops] = useState<Set<string>>(new Set())
    const [isPending, startTransition] = useTransition()
    const { value: copiedId, setTransientValue: showCopied } = useTransientState<string | null>(null)

    // UI gate only — the server is authoritative and returns an upsell otherwise.
    const featureTier = userTier === "plus" || userTier === "pro" ? userTier : "free"
    const dropFeatures = DROP_FEATURES[featureTier]

    const resolveDropKeys = useCallback(
        async (dropsToDecrypt: DropData[]) => {
            const wrappedKeys = await fetchWrappedDropKeys()
            const wrappedKeyMap = new Map(wrappedKeys.map((wrappedKey) => [wrappedKey.dropId, wrappedKey]))

            const resolvedKeys = await Promise.all(
                dropsToDecrypt.map(async (drop) => {
                    const wrappedKey = wrappedKeyMap.get(drop.id)
                    if (!wrappedKey) {
                        return [drop.id, NO_KEY] as const
                    }

                    try {
                        // Org-owned drops are wrapped to the team's shared org vault key; the
                        // creator's personal vault key can't open them, so route by ownership.
                        const key = wrappedKey.organizationId
                            ? await unwrapOrgManagedKey(wrappedKey.wrappedKey, wrappedKey.organizationId)
                            : await unwrapDropKey(wrappedKey.wrappedKey)
                        const keyString = await exportKeyBase64Url(key)
                        return [drop.id, { key, keyString }] as const
                    } catch (error) {
                        const keyError = isVaultRateLimited(error) ? error.message : undefined
                        return [drop.id, { key: null, keyString: null, keyError }] as const
                    }
                }),
            )

            return new Map<string, ResolvedDropKeyMaterial>(resolvedKeys)
        },
        [unwrapDropKey, unwrapOrgManagedKey],
    )

    // Pure with respect to component state: the caller decides whether the
    // result is still current before committing it.
    const decryptDrops = useCallback(
        async (dropsToDecrypt: DropData[]): Promise<{ drops: DropItem[]; failed: boolean }> => {
            try {
                const resolvedKeys = await resolveDropKeys(dropsToDecrypt)

                const processedDrops = await Promise.all(
                    dropsToDecrypt.map(async (drop) => {
                        const { key, keyString, keyError } = resolvedKeys.get(drop.id) ?? NO_KEY

                        let decryptedTitle: string | undefined

                        if (key && drop.encryptedTitle && drop.iv) {
                            try {
                                const iv = new Uint8Array(cryptoService.base64UrlToArrayBuffer(drop.iv))
                                decryptedTitle = await cryptoService.decryptFilename(drop.encryptedTitle, key, iv)
                            } catch {
                                // Decryption failed
                            }
                        }

                        // Also decrypt file names
                        const processedFiles = await Promise.all(
                            drop.files.map(async (file) => {
                                let decryptedName: string | undefined
                                if (key && file.encryptedName && file.iv) {
                                    try {
                                        const iv = new Uint8Array(cryptoService.base64UrlToArrayBuffer(file.iv))
                                        decryptedName = await cryptoService.decryptFilename(file.encryptedName, key, iv)
                                    } catch {
                                        // Decryption failed
                                    }
                                }
                                return { ...file, decryptedName }
                            }),
                        )

                        return {
                            ...drop,
                            decryptedTitle,
                            files: processedFiles,
                            keyString,
                            keyError,
                            keyUnavailable: !drop.customKey && !keyString,
                        }
                    }),
                )

                return { drops: processedDrops, failed: false }
            } catch {
                return {
                    drops: dropsToDecrypt.map((drop) => ({
                        ...drop,
                        files: drop.files.map((file) => ({ ...file })),
                        keyString: null,
                        keyUnavailable: !drop.customKey,
                    })),
                    failed: true,
                }
            }
        },
        [resolveDropKeys],
    )

    // Re-decrypt whenever the server list changes (e.g. router.refresh()). Only
    // the very first pass shows the skeleton; later passes keep the current list
    // (and any open dialog, such as one-time recipient links) on screen until the
    // fresh list is ready. A superseded pass never overwrites a newer one.
    useEffect(() => {
        let cancelled = false
        const timer = window.setTimeout(() => {
            void decryptDrops(initialDrops).then(({ drops: processed, failed }) => {
                if (cancelled) return
                if (failed) toast.error("Failed to load some drop details")
                setDrops(processed)
                setDetailsFailed(failed)
                setLoading(false)
            })
        }, 0)

        return () => {
            cancelled = true
            window.clearTimeout(timer)
        }
    }, [initialDrops, decryptDrops, loadAttempt])

    const handleDelete = async (drop: DropItem) => {
        try {
            const result = await deleteDropAction(drop.id)
            if (result.error) {
                toast.error(result.error)
                return
            }
            toast.success("Drop deleted")
            setDeleteItem(null)
            onDropsChange?.()
        } catch {
            toast.error("Failed to delete drop")
        }
    }

    const handleDownload = async (drop: DropItem) => {
        if (!drop.customKey && !drop.keyString) {
            toast.error("Encryption key unavailable")
            return
        }

        const url = buildDropShareUrl(window.location.origin, drop.id, drop.keyString, drop.customKey)
        window.open(url, "_blank", "noopener,noreferrer")
    }

    const handleToggleLink = (drop: DropItem) => {
        startTransition(async () => {
            try {
                const result = await toggleDropAction(drop.id)

                if (result.error) {
                    toast.error(result.error)
                } else {
                    toast.success(result.data?.disabled ? "Link disabled" : "Link enabled")
                    onDropsChange?.()
                }
            } catch {
                toast.error("Couldn't reach the server. Please try again.")
            }
        })
    }

    const handleCopyLink = async (drop: DropItem) => {
        if (!drop.customKey && !drop.keyString) {
            toast.error("Encryption key unavailable")
            return
        }

        const shareUrl = buildDropShareUrl(window.location.origin, drop.id, drop.keyString, drop.customKey)

        try {
            await navigator.clipboard.writeText(shareUrl)
            showCopied(drop.id, 2000)
            toast.success("Link copied to clipboard")
        } catch {
            toast.error("Failed to copy link")
        }
    }

    const toggleExpanded = (id: string) => {
        const newSet = new Set(expandedDrops)
        if (newSet.has(id)) {
            newSet.delete(id)
        } else {
            newSet.add(id)
        }
        setExpandedDrops(newSet)
    }

    const storageUsed = parseInt(storage.used)
    const storageLimit = parseInt(storage.limit)
    const storagePercentage = storageLimit > 0 ? (storageUsed / storageLimit) * 100 : 0

    return (
        <div className="space-y-6">
            {loading ? (
                <div className="space-y-4">
                    <div className="h-8 animate-pulse rounded bg-muted" />
                    <div className="h-32 animate-pulse rounded bg-muted" />
                </div>
            ) : (
                <>
                    {/* Storage meter */}
                    <div className="space-y-2 rounded-lg bg-muted/50 p-4">
                        <div className="flex justify-between text-sm">
                            <span>Storage Used</span>
                            <span>
                                {formatBytes(storageUsed)} / {formatBytes(storageLimit)}
                            </span>
                        </div>
                        <Progress value={storagePercentage} />
                        {storagePercentage > 80 && (
                            <p className="text-xs text-warning">
                                You&apos;re running low on storage. Consider upgrading your plan.
                            </p>
                        )}
                    </div>

                    {detailsFailed && drops.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-warning">
                            <p>File names and share links couldn&apos;t be loaded.</p>
                            <Button variant="outline" size="sm" onClick={() => setLoadAttempt((n) => n + 1)}>
                                Try again
                            </Button>
                        </div>
                    )}

                    {/* Drop list */}
                    {drops.length === 0 ? (
                        <div className="py-12 text-center text-muted-foreground">
                            <p>No drops yet</p>
                            <p className="text-sm">Create your first drop above</p>
                        </div>
                    ) : (
                        <div className="rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-[40px]"></TableHead>
                                        <TableHead>Name</TableHead>
                                        <TableHead>Size</TableHead>
                                        <TableHead>Downloads</TableHead>
                                        <TableHead>Expires</TableHead>
                                        <TableHead className="w-[50px]"></TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {drops.map((drop) => {
                                        const origin = typeof window !== "undefined" ? window.location.origin : ""
                                        const hasMultipleFiles = drop.files.length > 1
                                        const isExpanded = expandedDrops.has(drop.id)
                                        const singleFile = drop.files.length === 1 ? drop.files[0] : null
                                        const totalSize = drop.files.reduce((sum, f) => sum + parseInt(f.size), 0)
                                        const expired = isDropExpired({
                                            downloads: drop.downloads,
                                            expiresAt: drop.expiresAt,
                                            maxDownloads: drop.maxDownloads,
                                        })
                                        const unavailable = drop.disabled || drop.takenDown || expired

                                        const MimeIcon = singleFile
                                            ? getDropFileIcon(singleFile.mimeType, singleFile.decryptedName)
                                            : getDropFileIcon("application/folder")

                                        const displayName =
                                            drop.decryptedTitle ||
                                            singleFile?.decryptedName ||
                                            (hasMultipleFiles
                                                ? `${drop.files.length} files`
                                                : `Drop ${drop.id.slice(0, 8)}...`)
                                        const linkUnavailableReason = drop.keyUnavailable ? "Key unavailable" : null
                                        const dropUrl = buildDropShareUrl(origin, drop.id, null, drop.customKey)
                                        const encryptionKey = drop.customKey ? null : drop.keyString

                                        return (
                                            <Fragment key={drop.id}>
                                                <TableRow className={cn(unavailable && "opacity-60")}>
                                                    <TableCell>
                                                        {hasMultipleFiles && (
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-8 w-8"
                                                                onClick={() => toggleExpanded(drop.id)}
                                                                aria-label={
                                                                    isExpanded
                                                                        ? `Collapse files in ${displayName}`
                                                                        : `Expand files in ${displayName}`
                                                                }
                                                                aria-expanded={isExpanded}
                                                            >
                                                                {isExpanded ? (
                                                                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                                                                ) : (
                                                                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                                                                )}
                                                            </Button>
                                                        )}
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex items-center gap-3">
                                                            <div className="rounded-lg bg-muted p-2">
                                                                <MimeIcon className="h-4 w-4 text-primary" />
                                                            </div>
                                                            <div className="flex flex-col">
                                                                <span
                                                                    className="max-w-[200px] truncate font-medium"
                                                                    title={displayName}
                                                                >
                                                                    {displayName}
                                                                </span>
                                                                <div className="flex gap-1.5">
                                                                    {drop.customKey && (
                                                                        <Badge
                                                                            variant="secondary"
                                                                            className="px-1.5 py-0 text-[10px]"
                                                                        >
                                                                            <Lock className="mr-1 h-2.5 w-2.5" />
                                                                            Protected
                                                                        </Badge>
                                                                    )}
                                                                    {drop.disabled && (
                                                                        <Badge
                                                                            variant="outline"
                                                                            className="px-1.5 py-0 text-[10px] text-warning"
                                                                        >
                                                                            <Link2Off className="mr-1 h-2.5 w-2.5" />
                                                                            Disabled
                                                                        </Badge>
                                                                    )}
                                                                    {drop.takenDown && (
                                                                        <Badge
                                                                            variant="destructive"
                                                                            className="px-1.5 py-0 text-[10px]"
                                                                        >
                                                                            Taken Down
                                                                        </Badge>
                                                                    )}
                                                                    {expired && (
                                                                        <Badge
                                                                            variant="outline"
                                                                            className="px-1.5 py-0 text-[10px]"
                                                                        >
                                                                            <Clock className="mr-1 h-2.5 w-2.5" />
                                                                            Expired
                                                                        </Badge>
                                                                    )}
                                                                </div>
                                                                {drop.takenDown && drop.takedownReason && (
                                                                    <p className="mt-1 max-w-[200px] text-xs break-words">
                                                                        Reason: {drop.takedownReason}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>{formatBytes(totalSize)}</TableCell>
                                                    <TableCell>
                                                        {drop.downloads}
                                                        {drop.maxDownloads && ` / ${drop.maxDownloads}`}
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex items-center gap-1.5">
                                                            <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                                                            <span className="text-sm">
                                                                {formatDropExpiry(
                                                                    drop.expiresAt,
                                                                    drop.downloads,
                                                                    drop.maxDownloads,
                                                                )}
                                                            </span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell onClick={(e) => e.stopPropagation()}>
                                                        <DropListActions
                                                            copied={copiedId === drop.id}
                                                            disabled={drop.disabled}
                                                            dropUrl={dropUrl}
                                                            encryptionKey={encryptionKey}
                                                            expired={expired}
                                                            isPending={isPending}
                                                            linkUnavailableReason={linkUnavailableReason}
                                                            takenDown={drop.takenDown}
                                                            onCopyLink={() => handleCopyLink(drop)}
                                                            onDelete={() => setDeleteItem(drop)}
                                                            onDownload={() => handleDownload(drop)}
                                                            onToggleLink={() => handleToggleLink(drop)}
                                                            onManageRecipients={
                                                                unavailable
                                                                    ? undefined
                                                                    : () =>
                                                                          setRecipientsDrop({
                                                                              id: drop.id,
                                                                              customKey: drop.customKey,
                                                                              keyString: drop.keyString,
                                                                              keyError: drop.keyError,
                                                                              restrictToRecipients:
                                                                                  drop.restrictToRecipients,
                                                                          })
                                                            }
                                                        />
                                                    </TableCell>
                                                </TableRow>

                                                {/* Expanded files */}
                                                {hasMultipleFiles &&
                                                    isExpanded &&
                                                    drop.files.map((file) => {
                                                        const FileIcon = getDropFileIcon(
                                                            file.mimeType,
                                                            file.decryptedName,
                                                        )
                                                        return (
                                                            <TableRow key={file.id} className="bg-muted/30">
                                                                <TableCell></TableCell>
                                                                <TableCell>
                                                                    <div className="flex items-center gap-3 pl-4">
                                                                        <div className="rounded-md bg-muted p-1.5">
                                                                            <FileIcon className="h-3.5 w-3.5 text-muted-foreground" />
                                                                        </div>
                                                                        <span className="max-w-[180px] truncate text-sm">
                                                                            {file.decryptedName ||
                                                                                `${file.id.slice(0, 8)}...`}
                                                                        </span>
                                                                    </div>
                                                                </TableCell>
                                                                <TableCell className="text-sm text-muted-foreground">
                                                                    {formatBytes(parseInt(file.size))}
                                                                </TableCell>
                                                                <TableCell colSpan={3}></TableCell>
                                                            </TableRow>
                                                        )
                                                    })}
                                            </Fragment>
                                        )
                                    })}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                </>
            )}

            {/* Recipients & access dialog — kept mounted across list refreshes */}
            <RecipientsDialog
                key={recipientsDrop?.id ?? "closed"}
                drop={recipientsDrop}
                origin={typeof window !== "undefined" ? window.location.origin : ""}
                canManage={dropFeatures.recipientControls}
                canViewLogs={dropFeatures.accessLogs}
                onClose={() => setRecipientsDrop(null)}
                onChange={onDropsChange}
            />

            {/* Delete confirmation dialog */}
            <AlertDialog open={!!deleteItem} onOpenChange={() => setDeleteItem(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete this drop?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently delete the drop and all its files. Anyone with the link will no longer
                            be able to access them.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => deleteItem && handleDelete(deleteItem)}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
