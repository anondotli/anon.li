import {
    Shield,
    Lock,
    Key,
    Eye,
    FileCode,
    ArrowRight,
    CheckCircle2,
    AlertTriangle,
    Code,
    DatabaseBackup,
    Info,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { ClaimCards } from "@/components/marketing/claim-cards"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { getClaimsByClass, getClaimsByIds } from "@/config/claims"
import { buildOpenGraph } from "@/config/open-graph"
import { siteConfig } from "@/config/site"

export const metadata: Metadata = {
    title: siteConfig.security.metadata?.title,
    description: siteConfig.security.metadata?.description,
    openGraph: buildOpenGraph({
        title: siteConfig.security.metadata?.title as string,
        description: siteConfig.security.metadata?.description as string,
        url: siteConfig.security.url,
    }),
    alternates: {
        canonical: siteConfig.security.url,
    },
}

export default function SecurityPage() {
    return (
        <div className="container max-w-4xl space-y-20 py-16 md:py-24">
            {/* Hero */}
            <section className="space-y-6 text-center">
                <div className="inline-flex items-center rounded-full border border-success/20 bg-success/10 px-4 py-1.5 text-sm">
                    <Shield className="mr-2 h-4 w-4 text-success" />
                    <span className="text-success">Security First Design</span>
                </div>
                <h1 className="font-serif text-4xl font-medium tracking-tight md:text-5xl lg:text-6xl">
                    Security You Can Verify
                </h1>
                <p className="mx-auto max-w-2xl text-lg leading-relaxed text-muted-foreground">
                    Our security posture is strongest where architecture removes trust entirely. Drop is designed so we
                    cannot access file plaintext or keys, vault-enabled accounts derive secrets client-side with
                    Argon2id, and Alias relies on a separate published forwarding stack built around transient routing,
                    reply-tokenized responses, and optional PGP for delivered copies.
                </p>
            </section>

            {/* Zero Knowledge */}
            <section className="space-y-8">
                <div className="space-y-4 text-center">
                    <h2 className="font-serif text-3xl font-medium">Trust Boundaries</h2>
                    <p className="mx-auto max-w-2xl text-muted-foreground">
                        Drop is zero-knowledge. Alias has a different trust model centered on forwarding rather than
                        mailbox hosting, with optional PGP for the delivered copy.
                    </p>
                </div>

                <div className="grid gap-6 md:grid-cols-2">
                    <Card className="border-border/40">
                        <CardHeader>
                            <div className="mb-2 w-fit rounded-xl bg-primary/10 p-3 text-primary">
                                <Lock className="h-6 w-6" />
                            </div>
                            <CardTitle>Drop Encryption</CardTitle>
                            <CardDescription>End-to-end encrypted file sharing</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3 text-sm text-muted-foreground">
                            <p>
                                • Files are encrypted <strong className="text-foreground">in your browser</strong>{" "}
                                before upload
                            </p>
                            <p>• AES-256-GCM encryption with a unique key per drop and a unique IV per file</p>
                            <p>• Keys are embedded in the URL fragment (never sent to our servers)</p>
                            <p>• Even filenames are encrypted</p>
                            <p>• Recipients decrypt in their browser</p>
                        </CardContent>
                    </Card>

                    <Card className="border-border/40">
                        <CardHeader>
                            <div className="mb-2 w-fit rounded-xl bg-primary/10 p-3 text-primary">
                                <Key className="h-6 w-6" />
                            </div>
                            <CardTitle>Alias Forwarding</CardTitle>
                            <CardDescription>Private email forwarding</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3 text-sm text-muted-foreground">
                            <p>• Aliases are disposable identities</p>
                            <p>• Mail is forwarded to your real inbox instead of stored in a hosted mailbox</p>
                            <p>• Optional PGP encryption for the delivered copy</p>
                            <p>
                                • Reply-by-alias uses tokenized <code className="text-foreground">@reply.anon.li</code>{" "}
                                addresses
                            </p>
                            <p>• Standard forwarding still requires transient server-side processing</p>
                            <p>• Your real email stays hidden</p>
                            <p>
                                • Alias labels and notes are being migrated into vault-backed encryption as users unlock
                            </p>
                        </CardContent>
                    </Card>

                    <Card id="two-factor-authentication-totp" className="scroll-mt-24 border-border/40">
                        <CardHeader>
                            <div className="mb-2 w-fit rounded-xl bg-primary/10 p-3 text-primary">
                                <Shield className="h-6 w-6" />
                            </div>
                            <CardTitle>Two-Factor Authentication</CardTitle>
                            <CardDescription>TOTP-based account protection</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3 text-sm text-muted-foreground">
                            <p>• Optional TOTP-based 2FA for all accounts</p>
                            <p>• Works with any authenticator app</p>
                            <p>• Backup codes for account recovery</p>
                            <p>• Password-backed sign-in for vault-enabled accounts</p>
                            <p>• Magic-link verification and recovery</p>
                        </CardContent>
                    </Card>

                    <Card className="border-border/40">
                        <CardHeader>
                            <div className="mb-2 w-fit rounded-xl bg-primary/10 p-3 text-primary">
                                <DatabaseBackup className="h-6 w-6" />
                            </div>
                            <CardTitle>Data Export & Account Deletion</CardTitle>
                            <CardDescription>Full control over your data</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3 text-sm text-muted-foreground">
                            <p>• Export a personal-workspace data summary in JSON</p>
                            <p>• Permanent account deletion on request</p>
                            <p>• Removes your aliases, drops, forms, and domains</p>
                            <p>• Live account data purged immediately on deletion</p>
                            <p>• Keeps a keyed hash of each deleted anon.li address, so nobody else can take it</p>
                            <p>• Self-service from your dashboard settings</p>
                        </CardContent>
                    </Card>
                </div>
            </section>

            {/* Encryption Details */}
            <section className="space-y-8 rounded-3xl bg-secondary/30 p-8 md:p-12">
                <h2 className="font-serif text-3xl font-medium">Cryptographic Standards</h2>
                <div className="grid gap-6 md:grid-cols-2">
                    <div className="space-y-4">
                        <h3 className="flex items-center gap-2 font-medium">
                            <CheckCircle2 className="h-5 w-5 text-green-600" />
                            What We Use
                        </h3>
                        <ul className="space-y-2 text-sm text-muted-foreground">
                            <li>
                                <strong className="text-foreground">AES-256-GCM</strong> - File encryption
                                (authenticated encryption)
                            </li>
                            <li>
                                <strong className="text-foreground">Argon2id</strong> - Client-side vault password
                                derivation and drop password wrapping
                            </li>
                            <li>
                                <strong className="text-foreground">Web Crypto API</strong> - Browser-native
                                cryptography
                            </li>
                            <li>
                                <strong className="text-foreground">RSA/PGP</strong> - Email encryption (optional)
                            </li>
                            <li>
                                <strong className="text-foreground">TLS</strong> - Transport encryption
                            </li>
                        </ul>
                    </div>
                    <div className="space-y-4">
                        <h3 className="flex items-center gap-2 font-medium">
                            <AlertTriangle className="h-5 w-5 text-amber-600" />
                            What We Avoid
                        </h3>
                        <ul className="space-y-2 text-sm text-muted-foreground">
                            <li>
                                <strong className="text-foreground">No custom crypto</strong> - We use proven standards
                                only
                            </li>
                            <li>
                                <strong className="text-foreground">No key escrow</strong> - We never hold copies of
                                your keys
                            </li>
                            <li>
                                <strong className="text-foreground">No server-side decryption for Drop</strong> - File
                                encryption and decryption happen client-side
                            </li>
                            <li>
                                <strong className="text-foreground">Minimal metadata</strong> - Logs limited to basic
                                routing data, auto-deleted after 7 days
                            </li>
                            <li>
                                <strong className="text-foreground">Cookie-free analytics only</strong> - Aggregate
                                analytics without advertising trackers
                            </li>
                        </ul>
                    </div>
                </div>
            </section>

            {/* How File Encryption Works */}
            <section className="space-y-8">
                <h2 className="text-center font-serif text-3xl font-medium">How File Encryption Works</h2>
                <div className="space-y-6">
                    <StepCard
                        number="1"
                        title="Key Generation"
                        description="When you upload a file, your browser generates a random 256-bit AES key using the Web Crypto API. This key never leaves your device unless you share the link."
                    />
                    <StepCard
                        number="2"
                        title="Client-Side Encryption"
                        description="Your file is split into chunks and encrypted with AES-256-GCM. The filename is also encrypted. All encryption happens in your browser - we only receive encrypted data."
                    />
                    <StepCard
                        number="3"
                        title="Secure Storage"
                        description="Encrypted chunks are uploaded to our storage. Without the key, this data is indistinguishable from random noise. We cannot decrypt it."
                    />
                    <StepCard
                        number="4"
                        title="Key in URL Fragment"
                        description="The encryption key is placed in the URL fragment (#). URL fragments are never sent to servers - they stay in the browser. Only people with the full link can decrypt."
                    />
                    <StepCard
                        number="5"
                        title="Recipient Decryption"
                        description="When someone opens your link, their browser extracts the key from the URL fragment, downloads the encrypted data, and decrypts it locally."
                    />
                </div>
            </section>

            {/* What We CAN'T Do */}
            <section className="space-y-8">
                <h2 className="text-center font-serif text-3xl font-medium">What We Cannot Do</h2>
                <p className="mx-auto max-w-2xl text-center text-muted-foreground">
                    Our architecture means there are things that are literally impossible for us, even if compelled.
                </p>
                <div className="grid gap-4 md:grid-cols-2">
                    <Card className="border-red-500/20 bg-red-500/5">
                        <CardContent className="flex gap-4 pt-6">
                            <Eye className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-500" />
                            <div>
                                <p className="font-medium">Read your files</p>
                                <p className="text-sm text-muted-foreground">
                                    Files are encrypted with keys we don&apos;t have
                                </p>
                            </div>
                        </CardContent>
                    </Card>
                    <Card className="border-red-500/20 bg-red-500/5">
                        <CardContent className="flex gap-4 pt-6">
                            <Eye className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-500" />
                            <div>
                                <p className="font-medium">See file names</p>
                                <p className="text-sm text-muted-foreground">Even filenames are encrypted</p>
                            </div>
                        </CardContent>
                    </Card>
                    <Card className="border-red-500/20 bg-red-500/5">
                        <CardContent className="flex gap-4 pt-6">
                            <Eye className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-500" />
                            <div>
                                <p className="font-medium">Read PGP-encrypted emails</p>
                                <p className="text-sm text-muted-foreground">Encrypted with your public key</p>
                            </div>
                        </CardContent>
                    </Card>
                    <Card className="border-red-500/20 bg-red-500/5">
                        <CardContent className="flex gap-4 pt-6">
                            <Eye className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-500" />
                            <div>
                                <p className="font-medium">Recover lost keys</p>
                                <p className="text-sm text-muted-foreground">No key escrow means no recovery</p>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </section>

            {/* Claim Transparency */}
            <ClaimTransparencySection />

            {/* Open Source */}
            <section className="space-y-8">
                <div className="space-y-4 text-center">
                    <div className="mx-auto w-fit rounded-2xl bg-primary/10 p-4 text-primary">
                        <Code className="h-8 w-8" />
                    </div>
                    <h2 className="font-serif text-3xl font-medium">Open Source Security</h2>
                    <p className="mx-auto max-w-2xl text-muted-foreground">
                        Don&apos;t trust us—verify us. Our public application code is open source on GitHub so
                        researchers can inspect the implementation directly. Hosted infrastructure and the separate mail
                        stack still need to be trusted and audited on their own terms.
                    </p>
                </div>
                <div className="flex flex-col justify-center gap-4 sm:flex-row">
                    <Button asChild size="lg" variant="outline" className="rounded-full">
                        <Link href="https://github.com/anondotli">
                            <FileCode className="mr-2 h-5 w-5" />
                            View on GitHub
                        </Link>
                    </Button>
                    <Button asChild size="lg" variant="outline" className="rounded-full">
                        <Link href="mailto:security@anon.li">
                            <Shield className="mr-2 h-5 w-5" />
                            Report a Vulnerability
                        </Link>
                    </Button>
                </div>
            </section>

            {/* CTA */}
            <section className="space-y-6 rounded-3xl bg-primary p-8 text-center text-primary-foreground md:p-12">
                <h2 className="font-serif text-3xl font-medium">Questions About Security?</h2>
                <p className="mx-auto max-w-xl opacity-90">
                    We&apos;re happy to explain our security architecture in detail and review specific trust-boundary
                    questions.
                </p>
                <div className="flex flex-col justify-center gap-4 sm:flex-row">
                    <Button asChild size="lg" variant="secondary" className="rounded-full">
                        <Link href="mailto:security@anon.li">Contact Security Team</Link>
                    </Button>
                    <Button
                        asChild
                        size="lg"
                        variant="outline"
                        className="rounded-full border-primary-foreground/20 bg-primary-foreground/30 hover:bg-primary-foreground/10"
                    >
                        <Link href="/faq">
                            View FAQ <ArrowRight className="ml-2 h-4 w-4" />
                        </Link>
                    </Button>
                </div>
            </section>
        </div>
    )
}

function StepCard({ number, title, description }: { number: string; title: string; description: string }) {
    return (
        <div className="flex gap-6 rounded-2xl border border-border/40 bg-background p-6">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-primary font-serif font-medium text-primary-foreground">
                {number}
            </div>
            <div className="space-y-1">
                <h3 className="text-lg font-medium">{title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
            </div>
        </div>
    )
}

function ClaimTransparencySection() {
    const highlightedClaims = getClaimsByIds([
        "drop_zero_knowledge",
        "drop_client_side_encryption",
        "alias_no_email_storage",
        "alias_zero_tracking",
        "open_source",
        "logs_auto_deleted",
    ])
    const verifiedClaims = getClaimsByClass("verified_in_repo")
    const infraClaims = getClaimsByClass("depends_on_external_infra")

    return (
        <section id="claim-transparency" className="scroll-mt-24 space-y-8">
            <div className="space-y-4 text-center">
                <h2 className="font-serif text-3xl font-medium">Claim Transparency</h2>
                <p className="mx-auto max-w-2xl text-muted-foreground">
                    We classify every security claim by how it can be verified. Most can be checked in this app&apos;s
                    published source. The rest depend on running infrastructure, like the mail server, that you must
                    trust separately.
                </p>
            </div>

            <ClaimCards claims={highlightedClaims} />

            <div className="grid gap-6 rounded-[2rem] border border-border/40 bg-secondary/20 p-6 md:grid-cols-2 md:p-8">
                <div className="space-y-4">
                    <h3 className="flex items-center gap-2 font-medium">
                        <CheckCircle2 className="h-5 w-5 text-green-600" />
                        Verified in source
                    </h3>
                    <p className="text-sm text-muted-foreground">
                        {verifiedClaims.length} claims are directly tied to published source files of the web app,
                        including Drop encryption, 2FA, and download-limit enforcement.
                    </p>
                </div>

                <div className="space-y-4">
                    <h3 className="flex items-center gap-2 font-medium">
                        <Info className="h-5 w-5 text-blue-600" />
                        Depends on deployed systems
                    </h3>
                    <p className="text-sm text-muted-foreground">
                        {infraClaims.length} claims rely on running systems, such as log retention or replies by alias
                        and PGP forwarding on the mail server. You also have to trust that the hosted app matches the
                        published source.
                    </p>
                </div>
            </div>
        </section>
    )
}
