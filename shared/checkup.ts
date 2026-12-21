import { z } from "zod";

import type { Brief } from "./brief";
import { taipei } from "./intraday";
import { selection, period } from "./market";

export const periods = {
  "1m": "1 個月",
  "3m": "3 個月",
  "6m": "6 個月",
  "1y": "1 年",
  "2y": "2 年",
};
export const measures = {
  close: ["完成收盤", "元"],
  change: ["區間漲跌", "%"],
  drawdown: ["最大回撤", "%"],
  ma20: ["20 日均價", "元"],
  rsi: ["RSI 14", ""],
  revenue: ["月營收年增", "%"],
  eps: ["累計 EPS", "元"],
  pe: ["本益比", "倍"],
  flow: ["5 日法人淨額", "張"],
  weight: ["最大部位權重", "%"],
  stock: ["股票配置", "%"],
} as const;
type Key = keyof typeof measures;
const metric = z.object({
  value: z.number().finite(),
  date: z
    .string()
    .max(32)
    .regex(
      /^\d{4}(?: Q[1-4] 累計|-\d{2}(?:-\d{2}(?: 至 \d{4}-\d{2}-\d{2})?)?)$/,
    ),
});
const snapshot = selection.extend({
  period,
  version: z.literal(1),
  generatedAt: z.iso.datetime(),
  metrics: z.partialRecord(
    z.enum(Object.keys(measures) as [Key, ...Key[]]),
    metric,
  ),
});
export type Snapshot = z.infer<typeof snapshot>;
export type Evidence = {
  title: string;
  date: string;
  source: string;
  text: string;
  note: string;
  status: "ready" | "partial" | "missing";
};
export type Checkup = Snapshot & {
  name: string;
  firstDate: string | null;
  confirmedDate: string | null;
  count: number;
  brief: Brief | null;
  reviewDays?: { date: string; close: number }[];
  summary: string;
  watch: string;
  issues: string[];
  sections: Evidence[];
  basis: string;
  markets: {
    name: string;
    date: string | null;
    price: number | null;
    change: number | null;
  }[];
};
export function readSnapshot(json: string, current: Snapshot) {
  const error = "檔案格式不符，請選擇健診匯出的 JSON。";
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw Error(error);
  }
  const result = snapshot.safeParse(parsed);
  if (!result.success) throw Error(error);
  const value = result.data;
  if (value.symbol !== current.symbol || value.market !== current.market)
    throw Error("請選擇同市場、同代號的健診紀錄。");
  if (value.period !== current.period)
    throw Error(
      "請先將期間切換為" + periods[value.period] + "，再匯入這份紀錄。",
    );
  if (Date.parse(value.generatedAt) > Date.parse(current.generatedAt))
    throw Error("匯入檔比目前報告新，請先重新查詢。");
  return value;
}
export function comparisons(current: Snapshot, prior: Snapshot) {
  return (Object.keys(measures) as Key[]).flatMap((k) => {
    const before = prior.metrics[k],
      now = current.metrics[k];
    if (!before || !now) return [];
    if (k === "eps" && before.date.slice(4) !== now.date.slice(4)) return [];
    const [title, unit] = measures[k];
    const delta = now.value - before.value;
    return [
      {
        key: k,
        title,
        unit,
        before,
        now,
        delta,
        deltaUnit: unit === "%" ? " 個百分點" : unit,
      },
    ];
  });
}
export function numberText(value: number | null, digits = 2) {
  return value === null
    ? "—"
    : value.toLocaleString("zh-TW", {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      });
}
export function reportMarkdown(report: Checkup) {
  const lines = [
    "# " + report.name + " " + report.symbol + " · 綜合健診",
    report.market +
      " · " +
      periods[report.period] +
      " · 產生於 " +
      taipei(Date.parse(report.generatedAt)),
    "完成日線　" +
      (report.firstDate ?? "—") +
      " 至 " +
      (report.confirmedDate ?? "—") +
      "，共 " +
      report.count +
      " 筆",
    "## 目前觀察",
    ...(report.brief
      ? [
          report.brief.headline,
          report.brief.explain,
          ...(report.brief.flowNote ? [report.brief.flowNote] : []),

          ...(report.brief.benchmark
            ? [
                "同期漲跌幅減去加權指數漲跌幅為 " +
                  numberText(report.brief.benchmark.relative) +
                  " 個百分點。",
              ]
            : []),
        ]
      : []),
    report.summary,
    "## 下次核對",
    ...(report.brief
      ? [report.brief.watch, report.brief.second]
      : [report.watch]),
    ...(report.issues.length
      ? ["## 資料限制", ...report.issues.map((s) => "- " + s)]
      : []),
    ...report.sections.flatMap((s) => [
      "## " + s.title + " · " + s.date,
      s.text,
      s.note,
      "來源　" + s.source,
    ]),
    "## 跨市場背景（當地資料日）",
    ...report.markets.map(
      (m) =>
        "- " +
        m.name +
        "　" +
        (m.date ?? "—") +
        "　" +
        numberText(m.price) +
        (m.change === null ? "" : "（" + numberText(m.change) + "%）"),
    ),
    report.basis,
  ];
  return lines.join("\n\n") + "\n";
}
