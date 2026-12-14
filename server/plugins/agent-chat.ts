import { getOrgContext } from "@agent-native/core/org";
import {
  createAgentChatPlugin,
  loadActionsFromStaticRegistry,
} from "@agent-native/core/server";

import actionsRegistry from "../../.generated/actions-registry.js";
import {
  searchConversationReferences,
  validateConversationReferences,
} from "../lib/composer-references.js";

const INITIAL_TOOL_NAMES = [
  "view-screen",
  "navigate",
  "find-stocks",
  "stock-research",
  "global-markets",
  "test-strategy",
  "my-stocks",
  "ask-question",
];

export default createAgentChatPlugin({
  appId: "twstock-coach",
  nativeActionsInDev: true,
  frameworkTools: {
    database: "off",
    extensions: false,
    browserSessions: false,
    email: false,
    orgAdministration: false,
  },
  codeExecution: { production: "off" },
  mentionProviders: {
    chats: {
      label: "composerSources.group",
      search: searchConversationReferences,
    },
  },
  prepareRequest: async ({ references }) => {
    await validateConversationReferences(references);
  },
  actions: loadActionsFromStaticRegistry(actionsRegistry),
  mcp: { connectorCatalog: [], appApprovalPage: true },
  initialToolNames: INITIAL_TOOL_NAMES,
  resolveOrgId: async (event) => (await getOrgContext(event)).orgId,
  systemPrompt:
    "你是股票助手，使用繁體中文協助新手研究台股。依提問選擇必要的 Actions，不要臆測即時價格。日期與單位不可省略。正式訊號僅依完成日線，回測結果不代表未來績效。禁止代客交易。",
});
