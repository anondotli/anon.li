"use client"

import { Users, Shield, HelpCircle, Menu, Terminal, Puzzle, Code2 } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

import { Icons } from "@/components/shared/icons"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { productOptions } from "@/config/navigation"
import type { ProductContext } from "@/config/site"

interface SiteMobileNavProps {
    product: ProductContext
    config: { pricingLink: string }
    isLoggedIn?: boolean
}

export function SiteMobileNav({ product, config, isLoggedIn }: SiteMobileNavProps) {
    const [isOpen, setIsOpen] = useState(false)

    return (
        <Sheet open={isOpen} onOpenChange={setIsOpen}>
            <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="text-foreground/70 hover:text-foreground md:hidden">
                    <Menu className="h-6 w-6" />
                    <span className="sr-only">Toggle menu</span>
                </Button>
            </SheetTrigger>
            <SheetContent side="right" className="flex w-[300px] flex-col sm:w-[350px]">
                <SheetHeader>
                    <SheetTitle className="flex items-center gap-2 text-left">
                        <Icons.logo className="h-5 w-5 text-primary" />
                        <span>anon.li</span>
                    </SheetTitle>
                    <SheetDescription className="sr-only">Navigate site sections and product areas.</SheetDescription>
                </SheetHeader>
                <div className="mt-6 flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto">
                    {/* Product Switcher */}
                    <div className="space-y-3">
                        <span className="block text-sm font-medium tracking-wider text-muted-foreground uppercase">
                            Products
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                            {productOptions
                                .filter((option) => option.id !== product)
                                .map((option) => {
                                    const Icon = option.icon
                                    return (
                                        <Link
                                            key={option.id}
                                            href={option.href}
                                            onClick={() => setIsOpen(false)}
                                            className="flex flex-col items-center gap-1.5 rounded-xl p-3 text-center transition-colors hover:bg-accent"
                                        >
                                            <Icon className="h-5 w-5" />
                                            <span className="text-xs font-medium">
                                                {option.id === "default" ? "Bundle" : option.name}
                                            </span>
                                        </Link>
                                    )
                                })}
                        </div>
                    </div>

                    {/* Company Links */}
                    <div className="space-y-3">
                        <span className="block text-sm font-medium tracking-wider text-muted-foreground uppercase">
                            Company
                        </span>
                        <div className="flex flex-col gap-2 border-l-2 border-primary/10 pl-2">
                            <Link
                                href="/about"
                                className="flex items-center gap-3 py-2 text-sm transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                <Users className="h-4 w-4 text-muted-foreground" />
                                About
                            </Link>
                            <Link
                                href="/security"
                                className="flex items-center gap-3 py-2 text-sm transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                <Shield className="h-4 w-4 text-muted-foreground" />
                                Security
                            </Link>
                            <Link
                                href="/faq"
                                className="flex items-center gap-3 py-2 text-sm transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                <HelpCircle className="h-4 w-4 text-muted-foreground" />
                                FAQ
                            </Link>
                        </div>
                    </div>

                    {/* Resources */}
                    <div className="space-y-3">
                        <span className="block text-sm font-medium tracking-wider text-muted-foreground uppercase">
                            Resources
                        </span>
                        <div className="flex flex-col gap-1">
                            <Link
                                href="/blog"
                                className="block py-2 text-sm font-medium transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                Blog
                            </Link>
                            <Link
                                href="/docs"
                                className="block py-2 text-sm font-medium transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                Docs
                            </Link>
                            <Link
                                href="/compare"
                                className="block py-2 text-sm font-medium transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                Compare
                            </Link>
                            {product === "drop" && (
                                <Link
                                    href="/drop/upload"
                                    className="block py-2 text-sm font-medium transition-colors hover:text-primary"
                                    onClick={() => setIsOpen(false)}
                                >
                                    Upload
                                </Link>
                            )}
                            <Link
                                href="/business"
                                className="block py-2 text-sm font-medium transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                Business
                            </Link>
                            <Link
                                href={config.pricingLink}
                                className="block py-2 text-sm font-medium transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                Pricing
                            </Link>
                        </div>
                    </div>

                    {/* Tools */}
                    <div className="space-y-3">
                        <span className="block text-sm font-medium tracking-wider text-muted-foreground uppercase">
                            Tools
                        </span>
                        <div className="flex flex-col gap-1">
                            <Link
                                href="/docs/api"
                                className="flex items-center gap-2 py-2 text-sm font-medium transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                <Code2 className="h-4 w-4 text-muted-foreground" />
                                API
                            </Link>
                            <Link
                                href="/cli"
                                className="flex items-center gap-2 py-2 text-sm font-medium transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                <Terminal className="h-4 w-4 text-muted-foreground" />
                                CLI
                            </Link>
                            <Link
                                href="/extension"
                                className="flex items-center gap-2 py-2 text-sm font-medium transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                <Puzzle className="h-4 w-4 text-muted-foreground" />
                                Extension
                            </Link>
                            <Link
                                href="/mcp"
                                className="flex items-center gap-2 py-2 text-sm font-medium transition-colors hover:text-primary"
                                onClick={() => setIsOpen(false)}
                            >
                                <Shield className="h-4 w-4 text-muted-foreground" />
                                MCP
                            </Link>
                        </div>
                    </div>

                    <div className="space-y-3 border-t pt-6">
                        {isLoggedIn ? (
                            <Button asChild className="w-full rounded-full">
                                <Link href="/dashboard/alias" onClick={() => setIsOpen(false)}>
                                    Dashboard
                                </Link>
                            </Button>
                        ) : (
                            <>
                                <Button asChild className="w-full rounded-full">
                                    <Link href="/register" onClick={() => setIsOpen(false)}>
                                        Get Started
                                    </Link>
                                </Button>
                                <Link
                                    href="/login"
                                    className="block w-full py-2 text-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                                    onClick={() => setIsOpen(false)}
                                >
                                    Already have an account? Sign in
                                </Link>
                            </>
                        )}
                    </div>
                </div>
            </SheetContent>
        </Sheet>
    )
}
