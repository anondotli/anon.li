"use client"

import { AlertTriangle } from "lucide-react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"

import type { Report, DropDetails, AliasDetails, FormDetails } from "./types"
import { ACTION_DESCRIPTIONS, ACTION_LABELS, getBanScope, STATUS_LABELS } from "./utils"

interface ReviewActionsProps {
    report: Report
    drop?: DropDetails | null
    alias?: AliasDetails | null
    form?: FormDetails | null
    newStatus: string
    setNewStatus: (v: string) => void
    actionTaken: string
    onActionChange: (v: string) => void
    ownerReason: string
    setOwnerReason: (v: string) => void
    reviewNotes: string
    setReviewNotes: (v: string) => void
}

export function ReviewActions({
    report,
    drop,
    alias,
    form,
    newStatus,
    setNewStatus,
    actionTaken,
    onActionChange,
    ownerReason,
    setOwnerReason,
    reviewNotes,
    setReviewNotes,
}: ReviewActionsProps) {
    const hasUser =
        report.serviceType === "drop" ? !!drop?.user : report.serviceType === "alias" ? !!alias?.user : !!form?.user
    const isDropTakenDown = report.serviceType === "drop" && drop?.takenDown
    // An owner-paused alias (active: false) can still be taken down; only the
    // takedown marker means it already was.
    const isAliasTakenDown = report.serviceType === "alias" && !!alias?.takenDownAt
    const isFormTakenDown = report.serviceType === "form" && form?.takenDown
    const isTakenDown = !!isDropTakenDown || !!isAliasTakenDown || !!isFormTakenDown
    // Matches updateReport, which skips an action the report already records.
    const isRepeat =
        (report.status !== "pending" && actionTaken === report.actionTaken) ||
        (actionTaken === "takedown" && isTakenDown)
    const banScope = getBanScope(report.serviceType)

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="status">Status</Label>
                    <Select value={newStatus} onValueChange={setNewStatus}>
                        <SelectTrigger id="status">
                            <SelectValue placeholder="Select status">{STATUS_LABELS[newStatus]}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="reviewed">
                                <div>
                                    <div>{STATUS_LABELS.reviewed}</div>
                                    <div className="text-xs text-muted-foreground">Examined, may need follow-up</div>
                                </div>
                            </SelectItem>
                            <SelectItem value="resolved">
                                <div>
                                    <div>{STATUS_LABELS.resolved}</div>
                                    <div className="text-xs text-muted-foreground">Action taken, case closed</div>
                                </div>
                            </SelectItem>
                            <SelectItem value="dismissed">
                                <div>
                                    <div>{STATUS_LABELS.dismissed}</div>
                                    <div className="text-xs text-muted-foreground">No violation found</div>
                                </div>
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                <div className="space-y-2">
                    <Label htmlFor="action">Action Taken</Label>
                    <Select value={actionTaken} onValueChange={onActionChange}>
                        <SelectTrigger id="action">
                            <SelectValue placeholder="Select action (optional)">
                                {ACTION_LABELS[actionTaken]}
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="none">
                                <div>
                                    <div>{ACTION_LABELS.none}</div>
                                    <div className="text-xs text-muted-foreground">{ACTION_DESCRIPTIONS.none}</div>
                                </div>
                            </SelectItem>
                            <SelectItem value="warning" disabled={!hasUser}>
                                <div>
                                    <div>{ACTION_LABELS.warning}</div>
                                    <div className="text-xs text-muted-foreground">
                                        {!hasUser ? "Not available — no user associated" : ACTION_DESCRIPTIONS.warning}
                                    </div>
                                </div>
                            </SelectItem>
                            <SelectItem value="takedown" disabled={isTakenDown}>
                                <div>
                                    <div>{ACTION_LABELS.takedown}</div>
                                    <div className="text-xs text-muted-foreground">
                                        {isTakenDown ? "Already taken down" : ACTION_DESCRIPTIONS.takedown}
                                    </div>
                                </div>
                            </SelectItem>
                            <SelectItem value="ban" disabled={!hasUser}>
                                <div>
                                    <div>{ACTION_LABELS.ban}</div>
                                    <div className="text-xs text-muted-foreground">
                                        {!hasUser ? "Not available — no user associated" : `Blocked from ${banScope}`}
                                    </div>
                                </div>
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {(actionTaken === "takedown" || (actionTaken && actionTaken !== "none" && hasUser)) && !isRepeat && (
                <div className="space-y-2">
                    <Label htmlFor="ownerReason">Reason (shown to the owner)</Label>
                    <Input
                        id="ownerReason"
                        placeholder="Don't mention the reporter"
                        value={ownerReason}
                        onChange={(e) => setOwnerReason(e.target.value)}
                    />
                </div>
            )}

            {/* Action Consequences Warning */}
            {actionTaken && actionTaken !== "none" && isRepeat && (
                <p className="text-sm text-muted-foreground">
                    This action was already taken. Saving the review does not repeat it.
                </p>
            )}
            {actionTaken && actionTaken !== "none" && !isRepeat && (
                <div className="flex items-start gap-2 rounded-lg border border-warning/20 bg-warning/10 p-3 text-sm text-warning">
                    <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                    <div>
                        {actionTaken === "takedown" && (
                            <>
                                Content will be disabled.{" "}
                                {hasUser
                                    ? "Owner will receive email notification and +1 TOS strike."
                                    : "There is no owner to notify."}
                            </>
                        )}
                        {actionTaken === "warning" && (
                            <>Owner will receive a warning notification about policy concerns.</>
                        )}
                        {actionTaken === "ban" && (
                            <>User will be blocked from {banScope}. Existing content remains accessible.</>
                        )}
                    </div>
                </div>
            )}

            {/* Anonymous drop notice for ban action */}
            {actionTaken === "ban" && report.serviceType === "drop" && !drop?.user && (
                <div className="flex items-start gap-2 rounded-lg border bg-muted p-3 text-sm">
                    <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
                    <div className="text-muted-foreground">
                        No user associated with this drop. Use takedown instead to disable the content.
                    </div>
                </div>
            )}

            {/* Review Notes */}
            <div className="space-y-2">
                <Label htmlFor="notes">Review Notes (admins only)</Label>
                <Textarea
                    id="notes"
                    placeholder="Add notes about your review..."
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    rows={3}
                />
            </div>
        </div>
    )
}
