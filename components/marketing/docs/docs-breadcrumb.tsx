import Link from "next/link"
import { ChevronRight, Home } from "lucide-react"

interface DocsBreadcrumbProps {
    items: {
        title: string
        href?: string
    }[]
}

export function DocsBreadcrumb({ items }: DocsBreadcrumbProps) {
    return (
        <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Link
                href="/docs"
                aria-label="Documentation home"
                className="flex items-center transition-colors hover:text-foreground"
            >
                <Home className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>

            {items.map((item, index) => (
                <span key={index} className="flex items-center gap-1.5">
                    <ChevronRight className="h-3.5 w-3.5" />
                    {item.href ? (
                        <Link href={item.href} className="transition-colors hover:text-foreground">
                            {item.title}
                        </Link>
                    ) : (
                        <span className="font-medium text-foreground">{item.title}</span>
                    )}
                </span>
            ))}
        </nav>
    )
}
