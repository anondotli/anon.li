import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"

import { personalScope } from "@/lib/auth/ownership"
import { registerMcpTool } from "@/lib/mcp/define-tool"
import { toolResult } from "@/lib/mcp/invoke"
import type { McpSession } from "@/lib/mcp/types"
import { RecipientService } from "@/lib/services/recipient"

export function registerRecipientTools(server: McpServer, session: McpSession) {
    registerMcpTool(
        server,
        session,
        "list_recipients",
        {
            title: "List recipients",
            description:
                "List recipient email addresses that aliases can forward to. Only verified recipients can be used as alias destinations.",
            annotations: {
                title: "List recipients",
                readOnlyHint: true,
                openWorldHint: false,
            },
            inputSchema: z.object({}),
            outputSchema: z.object({
                total: z.number(),
                recipients: z.array(
                    z.object({
                        id: z.string(),
                        email: z.string(),
                        verified: z.boolean(),
                        is_default: z.boolean(),
                        has_pgp: z.boolean(),
                        created_at: z.string(),
                    }),
                ),
            }),
        },
        // Reads use the general API bucket (matches REST GET /api/v1/recipient);
        // the tighter recipientOps bucket is for writes that send email.
        { scope: "anon.li:aliases", rateLimit: "api" },
        async (_args, user) => {
            const recipients = await RecipientService.getRecipients(personalScope(user.id))
            return toolResult({
                total: recipients.length,
                recipients: recipients.map((r) => ({
                    id: r.id,
                    email: r.email,
                    verified: r.verified,
                    is_default: r.isDefault,
                    has_pgp: Boolean(r.pgpFingerprint),
                    created_at: r.createdAt.toISOString(),
                })),
            })
        },
    )

    registerMcpTool(
        server,
        session,
        "add_recipient",
        {
            title: "Add recipient",
            description:
                "Add a new recipient email address that aliases can forward to. anon.li sends a verification email to that address; the recipient cannot be used for aliases until the link in it is clicked. Fails with CONFLICT if the address is already a recipient.",
            annotations: {
                title: "Add recipient",
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: true,
            },
            inputSchema: z.object({
                email: z
                    .string()
                    .trim()
                    .toLowerCase()
                    .email()
                    .max(254)
                    .describe("Email address to add as a forwarding destination"),
            }),
            outputSchema: z.object({
                id: z.string(),
                email: z.string(),
                verified: z.boolean(),
                verification_sent: z.boolean(),
                message: z.string(),
            }),
        },
        { scope: "anon.li:aliases", rateLimit: "recipientOps" },
        async ({ email }, user) => {
            const recipient = await RecipientService.addRecipient(personalScope(user.id), email)
            return toolResult({
                id: recipient.id,
                email: recipient.email,
                verified: recipient.verified,
                verification_sent: true,
                message:
                    "Verification email sent. The recipient must click the link before this address can receive alias mail.",
            })
        },
    )
}
