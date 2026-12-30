"use client"

import { Copy, ExternalLink, Shield, Lock } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"

import type { Report, DropDetails } from "./types"
import { copyToClipboard, getFullUrl, openFileWithKey } from "./utils"

interface ContentAccessCardProps {
    report: Report
    drop?: DropDetails | null
}

export function ContentAccessCard({ report, drop }: ContentAccessCardProps) {
    if (report.serviceType !== "drop" || !report.decryptionKey) return null

    const handleCopy = async (text: string, label: string) => {
        if (await copyToClipboard(text)) {
            toast.success(`${label} copied`)
        } else {
            toast.error("Couldn't copy to the clipboard")
        }
    }

    return (
        <Card>
            <CardHeader className="py-3">
                <CardTitle className="flex items-center gap-2 text-sm font-medium">
                    <Shield className="h-4 w-4" />
                    Content Access
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
                <div>
                    <Label className="text-xs text-muted-foreground">Decryption Key</Label>
                    <div className="mt-1 flex items-center gap-2">
                        <code className="flex-1 truncate rounded bg-muted p-2 font-mono text-sm">
                            {report.decryptionKey}
                        </code>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleCopy(report.decryptionKey!, "Key")}
                            aria-label="Copy decryption key"
                        >
                            <Copy className="h-4 w-4" />
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleCopy(getFullUrl(report.resourceId, report.decryptionKey!), "URL")}
                        >
                            <Copy className="mr-1 h-4 w-4" />
                            URL
                        </Button>
                        <Button
                            variant="default"
                            size="sm"
                            onClick={() => openFileWithKey(report.resourceId, report.decryptionKey!)}
                        >
                            <ExternalLink className="mr-1 h-4 w-4" />
                            View
                        </Button>
                    </div>
                </div>
                {drop?.customKey && (
                    <div className="flex items-center gap-2 rounded bg-warning/10 p-2 text-sm text-warning">
                        <Lock className="h-4 w-4" />
                        Password Protected - Viewing requires additional password
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
