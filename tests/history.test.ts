import { it, expect, describe } from "vitest";

import {
  financialRows,
  flowRows,
  summarizeFlows,
  history,
} from "../server/stock/history";
import { currentView } from "../shared/market";

const symbol = "2330",
  end = "2026-03-31";
const line = (date: string, type: string, value: unknown) => ({
  stock_id: symbol,
  date,
  type,
  value,
});
const cash = (d: string, value: number) =>
  line(d, "CashFlowsFromOperatingActivities", value);
describe("歷史財報", () => {
  it("保留單季零值，衝突、缺漏不當零，未來季不使用", () => {
    const rows = financialRows(
      [
        line(end, "EPS", 0),
        line(end, "Revenue", "1,234"),
        line(end, "Revenue", 1234),
        line(end, "IncomeAfterTaxes", 1),
        line(end, "IncomeAfterTaxes", 2),
        line("2026-06-30", "EPS", 99),
      ],
      symbol,
      "income",
      end,
    );
    expect(rows).toEqual([
      { date: end, period: "2026 Q1", eps: 0, revenue: 1234, net: null },
    ]);
  });
  it("負債比率僅用同季正資產分母", () => {
    expect(
      financialRows(
        [
          line("2025-12-31", "TotalAssets", 0),
          line("2025-12-31", "Liabilities", 1),
          line(end, "TotalAssets", 800),
          line(end, "Liabilities", 200),
        ],
        symbol,
        "balance",
        end,
      ).map((r) => r.debtPct),
    ).toEqual([null, 25]);
  });
  it("先依日期排序，累計差限同年度連續季，季度重設", () => {
    const rows = financialRows(
      [
        cash(end, 42),
        cash("2025-12-31", 100),
        cash("2025-03-31", 28),
        cash("2025-06-30", 11),
      ],
      symbol,
      "cash",
      end,
    );
    expect(rows.map((r) => r.quarterOperating)).toEqual([28, -17, null, 42]);
  });
  it("拒絕混股、無效日期及對 ETF 套用公司財報", async () => {
    expect(() => financialRows([cash(end, 42)], "2883", "cash", end)).toThrow(
      /代號/,
    );
    expect(() =>
      financialRows([cash("2025-02-30", 42)], symbol, "cash", end),
    ).toThrow(/日期/);
    expect(
      (
        await history({
          symbol: "00927",
          market: "TWSE",
          section: "balance",
          days: "5",
          quarters: "4",
        })
      ).status,
    ).toBe("notApplicable");
  });
});
describe("區間法人", () => {
  const entries = [
    "Foreign_Investor",
    "Investment_Trust",
    "Dealer_self",
    "Dealer_Hedging",
    "Foreign_Dealer_Self",
  ].map((name, i) => ({
    stock_id: symbol,
    date: end,
    name,
    buy: [1000, 3, 90, 7, 10000][i],
    sell: 10,
  }));
  it("以股計算，不重算外資自營商與相同資料", () => {
    const rows = flowRows([...entries, ...entries], symbol, end);
    expect(rows).toEqual([
      { date: end, foreign: 990, trust: -7, dealer: 77, total: 1060 },
    ]);
    expect(summarizeFlows(rows)).toEqual({
      foreign: 990,
      trust: -7,
      dealer: 77,
      total: 1060,
      complete: 1,
    });
  });
  it("缺任一自營商分項時合計留空，其他分項仍可使用", () => {
    const rows = flowRows(
      [
        ...entries,
        ...entries.slice(0, 3).map((e) => ({ ...e, date: "2026-03-30" })),
      ],
      symbol,
      end,
    );
    expect(summarizeFlows(rows)).toEqual({
      foreign: 1980,
      trust: -14,
      dealer: null,
      total: null,
      complete: 1,
    });
  });
  it("跨頁上下文只在個股研究傳遞合法區間", () => {
    const view = (input: string) =>
      currentView(new URLSearchParams(input)).history;
    expect(view("tab=company&report=flows&days=60&quarters=2")).toEqual({
      section: "flows",
      quarters: "8",
      days: "60",
    });
    expect(view("tab=overview&report=flows")).toBeUndefined();
    expect(view("tab=company&report=other")).toBeNull();
  });
});
