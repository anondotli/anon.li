import {
    Lock,
    Timer,
    UserX,
    Link as LinkIcon,
    Shield,
    Zap,
    Cloud,
    KeyRound,
    Globe,
    ArrowRight,
    Sparkles,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { GuestUploader } from "@/components/drop/guest-uploader"
import { CtaBanner } from "@/components/marketing/cta-banner"
import { FeatureCard } from "@/components/marketing/feature-card"
import { GlowBackground } from "@/components/marketing/glow-background"
import { MarketingBadge } from "@/components/marketing/marketing-badge"
import { StepCard } from "@/components/marketing/step-card"
import { TrustIndicatorBar } from "@/components/marketing/trust-indicator-bar"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { buildOpenGraph } from "@/config/open-graph"
import { GUEST_MAX_DROP_BYTES, GUEST_MAX_FILES_PER_DROP, PLAN_ENTITLEMENTS } from "@/config/plans"
import { siteConfig } from "@/config/site"
import { getSession } from "@/lib/auth/session"
import { formatBytes } from "@/lib/format"

const PAGE_URL = `${siteConfig.default.url}/drop/upload`
const FILE_SIZE_LABEL = formatBytes(GUEST_MAX_DROP_BYTES)
const EXPIRY_DAYS = PLAN_ENTITLEMENTS.drop.guest.maxExpiryDays

export const metadata: Metadata = {
    title: "Send Files Anonymously - Free Encrypted File Transfer",
    description: `Upload and share files up to ${FILE_SIZE_LABEL} without an account. End-to-end encrypted in your browser, auto-deleted in ${EXPIRY_DAYS} days. No tracking, no email required. WeTransfer alternative with zero-knowledge encryption.`,
    keywords: [
        "send file anonymously",
        "encrypted file transfer",
        "no account file sharing",
        "end to end encrypted upload",
        "secure file sharing",
        "private file transfer",
        "wetransfer alternative",
        "send large files privately",
        "zero knowledge file sharing",
        "e2ee file upload",
    ],
    alternates: {
        canonical: PAGE_URL,
    },
    openGraph: buildOpenGraph({
        title: "Send Files Anonymously - Free Encrypted File Transfer",
        description: `End-to-end encrypted. No account. Up to ${FILE_SIZE_LABEL}, auto-deleted in ${EXPIRY_DAYS} days.`,
        url: PAGE_URL,
    }),
    twitter: {
        card: "summary_large_image",
        title: "Send Files Anonymously - End-to-End Encrypted",
        description: `No account required. Files up to ${FILE_SIZE_LABEL}, encrypted in your browser.`,
    },
    robots: {
        index: true,
        follow: true,
    },
}

const HOW_IT_WORKS = [
    {
        icon: <Cloud className="h-6 w-6" />,
        title: "Drop a file",
        description: `Select or drag any file up to ${FILE_SIZE_LABEL}. Up to ${GUEST_MAX_FILES_PER_DROP} files per drop, directly from your browser.`,
    },
    {
        icon: <KeyRound className="h-6 w-6" />,
        title: "Encrypt locally",
        description:
            "AES-256-GCM encrypts every chunk before upload. The server never sees your plaintext or the decryption key.",
    },
    {
        icon: <LinkIcon className="h-6 w-6" />,
        title: "Share the link",
        description:
            "The decryption key rides in the URL fragment - only whoever you send the link to can open the file.",
    },
] as const

const FEATURES = [
    {
        icon: <Lock className="h-6 w-6" />,
        title: "Zero-knowledge by default",
        description:
            "Files are encrypted client-side with AES-256-GCM. We store only ciphertext and minimal metadata - never your decryption key.",
    },
    {
        icon: <UserX className="h-6 w-6" />,
        title: "No account, no email",
        description: "No sign-up, no verification, no email address. Drop the file, copy the link, walk away.",
    },
    {
        icon: <Timer className="h-6 w-6" />,
        title: `Auto-delete in ${EXPIRY_DAYS} days`,
        description:
            "Uploads expire automatically. Set a shorter window or cap the number of downloads to tighten the blast radius.",
    },
    {
        icon: <Shield className="h-6 w-6" />,
        title: "Open, auditable crypto",
        description:
            "Built on the browser's WebCrypto API. The protocol and implementation are publicly documented and inspectable.",
    },
    {
        icon: <Zap className="h-6 w-6" />,
        title: "Reliable multipart uploads",
        description:
            "Bounded, parallel chunk uploads via short-lived URLs. Encrypted bytes go straight to private object storage - never through our app server.",
    },
    {
        icon: <Globe className="h-6 w-6" />,
        title: "No app required",
        description:
            "Send and receive in a modern browser on any major OS. No native app, extension, or plugin is required.",
    },
] as const

const FAQ = [
    {
        q: "How do I send a file without signing up?",
        a: "Drop a file on this page, wait for it to encrypt and upload, then copy the share link. You can send that link over any channel - email, Signal, a QR code. The recipient clicks the link and downloads directly, no account needed on either side.",
    },
    {
        q: "Is the file actually encrypted before it leaves my browser?",
        a: "Yes. anon.li Drop uses WebCrypto AES-256-GCM to encrypt every chunk locally before upload. The decryption key is generated inside your browser and appended to the share link as a URL fragment - browsers never send URL fragments to the server.",
    },
    {
        q: "What's the maximum file size without an account?",
        a: `Guest uploads support files up to ${FILE_SIZE_LABEL}, with a cap of ${GUEST_MAX_FILES_PER_DROP} files per drop. Free accounts extend the per-file limit to 5 GB, and paid plans go higher still.`,
    },
    {
        q: "How long are files stored?",
        a: `Guest drops auto-delete after ${EXPIRY_DAYS} days. You can choose a shorter expiry or set a maximum download count at upload time. Once expired or fully downloaded, the encrypted bytes are purged from object storage.`,
    },
    {
        q: "Can anon.li read my files?",
        a: "No. The server stores only encrypted ciphertext, an initialization vector, and minimal metadata like size and chunk count. It never receives the decryption key - so staff, subpoenas, or a database breach cannot recover the plaintext.",
    },
    {
        q: "Is anon.li a WeTransfer alternative?",
        a: "Yes - with one critical difference. WeTransfer and Dropbox Transfer can see and scan the files you upload; anon.li cannot. Client-side end-to-end encryption makes the file contents mathematically inaccessible to us.",
    },
    {
        q: "What happens if I lose the link?",
        a: "The decryption key lives only in the link's URL fragment. If the link is lost, the file cannot be recovered - not by you, not by us. Treat the link like a password.",
    },
    {
        q: "Do you log IP addresses or track uploads?",
        a: "We don't store the uploader's IP address, and guest drops have no user record at all. Rate limits use your IP address for a short time to prevent abuse. Each download is logged with the time, the browser, and a one-way hash of the visitor's IP address, never the address itself. That log is deleted with the drop.",
    },
]

export default async function UploadCompatibilityPage() {
    const session = await getSession()

    if (session?.user?.id) {
        redirect("/dashboard/drop")
    }

    const softwareSchema = {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: "anon.li Drop",
        applicationCategory: "SecurityApplication",
        operatingSystem: "Any (Web)",
        url: PAGE_URL,
        description: `Anonymous, end-to-end encrypted file sharing. Upload up to ${FILE_SIZE_LABEL} without an account.`,
        offers: {
            "@type": "Offer",
            price: "0",
            priceCurrency: "USD",
        },
        featureList: [
            "Client-side AES-256-GCM encryption",
            "No account required",
            `Files up to ${FILE_SIZE_LABEL}`,
            `${EXPIRY_DAYS}-day auto-delete`,
            "Download limits",
        ],
    }

    const howToSchema = {
        "@context": "https://schema.org",
        "@type": "HowTo",
        name: "How to send a file anonymously with end-to-end encryption",
        description: "Upload an encrypted file with anon.li Drop without creating an account.",
        totalTime: "PT2M",
        step: HOW_IT_WORKS.map((s, i) => ({
            "@type": "HowToStep",
            position: i + 1,
            name: s.title,
            text: s.description,
        })),
    }

    const faqSchema = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: FAQ.map((item) => ({
            "@type": "Question",
            name: item.q,
            acceptedAnswer: {
                "@type": "Answer",
                text: item.a,
            },
        })),
    }

    return (
        <>
            {/* Hero + uploader */}
            <section className="relative w-full overflow-hidden py-12 md:py-20 lg:py-24">
                <GlowBackground variant="left" />

                <div className="relative z-10 container mx-auto px-6">
                    <div className="flex flex-col items-center space-y-5 text-center duration-700 animate-in fade-in">
                        <MarketingBadge>No account &middot; encrypted in your browser</MarketingBadge>

                        <div className="mx-auto w-full max-w-4xl space-y-6">
                            <h1 className="font-serif text-4xl font-medium tracking-tight text-primary sm:text-5xl md:text-6xl lg:text-7xl">
                                Send a file, anonymously.
                            </h1>
                            <p className="mx-auto max-w-2xl leading-relaxed font-light text-muted-foreground md:text-lg lg:text-xl">
                                Upload up to {FILE_SIZE_LABEL}, encrypted in your browser before it ever leaves. Share
                                the link - the key goes with it, and only the people you send it to can open the file.
                            </p>
                        </div>

                        <div className="w-full max-w-2xl pt-6">
                            <GuestUploader />
                        </div>

                        <p className="pt-2 text-xs text-muted-foreground">
                            Need more than {FILE_SIZE_LABEL}?{" "}
                            <Link href="/register" className="font-medium text-primary hover:underline">
                                Create a free account
                            </Link>{" "}
                            for files up to 5 GB and a dashboard of your drops.
                        </p>

                        <div className="pt-10">
                            <TrustIndicatorBar product="drop" />
                        </div>
                    </div>
                </div>
            </section>

            {/* Features */}
            <section id="features" className="relative w-full bg-secondary/30 py-20">
                <div className="relative z-10 container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                            Private by design
                        </h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            A private, encrypted alternative to WeTransfer, Dropbox Transfer, and Google Drive share
                            links.
                        </p>
                    </div>
                    <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2 lg:grid-cols-3">
                        {FEATURES.map((feature) => (
                            <FeatureCard
                                key={feature.title}
                                icon={feature.icon}
                                title={feature.title}
                                description={feature.description}
                            />
                        ))}
                    </div>
                </div>
            </section>

            {/* How it works */}
            <section id="how-it-works" className="border-t border-border/40 bg-background py-20">
                <div className="container mx-auto px-6">
                    <div className="mb-14 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">How it works</h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            Three steps. No signup, no server that can read your data.
                        </p>
                    </div>

                    <div className="relative mx-auto grid max-w-5xl gap-16 md:grid-cols-3">
                        <div className="absolute top-8 right-[20%] left-[20%] z-0 hidden h-px bg-border md:block" />
                        {HOW_IT_WORKS.map((step, i) => (
                            <StepCard
                                key={step.title}
                                number={String(i + 1)}
                                icon={step.icon}
                                title={step.title}
                                description={step.description}
                            />
                        ))}
                    </div>
                </div>
            </section>

            {/* FAQ */}
            <section className="bg-secondary/20 py-20">
                <div className="container mx-auto px-6">
                    <div className="mb-12 space-y-4 text-center">
                        <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">Frequently asked</h2>
                        <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                            Short, specific answers to what people ask before they upload.
                        </p>
                    </div>

                    <div className="mx-auto max-w-3xl">
                        <Accordion type="single" collapsible className="space-y-3">
                            {FAQ.map((item, i) => (
                                <AccordionItem
                                    key={item.q}
                                    value={`faq-${i}`}
                                    className="rounded-xl border border-border/60 bg-background px-5 data-[state=open]:border-primary/20"
                                >
                                    <AccordionTrigger className="text-left text-base font-medium hover:no-underline">
                                        {item.q}
                                    </AccordionTrigger>
                                    <AccordionContent className="leading-relaxed font-light text-muted-foreground">
                                        {item.a}
                                    </AccordionContent>
                                </AccordionItem>
                            ))}
                        </Accordion>

                        <p className="mt-10 text-center text-sm text-muted-foreground">
                            More questions?{" "}
                            <Link href="/faq" className="font-medium text-primary hover:underline">
                                Visit the full FAQ
                            </Link>
                            {" or "}
                            <Link href="/security" className="font-medium text-primary hover:underline">
                                read the security architecture
                            </Link>
                            .
                        </p>
                    </div>
                </div>
            </section>

            {/* CTA */}
            <CtaBanner
                title="Want larger files and a dashboard?"
                description={
                    <>
                        Free accounts get 5 GB uploads, {PLAN_ENTITLEMENTS.drop.free.maxExpiryDays}-day expiry, email
                        aliases, and a dashboard of your drops. Still free forever.
                    </>
                }
            >
                <div className="flex flex-col justify-center gap-3 pt-4 sm:flex-row">
                    <Button
                        asChild
                        size="lg"
                        variant="secondary"
                        className="rounded-full border-none bg-background px-8 font-medium text-foreground transition-colors hover:bg-secondary"
                    >
                        <Link href="/register">
                            Create a free account <ArrowRight className="ml-2 h-4 w-4" />
                        </Link>
                    </Button>
                    <Button
                        asChild
                        size="lg"
                        variant="outline"
                        className="rounded-full bg-background/80 px-8 font-medium text-foreground hover:bg-secondary/70"
                    >
                        <Link href="/pricing?drop">
                            See pricing <Sparkles className="ml-2 h-4 w-4" />
                        </Link>
                    </Button>
                </div>
            </CtaBanner>

            <script
                suppressHydrationWarning
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareSchema) }}
            />
            <script
                suppressHydrationWarning
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(howToSchema) }}
            />
            <script
                suppressHydrationWarning
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
            />
        </>
    )
}
