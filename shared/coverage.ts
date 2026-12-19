import { z } from "zod";

import { taipei } from "./intraday";

export const feedKind = z.enum(["media", "community", "all"]);
export const newsDate = z.iso.date();
export const shift = (d: string, count: number) =>
  new Date(Date.parse(d) + count * 86400000).toISOString().slice(0, 10);
export function dateIssue(from: string, to: string, today: string) {
  if (!newsDate.safeParse(from).success || !newsDate.safeParse(to).success)
    return "請填寫完整日期。";
  if (from > to) return "起日不能晚於迄日。";
  if (to > today) return "迄日不能晚於台北今天。";
  if (Date.parse(to) - Date.parse(from) > 6 * 86400000)
    return "每次最多查 7 個日曆日（含起迄日）。";
  return "";
}
export function coverageView(params: URLSearchParams, now = Date.now()) {
  const report = params.get("report");
  if (report === "checkup") return { report } as const;
  if (report === "holdings") return { report } as const;
  if (report !== "news") return null;
  const to = params.get("to") ?? taipei(now).slice(0, 10);
  const from =
    params.get("from") ?? (newsDate.safeParse(to).success ? shift(to, -2) : "");
  const kind = feedKind.safeParse(params.get("kind")).data ?? "media";
  return { report, from, to, kind } as const;
}
export type Coverage = NonNullable<ReturnType<typeof coverageView>>;
