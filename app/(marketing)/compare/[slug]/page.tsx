import { Check, X, ArrowRight, ArrowLeft, ExternalLink } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { Button } from "@/components/ui/button"
import { comparisons, getComparison, type ComparisonEntry } from "@/config/comparisons"
import { buildOpenGraph } from "@/config/open-graph"

interface PageProps {
    params: Promise<{
        slug: string
    }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const slug = (await params).slug
    const comparison = getComparison(slug)

    if (!comparison) {
        return {
            title: "Comparison Not Found",
        }
    }

    return {
        title: `${comparison.title} | Privacy Suite Comparison`,
        description: comparison.description,
        alternates: {
            canonical: `https://anon.li/compare/${comparison.slug}`,
        },
        openGraph: buildOpenGraph({
            title: comparison.title,
            description: comparison.description,
            url: `https://anon.li/compare/${comparison.slug}`,
            type: "article",
        }),
    }
}

export async function generateStaticParams() {
    return comparisons.map((comparison) => ({
        slug: comparison.slug,
    }))
}

export default async function ComparisonPage({ params }: PageProps) {
    const slug = (await params).slug
    const comparison = getComparison(slug)

    if (!comparison) {
        notFound()
    }

    return (
        <section className="py-24 md:py-32">
            <div className="container mx-auto max-w-5xl px-6">
                {/* Back Link */}
                <Link
                    href="/compare"
                    className="mb-8 inline-flex items-center gap-2 text-muted-foreground transition-colors hover:text-foreground"
                >
                    <ArrowLeft className="h-4 w-4" />
                    All Comparisons
                </Link>

                <div className="mb-16 text-center">
                    <h1 className="mb-6 font-serif text-4xl font-medium tracking-tight text-primary md:text-5xl">
                        {comparison.title}
                    </h1>
                    <p className="mx-auto max-w-2xl text-lg leading-relaxed font-light text-muted-foreground">
                        {comparison.description}
                    </p>
                    <p className="mt-4 text-xs text-muted-foreground/70">
                        Fact-checked against public sources on{" "}
                        {new Date(comparison.lastVerified).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "long",
                            day: "numeric",
                        })}
                        .
                    </p>
                </div>

                {/* Key Differences / Pros & Cons */}
                <div className="mb-16 rounded-[2rem] bg-primary/5 p-8 md:p-12">
                    <h2 className="mb-6 font-serif text-2xl font-medium">Key Differences</h2>
                    <div className="grid gap-6 md:grid-cols-2">
                        <div className="space-y-4">
                            <h3 className="font-medium text-green-600 dark:text-green-400">anon.li advantages:</h3>
                            <ul className="space-y-3 text-muted-foreground">
                                {comparison.anonliPros.map((pro, i) => (
                                    <li key={i} className="flex items-start gap-3">
                                        <Check className="mt-0.5 h-5 w-5 shrink-0 text-green-600 dark:text-green-400" />
                                        <span>{pro}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="space-y-4">
                            <h3 className="font-medium text-amber-600 dark:text-amber-400">
                                {comparison.competitorName} advantages:
                            </h3>
                            <ul className="space-y-3 text-muted-foreground">
                                {comparison.competitorPros.map((pro, i) => (
                                    <li key={i} className="flex items-start gap-3">
                                        <Check className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                                        <span>{pro}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                </div>

                {/* Who Should Use What */}
                <div className="mb-16 grid gap-6 md:grid-cols-2">
                    <div className="rounded-[2rem] border border-primary/20 bg-card p-8">
                        <h3 className="mb-4 font-serif text-xl font-medium text-primary">Choose anon.li if you:</h3>
                        <ul className="space-y-3 text-muted-foreground">
                            {comparison.whoShouldUseData.anonLi.map((item, i) => (
                                <li key={i} className="flex items-start gap-2">
                                    <Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                                    <span>{item}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div className="rounded-[2rem] border border-border/50 bg-card p-8">
                        <h3 className="mb-4 font-serif text-xl font-medium">
                            Choose {comparison.competitorName} if you:
                        </h3>
                        <ul className="space-y-3 text-muted-foreground">
                            {comparison.whoShouldUseData.competitor.map((item, i) => (
                                <li key={i} className="flex items-start gap-2">
                                    <Check className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                                    <span>{item}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>

                {/* Feature Comparison */}
                {comparison.comparisonData.features.map((section) => (
                    <div key={section.category} className="mb-12">
                        <h2 className="mb-6 font-serif text-xl font-medium">{section.category}</h2>

                        {/* Desktop table */}
                        <div className="hidden overflow-hidden rounded-2xl border border-border/50 bg-card md:block">
                            <table className="w-full">
                                <thead>
                                    <tr className="border-b border-border/50">
                                        <th className="p-4 text-left font-medium text-muted-foreground">Feature</th>
                                        <th className="p-4 text-center font-medium text-primary">anon.li</th>
                                        <th className="p-4 text-center font-medium text-muted-foreground">
                                            {comparison.competitorName}
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {section.items.map((item, i) => (
                                        <tr key={i} className="border-b border-border/50 last:border-0">
                                            <td className="p-4 text-muted-foreground">
                                                {item.feature}
                                                {item.source && (
                                                    <a
                                                        href={item.source}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="ml-1.5 inline-flex items-center text-primary/50 transition-colors hover:text-primary"
                                                        title={item.sourceLabel || "Source"}
                                                    >
                                                        <ExternalLink className="h-3 w-3" />
                                                    </a>
                                                )}
                                            </td>
                                            <td className="p-4 text-center">
                                                <FeatureValue value={item.anonli} highlight />
                                            </td>
                                            <td className="p-4 text-center">
                                                <FeatureValue value={item.competitor} />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile cards */}
                        <div className="space-y-3 md:hidden">
                            {section.items.map((item, i) => (
                                <div key={i} className="rounded-xl border border-border/50 bg-card p-4">
                                    <p className="mb-3 text-sm font-medium">{item.feature}</p>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="rounded-lg bg-primary/5 p-2 text-center">
                                            <p className="mb-1 text-xs font-medium text-primary">anon.li</p>
                                            <FeatureValue value={item.anonli} highlight />
                                        </div>
                                        <div className="rounded-lg bg-secondary/50 p-2 text-center">
                                            <p className="mb-1 text-xs font-medium text-muted-foreground">
                                                {comparison.competitorName}
                                            </p>
                                            <FeatureValue value={item.competitor} />
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ))}

                {/* Pricing Comparison */}
                {comparison.comparisonData.pricing.length > 0 && (
                    <div className="mb-16">
                        <h2 className="mb-6 font-serif text-xl font-medium">Pricing Comparison</h2>
                        <div className="overflow-hidden rounded-2xl border border-border/50 bg-card">
                            <table className="w-full">
                                <thead>
                                    <tr className="border-b border-border/50">
                                        <th className="p-4 text-left font-medium text-muted-foreground">
                                            What you get
                                        </th>
                                        <th className="p-4 text-center font-medium text-primary">anon.li</th>
                                        <th className="p-4 text-center font-medium text-muted-foreground">
                                            {comparison.competitorName}
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {comparison.comparisonData.pricing.map((row, i) => (
                                        <tr key={i} className="border-b border-border/50 last:border-0">
                                            <td className="p-4 text-muted-foreground">{row.tier}</td>
                                            <td className="p-4 text-center font-medium">{row.anonli}</td>
                                            <td className="p-4 text-center text-muted-foreground">{row.competitor}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Sources */}
                <SourcesSection comparison={comparison} />

                {/* Bottom Line */}
                <div className="mb-12 rounded-[2rem] bg-secondary/30 p-8 md:p-12">
                    <h2 className="mb-4 font-serif text-2xl font-medium">The Bottom Line</h2>
                    <p className="mb-4 leading-relaxed text-muted-foreground">{comparison.bottomLine}</p>
                    <p className="text-xs text-muted-foreground/60">
                        Last verified:{" "}
                        {new Date(comparison.lastVerified).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "long",
                            day: "numeric",
                        })}
                        {" · "}
                        <a
                            href={comparison.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline transition-colors hover:text-muted-foreground"
                        >
                            {comparison.sourceName}
                        </a>
                    </p>
                </div>

                {/* CTA */}
                <div className="text-center">
                    <h3 className="mb-4 text-xl font-medium">Try anon.li Free</h3>
                    <p className="mb-6 text-muted-foreground">
                        No credit card required. Works with your existing email.
                    </p>
                    <div className="flex flex-wrap justify-center gap-4">
                        <Button asChild size="lg" className="rounded-full">
                            <Link href="/register">
                                Get Started Free
                                <ArrowRight className="ml-2 h-4 w-4" />
                            </Link>
                        </Button>
                        <Button asChild variant="outline" size="lg" className="rounded-full">
                            <Link href="/pricing">View Pricing</Link>
                        </Button>
                    </div>
                </div>
            </div>
        </section>
    )
}

function SourcesSection({ comparison }: { comparison: ComparisonEntry }) {
    const allSources = new Map<string, string>()

    // Collect unique sources from all feature items
    for (const section of comparison.comparisonData.features) {
        for (const item of section.items) {
            if (item.source && item.sourceLabel) {
                allSources.set(item.source, item.sourceLabel)
            }
        }
    }

    // Always include the primary source
    allSources.set(comparison.sourceUrl, comparison.sourceName)

    if (allSources.size === 0) return null

    return (
        <div className="mb-12">
            <h2 className="mb-4 font-serif text-xl font-medium">Sources</h2>
            <div className="rounded-2xl border border-border/50 bg-card p-6">
                <ul className="space-y-2 text-sm text-muted-foreground">
                    {Array.from(allSources.entries()).map(([url, label]) => (
                        <li key={url} className="flex items-center gap-2">
                            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-primary/50" />
                            <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline underline-offset-2 transition-colors hover:text-foreground"
                            >
                                {label}
                            </a>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    )
}

function FeatureValue({ value, highlight = false }: { value: boolean | string; highlight?: boolean }) {
    if (typeof value === "boolean") {
        return value ? (
            <Check
                className={`mx-auto h-5 w-5 ${highlight ? "text-green-600 dark:text-green-400" : "text-muted-foreground"}`}
            />
        ) : (
            <X className="mx-auto h-5 w-5 text-muted-foreground/40" />
        )
    }

    return <span className={highlight ? "font-medium text-foreground" : "text-muted-foreground"}>{value}</span>
}
