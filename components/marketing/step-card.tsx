import type { ReactNode } from "react"

interface StepCardProps {
    number: string
    icon: ReactNode
    title: string
    description: string
}

export function StepCard({ number, icon, title, description }: StepCardProps) {
    return (
        <div className="relative z-10 flex flex-col items-center text-center">
            <div className="group relative mb-5 flex h-12 w-12 items-center justify-center rounded-xl border border-border/60 bg-background text-lg font-medium shadow-md transition-transform duration-200 hover:-translate-y-0.5">
                <span className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary font-serif text-xs text-primary-foreground">
                    {number}
                </span>
                <div className="text-muted-foreground transition-colors group-hover:text-primary">{icon}</div>
            </div>
            <h3 className="mb-2 font-serif text-lg font-medium">{title}</h3>
            <p className="mx-auto max-w-xs leading-relaxed font-light text-muted-foreground">{description}</p>
        </div>
    )
}
