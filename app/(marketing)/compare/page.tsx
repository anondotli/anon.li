import { ArrowRight, Shield, Zap, DollarSign } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { comparisons } from "@/config/comparisons"
import { buildOpenGraph } from "@/config/open-graph"
import { formatContentDate } from "@/lib/format"

export const metadata: Metadata = {
    title: "Compare Privacy Tools and Alternatives",
    description:
        "Compare anon.li with email alias, encrypted file transfer, and cloud storage alternatives. Fact-checked competitor comparison pages for privacy-focused buyers.",
    openGraph: buildOpenGraph({
        title: "Compare anon.li to Alternatives | Privacy Tools Comparison",
        description:
            "Compare anon.li with email alias, encrypted file transfer, and cloud storage alternatives. Fact-checked competitor comparison pages for privacy-focused buyers.",
        url: "https://anon.li/compare",
    }),
    alternates: {
        canonical: "https://anon.li/compare",
    },
}

export default function ComparePage() {
    return (
        <>
            <section className="py-24 md:py-32">
                <div className="container mx-auto max-w-5xl px-6">
                    <div className="mb-16 text-center">
                        <h1 className="mb-6 font-serif text-4xl font-medium tracking-tight text-primary md:text-5xl">
                            How anon.li Compares
                        </h1>
                        <p className="mx-auto max-w-2xl text-lg leading-relaxed font-light text-muted-foreground">
                            Fact-checked comparisons across {comparisons.length} privacy tools, email alias services,
                            file transfer products, and cloud storage alternatives.
                        </p>
                    </div>

                    {/* Why Compare */}
                    <div className="mb-16 grid gap-6 md:grid-cols-3">
                        <div className="rounded-2xl border border-border/50 bg-card p-6">
                            <Shield className="mb-4 h-8 w-8 text-primary" />
                            <h3 className="mb-2 font-medium">Encrypted by default</h3>
                            <p className="text-sm text-muted-foreground">
                                End-to-end encrypted file sharing with privacy-focused email forwarding.
                            </p>
                        </div>
                        <div className="rounded-2xl border border-border/50 bg-card p-6">
                            <DollarSign className="mb-4 h-8 w-8 text-primary" />
                            <h3 className="mb-2 font-medium">More on the free tier</h3>
                            <p className="text-sm text-muted-foreground">
                                More features on free tier. PGP encryption included at no extra cost.
                            </p>
                        </div>
                        <div className="rounded-2xl border border-border/50 bg-card p-6">
                            <Zap className="mb-4 h-8 w-8 text-primary" />
                            <h3 className="mb-2 font-medium">Aliases, files, and forms</h3>
                            <p className="text-sm text-muted-foreground">
                                Email aliases and encrypted file sharing in one simple platform.
                            </p>
                        </div>
                    </div>

                    {/* Comparison Cards */}
                    <div className="space-y-6">
                        <h2 className="mb-6 font-serif text-2xl font-medium">Detailed Comparisons</h2>

                        {comparisons.map((comparison) => (
                            <Link key={comparison.slug} href={`/compare/${comparison.slug}`} className="group block">
                                <div className="rounded-[2rem] border border-border/50 bg-card p-8 transition-all duration-300 hover:border-primary/20 hover:shadow-xl hover:shadow-primary/5">
                                    <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
                                        <div>
                                            <h3 className="mb-2 text-xl font-medium transition-colors group-hover:text-primary">
                                                anon.li vs {comparison.competitorName}
                                            </h3>
                                            <p className="mb-4 text-muted-foreground">{comparison.description}</p>
                                            <ul className="flex flex-wrap gap-2">
                                                {comparison.anonliPros.slice(0, 3).map((highlight, i) => (
                                                    <li
                                                        key={i}
                                                        className="rounded-full bg-primary/10 px-3 py-1 text-xs text-primary"
                                                    >
                                                        {highlight}
                                                    </li>
                                                ))}
                                            </ul>
                                            <p className="mt-3 text-xs text-muted-foreground">
                                                Last verified:{" "}
                                                {formatContentDate(comparison.lastVerified, {
                                                    year: "numeric",
                                                    month: "short",
                                                })}
                                            </p>
                                        </div>
                                        <ArrowRight className="h-6 w-6 shrink-0 text-muted-foreground transition-all group-hover:translate-x-1 group-hover:text-primary" />
                                    </div>
                                </div>
                            </Link>
                        ))}
                    </div>

                    {/* Bottom CTA */}
                    <div className="mt-16 text-center">
                        <p className="mb-4 text-muted-foreground">
                            Ready to try anon.li? Start free - no credit card required.
                        </p>
                        <Link
                            href="/register"
                            className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                        >
                            Get Started Free
                            <ArrowRight className="h-4 w-4" />
                        </Link>
                    </div>
                </div>
            </section>
        </>
    )
}
