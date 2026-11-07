"use client"

import { Check, Copy, Gift, Users } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useClipboard } from "@/hooks/use-clipboard"

interface InviteFriendsProps {
    link: string
    successfulReferrals: number
    /** ISO date string, or null unless complimentary Plus is currently active. */
    plusUntil: string | null
    rewardDays: number
}

export function InviteFriends({ link, successfulReferrals, plusUntil, rewardDays }: InviteFriendsProps) {
    const { copied, copy: copyToClipboard } = useClipboard()

    const copy = async () => {
        if (await copyToClipboard(link)) {
            toast.success("Referral link copied!")
        }
    }

    const plusUntilLabel = plusUntil
        ? new Date(plusUntil).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
        : null

    return (
        <Card className="rounded-3xl border-border/40 shadow-sm">
            <CardContent className="space-y-5 p-6">
                <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                        <Gift className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                        <p className="font-medium">Invite friends, get Plus free</p>
                        <p className="text-sm text-muted-foreground">
                            When a friend signs up with your link, you <span className="text-foreground">both</span> get{" "}
                            {rewardDays} days of Plus for free, and it stacks with every referral.
                        </p>
                    </div>
                </div>

                <div className="flex gap-2">
                    <Input
                        value={link}
                        readOnly
                        aria-label="Your referral link"
                        className="h-11 rounded-xl border-0 bg-secondary/30 font-mono text-xs"
                    />
                    <Button
                        variant="outline"
                        size="icon"
                        onClick={copy}
                        aria-label="Copy referral link"
                        className="h-11 w-11 shrink-0 rounded-xl border-border/50 hover:border-primary/30 hover:bg-primary/5"
                    >
                        {copied ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
                    </Button>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-2">
                        <Users className="h-4 w-4 text-primary" />
                        {successfulReferrals} {successfulReferrals === 1 ? "friend" : "friends"} joined
                    </span>
                    {plusUntilLabel && (
                        <span className="inline-flex items-center gap-2">
                            <Gift className="h-4 w-4 text-primary" />
                            Plus active until {plusUntilLabel}
                        </span>
                    )}
                </div>
            </CardContent>
        </Card>
    )
}
