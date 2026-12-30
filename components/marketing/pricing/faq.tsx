"use client"

import { Package, Mail, Shield, FileUp, Code, ChevronDown, Search, HelpCircle, Scale } from "lucide-react"
import { useId, useState } from "react"

import { PLAN_ENTITLEMENTS } from "@/config/plans"
import {
    DOWNGRADE_DELETION_DELAY_DAYS,
    DOWNGRADE_SCHEDULING_DELAY_DAYS,
    SUBSCRIPTION_GRACE_PERIOD_DAYS,
} from "@/lib/constants"
import { cn } from "@/lib/utils"

interface FAQItem {
    question: string
    answer: React.ReactNode
}

interface FAQCategory {
    id: string
    name: string
    icon: React.ElementType
    description: string
    items: FAQItem[]
}

const FAQ_CATEGORIES: FAQCategory[] = [
    {
        id: "plans",
        name: "Plans & Billing",
        icon: Package,
        description: "Plans, payments, and your account",
        items: [
            {
                question: "What's the difference between Bundle, Alias, Drop, and Form?",
                answer: (
                    <>
                        <strong>Bundle</strong> gives you Alias, Drop, and Form features at a discounted price - best
                        value if you want everything. <strong>Alias</strong> is for email aliasing only - create private
                        addresses to protect your inbox. <strong>Drop</strong> is for encrypted file sharing.{" "}
                        <strong>Form</strong> is for end-to-end encrypted forms. Choose what fits your needs.
                    </>
                ),
            },
            {
                question: "Can I change plans at any time?",
                answer: "Upgrade or downgrade from your dashboard anytime. Upgrades are prorated; downgrades take effect at the end of your billing period. If you paid with crypto, email hi@anon.li to change your plan.",
            },
            {
                question: "Do you offer annual billing?",
                answer: "Annual billing saves up to 25%. Switch between monthly and annual anytime from your billing dashboard.",
            },
            {
                question: "What happens if I exceed my plan limits?",
                answer: "We don't charge overage fees. You'll need to upgrade or delete existing items to create new ones. Your existing aliases and drops keep working.",
            },
            {
                question: "What happens to my drops and form responses when a paid plan ends?",
                answer: `Drops above the free storage limit are not deleted: they stay until they expire or you delete them. A drop without an expiry date expires ${SUBSCRIPTION_GRACE_PERIOD_DAYS} days after the plan ends. Form responses older than the free plan's ${PLAN_ENTITLEMENTS.form.free.retentionDays} days are kept for another ${DOWNGRADE_SCHEDULING_DELAY_DAYS + DOWNGRADE_DELETION_DELAY_DAYS} days, then deleted. This applies to personal and team plans.`,
            },
            {
                question: "Do you offer discounts?",
                answer: "We keep prices low for everyone. Annual billing saves up to 25%, and the free plan is always available.",
            },
            {
                question: "What payment methods do you accept?",
                answer: "All major cards via Stripe, plus Apple Pay, Google Pay, and Link. We also support cryptocurrency checkout through NOWPayments on both monthly and yearly plans. Available coins and networks depend on NOWPayments at checkout, and each crypto payment covers one billing period with no recurring billing.",
            },
            {
                question: "Do you offer refunds?",
                answer: "Generally no, due to abuse risk. But contact support within 14 days if you have technical issues preventing use.",
            },
            {
                question: "Can I use anon.li for my team?",
                answer: (
                    <>
                        Yes. The{" "}
                        <a href="/business" className="text-primary hover:underline">
                            Business
                        </a>{" "}
                        plan adds shared aliases and custom domains, shared encrypted Drops and Forms, role-based member
                        management, and centralized per-seat billing. Need volume pricing, audit logs, or a DPA?{" "}
                        <a
                            href="mailto:hi@anon.li?subject=anon.li%20Enterprise"
                            className="text-primary hover:underline"
                        >
                            Talk to us about Enterprise
                        </a>
                        .
                    </>
                ),
            },
            {
                question: "How do I delete my account?",
                answer: "Settings → Delete Account. This permanently removes your aliases, drops, forms, and domains, and cannot be undone. We keep a keyed hash of each deleted anon.li address so nobody else can take it. The privacy policy lists what else we have to keep.",
            },
        ],
    },
    {
        id: "email",
        name: "Email Aliases",
        icon: Mail,
        description: "How email forwarding works",
        items: [
            {
                question: "What's the difference between random and custom aliases?",
                answer: (
                    <>
                        <strong>Random aliases</strong> are auto-generated (like{" "}
                        <code className="rounded bg-secondary px-1.5 py-0.5 text-xs">x7k9m@anon.li</code>) - quick and
                        private. <strong>Custom aliases</strong> let you choose (like{" "}
                        <code className="rounded bg-secondary px-1.5 py-0.5 text-xs">shopping@anon.li</code>) - easier
                        to remember.
                    </>
                ),
            },
            {
                question: "Can I use my own domain?",
                answer: "Plus (3 domains) and Pro (10 domains) plans support custom domains. Add your domain, configure DNS, and create aliases on it.",
            },
            {
                question: "Can I send emails from my aliases?",
                answer: "Reply to any forwarded email and your response goes back out from your alias. The recipient never sees your real email address.",
            },
            {
                question: "What happens to aliases if I downgrade?",
                answer: "Your aliases keep working and forwarding for a grace period, but if you remain over the free-tier limits after downgrade, excess resources can be scheduled for removal and later deleted. Upgrade again during that window to keep everything.",
            },
            {
                question: "Which email providers work?",
                answer: "All of them. Gmail, Outlook, ProtonMail, iCloud, Yahoo, or your own server — if it receives email, we can forward to it.",
            },
        ],
    },
    {
        id: "security",
        name: "Security & Privacy",
        icon: Shield,
        description: "How we protect your data",
        items: [
            {
                question: "Is PGP encryption included?",
                answer: "On every plan, including free. Add your public key and we encrypt forwarded copies before they reach you.",
            },
            {
                question: "How is file encryption handled?",
                answer: "Files are encrypted in your browser using AES-256-GCM before upload. The key never leaves your device - it's in the share link. We cannot decrypt your files.",
            },
            {
                question: "Can I audit your security?",
                answer: (
                    <>
                        Our platform code is open source at{" "}
                        <a href="https://github.com/anondotli/anon.li" className="text-primary hover:underline">
                            github.com/anondotli/anon.li
                        </a>
                        . Read it, build it, and check our claims against the source.
                    </>
                ),
            },
            {
                question: "Do you log email contents or drop data?",
                answer: "We don't keep email contents. A message may be queued briefly while it is being delivered, and we log its sender, alias, and time for up to 7 days. To make replies work we also keep encrypted routing data; the privacy policy lists how long. Drops are encrypted in your browser, so we only store data we can't read.",
            },
        ],
    },
    {
        id: "drops",
        name: "File Sharing",
        icon: FileUp,
        description: "Upload and share securely",
        items: [
            {
                question: "What's the maximum drop size?",
                answer: "Free: up to 5GB. Plus: up to 50GB. Pro: up to 250GB. We use chunked uploads for reliable large file transfers.",
            },
            {
                question: "How long are drops stored?",
                answer: "Free: 3 days. Plus: 7 days. Pro: 30 days. You can always choose a shorter expiration. Expired drops are permanently deleted.",
            },
            {
                question: "What are download limits?",
                answer: "Set a max number of downloads for any drop. Once reached, it auto-deletes — useful for documents that should only be opened a few times.",
            },
            {
                question: "How much bandwidth do I get?",
                answer: "Free: 5GB. Plus: 50GB. Pro: 250GB. This is the total size of your live drops, not a monthly allowance. Deleting a drop frees its space at once; an expired drop's space is freed by the next daily cleanup, usually within a day and a half.",
            },
            {
                question: "Can recipients download without an account?",
                answer: "Anyone with the link can download — no account needed. Decryption happens automatically in their browser.",
            },
        ],
    },
    {
        id: "technical",
        name: "API & Technical",
        icon: Code,
        description: "For developers",
        items: [
            {
                question: "Do you offer an API?",
                answer: "A full REST API covers aliases, recipients, domains, drops, and forms, plus an MCP server for AI assistants. Monthly API-key requests per product: Free 500, Plus 25,000, Pro 100,000. See the API docs at anon.li/docs/api.",
            },
            {
                question: "Is there a browser extension?",
                answer: "Yes. The anon.li browser extension is available alongside our CLI tool, so you can manage aliases and drops either in the browser or from the terminal.",
            },
        ],
    },
    {
        id: "compare",
        name: "How We Compare",
        icon: Scale,
        description: "anon.li vs other privacy tools",
        items: [
            {
                question: "anon.li vs SimpleLogin",
                answer: "SimpleLogin is a mature, Proton-owned email-alias service. anon.li does aliases too — at a lower price point — but bundles them with end-to-end encrypted file drops. If you want aliases plus a way to send sensitive files without storing them in Google Drive, that's the main difference.",
            },
            {
                question: "anon.li vs Addy.io",
                answer: "Addy.io is a great open-source alias service at a similar price. We're also open source. The main differences: anon.li's Bundle plan includes E2EE file drops in one product, and we ship a browser extension, CLI, and MCP server for AI agents out of the box.",
            },
            {
                question: "anon.li vs Firefox Relay",
                answer: "Firefox Relay is solid for basic masking but doesn't support custom domains on the free tier and doesn't do encrypted file sharing. anon.li includes PGP-encrypted forwarding on every plan and covers both aliases and file drops.",
            },
            {
                question: "anon.li vs DuckDuckGo Email Protection",
                answer: "DuckDuckGo's tool is free and does the basics well. It doesn't support custom domains, sending from aliases, or file sharing. anon.li adds those — plus PGP encryption, a CLI, and a browser extension.",
            },
            {
                question: "anon.li vs Proton Pass aliases",
                answer: "Proton Pass is primarily a password manager with aliases attached. anon.li is purpose-built for privacy plumbing — aliases, E2EE file drops, API, CLI, and an MCP server — without needing a Proton account. If you already live in the Proton ecosystem, Pass may be simpler; if not, anon.li is lower-friction.",
            },
            {
                question: "Why are your prices lower than SimpleLogin or Proton?",
                answer: "We run lean: no sales team, no ad spend, small infra costs. The trade-off is fewer enterprise features and a smaller support team. If you want a Fortune-500 vendor, use Proton. If you want a focused indie tool that keeps prices honest, that's us.",
            },
        ],
    },
]

function FAQItem({ item, isOpen, onToggle }: { item: FAQItem; isOpen: boolean; onToggle: () => void }) {
    const panelId = useId()
    return (
        <div
            className={cn(
                "rounded-xl transition-all duration-200",
                isOpen ? "bg-secondary/50" : "hover:bg-secondary/30",
            )}
        >
            <button
                type="button"
                onClick={onToggle}
                aria-expanded={isOpen}
                aria-controls={panelId}
                className="flex w-full items-start justify-between gap-4 p-4 text-left"
            >
                <span className="text-sm leading-relaxed font-medium">{item.question}</span>
                <ChevronDown
                    className={cn(
                        "mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
                        isOpen && "rotate-180",
                    )}
                />
            </button>
            <div
                id={panelId}
                role="region"
                inert={!isOpen}
                className={cn(
                    "grid transition-all duration-200",
                    isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                )}
            >
                <div className="overflow-hidden">
                    <p className="px-4 pb-4 text-sm leading-relaxed text-muted-foreground">{item.answer}</p>
                </div>
            </div>
        </div>
    )
}

function CategoryCard({
    category,
    isActive,
    onClick,
}: {
    category: FAQCategory
    isActive: boolean
    onClick: () => void
}) {
    const Icon = category.icon
    return (
        <button
            onClick={onClick}
            className={cn(
                "flex min-w-[100px] flex-col items-center gap-2 rounded-2xl p-4 text-center transition-all duration-200",
                isActive
                    ? "bg-primary text-primary-foreground shadow-lg shadow-primary/20"
                    : "bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
        >
            <Icon className="h-5 w-5" />
            <span className="text-xs font-medium">{category.name}</span>
        </button>
    )
}

export function PricingFAQ() {
    const [activeCategory, setActiveCategory] = useState<string>("plans")
    const [openItems, setOpenItems] = useState<Set<string>>(new Set())
    const [searchQuery, setSearchQuery] = useState("")

    // Keyed by question (not list index) so an item keeps its open state when
    // search filtering re-numbers the visible list.
    const itemKey = (categoryId: string, item: FAQItem) => `${categoryId}:${item.question}`

    const toggleItem = (key: string) => {
        const newOpenItems = new Set(openItems)
        if (newOpenItems.has(key)) {
            newOpenItems.delete(key)
        } else {
            newOpenItems.add(key)
        }
        setOpenItems(newOpenItems)
    }

    const currentCategory = FAQ_CATEGORIES.find((c) => c.id === activeCategory)

    // Filter items based on search
    const filteredCategories = searchQuery.trim()
        ? FAQ_CATEGORIES.map((cat) => ({
              ...cat,
              items: cat.items.filter(
                  (item) =>
                      item.question.toLowerCase().includes(searchQuery.toLowerCase()) ||
                      (typeof item.answer === "string" &&
                          item.answer.toLowerCase().includes(searchQuery.toLowerCase())),
              ),
          })).filter((cat) => cat.items.length > 0)
        : null

    return (
        <div className="mx-auto max-w-4xl border-t border-border/50 pt-24">
            {/* Header */}
            <div className="mb-12 space-y-4 text-center">
                <div className="mb-2 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10">
                    <HelpCircle className="h-6 w-6 text-primary" />
                </div>
                <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">
                    Pricing, plans, and the fine print.
                </h2>
                <p className="mx-auto max-w-lg text-muted-foreground">
                    Straight answers on limits, billing, and how we stack up. Still stuck?{" "}
                    <a href="mailto:hi@anon.li" className="text-primary hover:underline">
                        Email us
                    </a>
                    .
                </p>
            </div>

            {/* Search */}
            <div className="relative mx-auto mb-10 max-w-md">
                <Search className="absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                    type="text"
                    aria-label="Search questions"
                    placeholder="Search questions..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full rounded-full border border-border/50 bg-secondary/50 py-3 pr-4 pl-11 text-sm transition-all placeholder:text-muted-foreground focus:border-primary/30 focus:ring-2 focus:ring-primary/20 focus:outline-none"
                />
            </div>

            {/* Search Results */}
            {filteredCategories ? (
                <div className="space-y-8">
                    {filteredCategories.length === 0 ? (
                        <div className="py-12 text-center text-muted-foreground">
                            <p>No results found for &quot;{searchQuery}&quot;</p>
                            <button
                                onClick={() => setSearchQuery("")}
                                className="mt-2 text-sm text-primary hover:underline"
                            >
                                Clear search
                            </button>
                        </div>
                    ) : (
                        filteredCategories.map((category) => (
                            <div key={category.id} className="space-y-3">
                                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                                    <category.icon className="h-4 w-4" />
                                    {category.name}
                                </div>
                                <div className="space-y-2">
                                    {category.items.map((item) => (
                                        <FAQItem
                                            key={item.question}
                                            item={item}
                                            isOpen={openItems.has(itemKey(category.id, item))}
                                            onToggle={() => toggleItem(itemKey(category.id, item))}
                                        />
                                    ))}
                                </div>
                            </div>
                        ))
                    )}
                </div>
            ) : (
                <>
                    {/* Category Pills */}
                    <div className="mb-10 flex flex-wrap justify-center gap-3">
                        {FAQ_CATEGORIES.map((category) => (
                            <CategoryCard
                                key={category.id}
                                category={category}
                                isActive={activeCategory === category.id}
                                onClick={() => setActiveCategory(category.id)}
                            />
                        ))}
                    </div>

                    {/* Category Content */}
                    {currentCategory && (
                        <div className="rounded-3xl border border-border/50 bg-card p-6 md:p-8">
                            <div className="mb-6 flex items-center gap-3 border-b border-border/50 pb-4">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
                                    <currentCategory.icon className="h-5 w-5 text-primary" />
                                </div>
                                <div>
                                    <h3 className="font-serif text-lg font-medium">{currentCategory.name}</h3>
                                    <p className="text-sm text-muted-foreground">{currentCategory.description}</p>
                                </div>
                            </div>
                            <div className="space-y-2">
                                {currentCategory.items.map((item) => (
                                    <FAQItem
                                        key={item.question}
                                        item={item}
                                        isOpen={openItems.has(itemKey(currentCategory.id, item))}
                                        onToggle={() => toggleItem(itemKey(currentCategory.id, item))}
                                    />
                                ))}
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    )
}
