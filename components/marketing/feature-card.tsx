import type { ReactNode } from "react"

interface FeatureCardProps {
    icon: ReactNode
    title: string
    description: string
}

export function FeatureCard({ icon, title, description }: FeatureCardProps) {
    return (
        <div className="group relative rounded-xl border border-border/40 bg-background p-5 luxury-shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/15 hover:luxury-shadow-md md:p-8">
            <div className="pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-br from-primary/5 via-transparent to-accent/5 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
            <div className="relative z-10">
                <div className="mb-4 inline-flex rounded-xl bg-primary/5 p-3 text-primary transition-colors duration-300 group-hover:bg-primary/10">
                    {icon}
                </div>
                <h3 className="mb-2 font-serif text-lg font-medium transition-colors duration-200 group-hover:text-primary">
                    {title}
                </h3>
                <p className="leading-relaxed font-light text-muted-foreground">{description}</p>
            </div>
        </div>
    )
}
