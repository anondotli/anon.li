import { ExternalLink } from "lucide-react"
import Link from "next/link"

import { ModeToggle } from "@/components/shared/mode-toggle"

import { FooterProductSwitcher } from "./footer-product-switcher"

export function SiteFooter() {
    return (
        <footer className="w-full border-t border-border/40 bg-background/50 backdrop-blur-md">
            <div className="container mx-auto px-6 py-12">
                <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-4">
                    {/* Brand */}
                    <div className="space-y-4">
                        <FooterProductSwitcher />
                        <p className="text-sm leading-relaxed text-muted-foreground">
                            Privacy-first platform. Anonymous email aliases, end-to-end encrypted file sharing, and
                            confidential forms.
                        </p>
                        <ModeToggle />
                    </div>

                    {/* Products */}
                    <div className="space-y-4">
                        <span className="block font-medium">Products</span>
                        <ul className="space-y-2.5 text-sm text-muted-foreground">
                            <li>
                                <Link href="/alias" className="transition-colors hover:text-foreground">
                                    Email Aliases
                                </Link>
                            </li>
                            <li>
                                <Link href="/drop" className="transition-colors hover:text-foreground">
                                    File Sharing
                                </Link>
                            </li>
                            <li>
                                <Link href="/form" className="transition-colors hover:text-foreground">
                                    Forms
                                </Link>
                            </li>
                            <li>
                                <Link href="/business" className="transition-colors hover:text-foreground">
                                    For Teams
                                </Link>
                            </li>
                            <li>
                                <Link href="/cli" className="transition-colors hover:text-foreground">
                                    CLI
                                </Link>
                            </li>
                            <li>
                                <Link href="/extension" className="transition-colors hover:text-foreground">
                                    Browser Extension
                                </Link>
                            </li>
                            <li>
                                <Link href="/mcp" className="transition-colors hover:text-foreground">
                                    MCP Server
                                </Link>
                            </li>
                            <li>
                                <Link href="/drop/upload" className="transition-colors hover:text-foreground">
                                    Upload a File
                                </Link>
                            </li>
                            <li>
                                <Link href="/pricing" className="transition-colors hover:text-foreground">
                                    Pricing
                                </Link>
                            </li>
                        </ul>
                    </div>

                    {/* Company */}
                    <div className="space-y-4">
                        <span className="block font-medium">Company</span>
                        <ul className="space-y-2.5 text-sm text-muted-foreground">
                            <li>
                                <Link href="/about" className="transition-colors hover:text-foreground">
                                    About
                                </Link>
                            </li>
                            <li>
                                <Link href="/security" className="transition-colors hover:text-foreground">
                                    Security
                                </Link>
                            </li>
                            <li>
                                <Link href="/sub-processors" className="transition-colors hover:text-foreground">
                                    Sub-processors
                                </Link>
                            </li>
                            <li>
                                <Link href="/blog" className="transition-colors hover:text-foreground">
                                    Blog
                                </Link>
                            </li>
                            <li>
                                <Link href="/faq" className="transition-colors hover:text-foreground">
                                    FAQ
                                </Link>
                            </li>
                            <li>
                                <Link href="/warrant-canary" className="transition-colors hover:text-foreground">
                                    Warrant Canary
                                </Link>
                            </li>
                        </ul>
                    </div>

                    {/* Resources */}
                    <div className="space-y-4">
                        <span className="block font-medium">Resources</span>
                        <ul className="space-y-2.5 text-sm text-muted-foreground">
                            <li>
                                <Link href="/docs" className="transition-colors hover:text-foreground">
                                    Documentation
                                </Link>
                            </li>
                            <li>
                                <Link href="/docs/api" className="transition-colors hover:text-foreground">
                                    API
                                </Link>
                            </li>
                            <li>
                                <Link href="/compare" className="transition-colors hover:text-foreground">
                                    Compare
                                </Link>
                            </li>
                            <li>
                                <a
                                    href="https://github.com/anondotli/anon.li"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                                >
                                    GitHub
                                    <ExternalLink className="h-3 w-3" />
                                </a>
                            </li>
                            <li>
                                <Link href="/report" className="transition-colors hover:text-foreground">
                                    Report Abuse
                                </Link>
                            </li>
                        </ul>
                    </div>
                </div>

                {/* Bottom */}
                <div className="mt-8 flex flex-col items-center justify-between gap-4 border-t border-border/40 pt-6 text-sm text-muted-foreground sm:flex-row">
                    <p>&copy; {new Date().getUTCFullYear()} anon.li. All rights reserved.</p>
                    <div className="flex gap-6">
                        <Link href="/terms" className="transition-colors hover:text-foreground">
                            Terms
                        </Link>
                        <Link href="/privacy" className="transition-colors hover:text-foreground">
                            Privacy
                        </Link>
                        <Link href="/docs/legal/aup" className="transition-colors hover:text-foreground">
                            AUP
                        </Link>
                        <Link href="/docs/legal/dmca" className="transition-colors hover:text-foreground">
                            DMCA
                        </Link>
                    </div>
                </div>
            </div>
        </footer>
    )
}
