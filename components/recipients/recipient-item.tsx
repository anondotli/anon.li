"use client"

import {
    Trash2,
    Copy,
    Check,
    Mail,
    ChevronDown,
    ChevronUp,
    Shield,
    ShieldCheck,
    Star,
    Clock,
    RefreshCw,
    AlertTriangle,
} from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import {
    setDefaultRecipient,
    resendVerificationAction,
    deleteRecipientAction,
    setPgpEncryptSubjectAction,
} from "@/actions/recipient"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    DialogClose,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { useClipboard } from "@/hooks/use-clipboard"
import { formatRelativeTime } from "@/lib/format"

import { RecipientPgpDialog } from "./recipient-pgp-dialog"

interface Recipient {
    id: string
    email: string
    verified: boolean
    isDefault: boolean
    pgpPublicKey: string | null
    pgpFingerprint: string | null
    pgpKeyName: string | null
    pgpEncryptSubject: boolean
    createdAt: Date
    scheduledForRemovalAt?: Date | null
    _count: { aliases: number }
}

interface RecipientItemProps {
    recipient: Recipient
}

export function RecipientItem({ recipient }: RecipientItemProps) {
    const [isPending, startTransition] = useTransition()
    const { copied: hasCopied, copy } = useClipboard()
    const [isExpanded, setIsExpanded] = useState(false)
    const [isPgpDialogOpen, setIsPgpDialogOpen] = useState(false)
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)

    const handleCopyEmail = async () => {
        if (await copy(recipient.email)) {
            toast.success("Copied to clipboard")
        } else {
            toast.error("Failed to copy")
        }
    }

    const handleSetDefault = () => {
        startTransition(async () => {
            try {
                const result = await setDefaultRecipient(recipient.id)
                if (result.error) {
                    toast.error(result.error)
                } else {
                    toast.success("Default recipient updated")
                }
            } catch {
                toast.error("Failed to update default recipient. Please try again.")
            }
        })
    }

    const handleResendVerification = () => {
        startTransition(async () => {
            try {
                const result = await resendVerificationAction(recipient.id)
                if (result.error) {
                    toast.error(result.error)
                } else {
                    toast.success("Verification email sent")
                }
            } catch {
                toast.error("Failed to send verification email. Please try again.")
            }
        })
    }

    const handleEncryptSubjectChange = (enabled: boolean) => {
        startTransition(async () => {
            try {
                const result = await setPgpEncryptSubjectAction(recipient.id, enabled)
                if (result.error) {
                    toast.error(result.error)
                } else {
                    toast.success(enabled ? "Subject encryption turned on" : "Subject encryption turned off")
                }
            } catch {
                toast.error("Failed to update subject encryption. Please try again.")
            }
        })
    }

    const handleDelete = async () => {
        startTransition(async () => {
            try {
                const result = await deleteRecipientAction(recipient.id)
                if (result.error) {
                    toast.error(result.error)
                } else {
                    toast.success("Recipient deleted")
                    setIsDeleteDialogOpen(false)
                }
            } catch {
                toast.error("Failed to delete recipient. Please try again.")
            }
        })
    }

    const formatFingerprint = (fingerprint: string) => {
        return (
            fingerprint
                .toUpperCase()
                .match(/.{1,4}/g)
                ?.join(" ") || fingerprint
        )
    }

    return (
        <>
            <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
                {/* ph-no-capture: the row renders the recipient's real address. */}
                <div className="ph-no-capture overflow-hidden rounded-xl border bg-card">
                    <div className="p-4 transition-colors hover:bg-muted/50">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                            {/* Email info */}
                            <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) => {
                                        e.stopPropagation()
                                        void handleCopyEmail()
                                    }}
                                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                                    aria-label={`Copy ${recipient.email}`}
                                >
                                    {hasCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                                </Button>
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-sm font-semibold break-all sm:text-base">
                                            {recipient.email}
                                        </span>
                                        {recipient.isDefault && (
                                            <Badge variant="default" className="shrink-0 text-xs">
                                                <Star className="mr-1 h-3 w-3" />
                                                Default
                                            </Badge>
                                        )}
                                        {!recipient.verified && (
                                            <Badge
                                                variant="outline"
                                                className="shrink-0 border-amber-300 text-xs text-amber-600"
                                            >
                                                <Clock className="mr-1 h-3 w-3" />
                                                Pending
                                            </Badge>
                                        )}
                                        {recipient.verified && recipient.pgpPublicKey && (
                                            <Badge variant="secondary" className="shrink-0 text-xs text-green-600">
                                                <ShieldCheck className="mr-1 h-3 w-3" />
                                                PGP
                                            </Badge>
                                        )}
                                        {recipient.scheduledForRemovalAt && (
                                            <Badge variant="destructive" className="shrink-0 text-xs">
                                                <AlertTriangle className="mr-1 h-3 w-3" />
                                                Removal scheduled
                                            </Badge>
                                        )}
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground sm:text-sm">
                                        <span className="flex shrink-0 items-center gap-1">
                                            <Mail className="h-3 w-3" />
                                            {recipient._count.aliases} alias{recipient._count.aliases !== 1 ? "es" : ""}
                                        </span>
                                        <span className="hidden text-muted-foreground/50 sm:inline">•</span>
                                        <span className="shrink-0">
                                            Added {formatRelativeTime(recipient.createdAt)}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Actions */}
                            <div className="flex w-full shrink-0 flex-wrap items-center gap-2 pl-11 sm:w-auto sm:justify-end sm:pl-0">
                                {/* Verification status */}
                                {recipient.verified ? (
                                    <Badge variant="outline" className="border-green-300 text-green-600">
                                        <Check className="mr-1 h-3 w-3" />
                                        Verified
                                    </Badge>
                                ) : (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            handleResendVerification()
                                        }}
                                        disabled={isPending}
                                        className="flex-1 sm:flex-none"
                                    >
                                        <RefreshCw className={`mr-1 h-3 w-3 ${isPending ? "animate-spin" : ""}`} />
                                        Resend
                                    </Button>
                                )}

                                {/* Set Default button - only for verified non-default recipients */}
                                {recipient.verified && !recipient.isDefault && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            handleSetDefault()
                                        }}
                                        disabled={isPending}
                                        className="flex-1 sm:flex-none"
                                    >
                                        <Star className="mr-1 h-3 w-3" />
                                        Set Default
                                    </Button>
                                )}

                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="ml-auto h-8 w-8 text-muted-foreground sm:ml-0"
                                    aria-label={isExpanded ? "Collapse recipient details" : "Expand recipient details"}
                                    aria-expanded={isExpanded}
                                    onClick={() => setIsExpanded((value) => !value)}
                                >
                                    {isExpanded ? (
                                        <ChevronUp className="h-4 w-4" />
                                    ) : (
                                        <ChevronDown className="h-4 w-4" />
                                    )}
                                </Button>
                            </div>
                        </div>
                    </div>

                    {/* Expanded Details */}
                    <CollapsibleContent>
                        <div className="space-y-3 border-t bg-muted/30 px-4 py-3">
                            {/* Statistics */}
                            <div className="grid gap-3 text-sm sm:grid-cols-3">
                                <div>
                                    <div className="text-muted-foreground">Status</div>
                                    <div className="font-medium">
                                        {recipient.verified ? "Verified" : "Pending verification"}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-muted-foreground">Aliases using this</div>
                                    <div className="font-medium">{recipient._count.aliases}</div>
                                </div>
                                <div>
                                    <div className="text-muted-foreground">Added</div>
                                    <div className="font-medium">{formatRelativeTime(recipient.createdAt)}</div>
                                </div>
                            </div>

                            {/* PGP Key Info */}
                            {recipient.verified && (
                                <div className="rounded-lg border bg-background p-3 text-sm">
                                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="min-w-0 flex-1">
                                            {recipient.pgpPublicKey ? (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <ShieldCheck className="h-4 w-4 shrink-0 text-green-600" />
                                                    <span className="font-medium">PGP Encryption</span>
                                                    {recipient.pgpKeyName && (
                                                        <Badge variant="secondary" className="text-xs">
                                                            {recipient.pgpKeyName}
                                                        </Badge>
                                                    )}
                                                    {recipient.pgpFingerprint && (
                                                        <span className="w-full font-mono text-xs break-all text-muted-foreground">
                                                            {formatFingerprint(recipient.pgpFingerprint)}
                                                        </span>
                                                    )}
                                                </div>
                                            ) : (
                                                <div className="flex items-center gap-2">
                                                    <Shield className="h-4 w-4 shrink-0 text-muted-foreground" />
                                                    <span className="text-muted-foreground">No PGP encryption</span>
                                                </div>
                                            )}
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => setIsPgpDialogOpen(true)}
                                            className="w-full text-xs sm:w-auto"
                                        >
                                            {recipient.pgpPublicKey ? "Manage" : "Add Key"}
                                        </Button>
                                    </div>
                                    {recipient.pgpPublicKey && (
                                        <div className="mt-3 flex items-start justify-between gap-4 border-t pt-3">
                                            <div className="space-y-1">
                                                <Label htmlFor={`encrypt-subject-${recipient.id}`}>
                                                    Encrypt subject line
                                                </Label>
                                                <p className="text-xs text-muted-foreground">
                                                    Your inbox shows the subject as [...] and the To and Cc lines
                                                    without names. Mail apps that support protected headers, such as
                                                    Thunderbird, show the real subject and names once the message is
                                                    decrypted; other apps keep showing [...].
                                                </p>
                                            </div>
                                            <Switch
                                                id={`encrypt-subject-${recipient.id}`}
                                                checked={recipient.pgpEncryptSubject}
                                                onCheckedChange={handleEncryptSubjectChange}
                                                disabled={isPending}
                                            />
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Delete Button */}
                            {!recipient.isDefault && (
                                <div className="border-t pt-2">
                                    <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
                                        <DialogTrigger asChild>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="w-full justify-start text-destructive hover:bg-destructive/10 hover:text-destructive sm:w-auto"
                                            >
                                                <Trash2 className="mr-2 h-4 w-4" />
                                                Delete Recipient
                                            </Button>
                                        </DialogTrigger>
                                        <DialogContent className="max-w-[calc(100vw-2rem)]">
                                            <DialogHeader>
                                                <DialogTitle>Delete Recipient</DialogTitle>
                                                <DialogDescription>
                                                    {recipient._count.aliases > 0 ? (
                                                        <>
                                                            This recipient has{" "}
                                                            <strong>{recipient._count.aliases}</strong> active alias
                                                            {recipient._count.aliases !== 1 ? "es" : ""}. You must
                                                            reassign or delete them before removing this recipient.
                                                        </>
                                                    ) : (
                                                        <>
                                                            Are you sure you want to delete{" "}
                                                            <strong>{recipient.email}</strong>? This action cannot be
                                                            undone.
                                                        </>
                                                    )}
                                                </DialogDescription>
                                            </DialogHeader>
                                            <DialogFooter className="gap-2">
                                                <DialogClose asChild>
                                                    <Button
                                                        type="button"
                                                        variant="secondary"
                                                        className="w-full sm:w-auto"
                                                    >
                                                        Cancel
                                                    </Button>
                                                </DialogClose>
                                                <Button
                                                    onClick={handleDelete}
                                                    variant="destructive"
                                                    disabled={isPending || recipient._count.aliases > 0}
                                                    className="w-full sm:w-auto"
                                                >
                                                    Delete
                                                </Button>
                                            </DialogFooter>
                                        </DialogContent>
                                    </Dialog>
                                </div>
                            )}
                        </div>
                    </CollapsibleContent>
                </div>
            </Collapsible>

            <RecipientPgpDialog recipient={recipient} open={isPgpDialogOpen} onOpenChange={setIsPgpDialogOpen} />
        </>
    )
}
