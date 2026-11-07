"use client"

import {
    Key,
    Clock,
    Download,
    EyeOff,
    Bell,
    Settings2,
    ChevronDown,
    FileIcon,
    ArrowRight,
    MessageSquare,
} from "lucide-react"
import Link from "next/link"
import { useState } from "react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { DROP_PASSWORD_MIN_LENGTH } from "@/lib/constants"

export interface DropConfig {
    title: string
    message: string
    protectionMode: "key" | "password"
    password: string
    expiryDays: number | string | null
    maxDownloads: string
    hideBranding: boolean
    notifyOnDownload: boolean
}

interface DropSettingsProps {
    config: DropConfig
    onUpdate: (updates: Partial<DropConfig>) => void
    showTitleInput: boolean
    maxExpiry: number // -1 for unlimited
    features: {
        noBranding: boolean
        downloadNotifications: boolean
        customKey: boolean
    }
}

export function DropSettings({ config, onUpdate, showTitleInput, maxExpiry, features }: DropSettingsProps) {
    const [showAdvanced, setShowAdvanced] = useState(false)
    const expiryLabel =
        config.expiryDays === 0
            ? "No auto-delete"
            : `Deletes after ${config.expiryDays || maxExpiry} day${Number(config.expiryDays || maxExpiry) === 1 ? "" : "s"}`
    const downloadLabel = config.maxDownloads
        ? `${config.maxDownloads} download${config.maxDownloads === "1" ? "" : "s"} maximum`
        : "No download limit"

    return (
        <div className="grid gap-6 delay-100 duration-300 animate-in slide-in-from-bottom-2">
            {/* Collection Name - Only for multiple files */}
            {showTitleInput && (
                <div className="space-y-3">
                    <Label
                        htmlFor="drop-title"
                        className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
                    >
                        <FileIcon className="h-3 w-3" /> Collection Name
                    </Label>
                    <Input
                        id="drop-title"
                        type="text"
                        placeholder="Give this collection a name (optional)"
                        value={config.title}
                        onChange={(e) => onUpdate({ title: e.target.value })}
                        maxLength={200}
                        className="h-11 rounded-xl border-0 bg-secondary/30"
                    />
                </div>
            )}

            <div className="space-y-3">
                <Label
                    htmlFor="drop-message"
                    className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
                >
                    <MessageSquare className="h-3 w-3" /> Message
                    <span className="font-normal tracking-normal normal-case">(optional)</span>
                </Label>
                <Textarea
                    id="drop-message"
                    placeholder="Add context for the recipient"
                    value={config.message}
                    onChange={(event) => onUpdate({ message: event.target.value })}
                    maxLength={1000}
                    rows={3}
                    className="min-h-20 resize-y rounded-xl border-0 bg-secondary/30"
                />
                <p className="text-xs text-muted-foreground">
                    Encrypted with your files · {config.message.length}/1000
                </p>
            </div>

            {/* Advanced Settings Toggle */}
            <div>
                <p className="mb-2 text-center text-xs text-muted-foreground" role="status" aria-live="polite">
                    {config.protectionMode === "password" ? "Password required" : "Key included in link"}
                    {" · "}
                    {expiryLabel}
                    {" · "}
                    {downloadLabel}
                </p>
                <button
                    type="button"
                    onClick={() => setShowAdvanced(!showAdvanced)}
                    className="flex w-full items-center justify-center gap-2 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    aria-expanded={showAdvanced}
                    aria-controls="drop-advanced-options"
                >
                    <Settings2 className="h-4 w-4" />
                    <span>{showAdvanced ? "Hide" : "Show"} options</span>
                    <ChevronDown className={`h-4 w-4 transition-transform ${showAdvanced ? "rotate-180" : ""}`} />
                </button>

                {showAdvanced && (
                    <div
                        id="drop-advanced-options"
                        className="mt-2 space-y-4 border-t border-border/50 pt-4 duration-200 animate-in slide-in-from-top-2"
                    >
                        <TooltipProvider>
                            {/* Encryption Key */}
                            <div className="space-y-3">
                                <Label className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                                    <Key className="h-3 w-3" /> Encryption key
                                </Label>
                                <Tabs
                                    value={config.protectionMode}
                                    aria-label="Encryption key protection"
                                    onValueChange={(v) => {
                                        if (v === "password" && !features.customKey) return
                                        onUpdate({ protectionMode: v as "key" | "password" })
                                    }}
                                >
                                    <TabsList className="grid h-10 w-full grid-cols-2 rounded-xl bg-secondary/50 p-1">
                                        <TabsTrigger value="key" className="rounded-lg text-xs">
                                            Random (Recommended)
                                        </TabsTrigger>
                                        <Tooltip>
                                            <TooltipTrigger asChild>
                                                <TabsTrigger
                                                    value="password"
                                                    className="rounded-lg text-xs"
                                                    disabled={!features.customKey}
                                                >
                                                    Custom
                                                    {!features.customKey && (
                                                        <span className="ml-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-primary uppercase">
                                                            Plus
                                                        </span>
                                                    )}
                                                </TabsTrigger>
                                            </TooltipTrigger>
                                            {!features.customKey && (
                                                <TooltipContent className="max-w-[200px]">
                                                    <p className="mb-1 font-medium">Plus feature</p>
                                                    <p className="text-xs text-muted-foreground">
                                                        Protect your drop with a custom password
                                                    </p>
                                                    <Link
                                                        href="/pricing"
                                                        className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                                    >
                                                        Upgrade <ArrowRight className="h-3 w-3" />
                                                    </Link>
                                                </TooltipContent>
                                            )}
                                        </Tooltip>
                                    </TabsList>
                                </Tabs>
                                {config.protectionMode === "password" && (
                                    <div className="space-y-2">
                                        <Input
                                            id="drop-password"
                                            type="password"
                                            placeholder={`Set a password (min ${DROP_PASSWORD_MIN_LENGTH} characters)`}
                                            value={config.password}
                                            onChange={(e) => onUpdate({ password: e.target.value })}
                                            className={`h-11 rounded-xl border-0 bg-secondary/30 ${
                                                config.password.length > 0 &&
                                                config.password.length < DROP_PASSWORD_MIN_LENGTH
                                                    ? "ring-1 ring-amber-500/50"
                                                    : ""
                                            }`}
                                            autoComplete="new-password"
                                            aria-describedby="drop-password-help"
                                        />
                                        {config.password.length > 0 &&
                                            config.password.length < DROP_PASSWORD_MIN_LENGTH && (
                                                <p className="text-xs text-amber-600 dark:text-amber-400">
                                                    Password must be at least {DROP_PASSWORD_MIN_LENGTH} characters (
                                                    {DROP_PASSWORD_MIN_LENGTH - config.password.length} more needed)
                                                </p>
                                            )}
                                    </div>
                                )}
                                <p id="drop-password-help" className="text-xs text-muted-foreground">
                                    {config.protectionMode === "key"
                                        ? "Your files are encrypted. The key is included in the share link."
                                        : config.password.length >= DROP_PASSWORD_MIN_LENGTH
                                          ? "Recipients will need this password to decrypt your files."
                                          : "Set a password to protect your files."}
                                </p>
                            </div>

                            {/* Expiry & Downloads - Compact grid */}
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label
                                        htmlFor="drop-expiry-days"
                                        className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
                                    >
                                        <Clock className="h-3 w-3" /> Auto-delete after
                                    </Label>
                                    <div className="flex items-center gap-2">
                                        <Input
                                            id="drop-expiry-days"
                                            type="number"
                                            min="1"
                                            max={maxExpiry !== -1 ? maxExpiry : undefined}
                                            placeholder={maxExpiry === -1 ? "∞" : String(maxExpiry)}
                                            value={
                                                config.expiryDays === 0 || config.expiryDays === null
                                                    ? ""
                                                    : config.expiryDays
                                            }
                                            onChange={(e) => {
                                                const val = e.target.value
                                                if (val === "") {
                                                    onUpdate({ expiryDays: "" })
                                                } else {
                                                    const num = parseInt(val, 10)
                                                    // Clamp to maxExpiry if not unlimited
                                                    if (maxExpiry !== -1 && num > maxExpiry) {
                                                        onUpdate({ expiryDays: maxExpiry })
                                                    } else if (num >= 1) {
                                                        onUpdate({ expiryDays: num })
                                                    }
                                                }
                                            }}
                                            disabled={maxExpiry === -1 && config.expiryDays === 0}
                                            className="h-10 flex-1 rounded-xl border-0 bg-secondary/30"
                                        />
                                        <span className="shrink-0 text-xs text-muted-foreground">days</span>
                                    </div>
                                    {maxExpiry === -1 && (
                                        <label className="flex cursor-pointer items-center gap-2">
                                            <Switch
                                                checked={config.expiryDays === 0}
                                                onCheckedChange={(c) => onUpdate({ expiryDays: c ? 0 : 7 })}
                                                className="scale-90"
                                                aria-label="Disable automatic deletion"
                                            />
                                            <span className="text-xs text-muted-foreground">No auto-delete</span>
                                        </label>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    <Label
                                        htmlFor="drop-max-downloads"
                                        className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
                                    >
                                        <Download className="h-3 w-3" /> Max downloads
                                    </Label>
                                    <Input
                                        id="drop-max-downloads"
                                        type="number"
                                        min="1"
                                        placeholder="No limit"
                                        value={config.maxDownloads}
                                        onChange={(e) => onUpdate({ maxDownloads: e.target.value })}
                                        className="h-10 rounded-xl border-0 bg-secondary/30"
                                    />
                                </div>
                            </div>

                            {/* Toggle Options */}
                            <div className="space-y-3">
                                {/* Hide branding */}
                                <div className="flex items-center justify-between rounded-xl bg-secondary/30 p-3 transition-colors hover:bg-secondary/50">
                                    <div className="flex items-center gap-3">
                                        <EyeOff className="h-4 w-4 text-muted-foreground" />
                                        <span className="text-sm">Hide branding</span>
                                        {!features.noBranding && (
                                            <Tooltip>
                                                <TooltipTrigger>
                                                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium tracking-wide text-primary uppercase">
                                                        Pro
                                                    </span>
                                                </TooltipTrigger>
                                                <TooltipContent className="max-w-[200px]">
                                                    <p className="mb-1 font-medium">Pro feature</p>
                                                    <p className="text-xs text-muted-foreground">
                                                        Remove anon.li branding from download pages
                                                    </p>
                                                    <Link
                                                        href="/pricing"
                                                        className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                                    >
                                                        Upgrade <ArrowRight className="h-3 w-3" />
                                                    </Link>
                                                </TooltipContent>
                                            </Tooltip>
                                        )}
                                    </div>
                                    <Switch
                                        checked={config.hideBranding}
                                        onCheckedChange={(v) => onUpdate({ hideBranding: v })}
                                        disabled={!features.noBranding}
                                        aria-label="Hide anon.li branding"
                                    />
                                </div>

                                {/* Download notifications */}
                                <div className="flex items-center justify-between rounded-xl bg-secondary/30 p-3 transition-colors hover:bg-secondary/50">
                                    <div className="flex items-center gap-3">
                                        <Bell className="h-4 w-4 text-muted-foreground" />
                                        <span className="text-sm">Notify on download</span>
                                        {!features.downloadNotifications && (
                                            <Tooltip>
                                                <TooltipTrigger>
                                                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium tracking-wide text-primary uppercase">
                                                        Pro
                                                    </span>
                                                </TooltipTrigger>
                                                <TooltipContent className="max-w-[200px]">
                                                    <p className="mb-1 font-medium">Pro feature</p>
                                                    <p className="text-xs text-muted-foreground">
                                                        Get notified when someone downloads your files
                                                    </p>
                                                    <Link
                                                        href="/pricing"
                                                        className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                                    >
                                                        Upgrade <ArrowRight className="h-3 w-3" />
                                                    </Link>
                                                </TooltipContent>
                                            </Tooltip>
                                        )}
                                    </div>
                                    <Switch
                                        checked={config.notifyOnDownload}
                                        onCheckedChange={(v) => onUpdate({ notifyOnDownload: v })}
                                        disabled={!features.downloadNotifications}
                                        aria-label="Notify me when this drop is downloaded"
                                    />
                                </div>
                            </div>
                        </TooltipProvider>
                    </div>
                )}
            </div>
        </div>
    )
}
