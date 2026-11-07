"use client"

import { X, Sparkles, HardDrive, Gauge, Clock, Bell } from "lucide-react"
import { useState, useEffect } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DROP_PRO_LIMIT_LABELS } from "@/config/features"
import { readLocalStorage, writeLocalStorage } from "@/lib/ui/browser-storage"

const STORAGE_KEY = "anon-li-upgrade-card-dismissed"

const features = [
    {
        icon: HardDrive,
        title: "File Size",
        description: DROP_PRO_LIMIT_LABELS.maxFileSize,
        badge: null,
    },
    {
        icon: Gauge,
        title: "Bandwidth",
        description: DROP_PRO_LIMIT_LABELS.bandwidth,
        badge: null,
    },
    {
        icon: Clock,
        title: "Expiry",
        description: DROP_PRO_LIMIT_LABELS.expiry,
        badge: "Pro",
    },
    {
        icon: Bell,
        title: "Notifications",
        description: "Download alerts",
        badge: "Pro",
    },
]

export function DismissibleUpgradeCard() {
    const [isDismissed, setIsDismissed] = useState(true) // Start hidden to prevent flash

    useEffect(() => {
        const dismissed = readLocalStorage(STORAGE_KEY)
        // Defer state update to avoid synchronous update warning
        const timer = window.setTimeout(() => setIsDismissed(dismissed === "true"), 0)
        return () => window.clearTimeout(timer)
    }, [])

    const handleDismiss = () => {
        writeLocalStorage(STORAGE_KEY, "true")
        setIsDismissed(true)
    }

    if (isDismissed) return null

    return (
        <Card className="relative overflow-hidden rounded-3xl border-primary/20 bg-gradient-to-br from-primary/5 to-primary/10 shadow-sm">
            <Button
                variant="ghost"
                size="icon"
                className="absolute top-3 right-3 h-7 w-7 rounded-full hover:bg-primary/10"
                onClick={handleDismiss}
                aria-label="Dismiss"
            >
                <X className="h-4 w-4" />
            </Button>
            <CardHeader className="pb-3">
                <div className="flex items-center gap-3">
                    <div className="rounded-xl bg-primary/20 p-2.5">
                        <Sparkles className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                        <CardTitle className="text-lg font-semibold">Unlock More Features</CardTitle>
                        <CardDescription>Upgrade to Plus or Pro for larger files and premium features</CardDescription>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {features.map((feature) => (
                        <div
                            key={feature.title}
                            className="flex flex-col gap-1.5 rounded-xl border border-border/50 bg-background/60 p-3"
                        >
                            <div className="flex items-center gap-2">
                                <feature.icon className="h-4 w-4 text-primary" />
                                <span className="text-sm font-medium">{feature.title}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-muted-foreground">{feature.description}</span>
                                {feature.badge && (
                                    <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-primary uppercase">
                                        {feature.badge}
                                    </span>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </CardContent>
        </Card>
    )
}
