import {
    ArrowRight,
    Mail,
    Key,
    Globe,
    Zap,
    Lock,
    EyeOff,
    HelpCircle,
    MessageSquareReply,
    Ban,
    Users,
    Fingerprint,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { CtaBanner } from "@/components/marketing/cta-banner"
import { FeatureCard } from "@/components/marketing/feature-card"
import { HomeCTA } from "@/components/marketing/home-cta"
import { MarketingBadge } from "@/components/marketing/marketing-badge"
import { PageHero } from "@/components/marketing/page-hero"
import { StepCard } from "@/components/marketing/step-card"
import { TrustIndicatorBar } from "@/components/marketing/trust-indicator-bar"
import { Button } from "@/components/ui/button"
import { buildOpenGraph } from "@/config/open-graph"
import { siteConfig } from "@/config/site"
import { getSession } from "@/lib/auth/session"

export const metadata: Metadata = {
    title: siteConfig.alias.metadata?.title,
    description: siteConfig.alias.description,
    openGraph: buildOpenGraph({
        title: siteConfig.alias.metadata?.title as string,
        description: siteConfig.alias.description,
        url: siteConfig.alias.url,
    }),
    alternates: {
        canonical: siteConfig.alias.url,
    },
}

export default async function AliasLandingPage() {
    const session = await getSession()

    return (
        <>
            <PageHero
                background="left"
                badge={<MarketingBadge href="/about">Open Source &amp; Private</MarketingBadge>}
                title={
                    <>
                        A new email for every signup.
                        <br className="hidden md:block" />
                        <span className="text-muted-foreground italic">Your real one stays private.</span>
                    </>
                }
                subtitle="Create private email aliases, forward to your real inbox, and reply safely without exposing your real address."
                actions={
                    <div className="flex w-full flex-row justify-center gap-3 sm:w-auto sm:gap-4">
                        <HomeCTA
                            user={session?.user}
                            size="lg"
                            className="w-auto flex-1 rounded-full bg-primary px-4 text-sm font-medium whitespace-nowrap text-primary-foreground shadow-lg shadow-primary/10 transition-all duration-200 hover:bg-primary/90 sm:flex-none sm:px-6 sm:text-base"
                        >
                            {session?.user ? "Go to Dashboard" : "Start for Free"}{" "}
                            {!session?.user && <ArrowRight className="ml-2 h-4 w-4" />}
                        </HomeCTA>
                        <Button
                            variant="outline"
                            size="lg"
                            asChild
                            className="w-auto flex-1 rounded-full border-primary/20 bg-background px-4 text-sm font-medium whitespace-nowrap transition-colors sm:flex-none sm:px-6 sm:text-base"
                        >
                            <Link href="#how-it-works">
                                How it works <HelpCircle className="ml-2 h-4 w-4 text-muted-foreground" />
                            </Link>
                        </Button>
                    </div>
                }
            >
                <TrustIndicatorBar product="alias" />
            </PageHero>

            <section id="features" className="relative w-full bg-secondary/30 py-20">
                <div className="relative z-10 container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                            Your inbox, your rules
                        </h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            Everything you need to keep your real email hidden from the world.
                        </p>
                    </div>
                    <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2 lg:grid-cols-4">
                        <FeatureCard
                            icon={<Mail className="h-6 w-6" />}
                            title="Private Aliases"
                            description="Generate a new address for every site. Keep your real email private and harder to correlate across services."
                        />
                        <FeatureCard
                            icon={<MessageSquareReply className="h-6 w-6" />}
                            title="Reply with Alias"
                            description="Reply to any forwarded email privately using your alias, so your real email is never exposed."
                        />
                        <FeatureCard
                            icon={<Users className="h-6 w-6" />}
                            title="Verified Recipients"
                            description="Forward aliases to verified inboxes, set a default destination, and route paid-plan aliases to multiple recipients."
                        />
                        <FeatureCard
                            icon={<Ban className="h-6 w-6" />}
                            title="Pause Spam Instantly"
                            description="Disable any alias with one click to stop receiving unwanted mail without touching your real inbox."
                        />
                        <FeatureCard
                            icon={<EyeOff className="h-6 w-6" />}
                            title="Tracking Pixel Removal"
                            description="Known tracking pixels and tracking parameters are stripped from forwarded HTML email before it reaches your inbox."
                        />
                        <FeatureCard
                            icon={<Key className="h-6 w-6" />}
                            title="PGP Forwarding"
                            description="Add a PGP key to a verified recipient to encrypt delivered copies before they reach your destination inbox."
                        />
                        <FeatureCard
                            icon={<Globe className="h-6 w-6" />}
                            title="Custom Domains"
                            description="Bring your own domain with DKIM signing for professional aliases like contact@brand.com."
                        />
                        <FeatureCard
                            icon={<Fingerprint className="h-6 w-6" />}
                            title="Encrypted Labels & Notes"
                            description="Organize aliases with vault-encrypted metadata readable only after your account is unlocked."
                        />
                    </div>
                </div>
            </section>

            <section id="how-it-works" className="border-t border-border/40 bg-background py-20">
                <div className="container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">How it works</h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            Three steps to keep your real address out of every signup.
                        </p>
                    </div>

                    <div className="relative grid gap-16 md:grid-cols-3">
                        {/* Line decoration */}
                        <div className="absolute top-8 right-[20%] left-[20%] z-0 hidden h-px bg-border md:block" />

                        <StepCard
                            number="1"
                            icon={<Zap className="h-6 w-6" />}
                            title="Create an Alias"
                            description="Generate a random or custom alias (e.g. alias@anon.li) in one click."
                        />
                        <StepCard
                            number="2"
                            icon={<EyeOff className="h-6 w-6" />}
                            title="Use it Online"
                            description="Use this alias when signing up for newsletters, apps, or shopping online."
                        />
                        <StepCard
                            number="3"
                            icon={<Lock className="h-6 w-6" />}
                            title="Stay Private"
                            description="We forward emails to your real inbox. Reply directly from your alias while keeping your real address hidden."
                        />
                    </div>
                </div>
            </section>

            {/* API Section */}
            <section className="bg-secondary/20 py-20">
                <div className="container mx-auto px-6">
                    <div className="mx-auto grid max-w-6xl items-center gap-12 md:grid-cols-2">
                        <div className="space-y-6">
                            <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                                Automate aliases when you need to
                            </h2>
                            <p className="text-base leading-relaxed font-light text-muted-foreground md:text-lg">
                                The core product stays simple, but API keys, CLI commands, browser extension workflows,
                                and MCP tools are available for teams and power users.
                            </p>
                            <div className="flex gap-4">
                                <Button asChild className="rounded-full">
                                    <Link href="/docs/api">API Documentation</Link>
                                </Button>
                                <Button variant="outline" asChild className="rounded-full">
                                    <Link href="/cli">View CLI</Link>
                                </Button>
                            </div>
                        </div>
                        <div className="overflow-x-auto rounded-2xl border border-border/50 bg-background p-6 font-mono text-sm">
                            <pre className="text-muted-foreground">
                                {`curl -X POST https://anon.li/api/v1/alias \\
  -H "Authorization: Bearer API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "format": "random_characters",
    "domain": "anon.li"
  }'`}
                            </pre>
                        </div>
                    </div>
                </div>
            </section>

            <CtaBanner
                title="Ready to stop tracking pixels?"
                description="Free to start. Keep your real inbox to yourself."
            >
                <div className="flex justify-center gap-3 pt-4">
                    <HomeCTA
                        user={session?.user}
                        size="lg"
                        variant="secondary"
                        className="rounded-full border-none bg-background px-8 font-medium text-foreground transition-colors hover:bg-secondary"
                    >
                        {session?.user ? "Go to Dashboard" : "Get Started for Free"}
                    </HomeCTA>
                    <Button
                        asChild
                        size="lg"
                        variant="ghost"
                        className="rounded-full bg-background/80 px-8 font-medium text-foreground hover:bg-secondary/70"
                    >
                        <Link href="/pricing?alias">View Pricing</Link>
                    </Button>
                </div>
            </CtaBanner>

            <script
                suppressHydrationWarning
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "SoftwareApplication",
                        name: "anon.li Email Aliases",
                        applicationCategory: "PrivacySecurityApplication",
                        operatingSystem: "Web",
                        offers: {
                            "@type": "Offer",
                            price: "0",
                            priceCurrency: "USD",
                        },
                        description: "Protect your identity with private email aliases.",
                    }),
                }}
            />
        </>
    )
}
