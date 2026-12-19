export const usageUrl = "https://chatgpt.com/settings/usage";
export const limitCode = "subscription_sharing_usage_limit_exceeded";

type RunError = { code?: unknown; message?: unknown; details?: unknown };
export function isSubscriptionLimit(error?: RunError | null) {
  if (!error) return false;
  const matches = (text: unknown) =>
    typeof text === "string" &&
    (text.includes(limitCode) ||
      /reached their Subscription Sharing usage limit/i.test(text));
  if (
    error.code === limitCode ||
    matches(error.message) ||
    matches(error.details)
  )
    return true;
  const details = error.details;
  if (!details || typeof details !== "object") return false;
  return (
    ("code" in details && details.code === limitCode) ||
    ("message" in details && matches(details.message))
  );
}
