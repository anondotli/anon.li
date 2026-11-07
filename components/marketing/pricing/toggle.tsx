"use client"

import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"

interface PricingToggleProps {
    isYearly: boolean
    onToggle: (checked: boolean) => void
}

export function PricingToggle({ isYearly, onToggle }: PricingToggleProps) {
    return (
        <div className="flex items-center justify-center space-x-4">
            <Label
                htmlFor="pricing-mode"
                className={`text-base ${!isYearly ? "font-semibold text-foreground" : "text-muted-foreground"}`}
            >
                Monthly
            </Label>
            <Switch id="pricing-mode" checked={isYearly} onCheckedChange={onToggle} />
            <Label
                htmlFor="pricing-mode"
                className={`text-base ${isYearly ? "font-semibold text-foreground" : "text-muted-foreground"}`}
            >
                Yearly{" "}
                <span className="ml-1.5 inline-flex items-center rounded-full border border-success/20 bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                    Save up to 25%
                </span>
            </Label>
        </div>
    )
}
