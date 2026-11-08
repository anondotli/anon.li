"use client"

import { ShieldCheck, Copy } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useClipboard } from "@/hooks/use-clipboard"
import { ownershipTxtValue } from "@/lib/email/dns-records"
import { cn } from "@/lib/utils"

interface DomainOwnershipStepProps {
    verified: boolean
    verificationToken: string
}

export function DomainOwnershipStep({ verified, verificationToken }: DomainOwnershipStepProps) {
    const { copy } = useClipboard()
    const copyToClipboard = async (text: string, label: string) => {
        if (await copy(text)) {
            toast.success(`Copied ${label} to clipboard`)
        } else {
            toast.error("Failed to copy")
        }
    }

    return (
        <div
            className={cn(
                "rounded-xl border p-4 transition-all",
                verified
                    ? "border-border/50 bg-card/50 opacity-60 hover:opacity-100"
                    : "border-amber-500/20 bg-card shadow-sm ring-1 ring-amber-500/10",
            )}
        >
            <div className="flex items-start gap-4">
                <div
                    className={cn(
                        "mt-1 rounded-lg p-2",
                        verified ? "bg-green-500/10 text-green-600" : "bg-amber-500/10 text-amber-600",
                    )}
                >
                    <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex items-center justify-between gap-4">
                        <div>
                            <span className="block font-medium">1. Ownership Verification</span>
                            <p className="text-sm text-muted-foreground">
                                Add this TXT record to your DNS configuration to prove you own the domain.
                            </p>
                        </div>
                        {verified ? (
                            <Badge
                                variant="outline"
                                className="shrink-0 border-green-500/20 bg-green-500/5 text-green-600"
                            >
                                Verified
                            </Badge>
                        ) : (
                            <Badge
                                variant="outline"
                                className="shrink-0 border-amber-500/20 bg-amber-500/5 text-amber-600"
                            >
                                Required
                            </Badge>
                        )}
                    </div>

                    {!verified && (
                        <div className="grid gap-2 rounded-lg border border-border/50 bg-muted/50 p-3 text-sm sm:grid-cols-3">
                            <div className="space-y-1">
                                <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                                    Type
                                </span>
                                <div className="font-mono font-medium text-foreground">TXT</div>
                            </div>
                            <div className="space-y-1">
                                <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                                    Name / Host
                                </span>
                                <div className="font-mono font-medium text-foreground">@</div>
                            </div>
                            <div className="min-w-0 space-y-1">
                                <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                                    Value
                                </span>
                                <div className="flex min-w-0 items-start gap-2">
                                    <code className="flex-1 rounded border border-border/50 bg-background px-2 py-1 font-mono text-xs break-all">
                                        {ownershipTxtValue(verificationToken)}
                                    </code>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        aria-label="Copy verification token"
                                        className="h-6 w-6 shrink-0"
                                        onClick={() =>
                                            copyToClipboard(ownershipTxtValue(verificationToken), "Verification Token")
                                        }
                                    >
                                        <Copy className="h-3 w-3" />
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
