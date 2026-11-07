import { BookOpen, Code2, Scale, Rocket, Terminal } from "lucide-react"
import Link from "next/link"

import { DocsCard } from "@/components/marketing/docs"
import { docsConfig, getDocsContentSlugCandidatesFromHref } from "@/config/docs"
import { buildOpenGraph } from "@/config/open-graph"
import { getAllFilesFrontMatter, type FrontMatter } from "@/lib/content/mdx"

export const metadata = {
    title: "Documentation",
    description: "Learn how to use anon.li's privacy tools and API.",
    openGraph: buildOpenGraph({
        title: "Documentation",
        description: "Learn how to use anon.li's privacy tools and API.",
        url: "https://anon.li/docs",
    }),
}

interface DocPost extends FrontMatter {
    title: string
    summary?: string
}

// Map section titles to icons
const sectionIcons: Record<string, typeof BookOpen> = {
    "Getting Started": Rocket,
    CLI: Terminal,
    API: Code2,
    Legal: Scale,
}

export default async function DocsPage() {
    const docs = await getAllFilesFrontMatter<DocPost>("docs")

    // Create a map of slug to doc for quick lookup
    const docsMap = new Map(docs.map((doc) => [doc.slug, doc]))

    return (
        <div className="min-h-screen">
            {/* Hero Section */}
            <section className="relative overflow-hidden py-20 md:py-28">
                <div className="absolute inset-0 bg-gradient-to-b from-secondary/30 to-transparent" />
                <div className="relative z-10 container mx-auto max-w-5xl px-6 md:px-8">
                    <div className="mb-6 flex items-center gap-3">
                        <div className="rounded-xl bg-primary/10 p-2">
                            <BookOpen className="h-5 w-5 text-primary" />
                        </div>
                        <span className="text-sm font-medium tracking-wider text-muted-foreground uppercase">
                            Documentation
                        </span>
                    </div>

                    <h1 className="mb-6 font-serif text-4xl font-medium tracking-tight md:text-5xl lg:text-6xl">
                        Learn anon.li
                    </h1>

                    <p className="max-w-2xl text-xl leading-relaxed font-light text-muted-foreground">
                        Setup guides, API and CLI reference, and how the encryption actually works.
                    </p>
                </div>
            </section>

            {/* Docs Grid by Section */}
            <section className="container mx-auto max-w-5xl px-6 pb-24 md:px-8">
                <div className="space-y-16">
                    {docsConfig.sidebarNav.map((section) => {
                        const SectionIcon = sectionIcons[section.title] || BookOpen

                        return (
                            <div key={section.title}>
                                <div className="mb-6 flex items-center gap-3">
                                    <div className="rounded-lg bg-secondary/60 p-2">
                                        <SectionIcon className="h-4 w-4 text-muted-foreground" />
                                    </div>
                                    <h2 className="font-serif text-2xl font-medium">{section.title}</h2>
                                </div>

                                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                    {section.items.map((item) => {
                                        const doc = getDocsContentSlugCandidatesFromHref(item.href)
                                            .map((slug) => docsMap.get(slug))
                                            .find(Boolean)

                                        return (
                                            <DocsCard
                                                key={item.href}
                                                title={item.title}
                                                description={doc?.summary}
                                                href={item.href}
                                                icon={SectionIcon}
                                            />
                                        )
                                    })}
                                </div>
                            </div>
                        )
                    })}
                </div>

                {/* Quick Links */}
                <div className="mt-20 border-t border-border/40 pt-12">
                    <h3 className="mb-6 font-serif text-lg font-medium text-muted-foreground">Popular Resources</h3>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <Link
                            href="/docs/getting-started"
                            className="text-sm text-muted-foreground transition-colors hover:text-primary"
                        >
                            → Quick start guide
                        </Link>
                        <Link
                            href="/docs/api"
                            className="text-sm text-muted-foreground transition-colors hover:text-primary"
                        >
                            → API reference
                        </Link>
                        <Link
                            href="/privacy"
                            className="text-sm text-muted-foreground transition-colors hover:text-primary"
                        >
                            → Privacy policy
                        </Link>
                        <Link
                            href="/faq"
                            className="text-sm text-muted-foreground transition-colors hover:text-primary"
                        >
                            → FAQ
                        </Link>
                    </div>
                </div>
            </section>
        </div>
    )
}
