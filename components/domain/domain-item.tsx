"use client"

import {
    CheckCircle2,
    AlertCircle,
    AlertTriangle,
    Trash2,
    RefreshCw,
    Loader2,
    ChevronDown,
    ChevronUp,
    Globe,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { verifyDomainAction, deleteDomainAction, regenerateDkimAction } from "@/actions/domain"
import { DomainDnsStep } from "@/components/domain/domain-dns-step"
import { DomainOwnershipStep } from "@/components/domain/domain-ownership-step"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface DomainItemProps {
    domain: {
        id: string
        domain: string
        verified: boolean
        ownershipVerified: boolean
        mxVerified: boolean
        spfVerified: boolean
        dnsVerified: boolean
        verificationToken: string
        dkimPublicKey: string | null
        dkimSelector: string | null
        dkimVerified: boolean
        scheduledForRemovalAt?: Date | null
        unverifiedAt?: Date | null
    }
}

export function DomainItem({ domain }: DomainItemProps) {
    const [verifying, setVerifying] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [generatingDkim, setGeneratingDkim] = useState(false)
    const [isExpanded, setIsExpanded] = useState(!domain.verified)
    const detailsId = `domain-details-${domain.id}`

    const handleVerify = async () => {
        setVerifying(true)
        try {
            const result = await verifyDomainAction(domain.id)
            if (result.error) {
                toast.error(result.error)
            } else {
                if (result.data?.verified) {
                    toast.success("Domain verified successfully")
                } else if (result.data?.ownershipVerified) {
                    toast.success("Ownership verified! Please configure DNS records.")
                } else {
                    toast.error("Verification failed. Please check your DNS records.")
                }
            }
        } catch {
            toast.error("Something went wrong")
        } finally {
            setVerifying(false)
        }
    }

    const handleDelete = async () => {
        setDeleting(true)
        try {
            const result = await deleteDomainAction(domain.id)
            if (result.error) {
                toast.error(result.error)
            } else {
                toast.success("Domain deleted")
            }
        } catch {
            toast.error("Something went wrong")
        } finally {
            setDeleting(false)
        }
    }

    const handleGenerateDkim = async () => {
        setGeneratingDkim(true)
        try {
            const result = await regenerateDkimAction(domain.id)
            if (result.error) {
                toast.error("Failed to generate DKIM keys")
            } else {
                toast.success("DKIM keys generated")
            }
        } catch {
            toast.error("Something went wrong")
        } finally {
            setGeneratingDkim(false)
        }
    }

    const statusColor = domain.verified
        ? "text-green-500 bg-green-500/10 border-green-500/20"
        : domain.ownershipVerified
          ? "text-blue-500 bg-blue-500/10 border-blue-500/20"
          : "text-amber-500 bg-amber-500/10 border-amber-500/20"

    return (
        <div className="group flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition-all duration-300 animate-in fade-in slide-in-from-bottom-2 hover:shadow-md">
            {/* Header */}
            <div className="flex flex-col justify-between gap-4 bg-gradient-to-r from-background to-secondary/5 p-5 sm:flex-row sm:items-center">
                <div className="flex w-full min-w-0 items-center gap-4 sm:w-auto">
                    <div
                        className={cn(
                            "flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-secondary/50 text-xl shadow-sm transition-colors",
                            domain.verified ? "border-green-500/20 text-green-600" : "border-border text-foreground",
                        )}
                    >
                        {/* Generic icon: fetching a favicon from a third party would
                            leak the user's private domain list to that service. */}
                        <Globe className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1 sm:flex-initial">
                        <div className="flex flex-wrap items-center gap-3">
                            <span className="truncate text-lg font-semibold tracking-tight">{domain.domain}</span>
                            <Badge variant="outline" className={cn("shrink-0 transition-colors", statusColor)}>
                                {domain.verified ? (
                                    <>
                                        <CheckCircle2 className="mr-1 h-3 w-3" /> Verified
                                    </>
                                ) : domain.ownershipVerified ? (
                                    <>
                                        <CheckCircle2 className="mr-1 h-3 w-3" /> Owned
                                    </>
                                ) : (
                                    <>
                                        <AlertCircle className="mr-1 h-3 w-3" /> Action Required
                                    </>
                                )}
                            </Badge>
                            {domain.scheduledForRemovalAt && (
                                <Badge variant="destructive" className="shrink-0 text-xs">
                                    <AlertTriangle className="mr-1 h-3 w-3" />
                                    Removal scheduled
                                </Badge>
                            )}
                        </div>
                        <p className="mt-0.5 truncate text-sm text-muted-foreground">
                            {domain.verified
                                ? "All records configured correctly"
                                : domain.unverifiedAt
                                  ? "Verification lost. Verify again to keep this domain"
                                  : domain.ownershipVerified
                                    ? "DNS records missing or incorrect"
                                    : "Domain ownership not yet verified"}
                        </p>
                    </div>
                </div>

                <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto sm:justify-start">
                    <div className="flex items-center gap-1 rounded-lg border border-border/50 bg-secondary/50 p-1">
                        {!domain.verified && (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={handleVerify}
                                disabled={verifying}
                                className="h-8 text-xs font-medium shadow-none hover:bg-background"
                            >
                                {verifying ? (
                                    <Loader2 className="mr-2 h-3 w-3 animate-spin" />
                                ) : (
                                    <RefreshCw className="mr-2 h-3 w-3" />
                                )}
                                Verify
                            </Button>
                        )}
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setIsExpanded(!isExpanded)}
                            className="h-8 w-8 p-0"
                            aria-label={isExpanded ? "Hide DNS setup" : "Show DNS setup"}
                            aria-expanded={isExpanded}
                            aria-controls={detailsId}
                        >
                            {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </Button>
                    </div>

                    <AlertDialog>
                        <AlertDialogTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Delete domain"
                                className="h-9 w-9 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                                disabled={deleting}
                            >
                                {deleting ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <Trash2 className="h-4 w-4" />
                                )}
                            </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>Delete Domain</AlertDialogTitle>
                                <AlertDialogDescription>
                                    Are you sure you want to delete{" "}
                                    <span className="font-medium text-foreground">{domain.domain}</span>? This will
                                    permanently remove the domain and all associated aliases.
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                    onClick={handleDelete}
                                    className="bg-destructive hover:bg-destructive/90"
                                >
                                    Delete Domain
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                </div>
            </div>

            {/* Expandable Content */}
            <div
                id={detailsId}
                // Collapsed content stays in the DOM for the height animation;
                // `inert` keeps its copy buttons out of the tab order / a11y tree.
                inert={!isExpanded}
                className={cn(
                    "grid transition-all duration-200 ease-in-out",
                    isExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                )}
            >
                <div className="overflow-hidden">
                    <div className="space-y-6 border-t bg-muted/10 p-5">
                        {/* Step 1: Ownership */}
                        <DomainOwnershipStep
                            verified={domain.ownershipVerified}
                            verificationToken={domain.verificationToken}
                        />

                        {/* Step 2: DNS Records */}
                        <DomainDnsStep
                            domainId={domain.id}
                            dnsVerified={domain.dnsVerified}
                            mxVerified={domain.mxVerified}
                            spfVerified={domain.spfVerified}
                            dkimPublicKey={domain.dkimPublicKey}
                            dkimSelector={domain.dkimSelector}
                            dkimVerified={domain.dkimVerified}
                            onGenerateDkim={handleGenerateDkim}
                            generatingDkim={generatingDkim}
                        />
                    </div>
                </div>
            </div>
        </div>
    )
}
