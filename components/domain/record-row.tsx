"use client"

import { CheckCircle2, Copy } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface RecordRowProps {
    type: string
    name: string
    value: string
    priority?: string
    verified: boolean
    onCopy: () => void
    icon: React.ReactNode
    label: string
    truncate?: boolean
}

export function RecordRow({
    type,
    name,
    value,
    priority,
    verified,
    onCopy,
    icon,
    label,
    truncate = false,
}: RecordRowProps) {
    return (
        <div className="flex flex-col gap-3 rounded-lg border bg-card/50 p-3 transition-colors hover:bg-card sm:flex-row sm:items-center">
            <div className="flex flex-shrink-0 items-center gap-3 sm:w-[200px]">
                <div
                    className={cn(
                        "rounded-md border p-1.5",
                        verified
                            ? "border-green-500/20 bg-green-500/10 text-green-600"
                            : "border-border bg-muted text-muted-foreground",
                    )}
                >
                    {icon}
                </div>
                <div>
                    <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold">{type}</span>
                        {priority && (
                            <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                                Priority {priority}
                            </Badge>
                        )}
                    </div>
                    <p className="text-[10px] text-muted-foreground">{label}</p>
                </div>
            </div>

            <div className="flex min-w-0 flex-1 items-center gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="flex shrink-0 items-center gap-2 text-xs whitespace-nowrap text-muted-foreground">
                        <span className="font-mono">{name}</span>
                        <span>→</span>
                    </div>
                    <code
                        className={cn(
                            "w-full overflow-hidden rounded border border-border/50 bg-muted/50 px-2 py-1 font-mono text-xs text-ellipsis whitespace-nowrap sm:w-auto",
                            truncate && "block",
                        )}
                    >
                        {value}
                    </code>
                </div>
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Copy value"
                    className="h-6 w-6 flex-shrink-0"
                    onClick={onCopy}
                >
                    <Copy className="h-3 w-3" />
                </Button>
            </div>

            <div className="flex-shrink-0">
                {verified ? (
                    <div className="flex items-center gap-1.5 rounded bg-green-500/5 px-2 py-1 text-xs font-medium text-green-600">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                    </div>
                ) : (
                    <div className="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground">
                        <div className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                    </div>
                )}
            </div>
        </div>
    )
}
