import { Calendar, User, Clock } from "lucide-react"

interface BlogHeaderProps {
    title: string
    publishedAt?: string
    author?: string
    readingTime?: string
    summary?: string
}

export function BlogHeader({ title, publishedAt, author, readingTime, summary }: BlogHeaderProps) {
    return (
        <header className="mb-12 space-y-6">
            <h1 className="font-serif text-3xl leading-[1.1] font-medium tracking-tight sm:text-4xl md:text-5xl">
                {title}
            </h1>

            {summary && <p className="max-w-2xl text-xl leading-relaxed font-light text-muted-foreground">{summary}</p>}

            <div className="flex flex-wrap items-center gap-4 pt-2 text-sm text-muted-foreground">
                {publishedAt && (
                    <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4" />
                        <time dateTime={publishedAt}>
                            {/* timeZone pinned to UTC — publishedAt is date-only; see blog-card. */}
                            {new Date(publishedAt).toLocaleDateString("en-US", {
                                month: "long",
                                day: "numeric",
                                year: "numeric",
                                timeZone: "UTC",
                            })}
                        </time>
                    </div>
                )}
                {author && (
                    <div className="flex items-center gap-2">
                        <User className="h-4 w-4" />
                        <span>{author}</span>
                    </div>
                )}
                {readingTime && (
                    <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4" />
                        <span>{readingTime}</span>
                    </div>
                )}
            </div>

            <div className="mt-6 h-px bg-border/50" />
        </header>
    )
}
