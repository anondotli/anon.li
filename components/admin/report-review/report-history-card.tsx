"use client"

import { History } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { getReportStatusInfo, getReasonLabel } from "@/lib/format"

import { RelativeTime } from "../relative-time"
import type { PreviousReport } from "./types"

interface ReportHistoryCardProps {
    previousReports: {
        count: number
        recent: PreviousReport[]
    }
}

export function ReportHistoryCard({ previousReports }: ReportHistoryCardProps) {
    if (previousReports.count === 0) return null

    return (
        <Card>
            <CardHeader className="py-3">
                <CardTitle className="flex items-center justify-between text-sm font-medium">
                    <span className="flex items-center gap-2">
                        <History className="h-4 w-4" />
                        Report History
                        <Badge variant="secondary">{previousReports.count} other</Badge>
                    </span>
                </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
                <div className="space-y-2">
                    {previousReports.recent.map((prev) => {
                        const prevStatus = getReportStatusInfo(prev.status)
                        return (
                            <div
                                key={prev.id}
                                className="flex items-center justify-between border-b py-1 text-sm last:border-0"
                            >
                                <div className="flex items-center gap-2">
                                    <Badge variant="outline" className="text-xs">
                                        {getReasonLabel(prev.reason)}
                                    </Badge>
                                    <Badge
                                        variant={prevStatus.variant}
                                        className={`text-xs ${prevStatus.className || ""}`}
                                    >
                                        {prevStatus.label}
                                    </Badge>
                                    {prev.actionTaken && prev.actionTaken !== "none" && (
                                        <span className="text-xs text-muted-foreground">({prev.actionTaken})</span>
                                    )}
                                </div>
                                <span className="text-xs text-muted-foreground">
                                    <RelativeTime date={prev.createdAt} />
                                </span>
                            </div>
                        )
                    })}
                </div>
            </CardContent>
        </Card>
    )
}
