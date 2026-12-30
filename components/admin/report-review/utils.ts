import { AUTO_BAN_STRIKES } from "@/lib/constants"

import type { DropDetails } from "./types"

export const STATUS_LABELS: Record<string, string> = {
    reviewed: "Reviewed",
    resolved: "Resolved",
    dismissed: "Dismissed",
}

export const ACTION_LABELS: Record<string, string> = {
    none: "No action",
    warning: "Warning issued",
    takedown: "Content taken down",
    ban: "User banned",
}

export const ACTION_DESCRIPTIONS: Record<string, string> = {
    none: "No policy violation found",
    warning: "User notified of policy concern",
    takedown: "Content disabled and user notified",
}

/** What the "ban" action blocks: the upload ban of drop and form reports covers both. */
export function getBanScope(serviceType: string): string {
    return serviceType === "alias" ? "creating aliases" : "uploading files and creating forms"
}

export const TAKEDOWN_SUGGESTIONS: Record<string, string> = {
    illegal: "Violation of ToS - Illegal content",
    malware: "Violation of ToS - Distribution of malware",
    copyright: "DMCA takedown request - Copyright infringement",
    harassment: "Violation of ToS - Harassment or abuse",
    spam: "Violation of ToS - Spam or misleading content",
    other: "Violation of Terms of Service",
}

export function getDropStatus(drop: DropDetails) {
    if (drop.takenDown) return { label: "Taken Down", variant: "destructive" as const }
    if (drop.disabled) return { label: "Disabled", variant: "secondary" as const }
    if (drop.expiresAt && new Date(drop.expiresAt) < new Date())
        return { label: "Expired", variant: "outline" as const }
    return { label: "Active", variant: "default" as const }
}

export function getStrikesBadge(violations: number) {
    if (violations === 0) return { className: "bg-success/10 text-success border-success/20", label: "0 Strikes" }
    if (violations < AUTO_BAN_STRIKES)
        return {
            className: "bg-warning/10 text-warning border-warning/20",
            label: `${violations} Strike${violations > 1 ? "s" : ""}`,
        }
    return { className: "bg-destructive/10 text-destructive border-destructive/20", label: `${violations} Strikes` }
}

export function getReasonBadgeClass(reason: string) {
    switch (reason) {
        case "illegal":
        case "malware":
            return "bg-destructive/10 text-destructive border-destructive/20"
        case "copyright":
        case "harassment":
            return "bg-orange-500/10 text-orange-700 border-orange-500/20 dark:text-orange-400"
        case "spam":
            return "bg-yellow-500/10 text-yellow-700 border-yellow-500/20 dark:text-yellow-400"
        default:
            return ""
    }
}

/** Copy text to the clipboard; resolves false when the browser refuses. */
export async function copyToClipboard(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text)
        return true
    } catch {
        return false
    }
}

export function getFullUrl(resourceId: string, decryptionKey: string) {
    return `${window.location.origin}/d/${resourceId}#${decryptionKey}`
}

export function openFileWithKey(resourceId: string, decryptionKey: string) {
    window.open(`/d/${resourceId}#${decryptionKey}`, "_blank")
}
