import { describe, it, expect } from "vitest";

import { summarize } from "../server/stock/analysis";
import {
  buildCheckup,
  priceStats,
  comparablePeers,
} from "../server/stock/checkup";
import type { CompanyReport } from "../server/stock/company";
import type { FlowReport } from "../server/stock/flows";
import type { HistoryReport } from "../server/stock/history";
import type { Holdings } from "../server/stock/holdings";
import { comparisons, readSnapshot, reportMarkdown } from "../shared/checkup";
import { currentView } from "../shared/market";
const stock = { symbol: "3189", market: "TWSE", period: "6m" } as const;
const now = new Date("2026-12-16T03:00:00Z");
const dates = [
  "2026-12-09",
  "2026-12-10",
  "2026-12-11",
  "2026-12-14",
  "2026-12-15",
  "2026-12-16",
];
const rows = [10, 20, 12, 18, 15, 1].map((close, i) => ({
  date: dates[i]!,
  final: i < 5,
  open: close,
  low: close,
  high: close,
  close,
  volume: 10,
  ma5: 14,
  ma20: 16,
  ma60: 18,
  rsi: 50,
}));
const daily = {
  ...stock,
  source: "Yahoo Finance",
  name: "甲",
  rows,
  ...summarize(rows),
  basis: "",
  receivedAt: now.toISOString(),
  quoteTime: null,
};
const recent = {
  ...stock,
  section: "flows",
  limit: 5,
  basis: "",
  source: "FinMind",
  status: "ready",
  receivedAt: now.toISOString(),
  message: "",
  name: "甲",
  start: dates[0]!,
  end: dates[4]!,
  rows: dates.slice(0, 5).map((date) => ({
    date,
    total: 1000,
    foreign: 800,
    trust: 200,
    dealer: 0,
  })),
  totals: { total: 5000, foreign: 4000, trust: 1000, dealer: 0, complete: 5 },
} satisfies HistoryReport;
const flow = {
  institutions: { value: { date: dates[4], mismatch: false, total: 1000 } },
  credit: { value: null },
} as FlowReport;
describe("綜合健診", () => {
  it("不將形成中 K 棒計入期間報酬、回撤及收盤日", () => {
    const d = buildCheckup(stock, { daily }, now);
    expect(d.confirmedDate).toBe(dates[4]);
    expect(d.count).toBe(5);
    expect(d.metrics.change?.value).toBe(50);
    expect(d.metrics.drawdown?.value).toBeCloseTo(-40);
    expect(d.metrics.close?.value).toBe(15);
    expect(d.issues.join()).toContain("尚未完成");
    expect(priceStats(rows.slice(-2)).drawdown).toBeNull();
  });
  it("五筆資料對齊才標示法人與均線方向分歧，正確換算張數", () => {
    const d = buildCheckup(stock, { daily, recent, flow }, now);
    expect(d.summary).toContain("空頭排列");
    expect(d.summary).toContain("買超 5.000 張");
    expect(d.watch).toContain("分歧");
    const shifted = {
      ...recent,
      rows: recent.rows.map((v, i) => (i ? v : { ...v, date: "2026-12-08" })),
    };
    expect(
      buildCheckup(stock, { daily, recent: shifted, flow }, now).summary,
    ).not.toContain("買超");
  });
  it("單日與五日不同向只解讀已核對的合計", () => {
    const negative = {
      ...recent,
      rows: recent.rows.map((r, i) =>
        i === 4 ? { ...r, total: -1000, foreign: -1200 } : r,
      ),
      totals: { ...recent.totals, total: 3000, foreign: 2000 },
    };
    const matched = {
      ...flow,
      institutions: {
        ...flow.institutions,
        value: { ...flow.institutions.value!, total: -1000 },
      },
    };
    const d = buildCheckup(
      stock,
      { daily, recent: negative, flow: matched },
      now,
    );
    expect(d.brief?.flowNote).toContain("單日賣超");
    expect(reportMarkdown(d)).toContain("五日合計卻是買超");
    expect(
      buildCheckup(stock, { daily, recent: negative, flow }, now).brief
        ?.flowNote,
    ).toBeNull();
  });
  it("分項不全或同日合計有矛盾時拒用區間合計", () => {
    const partial = {
      ...recent,
      totals: { ...recent.totals, complete: 4, total: null },
    };
    expect(
      buildCheckup(stock, { daily, recent: partial, flow }, now).metrics.flow,
    ).toBeUndefined();
    const conflict = {
      ...flow,
      institutions: {
        ...flow.institutions,
        value: { ...flow.institutions.value!, total: 1100 },
      },
    };
    const d = buildCheckup(stock, { daily, recent, flow: conflict }, now);
    expect(d.issues.join()).toContain("數字不一致");
    expect(d.metrics.flow).toBeUndefined();
    expect(d.summary).not.toContain("買超");
  });
  it("早於來源的日線只回看，無資料時不推斷趨勢", () => {
    const d = buildCheckup(
      stock,
      { daily, recent, flow },
      new Date("2026-12-25"),
    );
    expect(d.summary).not.toContain("買超");
    expect(d.issues.join()).toContain("七個日曆日");
    const empty = buildCheckup(stock, {}, now);
    expect(empty.metrics).toEqual({});
    expect(empty.count).toBe(0);
    expect(empty.summary).toContain("沒有足夠資料");
  });
  it("估值中位數只納入相同資料日且本益比有效的比較對象", () => {
    const company = {
      valuation: { value: { pe: 12, date: dates[4] } },
      comparison: {
        rows: [10, 11, 15, 100, null].map((pe, i) => ({
          pe,
          valuationDate: dates[i === 1 ? 3 : 4],
        })),
      },
    } as CompanyReport;
    expect(comparablePeers(company)).toEqual({ count: 3, median: 15 });
    company.comparison.rows = company.comparison.rows.slice(0, 2);
    expect(comparablePeers(company)).toBeNull();
  });
  it("ETF 用各自揭露日，保留零配置且不套公司損益", () => {
    const fund = {
      date: "2026-11-01",
      source: "Yahoo",
      rows: [
        { name: "甲", weight: 12 },
        { name: "乙", weight: 33 },
      ],
      total: 45,
      allocation: {
        stock: 0,
        bond: 100,
        cash: 0,
        other: 0,
        date: "2026-12-05",
      },
    } as Holdings;
    const d = buildCheckup({ ...stock, symbol: "00927" }, { fund }, now);
    expect(d.metrics.weight).toEqual({ value: 33, date: "2026-11-01" });
    expect(d.metrics.stock).toEqual({ value: 0, date: "2026-12-05" });
    expect(d.sections.map((s) => s.title)).not.toContain("累計獲利");
    expect(
      currentView(
        new URLSearchParams("tab=company&report=checkup&symbol=00927"),
      ).coverage,
    ).toEqual({ report: "checkup" });
  });
});
describe("本機研究紀錄", () => {
  const d = buildCheckup(stock, { daily, recent, flow }, now);
  it("報告往返及差值，百分比採百分點，累計 EPS 不比不同季", () => {
    const prior = readSnapshot(JSON.stringify(d), d);
    expect(reportMarkdown(d)).toContain(d.confirmedDate);
    expect(reportMarkdown(d)).toContain("最大回撤");
    prior.metrics.change!.value = 39;
    prior.metrics.eps = { date: "2026 Q2 累計", value: 2 };
    const changes = comparisons(
      {
        ...d,
        metrics: { ...d.metrics, eps: { date: "2026 Q3 累計", value: 3 } },
      },
      prior,
    );
    expect(changes.find((r) => r.key === "change")).toMatchObject({
      delta: 11,
      deltaUnit: " 個百分點",
    });
    expect(changes.map((r) => r.key)).not.toContain("eps");
  });
  it("拒絕不同股票、市場、期間、未來檔與欄位格式錯誤", () => {
    for (const override of [
      { market: "TPEX" },
      { symbol: "2330" },
      { period: "3m" },
      { generatedAt: "2027-01-01T00:00:00Z" },
      { version: 9 },
      { metrics: { close: { date: "2026-12-16", value: "0" } } },
    ])
      expect(() =>
        readSnapshot(JSON.stringify({ ...d, ...override }), d),
      ).toThrow();
    expect(() => readSnapshot("bad", d)).toThrow();
  });
});
