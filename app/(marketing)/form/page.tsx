import {
    Lock,
    ClipboardList,
    ShieldCheck,
    KeyRound,
    FileJson,
    UsersRound,
    Mail,
    FileUp,
    LayoutList,
    Sparkles,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { CtaBanner } from "@/components/marketing/cta-banner"
import { FeatureCard } from "@/components/marketing/feature-card"
import { HeroTrustBar } from "@/components/marketing/hero-trust-bar"
import { MarketingBadge } from "@/components/marketing/marketing-badge"
import { PageHero } from "@/components/marketing/page-hero"
import { StepCard } from "@/components/marketing/step-card"
import { Button } from "@/components/ui/button"
import { buildOpenGraph } from "@/config/open-graph"
import { siteConfig } from "@/config/site"

export const metadata: Metadata = {
    title: siteConfig.form.metadata?.title,
    description: siteConfig.form.description,
    openGraph: buildOpenGraph({
        title: siteConfig.form.metadata?.title as string,
        description: siteConfig.form.description,
        url: siteConfig.form.url,
    }),
    alternates: {
        canonical: siteConfig.form.url,
    },
}

export default function FormProductPage() {
    return (
        <>
            <PageHero
                background="minimal"
                badge={
                    <MarketingBadge>
                        Introducing anon.li <span className="font-serif">Form</span>
                    </MarketingBadge>
                }
                title={
                    <>
                        Collect responses.
                        <br className="hidden md:block" />
                        <span className="text-muted-foreground italic">Only you can read them.</span>
                    </>
                }
                subtitle="End-to-end encrypted forms for whistleblowing, patient intake, legal contact & anything confidential. Only you can decrypt submissions."
                actions={
                    <div className="flex w-full flex-row justify-center gap-3 sm:w-auto sm:gap-4">
                        <Button
                            asChild
                            size="lg"
                            className="flex-1 rounded-full px-6 font-medium shadow-lg shadow-primary/10 sm:flex-none"
                        >
                            <Link href="/dashboard/form/new">
                                Create a form <ClipboardList className="ml-2 h-4 w-4" />
                            </Link>
                        </Button>
                        <Button
                            variant="outline"
                            size="lg"
                            asChild
                            className="flex-1 rounded-full border-primary/20 bg-background px-6 font-medium sm:flex-none"
                        >
                            <Link href="/pricing?form">
                                Check pricing <Sparkles className="ml-2 h-4 w-4 text-muted-foreground" />
                            </Link>
                        </Button>
                    </div>
                }
            >
                <HeroTrustBar
                    items={[{ label: "End-to-End Encrypted" }, { label: "Zero-Knowledge" }, { label: "Open Source" }]}
                />
            </PageHero>

            <section id="use-cases" className="w-full bg-secondary/30 py-20">
                <div className="container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                            Built for sensitive intake
                        </h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            When a Google Form would betray trust, anon.li Form keeps responses encrypted end-to-end.
                        </p>
                    </div>
                    <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2 lg:grid-cols-4">
                        <FeatureCard
                            icon={<ShieldCheck className="h-6 w-6" />}
                            title="Whistleblowing"
                            description="Run an anonymous tip line where only your ethics team can decrypt incoming reports."
                        />
                        <FeatureCard
                            icon={<UsersRound className="h-6 w-6" />}
                            title="Patient intake"
                            description="Clinics collect PHI without a third party seeing medical history in clear text."
                        />
                        <FeatureCard
                            icon={<Mail className="h-6 w-6" />}
                            title="Legal contact"
                            description="Let clients describe their situation encrypted in their browser before it reaches you."
                        />
                        <FeatureCard
                            icon={<ClipboardList className="h-6 w-6" />}
                            title="Confidential applications"
                            description="HR forms, grant applications, and research surveys that should never sit in plaintext."
                        />
                    </div>
                </div>
            </section>

            <section id="features" className="border-t border-border/40 bg-background py-20">
                <div className="container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                            Every response, encrypted
                        </h2>
                    </div>
                    <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2 lg:grid-cols-3">
                        <FeatureCard
                            icon={<Lock className="h-6 w-6" />}
                            title="Per-form keypair"
                            description="Each form gets its own P-256 keypair. The private half never leaves your vault unwrapped."
                        />
                        <FeatureCard
                            icon={<KeyRound className="h-6 w-6" />}
                            title="Hybrid encryption"
                            description="Submitters derive a shared secret with your public key, then encrypt answers with AES-256-GCM."
                        />
                        <FeatureCard
                            icon={<LayoutList className="h-6 w-6" />}
                            title="Block or JSON builder"
                            description="Drag blocks together - or paste a JSON schema. Share the same shape with your CLI and AI tools."
                        />
                        <FeatureCard
                            icon={<FileJson className="h-6 w-6" />}
                            title="Schema-first"
                            description="A versioned JSON schema defines your form. Developers and agents can author and diff it like code."
                        />
                        <FeatureCard
                            icon={<FileUp className="h-6 w-6" />}
                            title="File attachments"
                            description="Accept files per submission with owner-billed storage governed by the form plan."
                        />
                        <FeatureCard
                            icon={<Mail className="h-6 w-6" />}
                            title="Account email notifications"
                            description="Get an account-email alert on new submissions. We never include encrypted response content."
                        />
                    </div>
                </div>
            </section>

            <section id="how-it-works" className="border-t border-border/40 bg-secondary/20 py-20">
                <div className="container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">How it works</h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            A one-way channel from your submitters straight into your vault.
                        </p>
                    </div>
                    <div className="relative grid gap-16 md:grid-cols-3">
                        <div className="absolute top-8 right-[20%] left-[20%] z-0 hidden h-px bg-border md:block" />
                        <StepCard
                            number="1"
                            icon={<ClipboardList className="h-6 w-6" />}
                            title="Design the form"
                            description="Assemble fields visually or paste JSON. A form keypair is generated and wrapped in your vault."
                        />
                        <StepCard
                            number="2"
                            icon={<Lock className="h-6 w-6" />}
                            title="Share the link"
                            description="Submitters open /f/[id]. Their browser encrypts answers with your public key before anything leaves their device."
                        />
                        <StepCard
                            number="3"
                            icon={<KeyRound className="h-6 w-6" />}
                            title="Decrypt in your dashboard"
                            description="Unlock your vault to unwrap the private key and read the response. Our servers only ever see ciphertext."
                        />
                    </div>
                </div>
            </section>

            <CtaBanner
                title="Ready for your first encrypted form?"
                description="Sign up for free and publish a form in minutes."
            >
                <div className="flex flex-col justify-center gap-3 pt-4 sm:flex-row">
                    <Button
                        asChild
                        size="lg"
                        variant="secondary"
                        className="rounded-full bg-background px-8 font-medium text-foreground hover:bg-secondary"
                    >
                        <Link href="/register">Get started</Link>
                    </Button>
                    <Button
                        asChild
                        size="lg"
                        variant="outline"
                        className="rounded-full bg-background/80 px-8 font-medium text-foreground hover:bg-secondary/70"
                    >
                        <Link href="/pricing?form">View pricing</Link>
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
                        name: "anon.li Form",
                        applicationCategory: "BusinessApplication",
                        operatingSystem: "Web",
                        offers: {
                            "@type": "Offer",
                            price: "0",
                            priceCurrency: "USD",
                        },
                        description: "End-to-end encrypted forms for confidential intake.",
                    }),
                }}
            />
        </>
    )
}
