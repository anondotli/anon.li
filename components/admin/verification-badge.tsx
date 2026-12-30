import { CheckCircle2, XCircle, AlertCircle } from "lucide-react"

import { cn } from "@/lib/utils"

interface VerificationBadgeProps {
    verified: boolean
    size?: "sm" | "md"
}

export function VerificationBadge({ verified, size = "md" }: VerificationBadgeProps) {
    const sizeClasses = size === "sm" ? "text-xs px-1.5 py-0.5" : "text-sm px-2 py-1"
    const iconSize = size === "sm" ? "h-3 w-3" : "h-4 w-4"

    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full font-medium",
                sizeClasses,
                verified ? "bg-success/10 text-success" : "bg-warning/10 text-warning",
            )}
        >
            {verified ? <CheckCircle2 className={iconSize} /> : <AlertCircle className={iconSize} />}
            {verified ? "Verified" : "Unverified"}
        </span>
    )
}

interface DomainVerificationStatusProps {
    domain: {
        verified: boolean
        ownershipVerified: boolean
        mxVerified: boolean
        spfVerified: boolean
        dkimVerified: boolean
    }
    compact?: boolean
}

export function DomainVerificationStatus({ domain, compact = false }: DomainVerificationStatusProps) {
    const checks = [
        { key: "ownership", label: "Ownership", verified: domain.ownershipVerified },
        { key: "mx", label: "MX", verified: domain.mxVerified },
        { key: "spf", label: "SPF", verified: domain.spfVerified },
        { key: "dkim", label: "DKIM", verified: domain.dkimVerified },
    ]

    const passedCount = checks.filter((c) => c.verified).length

    if (compact) {
        return (
            <span
                className={cn(
                    "text-sm font-medium",
                    passedCount === 4 ? "text-success" : passedCount > 0 ? "text-warning" : "text-muted-foreground",
                )}
            >
                {passedCount}/4
            </span>
        )
    }

    return (
        <div className="flex flex-wrap gap-2">
            {checks.map((check) => (
                <span
                    key={check.key}
                    className={cn(
                        "inline-flex items-center gap-1 rounded px-2 py-1 text-xs",
                        check.verified ? "bg-success/10 text-success" : "bg-muted text-muted-foreground",
                    )}
                >
                    {check.verified ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                    {check.label}
                </span>
            ))}
        </div>
    )
}
