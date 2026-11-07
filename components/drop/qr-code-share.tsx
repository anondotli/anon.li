"use client"

import { QrCode, Copy, Check, Download } from "lucide-react"
import Image from "next/image"
import { useState, useEffect } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useClipboard } from "@/hooks/use-clipboard"

interface QRCodeShareProps {
    url: string
    title?: string
    variant?: "icon" | "button"
    disabled?: boolean
    /** Optional encryption key to include in URL hash (for E2E encrypted files) */
    encryptionKey?: string | null
}

export function QRCodeShare({
    url,
    title = "Share",
    variant = "icon",
    disabled = false,
    encryptionKey,
}: QRCodeShareProps) {
    const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>("")
    const { copied, copy } = useClipboard()
    const [isOpen, setIsOpen] = useState(false)
    const [fullUrl, setFullUrl] = useState<string>("")

    useEffect(() => {
        if (!isOpen || !url) return

        let cancelled = false

        async function generate() {
            try {
                // Build the complete URL with encryption key in hash fragment (client-side only)
                // This ensures the key is never sent to the server
                const completeUrl = encryptionKey ? `${url}#${encryptionKey}` : url

                // Lazy-load the qrcode library only when the dialog actually opens,
                // so it stays out of the drop page's initial client bundle.
                const { default: QRCode } = await import("qrcode")
                const dataUrl = await QRCode.toDataURL(completeUrl, {
                    width: 256,
                    margin: 2,
                    color: {
                        dark: "#000000",
                        light: "#ffffff",
                    },
                })
                if (!cancelled) {
                    setQrCodeDataUrl(dataUrl)
                    setFullUrl(completeUrl)
                }
            } catch {
                if (!cancelled) {
                    toast.error("Failed to generate QR code")
                }
            }
        }

        void generate()

        return () => {
            cancelled = true
        }
    }, [isOpen, url, encryptionKey])

    const handleCopy = async () => {
        // Use the full URL with encryption key included
        if (await copy(fullUrl || url)) {
            toast.success("Link copied to clipboard")
        } else {
            toast.error("Failed to copy link")
        }
    }

    const handleDownloadQR = () => {
        if (!qrCodeDataUrl) return

        const link = document.createElement("a")
        link.download = `qr-code-${Date.now()}.png`
        link.href = qrCodeDataUrl
        link.click()
        toast.success("QR code downloaded")
    }

    return (
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogTrigger asChild>
                {variant === "icon" ? (
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Show QR code"
                        className="h-8 w-8"
                        disabled={disabled}
                    >
                        <QrCode className="h-4 w-4" />
                    </Button>
                ) : (
                    <Button variant="outline" size="sm" disabled={disabled}>
                        <QrCode className="mr-2 h-4 w-4" />
                        {title}
                    </Button>
                )}
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <QrCode className="h-5 w-5" />
                        Share via QR Code
                    </DialogTitle>
                    <DialogDescription>
                        Scan this QR code to access the file securely.{" "}
                        {encryptionKey && "The encryption key is included for end-to-end security."}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    {/* QR Code */}
                    <div className="flex justify-center rounded-lg bg-white p-4">
                        {qrCodeDataUrl ? (
                            <Image
                                src={qrCodeDataUrl}
                                alt="QR Code"
                                width={192}
                                height={192}
                                className="h-48 w-48"
                                unoptimized
                            />
                        ) : (
                            <div className="h-48 w-48 animate-pulse rounded bg-muted" />
                        )}
                    </div>

                    {/* Link */}
                    <div className="flex gap-2">
                        <Input value={fullUrl || url} readOnly className="font-mono text-xs" />
                        <Button variant="outline" size="icon" aria-label="Copy link" onClick={handleCopy}>
                            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        </Button>
                    </div>

                    {/* Download QR Code */}
                    <Button variant="outline" onClick={handleDownloadQR} className="w-full" disabled={!qrCodeDataUrl}>
                        <Download className="mr-2 h-4 w-4" />
                        Download QR Code
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    )
}
