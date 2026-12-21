import { z } from "zod";

import { numberText as fmt, reportMarkdown, type Checkup } from "./checkup";
import { period, type Selection } from "./market";

const price = z.number().positive();
const baseline = z.object({
  date: z.iso.date(),
  close: price,
  ma5: price,
  ma20: price,
  outgoing: price,
  outgoingDate: z.iso.date(),
});
export const savedReview = baseline.extend({
  period,
  generatedAt: z.iso.datetime(),
  headline: z.string().max(300),
  markdown: z.string().max(64000),
});
export type SavedReview = z.infer<typeof savedReview>;
export type ReviewRow = {
  date: string;
  final: boolean;
  close: number;
  ma5: number | null;
  ma20: number | null;
};
type Base = z.infer<typeof baseline>;
type IndexDay = { date: string; close: number };

// Keep the full precision of both means. A displayed 0.01 difference can be rounding.
function baseAt(bars: ReviewRow[], i: number): Base | null {
  const r = bars[i],
    outgoing = bars[i - 4];
  if (!r || !outgoing || r.ma5 == null || r.ma20 == null) return null;
  return {
    date: r.date,
    close: r.close,
    ma5: r.ma5,
    ma20: r.ma20,
    outgoing: outgoing.close,
    outgoingDate: outgoing.date,
  };
}
export function reviewKey(user: string, stock: Selection) {
  return [
    "twstock",
    "review",
    "v1",
    encodeURIComponent(user),
    stock.market,
    stock.symbol,
  ].join(":");
}
export function parseReviews(raw: string | null) {
  if (raw === null) return [];
  const parsed = z.array(savedReview).parse(JSON.parse(raw));
  if (new Set(parsed.map((r) => r.date)).size !== parsed.length)
    throw Error("追蹤日重複");
  return parsed.sort((a, b) => b.date.localeCompare(a.date));
}

export function captureReview(rows: ReviewRow[], report: Checkup) {
  const bars = rows.filter((r) => r.final);
  const base = baseAt(bars, bars.length - 1);
  const brief = report.brief;
  if (
    !base ||
    !brief ||
    brief.conflict ||
    brief.behind ||
    report.confirmedDate !== base.date ||
    report.metrics.close?.value !== base.close ||
    report.metrics.ma20?.value !== base.ma20 ||
    report.count !== bars.length ||
    report.firstDate !== bars[0]?.date ||
    report.reviewDays?.at(-1)?.date !== base.date ||
    !brief.benchmark ||
    brief.benchmark.previousDate !== bars.at(-2)?.date ||
    Date.parse(report.generatedAt) - Date.parse(base.date) > 7 * 86400000
  )
    return null;
  const result = savedReview.safeParse({
    ...base,
    period: report.period,
    generatedAt: report.generatedAt,
    headline: brief.headline,
    markdown: reportMarkdown(report),
  });
  return result.success ? result.data : null;
}
type Check = { title: string; value: string; detail: string; pass: boolean };
type Review = {
  state: "ready" | "pending" | "gap" | "changed" | "outside";
  label: string;
  checks: Check[];
};
const delta = (a: number, b: number) => Number((a - b).toFixed(4));
const number = (n: number) =>
  fmt(n, Number(n.toFixed(2)) === Number(n.toFixed(4)) ? 2 : 4);
function result(state: Review["state"], label: string): Review {
  return { state, label, checks: [] };
}

export function verifyReview(
  rows: ReviewRow[],
  days: IndexDay[],
  saved: SavedReview | undefined,
  conflict: boolean,
): Review {
  const bars = rows.filter((r) => r.final);
  const i = saved
    ? bars.findIndex((r) => r.date === saved.date)
    : bars.length - 2;
  if (saved && bars[0] && saved.date < bars[0].date)
    return result("outside", "追蹤日早於圖表範圍，請拉長日線期間。");
  const base = baseAt(bars, i);
  if (!base) return result("gap", "缺少基準日、5 日或 20 日均價，暫不判讀。");
  if (
    saved &&
    (delta(base.close, saved.close) ||
      delta(base.ma5, saved.ma5) ||
      delta(base.ma20, saved.ma20) ||
      delta(base.outgoing, saved.outgoing) ||
      saved.outgoingDate !== base.outgoingDate)
  )
    return result(
      "changed",
      "來源已修訂追蹤日的價格或均線，保留原始報告，暫停驗證。",
    );
  const next = bars[i + 1];
  if (conflict && i + 1 >= bars.length - 1)
    return result("gap", "最新收盤價有衝突，請先核對來源。");
  const j = days.findIndex((r) => r.date === base.date);
  const index = days[j],
    after = days[j + 1];
  if (!index) return result("gap", "加權指數缺少基準日，無法確認相鄰交易日。");
  if (!next && !after)
    return result("pending", "等待下一根完成日線。形成中的 K 棒不列入。");
  if (!next || !after || next.date !== after.date)
    return result(
      "gap",
      "個股與加權指數的下一筆日期未對齊，暫不判讀，不跳到更晚的交易日。",
    );
  if (next.ma5 == null || next.ma20 == null)
    return result("gap", "驗證日均價資料不足，請稍後重試。");
  const gap = delta(next.close, next.ma20);
  const slope = delta(next.ma5, base.ma5);
  const change = 100 * (next.close / base.close - 1);
  const market = 100 * (after.close / index.close - 1);
  const relative = delta(change, market);
  return {
    state: "ready",
    label: base.date + " → " + next.date,
    checks: [
      {
        title: delta(base.close, base.ma20) > 0 ? "守在月線上方" : "站上月線",
        pass: gap > 0,
        value:
          gap === 0
            ? "剛好在月線上"
            : (gap > 0 ? "高出 " : "低於 ") + number(Math.abs(gap)) + " 元",
        detail:
          "收盤 " +
          number(next.close) +
          " 元，當日月線 " +
          number(next.ma20) +
          " 元",
      },
      {
        title: "5 日均價上升",
        pass: slope > 0,
        value:
          slope === 0
            ? "均價持平"
            : (slope > 0 ? "上升 " : "下降 ") + number(Math.abs(slope)) + " 元",
        detail:
          number(base.ma5) +
          " → " +
          number(next.ma5) +
          " 元，換出 " +
          base.outgoingDate.slice(5).replace("-", "/") +
          " 收盤 " +
          number(base.outgoing) +
          " 元",
      },
      {
        title: "表現優於加權指數",
        pass: relative > 0,
        value:
          relative === 0
            ? "漲跌幅相同"
            : (relative > 0 ? "領先 " : "落後 ") +
              number(Math.abs(relative)) +
              " 個百分點",
        detail: "標的 " + fmt(change) + "%，加權指數 " + fmt(market) + "%",
      },
    ],
  };
}
