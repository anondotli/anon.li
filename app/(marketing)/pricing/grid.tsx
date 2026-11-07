"use client"

import { Mail, FileUp, ClipboardList, ChevronDown } from "lucide-react"
import { useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import { PricingFAQ } from "@/components/marketing/pricing/faq"
import { PricingPlanCard } from "@/components/marketing/pricing/plan-card"
import { PricingPromoBanner } from "@/components/marketing/pricing/promo-banner"
import { PricingTeamsSection } from "@/components/marketing/pricing/teams-section"
import { PricingToggle } from "@/components/marketing/pricing/toggle"
import { PricingTrustRow } from "@/components/marketing/pricing/trust-row"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BUNDLE_PLANS, ALIAS_PLANS, DROP_PLANS, FORM_PLANS, type PlanDefinition } from "@/config/plans"
import type { Promotion } from "@/config/promotions"
import type { AppSession } from "@/lib/auth/session"

interface PricingGridProps {
    user: AppSession["user"] | null
    currentPlanId: string | null
    /** Running promotion, already filtered server-side to non-paying viewers. */
    promotion: Promotion | null
}

type ProductType = "bundle" | "alias" | "drop" | "form"
type IndividualProduct = "alias" | "drop" | "form"
type PlanTier = "free" | "plus" | "pro"

type PlanSet = Record<PlanTier, PlanDefinition>

// Individual (single-product) plans live behind a disclosure. The bundle is the
// headline offer because the billing system only allows one active subscription
// per user (see actions/create-checkout-session.ts) — mixing per-product subs
// isn't actually possible, so leading with the bundle matches how billing works.
const INDIVIDUAL_CONFIG: Record<
    IndividualProduct,
    { name: string; description: string; icon: typeof Mail; plans: PlanSet }
> = {
    alias: {
        name: "Alias",
        description: "Anonymous email aliases to protect your inbox",
        icon: Mail,
        plans: ALIAS_PLANS,
    },
    drop: {
        name: "Drop",
        description: "End-to-end encrypted file sharing",
        icon: FileUp,
        plans: DROP_PLANS,
    },
    form: {
        name: "Form",
        description: "End-to-end encrypted forms for confidential intake",
        icon: ClipboardList,
        plans: FORM_PLANS,
    },
}

function parseHighlight(raw: string | null): { product: ProductType; tier: PlanTier } | null {
    if (!raw) return null
    const [p, t] = raw.split("_")
    const productOk = p === "bundle" || p === "alias" || p === "drop" || p === "form"
    const tierOk = t === "plus" || t === "pro" || t === "free"
    if (!productOk || !tierOk) return null
    return { product: p as ProductType, tier: t as PlanTier }
}

const TIER_ROW: { id: PlanTier; isPopular?: boolean; isDark?: boolean }[] = [
    { id: "free" },
    { id: "plus", isPopular: true },
    { id: "pro", isDark: true },
]

export function PricingGrid({ user, currentPlanId, promotion }: PricingGridProps) {
    const searchParams = useSearchParams()
    const [isYearly, setIsYearly] = useState(true)

    // `?highlight=<product>_<tier>` (from upgrade dialogs and growth emails) takes
    // precedence, then the legacy `?alias` / `?drop` / `?form` presence flags from
    // product marketing pages. Anything pointing at a single product opens the
    // individual-plans disclosure and pre-selects that product.
    const initial = (() => {
        const parsed = parseHighlight(searchParams.get("highlight"))
        if (parsed) return { product: parsed.product, tier: parsed.tier }
        if (searchParams.has("alias")) return { product: "alias" as const, tier: null }
        if (searchParams.has("drop")) return { product: "drop" as const, tier: null }
        if (searchParams.has("form")) return { product: "form" as const, tier: null }
        return { product: "bundle" as const, tier: null }
    })()

    const wantsIndividual = initial.product !== "bundle"
    const [showIndividual, setShowIndividual] = useState(wantsIndividual)
    const [individualProduct, setIndividualProduct] = useState<IndividualProduct>(
        wantsIndividual ? (initial.product as IndividualProduct) : "alias",
    )
    const [highlightedTier, setHighlightedTier] = useState<PlanTier | null>(initial.tier)

    const highlightRef = useRef<HTMLDivElement | null>(null)
    const individualRef = useRef<HTMLDivElement | null>(null)
    const shouldScrollOnMount = useRef(Boolean(initial.tier || wantsIndividual))

    // On mount, scroll the highlighted card (or the opened individual section) into
    // view so emailed/deep links land directly on the card they were pitching.
    useEffect(() => {
        if (!shouldScrollOnMount.current) return
        const node = highlightRef.current ?? individualRef.current
        if (!node) return
        const frame = requestAnimationFrame(() => {
            node.scrollIntoView({ behavior: "smooth", block: "center" })
        })
        // Drop the ring after 6s so the page doesn't stay permanently "noisy".
        const timeout = window.setTimeout(() => setHighlightedTier(null), 6000)
        return () => {
            cancelAnimationFrame(frame)
            window.clearTimeout(timeout)
        }
    }, [])

    const handleIndividualChange = (next: IndividualProduct) => {
        setIndividualProduct(next)
        setHighlightedTier(null)
    }

    // Only the targeted product shows the highlight ring + owns the scroll ref.
    const highlightProduct: ProductType = wantsIndividual ? individualProduct : "bundle"

    const renderRow = (plans: PlanSet, product: ProductType) => {
        const tierForRow = highlightProduct === product ? highlightedTier : null
        return (
            <div className="mx-auto grid max-w-7xl items-start gap-8 md:grid-cols-3">
                {TIER_ROW.map(({ id, isPopular, isDark }) => (
                    <div key={id} ref={tierForRow === id ? highlightRef : null}>
                        <PricingPlanCard
                            plan={plans[id]}
                            user={user}
                            isYearly={isYearly}
                            planId={id}
                            product={product}
                            currentPlanId={currentPlanId}
                            isPopular={isPopular}
                            isDark={isDark}
                            isHighlighted={tierForRow === id}
                            promotion={promotion}
                        />
                    </div>
                ))}
            </div>
        )
    }

    return (
        <div className="bg-background py-24 md:py-32">
            <div className="container mx-auto max-w-6xl px-6">
                <div className="mb-12 space-y-6 text-center">
                    <h1 className="font-serif text-5xl font-medium tracking-tight text-primary md:text-6xl">
                        Start free.
                        <br />
                        <span className="italic">Upgrade when you outgrow it.</span>
                    </h1>
                    <p className="mx-auto max-w-2xl text-lg leading-relaxed font-light text-muted-foreground">
                        One plan for everything: email aliases, end-to-end encrypted file drops, and confidential forms.
                        No trials, no upsell popups — Free is designed to be usable forever.
                    </p>
                </div>

                {promotion && <PricingPromoBanner promotion={promotion} />}

                {/* Billing Toggle */}
                <div className="mb-12 flex justify-center">
                    <PricingToggle isYearly={isYearly} onToggle={setIsYearly} />
                </div>

                {/* Bundle — the headline offer */}
                <div className="mb-10">{renderRow(BUNDLE_PLANS, "bundle")}</div>

                {/* Individual products — quiet secondary path */}
                <div ref={individualRef} className="mx-auto mb-24 max-w-7xl">
                    <div className="flex justify-center">
                        <button
                            type="button"
                            onClick={() => setShowIndividual((v) => !v)}
                            aria-expanded={showIndividual}
                            className="inline-flex items-center gap-2 rounded-full border border-border/60 bg-secondary/30 px-5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:border-primary/20 hover:text-foreground"
                        >
                            Only need one product? Compare Alias, Drop &amp; Form plans
                            <ChevronDown
                                className={`h-4 w-4 transition-transform ${showIndividual ? "rotate-180" : ""}`}
                            />
                        </button>
                    </div>

                    {showIndividual && (
                        <div className="mt-10 space-y-8">
                            <Tabs
                                value={individualProduct}
                                onValueChange={(v) => handleIndividualChange(v as IndividualProduct)}
                            >
                                <TabsList className="mx-auto grid h-auto w-full max-w-md grid-cols-3 rounded-2xl bg-secondary/50 p-1.5">
                                    {(Object.keys(INDIVIDUAL_CONFIG) as IndividualProduct[]).map((key) => {
                                        const config = INDIVIDUAL_CONFIG[key]
                                        const Icon = config.icon
                                        return (
                                            <TabsTrigger
                                                key={key}
                                                value={key}
                                                className="flex items-center gap-2 rounded-xl px-4 py-3 transition-all data-[state=active]:bg-background data-[state=active]:shadow-sm"
                                            >
                                                <Icon className="h-4 w-4" />
                                                <span className="font-medium">{config.name}</span>
                                            </TabsTrigger>
                                        )
                                    })}
                                </TabsList>
                            </Tabs>

                            <p className="text-center font-light text-muted-foreground">
                                {INDIVIDUAL_CONFIG[individualProduct].description}
                            </p>

                            {renderRow(INDIVIDUAL_CONFIG[individualProduct].plans, individualProduct)}
                        </div>
                    )}
                </div>

                {/* Teams & Enterprise */}
                <PricingTeamsSection user={user} isYearly={isYearly} />

                {/* Privacy trust row */}
                <PricingTrustRow />

                {/* FAQ Section */}
                <PricingFAQ />
            </div>
        </div>
    )
}
