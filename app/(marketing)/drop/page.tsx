import {
    Upload,
    Lock,
    Download,
    Clock,
    CheckCircle2,
    FileKey,
    Sparkles,
    KeyRound,
    Link2Off,
    FileText,
    ShieldCheck,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { CtaBanner } from "@/components/marketing/cta-banner"
import { FeatureCard } from "@/components/marketing/feature-card"
import { MarketingBadge } from "@/components/marketing/marketing-badge"
import { PageHero } from "@/components/marketing/page-hero"
import { StepCard } from "@/components/marketing/step-card"
import { TrustIndicatorBar } from "@/components/marketing/trust-indicator-bar"
import { Icons } from "@/components/shared/icons"
import { Button } from "@/components/ui/button"
import { DROP_PRO_LIMIT_LABELS } from "@/config/features"
import { buildOpenGraph } from "@/config/open-graph"
import { siteConfig } from "@/config/site"

export const metadata: Metadata = {
    title: siteConfig.drop.metadata?.title,
    description: siteConfig.drop.description,
    openGraph: buildOpenGraph({
        title: siteConfig.drop.metadata?.title as string,
        description: siteConfig.drop.description,
        url: siteConfig.drop.url,
    }),
    alternates: {
        canonical: siteConfig.drop.url,
    },
}

export default function DropProductPage() {
    return (
        <>
            <PageHero
                background="right"
                badge={
                    <MarketingBadge href="/blog/introduction">
                        Introducing anon.li <span className="font-serif">Drop</span>
                    </MarketingBadge>
                }
                title={
                    <>
                        Send any file.
                        <br className="hidden md:block" />
                        <span className="text-muted-foreground italic">Only the recipient can open it.</span>
                    </>
                }
                subtitle={
                    <>
                        End-to-end encrypted file sharing for transfers up to {DROP_PRO_LIMIT_LABELS.maxFileSizeValue}.
                        We can&apos;t see your files, only people with the full link can decrypt them.
                    </>
                }
                actions={
                    <div className="flex w-full flex-row justify-center gap-3 sm:w-auto sm:gap-4">
                        <Button
                            asChild
                            size="lg"
                            className="w-auto flex-1 rounded-full bg-primary px-4 text-sm font-medium whitespace-nowrap text-primary-foreground shadow-lg shadow-primary/10 transition-all duration-200 hover:bg-primary/90 sm:flex-none sm:px-6 sm:text-base"
                        >
                            <Link href="/drop/upload">
                                Upload Now <Upload className="ml-2 h-4 w-4" />
                            </Link>
                        </Button>
                        <Button
                            variant="outline"
                            size="lg"
                            asChild
                            className="w-auto flex-1 rounded-full border-primary/20 bg-background px-4 text-sm font-medium whitespace-nowrap transition-colors sm:flex-none sm:px-6 sm:text-base"
                        >
                            <Link href="/pricing?drop">
                                Check Pricing <Sparkles className="ml-2 h-4 w-4 text-muted-foreground" />
                            </Link>
                        </Button>
                    </div>
                }
            >
                <TrustIndicatorBar product="drop" />
            </PageHero>

            <section id="features" className="relative w-full bg-secondary/30 py-20">
                <div className="relative z-10 container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                            Built for privacy
                        </h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            Encryption happens in your browser, before anything leaves your device.
                        </p>
                    </div>
                    <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2 lg:grid-cols-4">
                        <FeatureCard
                            icon={<Lock className="h-6 w-6" />}
                            title="True E2E Encryption"
                            description="AES-256-GCM encryption happens in your browser. We never see your decryption keys or file contents."
                        />
                        <FeatureCard
                            icon={<FileText className="h-6 w-6" />}
                            title="Encrypted Filenames"
                            description="File names and optional drop titles are encrypted alongside file contents before upload."
                        />
                        <FeatureCard
                            icon={<Upload className="h-6 w-6" />}
                            title={`Up to ${DROP_PRO_LIMIT_LABELS.maxFileSizeValue} Per Transfer`}
                            description="Send multiple files in one drop with bounded, parallel multipart uploads. Every chunk is encrypted in your browser first."
                        />
                        <FeatureCard
                            icon={<Download className="h-6 w-6" />}
                            title="No Account to Download"
                            description="Recipients open the link and decrypt in their browser without creating an anon.li account."
                        />
                        <FeatureCard
                            icon={<KeyRound className="h-6 w-6" />}
                            title="Password Protection"
                            description="Set your own password for an extra layer of protection. Recipients need both the link and password to decrypt."
                        />
                        <FeatureCard
                            icon={<Clock className="h-6 w-6" />}
                            title="Expiry & Download Limits"
                            description="Auto-delete after a chosen expiry or after the download cap is reached."
                        />
                        <FeatureCard
                            icon={<Link2Off className="h-6 w-6" />}
                            title="Link Controls & QR Sharing"
                            description="Disable or re-enable links, copy secure share URLs, and generate QR codes from the dashboard."
                        />
                        <FeatureCard
                            icon={<ShieldCheck className="h-6 w-6" />}
                            title="Vault Key Recovery"
                            description="Wrapped owner keys let your dashboard recover share links after upload without giving us plaintext keys."
                        />
                    </div>
                </div>
            </section>

            <section id="how-it-works" className="border-t border-border/40 bg-background py-20">
                <div className="container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">How it works</h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            Three steps from drag-and-drop to a private link.
                        </p>
                    </div>

                    <div className="relative grid gap-16 md:grid-cols-3">
                        {/* Line decoration */}
                        <div className="absolute top-8 right-[20%] left-[20%] z-0 hidden h-px bg-border md:block" />

                        <StepCard
                            number="1"
                            icon={<Upload className="h-6 w-6" />}
                            title="Select Files"
                            description="Drop files into your browser. Each chunk is encrypted on your device immediately before it uploads."
                        />
                        <StepCard
                            number="2"
                            icon={<FileKey className="h-6 w-6" />}
                            title="Get a Link"
                            description="Receive a unique link with the encryption key embedded. Only you and your recipient can access it."
                        />
                        <StepCard
                            number="3"
                            icon={<Download className="h-6 w-6" />}
                            title="Share Securely"
                            description="Send the link to anyone. Files decrypt in their browser - we never see the contents."
                        />
                    </div>
                </div>
            </section>

            {/* Comparison Section */}
            <section className="bg-secondary/20 py-20">
                <div className="container mx-auto px-6">
                    <div className="mb-12 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">Why anon.li?</h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            Unlike WeTransfer and Dropbox, we can&apos;t see your files - ever.
                        </p>
                    </div>

                    <div className="mx-auto max-w-4xl overflow-x-auto pb-6">
                        <div className="grid min-w-[600px] grid-cols-4 gap-3 text-sm">
                            <div className="col-span-1"></div>
                            <div className="flex items-center justify-center gap-2 p-4 text-center font-medium">
                                <span className="rounded-lg bg-primary/10 p-1.5">
                                    <Icons.logo className="h-4 w-4 text-primary" />
                                </span>
                                <span>anon.li</span>
                            </div>
                            <div className="flex items-center justify-center p-4 text-center font-medium text-muted-foreground">
                                WeTransfer
                            </div>
                            <div className="flex items-center justify-center p-4 text-center font-medium text-muted-foreground">
                                Dropbox
                            </div>

                            <ComparisonRow feature="E2E Encryption" wetransfer={false} dropbox={false} />
                            <ComparisonRow feature="Zero Knowledge" wetransfer={false} dropbox={false} />
                            <ComparisonRow feature="Free Account" wetransfer={true} dropbox={true} />
                            <ComparisonRow feature="Open Source Encryption" wetransfer={false} dropbox={false} />
                            <ComparisonRow feature="Download Limits" wetransfer={false} dropbox={false} />
                            <ComparisonRow feature="No Tracking/Ads" wetransfer={false} dropbox={true} />
                            <ComparisonRow feature="Auto Delete" wetransfer={true} dropbox={false} />
                            <ComparisonRow feature="GDPR Compliant" wetransfer={true} dropbox={true} />
                        </div>
                    </div>
                    <p className="text-center text-sm text-muted-foreground">
                        Details and sources:{" "}
                        <Link href="/compare/wetransfer" className="font-medium text-primary hover:underline">
                            anon.li vs WeTransfer
                        </Link>
                        {" and "}
                        <Link href="/compare/dropbox" className="font-medium text-primary hover:underline">
                            anon.li vs Dropbox
                        </Link>
                    </p>
                </div>
            </section>

            <CtaBanner
                title="Ready to share files privately?"
                description="Sign up for free and start sharing in seconds."
            >
                <div className="flex flex-col justify-center gap-3 pt-4 sm:flex-row">
                    <Button
                        asChild
                        size="lg"
                        variant="secondary"
                        className="rounded-full border-none bg-background px-8 font-medium text-foreground transition-colors hover:bg-secondary"
                    >
                        <Link href="/drop/upload">
                            Upload Now <Upload className="ml-2 h-4 w-4" />
                        </Link>
                    </Button>
                    <Button
                        asChild
                        size="lg"
                        variant="outline"
                        className="rounded-full bg-background/80 px-8 font-medium text-foreground hover:bg-secondary/70"
                    >
                        <Link href="/pricing?drop">View Pricing</Link>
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
                        name: "anon.li Drop",
                        applicationCategory: "UtilitiesApplication",
                        operatingSystem: "Web",
                        offers: {
                            "@type": "Offer",
                            price: "0",
                            priceCurrency: "USD",
                        },
                        description: "End-to-end encrypted file sharing with zero knowledge.",
                    }),
                }}
            />
        </>
    )
}

function ComparisonRow({ feature, wetransfer, dropbox }: { feature: string; wetransfer: boolean; dropbox: boolean }) {
    return (
        <>
            <div className="rounded-l-lg bg-muted/50 p-3 font-medium">{feature}</div>
            <div className="relative bg-primary/5 p-3 text-center">
                <ComparisonMark value className="text-primary" />
            </div>
            <div className="relative bg-muted/30 p-3 text-center">
                <ComparisonMark value={wetransfer} className="text-muted-foreground" />
            </div>
            <div className="relative rounded-r-lg bg-muted/30 p-3 text-center">
                <ComparisonMark value={dropbox} className="text-muted-foreground" />
            </div>
        </>
    )
}

// Cells are `relative` so the hidden text scrolls with the table instead of
// widening the page on phones.
function ComparisonMark({ value, className }: { value: boolean; className: string }) {
    return value ? (
        <>
            <CheckCircle2 className={`mx-auto h-5 w-5 ${className}`} />
            <span className="sr-only">Yes</span>
        </>
    ) : (
        <>
            <span aria-hidden className="text-muted-foreground">
                -
            </span>
            <span className="sr-only">No</span>
        </>
    )
}
