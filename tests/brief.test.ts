import { describe, expect, it } from "vitest";

import { buildCheckup } from "../server/stock/checkup";
import type { Holdings } from "../server/stock/holdings";
import { readClose, priceStats } from "../shared/brief";
const rows = [20, 14, 17, 18, 15, 16, 13].map((close, i) => ({
  date: "2026-12-" + (10 + i),
  close,
  ma5: i < 5 ? 16.8 : 16,
  ma20: 15.99,
  volume: 2000,
  final: i < 6,
}));
const benchmark = { date: "2026-12-15", previousDate: "2026-12-14", change: 7 };
const listing = {
  market: "TWSE",
  symbol: "00927",
  price: 16,
  date: benchmark.date,
  name: "乙",
  volume: 2100,
  change: 1,
} as const;
describe("研究總覽收盤解讀", () => {
  it("價格、解讀與大盤均排除未收盤資料", () => {
    const r = readClose(rows, listing, benchmark)!;
    expect(r.headline).toContain("站上月線");
    expect(r.explain).toContain("20.00");
    expect(r.second).toContain("14.00");
    expect(r.change).toBeCloseTo(100 / 15);
    expect(r.benchmark?.relative).toBeCloseTo(-1 / 3);
    expect(r.issues.join()).toContain("成交量待核對");
    expect(priceStats(rows).count).toBe(6);
  });
  it("大盤任一交易日不同均不比較", () => {
    for (const shift of [
      { date: "2026-12-16" },
      { previousDate: "2026-12-11" },
    ]) {
      expect(
        readClose(rows, listing, { ...benchmark, ...shift })?.benchmark,
      ).toBeNull();
    }
  });
  it("同日收盤衝突會停用方向，異日成交量不報衝突", () => {
    const d = readClose(rows, { ...listing, price: 17 }, benchmark)!;
    expect(d.benchmark).toBeNull();
    expect(d.headline).toContain("核對");
    expect(d.change).toBeNull();
    expect(
      readClose(rows, { ...listing, date: "2026-12-11", price: 17 })?.issues,
    ).toEqual([]);
  });
  it("沒有完成日線、只有一筆或均價不足不能判斷突破", () => {
    expect(readClose(rows.slice(-1))).toBeNull();
    expect(readClose(rows.slice(-2))?.change).toBeNull();
    expect(
      readClose(rows.map((r) => ({ ...r, ma20: null })))?.headline,
    ).toContain("不足");
  });
  it("跌破、持平與細小差距分開判斷", () => {
    const reverse = rows.map((r, i) => ({ ...r, ma20: i === 5 ? 16.002 : 14 }));
    expect(readClose(reverse)?.headline).toContain("跌破月線");
    expect(readClose(reverse)?.headline).toContain("0.0020");
    expect(
      readClose(rows.map((r) => ({ ...r, ma20: 16 })))?.headline,
    ).toContain("正好");
  });
  it("ETF 全數現金且有持股揭露時保留原始資訊但不計入配置指標", () => {
    const fund = {
      date: "2026-11-01",
      source: "Yahoo",
      rows: [{ name: "甲", weight: 20 }],
      total: 20,
      allocation: {
        date: "2026-12-12",
        cash: 100,
        stock: 0,
        bond: 0,
        other: 0,
      },
    } as Holdings;
    const d = buildCheckup(
      { market: "TWSE", symbol: "00927", period: "3m" },
      { fund },
    );
    expect(d.metrics.stock).toBeUndefined();
    expect(d.sections.find((s) => s.title === "資產配置")?.status).toBe(
      "partial",
    );
    expect(d.issues.join()).toContain("全數現金");
  });
});
