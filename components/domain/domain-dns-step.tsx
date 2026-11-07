"use client"

import { Globe, Mail, ShieldCheck, Fingerprint, Loader2, KeyRound } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useClipboard } from "@/hooks/use-clipboard"
import { cn } from "@/lib/utils"

import { RecordRow } from "./record-row"

interface DomainDnsStepProps {
    domainId: string
    dnsVerified: boolean
    mxVerified: boolean
    spfVerified: boolean
    dkimPublicKey: string | null
    dkimSelector: string | null
    dkimVerified: boolean
    onGenerateDkim: () => Promise<void>
    generatingDkim: boolean
}

export function DomainDnsStep({
    dnsVerified,
    mxVerified,
    spfVerified,
    dkimPublicKey,
    dkimSelector,
    dkimVerified,
    onGenerateDkim,
    generatingDkim,
}: DomainDnsStepProps) {
    const { copy } = useClipboard()
    const copyToClipboard = async (text: string, label: string) => {
        if (await copy(text)) {
            toast.success(`Copied ${label} to clipboard`)
        } else {
            toast.error("Failed to copy")
        }
    }

    const dkimRecordName = `${dkimSelector || "default"}._domainkey`
    const cleanDkimValue = dkimPublicKey
        ?.replace(/-----BEGIN PUBLIC KEY-----/g, "")
        .replace(/-----END PUBLIC KEY-----/g, "")
        .replace(/[\n\r]/g, "")
        .trim()

    const dkimRecordValue = cleanDkimValue ? `v=DKIM1; k=rsa; p=${cleanDkimValue}` : ""

    return (
        <div
            className={cn(
                "rounded-xl border p-4 transition-all",
                dnsVerified ? "border-border/50 bg-card/50 opacity-60 hover:opacity-100" : "bg-card shadow-sm",
            )}
        >
            <div className="flex items-start gap-4">
                <div
                    className={cn(
                        "mt-1 rounded-lg p-2",
                        dnsVerified ? "bg-green-500/10 text-green-600" : "bg-blue-500/10 text-blue-600",
                    )}
                >
                    <Globe className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-4">
                    <div className="flex items-center justify-between gap-4">
                        <div>
                            <span className="block font-medium">2. DNS Configuration</span>
                            <p className="text-sm text-muted-foreground">
                                Configure these records to enable email sending and receiving.
                            </p>
                        </div>
                        {dnsVerified ? (
                            <Badge
                                variant="outline"
                                className="shrink-0 border-green-500/20 bg-green-500/5 text-green-600"
                            >
                                Verified
                            </Badge>
                        ) : (
                            <Badge
                                variant="outline"
                                className="shrink-0 border-blue-500/20 bg-blue-500/5 text-blue-600"
                            >
                                Required
                            </Badge>
                        )}
                    </div>

                    <div className="space-y-3">
                        {/* MX Record */}
                        <RecordRow
                            type="MX"
                            name="@"
                            value="mx.anon.li"
                            priority="10"
                            verified={mxVerified}
                            onCopy={() => copyToClipboard("mx.anon.li", "MX Record")}
                            icon={<Mail className="h-3 w-3" />}
                            label="Enables receiving emails"
                        />

                        {/* SPF Record */}
                        <RecordRow
                            type="TXT"
                            name="@"
                            value="v=spf1 include:anon.li ~all"
                            verified={spfVerified}
                            onCopy={() => copyToClipboard("v=spf1 include:anon.li ~all", "SPF Record")}
                            icon={<ShieldCheck className="h-3 w-3" />}
                            label="Enables sending emails (SPF)"
                        />

                        {/* DKIM Record */}
                        {dkimPublicKey ? (
                            <RecordRow
                                type="TXT"
                                name={dkimRecordName}
                                value={dkimRecordValue}
                                verified={dkimVerified}
                                onCopy={() => copyToClipboard(dkimRecordValue, "DKIM Record")}
                                icon={<Fingerprint className="h-3 w-3" />}
                                label="Authenticates emails (DKIM)"
                                truncate
                            />
                        ) : (
                            <div className="flex items-center justify-between rounded-lg border border-dashed bg-muted/30 p-3">
                                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Fingerprint className="h-4 w-4" />
                                    <span>DKIM Configuration</span>
                                </div>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs"
                                    onClick={onGenerateDkim}
                                    disabled={generatingDkim}
                                >
                                    {generatingDkim ? (
                                        <Loader2 className="mr-2 h-3 w-3 animate-spin" />
                                    ) : (
                                        <KeyRound className="mr-2 h-3 w-3" />
                                    )}
                                    Generate Keys
                                </Button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    )
}
