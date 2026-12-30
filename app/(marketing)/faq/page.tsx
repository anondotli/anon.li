import { Mail, FileUp, Shield, HelpCircle, ArrowRight, Terminal, ClipboardList } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { buildOpenGraph } from "@/config/open-graph"
import { siteConfig } from "@/config/site"

export const metadata: Metadata = {
    title: siteConfig.faq.metadata?.title,
    description: siteConfig.faq.metadata?.description,
    openGraph: buildOpenGraph({
        title: siteConfig.faq.metadata?.title as string,
        description: siteConfig.faq.metadata?.description as string,
        url: siteConfig.faq.url,
    }),
    alternates: {
        canonical: siteConfig.faq.url,
    },
}

export default function FAQPage() {
    return (
        <div className="container max-w-4xl space-y-16 py-16 md:py-24">
            {/* Hero */}
            <section className="space-y-6 text-center">
                <div className="inline-flex items-center rounded-full border border-primary/10 bg-primary/5 px-4 py-1.5 text-sm">
                    <HelpCircle className="mr-2 h-4 w-4 text-primary" />
                    <span className="text-primary/80">Help Center</span>
                </div>
                <h1 className="font-serif text-4xl font-medium tracking-tight md:text-5xl lg:text-6xl">
                    Frequently Asked Questions
                </h1>
                <p className="mx-auto max-w-2xl text-lg text-muted-foreground">
                    How aliases, encrypted file sharing, and confidential forms work - and what we can and can&apos;t
                    see.
                </p>
            </section>

            {/* General Questions */}
            <section className="space-y-6">
                <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-primary/10 p-2 text-primary">
                        <Shield className="h-5 w-5" />
                    </div>
                    <h2 className="font-serif text-2xl font-medium">General</h2>
                </div>
                <Accordion type="single" collapsible className="space-y-3">
                    <FAQItem value="what-is-anonli" question="What is anon.li?">
                        anon.li is a privacy platform with three core services: private email aliases (anon.li Alias),
                        end-to-end encrypted file sharing (anon.li Drop), and end-to-end encrypted forms (anon.li Form).
                        Alias forwards email in real time without storing message content, Drop is client-side encrypted
                        so we never receive the plaintext files or keys, and Form responses are encrypted in the
                        submitter&apos;s browser to a per-form public key — only you can decrypt them. You can use them
                        through the web dashboard, the{" "}
                        <a href="/cli" className="text-primary hover:underline">
                            CLI tool
                        </a>
                        , the{" "}
                        <a href="/extension" className="text-primary hover:underline">
                            browser extension
                        </a>
                        , or the REST API.
                    </FAQItem>
                    <FAQItem value="is-free" question="Is anon.li free?">
                        Every product has a free tier. Free accounts include email aliases and file uploads with
                        reasonable limits. Paid plans unlock higher limits, longer expiry, and features like custom
                        domains and custom encryption keys.
                    </FAQItem>
                    <FAQItem value="open-source" question="Is anon.li open source?">
                        Our public application code is open source on GitHub. You can audit the web app and companion
                        repositories, but the hosted service and separate mail stack still depend on deployment and
                        infrastructure you must trust independently.
                    </FAQItem>
                    <FAQItem value="data-location" question="Where is my data stored?">
                        We rely on infrastructure and subprocessors across the European Union, the United States, and
                        global edge networks. For file sharing, only encrypted Drop data is stored with our storage
                        provider. See our{" "}
                        <a href="/privacy" className="text-primary hover:underline">
                            Privacy Policy
                        </a>{" "}
                        for the current processor list and locations.
                    </FAQItem>
                </Accordion>
            </section>

            {/* Alias Questions */}
            <section className="space-y-6">
                <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-primary/10 p-2 text-primary">
                        <Mail className="h-5 w-5" />
                    </div>
                    <h2 className="text-2xl font-medium">
                        anon.li <span className="font-serif">Alias</span>
                    </h2>
                </div>
                <Accordion type="single" collapsible className="space-y-3">
                    <FAQItem value="what-is-alias" question="What is an email alias?">
                        An email alias is a unique email address (like random123@anon.li) that forwards messages to your
                        real inbox. Create aliases to sign up for services without exposing your real email. Free users
                        get 10 random aliases and 1 custom alias, Plus gets 100 random and 10 custom aliases, and Pro
                        gets unlimited random aliases plus 100 custom aliases.
                    </FAQItem>
                    <FAQItem value="reply-alias" question="Can I reply from an alias?">
                        When you reply to a forwarded email, your response is automatically sent back through your
                        alias. The recipient sees your alias address, never your real email.
                    </FAQItem>
                    <FAQItem value="spam-blocking" question="How does spam blocking work?">
                        You can disable any alias with one click. When disabled, all email to that alias is rejected. So
                        when a service starts spamming, you switch the alias off instead of hunting for an unsubscribe
                        link.
                    </FAQItem>
                    <FAQItem value="custom-domain" question="Can I use my own domain?">
                        Paid plans include custom domain support. You can use addresses like anything@yourdomain.com
                        that forward to your inbox - useful for a work address or your own brand.
                    </FAQItem>
                    <FAQItem value="pgp-encryption" question="What is PGP encryption?">
                        PGP (Pretty Good Privacy) is an encryption standard. If you add a PGP public key to a verified
                        recipient, we&apos;ll encrypt forwarded copies for aliases routed to that recipient before
                        delivery. Standard forwarding still requires transient server-side processing, but the delivered
                        message is encrypted to your key.
                    </FAQItem>
                    <FAQItem value="email-storage" question="Do you store my emails?">
                        Alias forwarding is designed for real-time processing rather than storing message content at
                        rest. That behavior depends on our separate mail infrastructure, not just this web app
                        repository. With PGP enabled, the forwarded copy is encrypted to your key before delivery.
                    </FAQItem>
                </Accordion>
            </section>

            {/* Drop Questions */}
            <section className="space-y-6">
                <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-primary/10 p-2 text-primary">
                        <FileUp className="h-5 w-5" />
                    </div>
                    <h2 className="text-2xl font-medium">
                        anon.li <span className="font-serif">Drop</span>
                    </h2>
                </div>
                <Accordion type="single" collapsible className="space-y-3">
                    <FAQItem value="how-encryption-works" question="How does the encryption work?">
                        When you upload a file, your browser generates a random encryption key and encrypts the file
                        locally using AES-256-GCM. Only the encrypted data is sent to our servers. The key is included
                        in the share link&apos;s URL fragment (#), which is never sent to our servers.
                    </FAQItem>
                    <FAQItem value="can-you-see-files" question="Can you see my files?">
                        No. We only receive encrypted data. Without the encryption key (which stays in your browser and
                        share link), the data is indistinguishable from random noise. Even filenames are encrypted.
                    </FAQItem>
                    <FAQItem value="need-account" question="Do I need an account to share files?">
                        No. You can upload without an account as a guest: up to 5 files and 100 MB per drop, kept for up
                        to 3 days. A free account raises the file-size limit to 5 GB and lets you manage, disable, and
                        delete your drops later. Recipients download with only the shared link and never need an
                        account.
                    </FAQItem>
                    <FAQItem value="file-expiry" question="How long do files stay available?">
                        It depends on your plan. Free accounts get up to 3 days, Plus gets 7 days, and Pro gets 30 days.
                        After expiry, files are automatically deleted from our servers.
                    </FAQItem>
                    <FAQItem value="download-limits" question="What are download limits?">
                        You can set a maximum number of downloads for any file. Once the limit is reached, the file is
                        automatically deleted - handy when a document should only be opened a fixed number of times.
                    </FAQItem>
                    <FAQItem value="revoke-link" question="Can I revoke a share link?">
                        From your dashboard you can disable any drop&apos;s download link at any time, and re-enable it
                        later if you need to.
                    </FAQItem>
                    <FAQItem value="password-protection" question="Can I password-protect files?">
                        Plus and Pro users can set a custom encryption key (password) on a file. The recipient then
                        needs both the link and the password to decrypt it. For sensitive files, send the password and
                        the link through different channels.
                    </FAQItem>
                    <FAQItem value="lost-link" question="What if I lose my share link?">
                        The dashboard can rebuild full links for link-only drops after you unlock your vault.
                        Password-protected drops still require the password you set. Forgotten vault passwords or lost
                        custom passwords remain unrecoverable because we do not have your decrypted keys.
                    </FAQItem>
                    <FAQItem value="file-size" question="What's the maximum file size?">
                        Your max file size equals your remaining bandwidth. Free users get 5GB bandwidth, Plus gets
                        50GB, and Pro gets 250GB. We support chunked uploads, so large files upload reliably even on
                        slower connections.
                    </FAQItem>
                </Accordion>
            </section>

            {/* Form Questions */}
            <section className="space-y-6">
                <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-primary/10 p-2 text-primary">
                        <ClipboardList className="h-5 w-5" />
                    </div>
                    <h2 className="text-2xl font-medium">
                        anon.li <span className="font-serif">Form</span>
                    </h2>
                </div>
                <Accordion type="single" collapsible className="space-y-3">
                    <FAQItem value="what-is-form" question="What is anon.li Form?">
                        anon.li Form lets you publish end-to-end encrypted forms at{" "}
                        <code className="text-foreground">/f/[id]</code>. Each form gets its own P-256 keypair; the
                        private half is wrapped in your vault and never reaches our servers unwrapped. Submitters
                        encrypt their answers in the browser before they leave their device, so only you can decrypt the
                        responses.
                    </FAQItem>
                    <FAQItem value="form-use-cases" question="What kinds of forms is it for?">
                        Anything where a Google Form would betray trust: whistleblowing tip lines, patient intake at
                        clinics, legal client contact, HR forms, grant applications, and confidential research surveys.
                        If responses contain anything sensitive, Form keeps them encrypted from the submitter&apos;s
                        browser to your dashboard.
                    </FAQItem>
                    <FAQItem value="form-attachments" question="Can submitters attach files?">
                        Yes. File attachments are accepted per submission and encrypted in the browser alongside the
                        rest of the response. Storage counts against the form plan and is billed to the form owner.
                    </FAQItem>
                    <FAQItem value="form-builder" question="How do I build a form?">
                        Use the drag-and-drop block builder, or paste a JSON schema directly. The schema is versioned,
                        so developers and AI agents can author and diff forms like code, and the same shape is shared
                        with the CLI and API.
                    </FAQItem>
                    <FAQItem value="form-embed" question="Can I embed a form on my own site?">
                        Forms load directly at <code className="text-foreground">/f/[id]</code>, or you can embed them
                        via iframe at <code className="text-foreground">/embed/f/[id]</code> on any origin. Encryption
                        still happens in the visitor&apos;s browser.
                    </FAQItem>
                    <FAQItem value="form-notifications" question="Do I get notified about new submissions?">
                        New submissions trigger an account-email notification. It never includes any encrypted response
                        content - only that a new response arrived.
                    </FAQItem>
                    <FAQItem value="form-abuse" question="How do you prevent abuse and spam?">
                        Every public submission must pass a Cloudflare Turnstile bot check. On top of that, forms
                        support password protection, submission caps, and closing dates. You can throttle who can submit
                        and shut a form down at any time without losing previously decrypted responses.
                    </FAQItem>
                </Accordion>
            </section>

            {/* API & Tools Questions */}
            <section className="space-y-6">
                <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-primary/10 p-2 text-primary">
                        <Terminal className="h-5 w-5" />
                    </div>
                    <h2 className="font-serif text-2xl font-medium">API & Tools</h2>
                </div>
                <Accordion type="single" collapsible className="space-y-3">
                    <FAQItem value="cli-tool" question="Is there a CLI tool?">
                        The CLI manages aliases, drops, domains, and recipients directly from the terminal. Install it
                        from the{" "}
                        <a href="/cli" className="text-primary hover:underline">
                            /cli
                        </a>{" "}
                        page; it covers the main operations, including creating aliases, uploading encrypted files, and
                        managing your subscription.
                    </FAQItem>
                    <FAQItem value="browser-extension" question="Is there a browser extension?">
                        Yes. The{" "}
                        <a href="/extension" className="text-primary hover:underline">
                            anon.li browser extension
                        </a>{" "}
                        can be installed through Firefox & Chrome web stores today or manually from our GitHub
                        repositories. It lets you create aliases with one click while browsing, manage your drops, and
                        share files with a QR code without leaving the current tab.
                    </FAQItem>
                    <FAQItem value="api-access" question="Do you offer an API?">
                        There&apos;s a REST API for aliases, recipients, domains, drops, and forms. API-key requests
                        count against monthly quotas: Free gets 500 requests/month, Plus 25,000, and Pro 100,000.
                        Generate and revoke keys from your dashboard with your signed-in session.
                    </FAQItem>
                </Accordion>
            </section>

            {/* Security Questions */}
            <section className="space-y-6">
                <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-primary/10 p-2 text-primary">
                        <Shield className="h-5 w-5" />
                    </div>
                    <h2 className="font-serif text-2xl font-medium">Security & Privacy</h2>
                </div>
                <Accordion type="single" collapsible className="space-y-3">
                    <FAQItem value="zero-knowledge" question="What does 'zero knowledge' mean?">
                        For anon.li, zero knowledge applies to Drop: files are encrypted client-side, and the keys never
                        reach our servers. Alias has a different trust model: emails are processed transiently for
                        forwarding to your inbox, with optional PGP encryption for the forwarded copy.
                    </FAQItem>
                    <FAQItem value="law-enforcement" question="What if law enforcement requests my data?">
                        For file sharing, we can only provide encrypted Drop data without the decryption key. For Alias,
                        we do not run a hosted mailbox, but standard forwarding still processes messages transiently in
                        order to deliver them. With PGP enabled, the forwarded copy in your inbox is encrypted to your
                        public key. Our architecture limits what data exists at rest.
                    </FAQItem>
                    <FAQItem value="trust-verification" question="How can I verify your security claims?">
                        Start with our public source code and security documentation. We label which claims you can
                        check in the web app&apos;s published source, and which ones depend on running infrastructure,
                        like the mail server, log retention, or the hosted build matching the published source.
                    </FAQItem>
                    <FAQItem value="two-factor-auth" question="Do you support two-factor authentication (2FA)?">
                        You can enable TOTP-based two-factor authentication from your account settings. Use any
                        authenticator app (Google Authenticator, Authy, 1Password, and so on) for a second factor on top
                        of your normal sign-in.
                    </FAQItem>
                    <FAQItem value="data-export" question="Can I export my data?">
                        Yes. Dashboard settings provides a machine-readable summary of your personal-workspace profile
                        and product metadata. Credential secrets, encrypted form responses, file contents, and
                        team-owned resources are excluded; contact privacy@anon.li for a formal access request. We also
                        support full account deletion, which immediately removes your live personal account data. We
                        keep a keyed hash of each deleted anon.li address so nobody else can take it.
                    </FAQItem>
                    <FAQItem value="anonymous-payments" question="Can I pay anonymously?">
                        We support cryptocurrency checkout through NOWPayments for both monthly and yearly plans. The
                        exact coins and networks available depend on NOWPayments at checkout, and each crypto payment
                        activates one billing period of access with no recurring billing — renew by paying again when
                        your period ends.
                    </FAQItem>
                </Accordion>
            </section>

            {/* CTA */}
            <section className="space-y-6 rounded-3xl bg-secondary/30 p-8 text-center md:p-12">
                <h2 className="font-serif text-2xl font-medium">Still Have Questions?</h2>
                <p className="mx-auto max-w-xl text-muted-foreground">
                    The documentation covers most things in depth. If it doesn&apos;t, email us directly.
                </p>
                <div className="flex flex-col justify-center gap-4 sm:flex-row">
                    <Button asChild size="lg" className="rounded-full">
                        <Link href="/docs">
                            Read the Docs <ArrowRight className="ml-2 h-4 w-4" />
                        </Link>
                    </Button>
                    <Button asChild size="lg" variant="outline" className="rounded-full">
                        <Link href="mailto:hi@anon.li">Contact Support</Link>
                    </Button>
                </div>
            </section>
        </div>
    )
}

function FAQItem({ value, question, children }: { value: string; question: string; children: React.ReactNode }) {
    return (
        <AccordionItem
            value={value}
            className="rounded-xl border border-border/40 px-6 data-[state=open]:bg-secondary/30"
        >
            <AccordionTrigger className="py-5 text-left hover:no-underline">
                <span className="font-medium">{question}</span>
            </AccordionTrigger>
            <AccordionContent className="pb-5 leading-relaxed text-muted-foreground">{children}</AccordionContent>
        </AccordionItem>
    )
}
