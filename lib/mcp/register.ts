import type { McpServer } from "@modelcontextprotocol/server"

import { registerAliasTools } from "./tools/aliases"
import { registerDropTools } from "./tools/drops"
import { registerFormTools } from "./tools/forms"
import { registerRecipientTools } from "./tools/recipients"
import type { McpSession } from "./types"

export function registerAllTools(server: McpServer, session: McpSession) {
    registerAliasTools(server, session)
    registerRecipientTools(server, session)
    registerDropTools(server, session)
    registerFormTools(server, session)
}
