import { formatDateTime, formatRelativeTime } from "@/lib/format"

/**
 * For client components, which render on the server and then in the browser. The
 * wording can change in between ("5 minutes ago"), and React would report it.
 */
export function RelativeTime({ date }: { date: Date | string }) {
    return (
        <time dateTime={new Date(date).toISOString()} title={formatDateTime(date)} suppressHydrationWarning>
            {formatRelativeTime(date)}
        </time>
    )
}
