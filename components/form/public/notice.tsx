import { Lock, Clock } from "lucide-react"

import { cn } from "@/lib/utils"

type Tone = "lock" | "closed"

const icons: Record<Tone, React.ComponentType<{ className?: string }>> = { lock: Lock, closed: Clock }

interface Props {
    tone: Tone
    title?: string
    children: React.ReactNode
    className?: string
}

export function Notice({ tone, title, children, className }: Props) {
    const Icon = icons[tone]
    return (
        <div
            className={cn(
                "flex gap-3 rounded-xl border border-border/60 bg-secondary/40 p-4 text-sm text-foreground",
                className,
            )}
        >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
                {title ? <p className="font-medium">{title}</p> : null}
                <div className="leading-relaxed">{children}</div>
            </div>
        </div>
    )
}
