import {
    Mail,
    FileUp,
    QrCode,
    Keyboard,
    Key,
    MousePointerClick,
    Download,
    CheckCircle2,
    Puzzle,
    ExternalLink,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { CtaBanner } from "@/components/marketing/cta-banner"
import { FeatureCard } from "@/components/marketing/feature-card"
import { MarketingBadge } from "@/components/marketing/marketing-badge"
import { PageHero } from "@/components/marketing/page-hero"
import { StepCard } from "@/components/marketing/step-card"
import { Button } from "@/components/ui/button"
import { buildOpenGraph } from "@/config/open-graph"

import { BrowserBadges } from "./browser-badges"

export const metadata: Metadata = {
    title: "Browser Extension",
    description:
        "Manage private email aliases and encrypted drops directly from your browser. One-click alias generation, drop management, QR sharing, and keyboard shortcuts.",
    openGraph: buildOpenGraph({
        title: "anon.li Browser Extension - Privacy in Your Browser",
        description:
            "Manage private email aliases and encrypted drops directly from your browser. One-click alias generation, drop management, QR sharing, and keyboard shortcuts.",
        url: "https://anon.li/extension",
    }),
    alternates: {
        canonical: "https://anon.li/extension",
    },
}

export default function ExtensionPage() {
    return (
        <>
            {/* Hero */}
            <div id="hero">
                <PageHero
                    background="right"
                    badge={<MarketingBadge>New: Browser Extension</MarketingBadge>}
                    title="Create an alias on any signup form."
                    subtitle="Manage aliases and drops directly from any website. One-click alias generation, drop management, and more."
                >
                    <BrowserBadges />
                    <div className="flex flex-wrap justify-center gap-x-12 gap-y-6 pt-12 text-xs font-medium tracking-widest text-muted-foreground/80 uppercase">
                        <div className="flex items-center gap-3">
                            <CheckCircle2 className="h-4 w-4 text-primary" />
                            <span>Firefox + Chrome install</span>
                        </div>
                        <div className="flex items-center gap-3">
                            <CheckCircle2 className="h-4 w-4 text-primary" />
                            <span>Open Source</span>
                        </div>
                        <div className="flex items-center gap-3">
                            <CheckCircle2 className="h-4 w-4 text-primary" />
                            <span>Keyboard-First</span>
                        </div>
                    </div>
                </PageHero>
            </div>

            {/* Features */}
            <section className="w-full border-t border-border/40 bg-background py-20">
                <div className="relative z-10 container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                            What it does in the browser
                        </h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            Generate aliases, manage drops, and share — without leaving the page.
                        </p>
                    </div>

                    <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2 lg:grid-cols-3">
                        <FeatureCard
                            icon={<Mail className="h-6 w-6" />}
                            title="One-Click Aliases"
                            description="Auto-detects email fields on any website. Generate and fill aliases with a single click."
                        />
                        <FeatureCard
                            icon={<FileUp className="h-6 w-6" />}
                            title="Drop Management"
                            description="View, toggle, share, and delete your encrypted drops. Copy URLs with decryption keys included."
                        />
                        <FeatureCard
                            icon={<QrCode className="h-6 w-6" />}
                            title="QR Code Sharing"
                            description="Generate QR codes for any drop link instantly. Share encrypted files without typing URLs."
                        />
                        <FeatureCard
                            icon={<Keyboard className="h-6 w-6" />}
                            title="Keyboard Shortcuts"
                            description="Full keyboard navigation. Press / to search, j/k to navigate, n to create."
                        />
                        <FeatureCard
                            icon={<Key className="h-6 w-6" />}
                            title="Vault Encryption"
                            description="All your encryption keys are stored in your encrypted vault, protected by your password."
                        />
                        <FeatureCard
                            icon={<MousePointerClick className="h-6 w-6" />}
                            title="Context Menus"
                            description="Right-click on any page to generate an alias. The page hostname is auto-filled as the label."
                        />
                    </div>
                </div>
            </section>

            {/* Keyboard Shortcuts Showcase */}
            <section className="w-full bg-secondary/20 py-20">
                <div className="container mx-auto px-6">
                    <div className="grid items-center gap-16 lg:grid-cols-2">
                        <div className="space-y-6">
                            <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                                Keyboard-first
                                <br />
                                design
                            </h2>
                            <p className="max-w-xl text-base leading-relaxed font-light text-muted-foreground md:text-lg">
                                Navigate your aliases and drops without touching the mouse. Every action has a shortcut,
                                every view is accessible from the keyboard.
                            </p>
                        </div>

                        <div className="overflow-x-auto rounded-2xl border border-border/60 bg-background p-8 shadow-lg">
                            <table className="w-full text-sm">
                                <tbody className="divide-y divide-border/40">
                                    <tr>
                                        <td className="py-3 pr-6">
                                            <kbd className="rounded-lg border border-border/60 bg-muted px-2.5 py-1 font-mono text-xs">
                                                1
                                            </kbd>{" "}
                                            <kbd className="rounded-lg border border-border/60 bg-muted px-2.5 py-1 font-mono text-xs">
                                                2
                                            </kbd>
                                        </td>
                                        <td className="py-3 text-muted-foreground">
                                            Switch between Aliases and Drops tabs
                                        </td>
                                    </tr>
                                    <tr>
                                        <td className="py-3 pr-6">
                                            <kbd className="rounded-lg border border-border/60 bg-muted px-2.5 py-1 font-mono text-xs">
                                                n
                                            </kbd>
                                        </td>
                                        <td className="py-3 text-muted-foreground">Create a new alias or drop</td>
                                    </tr>
                                    <tr>
                                        <td className="py-3 pr-6">
                                            <kbd className="rounded-lg border border-border/60 bg-muted px-2.5 py-1 font-mono text-xs">
                                                /
                                            </kbd>
                                        </td>
                                        <td className="py-3 text-muted-foreground">Focus the search bar</td>
                                    </tr>
                                    <tr>
                                        <td className="py-3 pr-6">
                                            <kbd className="rounded-lg border border-border/60 bg-muted px-2.5 py-1 font-mono text-xs">
                                                j
                                            </kbd>{" "}
                                            <kbd className="rounded-lg border border-border/60 bg-muted px-2.5 py-1 font-mono text-xs">
                                                k
                                            </kbd>
                                        </td>
                                        <td className="py-3 text-muted-foreground">
                                            Navigate up and down through items
                                        </td>
                                    </tr>
                                    <tr>
                                        <td className="py-3 pr-6">
                                            <kbd className="rounded-lg border border-border/60 bg-muted px-2.5 py-1 font-mono text-xs">
                                                Enter
                                            </kbd>
                                        </td>
                                        <td className="py-3 text-muted-foreground">
                                            Copy the selected alias or drop URL
                                        </td>
                                    </tr>
                                    <tr>
                                        <td className="py-3 pr-6">
                                            <kbd className="rounded-lg border border-border/60 bg-muted px-2.5 py-1 font-mono text-xs">
                                                ?
                                            </kbd>
                                        </td>
                                        <td className="py-3 text-muted-foreground">Show keyboard shortcuts help</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </section>

            {/* How It Works */}
            <section className="border-t border-border/40 bg-background py-20">
                <div className="container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                            Install and connect
                        </h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            Add it from the store, paste your API key, and start generating aliases.
                        </p>
                    </div>

                    <div className="relative grid gap-16 md:grid-cols-3">
                        <div className="absolute top-8 right-[20%] left-[20%] z-0 hidden h-px bg-border md:block" />

                        <StepCard
                            number="1"
                            icon={<Download className="h-6 w-6" />}
                            title="Install"
                            description="Install from Firefox Add-ons or Chrome Web Store today."
                        />
                        <StepCard
                            number="2"
                            icon={<Key className="h-6 w-6" />}
                            title="Connect"
                            description="Enter your API key in the extension settings. Test the connection and you're ready to go."
                        />
                        <StepCard
                            number="3"
                            icon={<Puzzle className="h-6 w-6" />}
                            title="Use"
                            description="Generate aliases on any site, manage drops, share via QR codes."
                        />
                    </div>
                </div>
            </section>

            {/* CTA */}
            <CtaBanner
                title="Ready to browse privately?"
                description="Install the extension and take your privacy with you everywhere you browse."
            >
                <div className="flex flex-col justify-center gap-4 pt-4 sm:flex-row">
                    <Button
                        asChild
                        size="lg"
                        variant="secondary"
                        className="rounded-full border-none bg-background px-8 font-medium text-foreground transition-colors hover:bg-secondary"
                    >
                        <a href="#hero">Add to Browser</a>
                    </Button>
                    <Button
                        asChild
                        size="lg"
                        variant="outline"
                        className="inline-flex items-center gap-2 rounded-full bg-background/80 px-8 font-medium text-foreground hover:bg-background/60"
                    >
                        <Link href="https://github.com/anondotli/extension" target="_blank" rel="noopener noreferrer">
                            View on GitHub
                            <ExternalLink className="h-4 w-4" />
                        </Link>
                    </Button>
                </div>
            </CtaBanner>

            {/* JSON-LD */}
            <script
                suppressHydrationWarning
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "SoftwareApplication",
                        name: "anon.li Browser Extension",
                        applicationCategory: "BrowserApplication",
                        operatingSystem: "Firefox",
                        offers: {
                            "@type": "Offer",
                            price: "0",
                            priceCurrency: "USD",
                        },
                        description:
                            "Browser extension for managing private email aliases and encrypted file drops. One-click alias generation, drop management, QR sharing, and keyboard shortcuts.",
                        url: "https://anon.li/extension",
                        softwareVersion: "latest",
                        author: {
                            "@type": "Organization",
                            name: "anon.li",
                            url: "https://anon.li",
                        },
                    }),
                }}
            />
        </>
    )
}
