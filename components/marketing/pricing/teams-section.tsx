"use client"

import { Building2, Users } from "lucide-react"
import Link from "next/link"

import { FeatureItem } from "@/components/marketing/feature-item"
import { CardRibbon } from "@/components/marketing/pricing/card-ribbon"
import { Button } from "@/components/ui/button"
import { BUSINESS_PLAN, ENTERPRISE_PLAN, BUSINESS_SEAT_PRICE } from "@/config/plans"
import type { AppSession } from "@/lib/auth/session"

interface PricingTeamsSectionProps {
    user: AppSession["user"] | null
    isYearly: boolean
}

/**
 * Teams (per-seat Business) + Enterprise (sales-led) pricing cards. These are
 * structurally different from the free/plus/pro PricingPlanCard — per-seat
 * pricing and a contact-sales path — so they live in their own section.
 */
export function PricingTeamsSection({ user, isYearly }: PricingTeamsSectionProps) {
    const seatMonthly = (isYearly ? BUSINESS_SEAT_PRICE.yearly / 12 : BUSINESS_SEAT_PRICE.monthly).toFixed(2)
    const businessCta = user ? "/dashboard/team" : "/register"

    return (
        <div id="teams" className="mx-auto mb-24 max-w-5xl scroll-mt-24">
            <div className="mb-10 space-y-3 text-center">
                <h2 className="font-serif text-3xl font-medium text-primary md:text-4xl">Built for teams</h2>
                <p className="mx-auto max-w-2xl leading-relaxed font-light text-muted-foreground">
                    Share aliases, custom domains, and encrypted files across your organization — with centralized
                    billing, member management, and role-based access.
                </p>
            </div>

            <div className="grid items-start gap-8 md:grid-cols-2">
                {/* Business — per seat */}
                <div className="relative flex flex-col gap-6 overflow-hidden rounded-[2rem] border border-primary/20 bg-card p-8 transition-all duration-300 hover:shadow-xl hover:shadow-primary/5">
                    <CardRibbon label="Teams" />
                    <div className="space-y-4">
                        <div className="flex items-center gap-2">
                            <Users className="h-5 w-5 text-primary" />
                            <h3 className="font-serif text-xl font-medium">{BUSINESS_PLAN.name}</h3>
                        </div>
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <div className="flex items-baseline gap-1">
                                <span className="font-serif text-4xl font-normal">${seatMonthly}</span>
                                <span className="text-sm font-light text-muted-foreground">/seat/mo</span>
                            </div>
                            {isYearly && (
                                <span className="mt-3 rounded-full bg-secondary/70 px-3 py-1 text-xs font-medium text-muted-foreground">
                                    Billed ${BUSINESS_SEAT_PRICE.yearly}/seat/year
                                </span>
                            )}
                        </div>
                        <p className="text-sm font-light text-muted-foreground">{BUSINESS_PLAN.description}</p>
                        <div className="my-2 h-px w-full bg-primary/10" />
                    </div>
                    <Button
                        asChild
                        className="h-10 w-full rounded-full bg-primary text-sm font-medium text-primary-foreground shadow-md shadow-primary/10 hover:bg-primary/90"
                    >
                        <Link href={businessCta}>{user ? "Create a team" : "Get started"}</Link>
                    </Button>
                    <ul className="space-y-3 text-sm text-muted-foreground">
                        {BUSINESS_PLAN.features.map((feature, i) => (
                            <FeatureItem key={i} included text={feature} />
                        ))}
                    </ul>
                </div>

                {/* Enterprise — sales-led */}
                <div className="relative flex flex-col gap-6 overflow-hidden rounded-[2rem] bg-secondary p-8 transition-all duration-300 hover:shadow-xl hover:shadow-primary/5">
                    <div className="space-y-4">
                        <div className="flex items-center gap-2">
                            <Building2 className="h-5 w-5" />
                            <h3 className="font-serif text-xl font-medium">{ENTERPRISE_PLAN.name}</h3>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className="font-serif text-4xl font-normal">Custom</span>
                        </div>
                        <p className="text-sm font-light text-muted-foreground">{ENTERPRISE_PLAN.description}</p>
                        <div className="my-2 h-px w-full bg-border/50" />
                    </div>
                    <Button asChild variant="outline" className="h-10 w-full rounded-full text-sm font-medium">
                        <Link href="mailto:hi@anon.li?subject=anon.li%20Enterprise">Contact sales</Link>
                    </Button>
                    <ul className="space-y-3 text-sm text-muted-foreground">
                        {ENTERPRISE_PLAN.features.map((feature, i) => (
                            <FeatureItem key={i} included text={feature} />
                        ))}
                    </ul>
                </div>
            </div>
        </div>
    )
}
