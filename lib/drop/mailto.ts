import { formatBytes } from "@/lib/format"

interface DropShareOptions {
    shareUrl: string
    fileCount: number
    totalSize: number
}

/**
 * Generate mailto link for email sharing
 */
export function generateMailtoLink(options: DropShareOptions): string {
    const subject = "Secure File Drop from anon.li"

    const fileInfo = options.fileCount === 1 ? "1 file" : `${options.fileCount} files`

    const sizeFormatted = formatBytesForShare(options.totalSize)

    let body = `I'm sharing ${fileInfo} (${sizeFormatted}) with you securely via anon.li Drop.\n\n`
    body += `Download link: ${options.shareUrl}\n\n`

    body += `---\n`
    body += `Sent via anon.li Drop - Private, E2E encrypted file sharing\n`
    body += `Your files are encrypted and we never see your data.`

    return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

// Use formatBytes from utils with 1 decimal place for share messages
function formatBytesForShare(bytes: number): string {
    return formatBytes(bytes, 1)
}
