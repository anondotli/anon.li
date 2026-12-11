import { CheckCircle2, Clock, MailCheck, XCircle } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { requiresTwoFactorChallenge } from "@/lib/auth/access-policy"
import { EMAIL_CHANGE_ERRORS } from "@/lib/auth/email-change"
import { getSession } from "@/lib/auth/session"
import { getAccountEmailForwarding } from "@/lib/services/account-email"

export const metadata: Metadata = {
    title: "Change Email",
    robots: { index: false, follow: false },
}

interface EmailChangePageProps {
    searchParams: Promise<{ step?: string | string[]; error?: string | string[] }>
}

interface ResultCardProps {
    icon: ReactNode
    title: string
    description: ReactNode
    children?: ReactNode
    action: { href: string; label: string }
}

function ResultCard({ icon, title, description, children, action }: ResultCardProps) {
    return (
        <Card className="w-full max-w-md">
            <CardHeader className="text-center">
                {icon}
                <CardTitle className="mt-4">{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardContent className="grid justify-items-center gap-4">
                {children}
                <Button asChild>
                    <Link href={action.href}>{action.label}</Link>
                </Button>
            </CardContent>
        </Card>
    )
}

const SETTINGS = { href: "/dashboard/settings", label: "Go to settings" }
const failureIcon = <XCircle className="mx-auto h-12 w-12 text-destructive" />

/** Only known codes are rendered; the query string is never echoed. */
function ErrorResult({ code }: { code: string }) {
    switch (code) {
        case "TOKEN_EXPIRED":
            return (
                <ResultCard
                    icon={<Clock className="mx-auto h-12 w-12 text-amber-500" />}
                    title="Link expired"
                    description="Email change links expire after an hour. Start the change again from your settings."
                    action={SETTINGS}
                />
            )
        case "INVALID_USER":
            return (
                <ResultCard
                    icon={failureIcon}
                    title="Signed in to another account"
                    description="This link belongs to a different anon.li account. Sign out, then open the link again."
                    action={SETTINGS}
                />
            )
        case EMAIL_CHANGE_ERRORS.emailUnavailable:
            return (
                <ResultCard
                    icon={failureIcon}
                    title="Address unavailable"
                    description="That email address can no longer be used for your account. Start again with a different address."
                    action={SETTINGS}
                />
            )
        case EMAIL_CHANGE_ERRORS.accountUnavailable:
            return (
                <ResultCard
                    icon={failureIcon}
                    title="Email change unavailable"
                    description="This account can't change its email address right now."
                    action={{ href: "/", label: "Go to anon.li" }}
                />
            )
        default:
            return (
                <ResultCard
                    icon={failureIcon}
                    title="Invalid link"
                    description="This link is invalid or was already used. If you already confirmed it, your settings show your current email address."
                    action={SETTINGS}
                />
            )
    }
}

async function completeResult(): Promise<ReactNode> {
    const session = await getSession()
    const email = session && !requiresTwoFactorChallenge(session) ? session.user.email : null
    if (!session || !email) {
        return (
            <ResultCard
                icon={<CheckCircle2 className="mx-auto h-12 w-12 text-green-500" />}
                title="Email address updated"
                description="Sign in with your new email address from now on."
                action={{ href: "/login", label: "Sign in" }}
            />
        )
    }

    const { defaultRecipientEmail } = await getAccountEmailForwarding(session.user.id, email)
    return (
        <ResultCard
            icon={<CheckCircle2 className="mx-auto h-12 w-12 text-green-500" />}
            title="Email address updated"
            description={
                <>
                    Your account now uses <strong>{email}</strong>. Sign in with it from now on.
                </>
            }
            action={SETTINGS}
        >
            {defaultRecipientEmail && defaultRecipientEmail !== email && (
                <p className="text-center text-sm text-muted-foreground">
                    New aliases still forward to <strong>{defaultRecipientEmail}</strong>. You can change that in{" "}
                    <Link href="/dashboard/alias/recipients" className="underline underline-offset-4">
                        Recipients
                    </Link>
                    .
                </p>
            )}
        </ResultCard>
    )
}

function first(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value
}

export default async function EmailChangePage({ searchParams }: EmailChangePageProps) {
    const params = await searchParams
    const error = first(params.error)
    const step = first(params.step)

    let result: ReactNode
    if (error) {
        result = <ErrorResult code={error} />
    } else if (step === "complete") {
        result = await completeResult()
    } else if (step === "confirmed") {
        result = (
            <ResultCard
                icon={<MailCheck className="mx-auto h-12 w-12 text-primary" />}
                title="Check your new inbox"
                description="Thanks for confirming. We sent a link to your new email address: open it within an hour to finish. Until then, keep signing in with your current address."
                action={SETTINGS}
            />
        )
    } else {
        result = <ErrorResult code="INVALID_TOKEN" />
    }

    return <div className="container flex min-h-screen items-center justify-center py-12">{result}</div>
}
