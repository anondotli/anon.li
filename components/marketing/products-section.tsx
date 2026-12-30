import {
    BarChart3,
    CheckSquare,
    ClipboardList,
    Code2,
    FileKey,
    FileUp,
    Fingerprint,
    Frame,
    Globe,
    Key,
    KeyRound,
    Lock,
    Mail,
    MessageSquareReply,
    Paperclip,
    Puzzle,
    QrCode,
    Shield,
    Sliders,
    Terminal,
    Users,
} from "lucide-react"
import Link from "next/link"

import { DROP_PRO_LIMIT_LABELS } from "@/config/features"

export function ProductsSection() {
    return (
        <section id="products" className="relative w-full bg-secondary/30 py-12 md:py-20">
            <div className="relative z-10 container mx-auto px-6">
                <div className="mb-8 space-y-4 text-center md:mb-14">
                    <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                        Three core products, one privacy layer
                    </h2>
                    <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                        Alias protects your inbox identity. Drop protects the files you share. Form protects the answers
                        you collect. Automation and power tools sit underneath all three.
                    </p>
                </div>

                <div className="grid gap-8 lg:grid-cols-3">
                    {/* Alias Product Card */}
                    <Link
                        href="/alias"
                        className="group relative flex flex-col rounded-2xl border border-border/80 bg-background p-5 transition-all duration-300 hover:border-primary/20 hover:shadow-lg hover:shadow-primary/5 md:p-8 lg:mt-8"
                    >
                        <div className="mb-5 flex items-center gap-4">
                            <div className="rounded-xl bg-secondary p-3 text-primary transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
                                <Mail className="h-6 w-6" />
                            </div>
                            <div>
                                <h3 className="text-xl font-bold md:text-2xl">anon.li Alias</h3>
                                <p className="text-sm text-muted-foreground">Private Email Aliases</p>
                            </div>
                        </div>
                        <p className="mb-5 text-base leading-relaxed font-light text-muted-foreground">
                            Generate a different email identity for every site, forward to verified inboxes, and shut
                            down spam without exposing your real address.
                        </p>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Mail className="h-4 w-4 text-primary" />
                                <span>Random & Custom Aliases</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <MessageSquareReply className="h-4 w-4 text-primary" />
                                <span>Reply by Alias</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Globe className="h-4 w-4 text-primary" />
                                <span>Custom Domains + DKIM</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Key className="h-4 w-4 text-primary" />
                                <span>Optional PGP Forwarding</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Users className="h-4 w-4 text-primary" />
                                <span>Verified Recipients</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Fingerprint className="h-4 w-4 text-primary" />
                                <span>Encrypted Labels</span>
                            </div>
                        </div>
                    </Link>

                    {/* Drop Product Card */}
                    <Link
                        href="/drop"
                        className="group relative flex flex-col rounded-2xl border border-border/80 bg-background p-5 transition-all duration-300 hover:border-primary/20 hover:shadow-lg hover:shadow-primary/5 md:p-8 lg:mt-8"
                    >
                        <div className="mb-5 flex items-center gap-4">
                            <div className="rounded-xl bg-secondary p-3 text-primary transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
                                <FileUp className="h-6 w-6" />
                            </div>
                            <div>
                                <h3 className="text-xl font-bold md:text-2xl">anon.li Drop</h3>
                                <p className="text-sm text-muted-foreground">E2E Encrypted File Sharing</p>
                            </div>
                        </div>
                        <p className="mb-5 text-base leading-relaxed font-light text-muted-foreground">
                            Encrypt files in your browser, share a link, and let recipients decrypt without an account.
                            The dashboard keeps controls close to each drop.
                        </p>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Lock className="h-4 w-4 text-primary" />
                                <span>Browser-Side E2EE</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <FileUp className="h-4 w-4 text-primary" />
                                <span>{DROP_PRO_LIMIT_LABELS.maxFileSize}</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <KeyRound className="h-4 w-4 text-primary" />
                                <span>Password Protection</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <FileKey className="h-4 w-4 text-primary" />
                                <span>Expiry + Download Limits</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <QrCode className="h-4 w-4 text-primary" />
                                <span>QR Sharing</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Shield className="h-4 w-4 text-primary" />
                                <span>Vault Key Recovery</span>
                            </div>
                        </div>
                    </Link>

                    {/* Form Product Card */}
                    <Link
                        href="/form"
                        className="group relative flex flex-col rounded-2xl border border-border/80 bg-background p-5 transition-all duration-300 hover:border-primary/20 hover:shadow-lg hover:shadow-primary/5 md:p-8 lg:mt-8"
                    >
                        <div className="mb-5 flex items-center gap-4">
                            <div className="rounded-xl bg-secondary p-3 text-primary transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
                                <ClipboardList className="h-6 w-6" />
                            </div>
                            <div>
                                <h3 className="text-xl font-bold md:text-2xl">anon.li Form</h3>
                                <p className="text-sm text-muted-foreground">E2E Encrypted Forms</p>
                            </div>
                        </div>
                        <p className="mb-5 text-base leading-relaxed font-light text-muted-foreground">
                            Build a form, publish a link, and collect answers only you can decrypt. Embed anywhere,
                            attach files, and throttle abuse with Turnstile.
                        </p>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Lock className="h-4 w-4 text-primary" />
                                <span>End-to-End Encrypted</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Sliders className="h-4 w-4 text-primary" />
                                <span>Drag &amp; Drop Builder</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <KeyRound className="h-4 w-4 text-primary" />
                                <span>Password Protection</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <CheckSquare className="h-4 w-4 text-primary" />
                                <span>Submission Caps &amp; Closing</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Paperclip className="h-4 w-4 text-primary" />
                                <span>Encrypted Attachments</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Frame className="h-4 w-4 text-primary" />
                                <span>Iframe Embed</span>
                            </div>
                        </div>
                    </Link>
                </div>

                {/* Tools strip */}
                <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Link
                        href="/docs/api"
                        className="group flex items-center gap-4 rounded-xl border border-border/80 bg-background p-4 transition-all duration-200 hover:border-primary/20 hover:shadow-md hover:shadow-primary/5"
                    >
                        <div className="shrink-0 rounded-xl bg-secondary p-2.5 text-primary transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
                            <Code2 className="h-5 w-5" />
                        </div>
                        <div>
                            <p className="text-sm font-semibold">REST API</p>
                            <p className="text-xs text-muted-foreground">
                                Automate aliases, drops, forms, domains, and recipients
                            </p>
                        </div>
                    </Link>
                    <Link
                        href="/cli"
                        className="group flex items-center gap-4 rounded-xl border border-border/80 bg-background p-4 transition-all duration-200 hover:border-primary/20 hover:shadow-md hover:shadow-primary/5"
                    >
                        <div className="shrink-0 rounded-xl bg-secondary p-2.5 text-primary transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
                            <Terminal className="h-5 w-5" />
                        </div>
                        <div>
                            <p className="text-sm font-semibold">anon.li CLI</p>
                            <p className="text-xs text-muted-foreground">Manage aliases and drops from your terminal</p>
                        </div>
                    </Link>
                    <Link
                        href="/extension"
                        className="group flex items-center gap-4 rounded-xl border border-border/80 bg-background p-4 transition-all duration-200 hover:border-primary/20 hover:shadow-md hover:shadow-primary/5"
                    >
                        <div className="shrink-0 rounded-xl bg-secondary p-2.5 text-primary transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
                            <Puzzle className="h-5 w-5" />
                        </div>
                        <div>
                            <p className="text-sm font-semibold">Browser Extension</p>
                            <p className="text-xs text-muted-foreground">
                                One-click aliases and drops for Firefox & Chrome
                            </p>
                        </div>
                    </Link>
                    <Link
                        href="/mcp"
                        className="group flex items-center gap-4 rounded-xl border border-border/80 bg-background p-4 transition-all duration-200 hover:border-primary/20 hover:shadow-md hover:shadow-primary/5"
                    >
                        <div className="shrink-0 rounded-xl bg-secondary p-2.5 text-primary transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
                            <BarChart3 className="h-5 w-5" />
                        </div>
                        <div>
                            <p className="text-sm font-semibold">MCP Server</p>
                            <p className="text-xs text-muted-foreground">OAuth access for AI tools and agents</p>
                        </div>
                    </Link>
                </div>
            </div>
        </section>
    )
}
