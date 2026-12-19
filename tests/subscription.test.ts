import { it, expect, vi, afterEach } from "vitest";

import { isSubscriptionLimit, limitCode } from "../app/lib/subscription-limit";
import { createChatGPTSubscriptionFetch } from "../node_modules/@agent-native/core/dist/agent/engine/chatgpt-subscription-engine.js";
import { classifyProviderError } from "../node_modules/@agent-native/core/dist/agent/engine/error-detail.js";

vi.mock(
  "../node_modules/@agent-native/core/dist/server/chatgpt-subscription-oauth.js",
  () => ({
    getChatGPTSubscriptionAccess: async () => ({ accessToken: "fixture" }),
    markChatGPTSubscriptionReconnectRequired: () => {
      throw new Error("Unexpected OAuth reset");
    },
  }),
);
afterEach(() => {
  vi.unstubAllGlobals();
});
const legacy =
  "Error: The ChatGPT user has reached their Subscription Sharing usage limit. Ask the user to try again after their usage limit resets or use an API key instead.";
it("舊版錯誤訊息與新版代碼均提示用量，其他錯誤不誤判", () => {
  expect(isSubscriptionLimit({ message: legacy })).toBe(true);
  expect(isSubscriptionLimit({ details: legacy, code: "runtime_error" })).toBe(
    true,
  );
  expect(isSubscriptionLimit({ code: limitCode })).toBe(true);
  expect(
    isSubscriptionLimit({ code: "http_429", message: "Too many requests" }),
  ).toBe(false);
  expect(
    isSubscriptionLimit({ code: "subscription_sharing_usage_unavailable" }),
  ).toBe(false);
});
function request() {
  return createChatGPTSubscriptionFetch("test@example.test")(
    "https://api.openai.com/v1/responses",
    { method: "POST", body: JSON.stringify({ input: [], model: "fixture" }) },
  );
}
it.each([{ code: limitCode, message: "cap" }, { message: legacy }])(
  "用量上限只送一次，不清除授權",
  async (error) => {
    const mock = vi.fn(async () => Response.json({ error }, { status: 429 }));
    vi.stubGlobal("fetch", mock);
    const result = await request().catch((err) => err);
    expect(result).toMatchObject({ code: limitCode, isRetryable: false });
    expect(classifyProviderError(result)).toMatchObject({
      errorCode: limitCode,
      providerRetryable: false,
    });
    expect(mock).toHaveBeenCalledTimes(1);
  },
);
it("一般 429 的內容和重試提示完整保留", async () => {
  const error = { code: "rate_limit_exceeded", message: "Please wait." };
  vi.stubGlobal("fetch", async () =>
    Response.json({ error }, { status: 429, headers: { "Retry-After": "7" } }),
  );
  const response = await request();
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("7");
  expect(await response.json()).toEqual({ error });
});
