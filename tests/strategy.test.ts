import { describe, it, expect } from "vitest";

import type { Row } from "../server/stock/analysis";
import {
  backtest,
  defaults,
  signal,
  simulate,
  strategyReport,
  strategyView,
  strategyParams,
} from "../shared/backtest";
import { currentView } from "../shared/market";

function bars(count: number): Row[] {
  return Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    open: 100,
    high: 120,
    low: 80,
    close: 100,
    final: true,
    volume: 1200,
    ma5: 99,
    ma20: 100,
    ma60: 100,
    rsi: 50,
  }));
}
describe("分段回測", () => {
  it("長短均線和 RSI 均需跨過門檻及完成收盤", () => {
    const [a, b] = bars(2) as [Row, Row];
    b.ma20 = 103;
    expect(signal(a, b, "ma20")).toBe("買入");
    expect(signal(a, b, "ma5")).toBeNull();
    a.rsi = 30;
    b.rsi = 30;
    expect(signal(a, b, "rsi")).toBeNull();
    b.rsi = 31;
    expect(signal(a, b, "rsi")).toBe("買入");
    a.rsi = 70;
    b.rsi = 69;
    expect(signal(a, b, "rsi")).toBe("賣出");
    b.final = false;
    expect(signal(a, b, "rsi")).toBeNull();
  });
  it("使用次筆開盤價，滑價雙向不利，基準計相同買方成本", () => {
    const input = bars(5);
    input[0]!.rsi = 26;
    input[1]!.rsi = 33;
    input[2]!.rsi = 77;
    input[3]!.rsi = 60;
    input[2]!.open = 90;
    input[4]!.open = 110;
    const x = simulate(input, 10, 30, "rsi", 20);
    expect(x.trades.map((t) => t.date)).toEqual([
      input[2]!.date,
      input[4]!.date,
    ]);
    expect(x.trades[0]?.price).toBeCloseTo(90 * 1.002);
    expect(x.trades[1]?.price).toBeCloseTo(110 * 0.998);
    expect(x.total).toBeCloseTo(
      ((110 * 0.998 * 0.997) / (90 * 1.002 * 1.001) - 1) * 100,
    );
    expect(x.trades[1]?.netPct).toBeCloseTo(x.total);
    expect(x.winRate).toBe(100);
    expect(x.benchmark).toBeCloseTo((1 / (1.001 * 1.002) - 1) * 100);
    expect(x.benchmarkDrawdown).toBeCloseTo(x.benchmark);
    expect(x.excess).toBeCloseTo(x.total - x.benchmark);
  });
  it("分段結論在同一規則下核對兩段超額與樣本數", () => {
    const input = bars(100);
    for (const i of [1, 71]) input[i]!.ma5 = 102;
    input[2]!.open = 85;
    input[72]!.open = 110;
    const first = backtest(input, defaults);
    expect(first.assessment).toContain("後段未維持");
    expect(first.assessment).toContain("樣本有限");
    input[72]!.open = 85;
    expect(backtest(input, defaults).assessment).toContain("兩段報酬都高於");
  });
  it("未平倉不計入勝率，也不收期末賣出費用", () => {
    const input = bars(4);
    input[1]!.ma5 = 101;
    input[2]!.ma5 = 101;
    input[3]!.close = 105;
    const x = simulate(input, 0, 500);
    expect(x).toMatchObject({
      holding: true,
      orders: 1,
      closed: 0,
      winRate: null,
      exposurePct: 50,
    });
    expect(x.total).toBeCloseTo(5);
    expect(x.trades[0]?.netPct).toBeNull();
  });
  it("同一段的曲線只使用當時已知資料，後段不承接前段訊號或部位", () => {
    const input = bars(101);
    input[100]!.final = false;
    input[69]!.ma5 = 110;
    const d = backtest(input, defaults);
    expect(d.groups.map((g) => g.count)).toEqual([100, 70, 30]);
    expect(d.selected.sim?.trades[0]?.date).toBe(input[70]!.date);
    expect(d.groups[1]?.results[0]?.sim?.orders).toBe(0);
    expect(d.groups[2]?.results[0]?.sim?.orders).toBe(0);
    input[70]!.open = 120;
    input[76]!.ma5 = 120;
    input[80]!.close = 85;
    const after = backtest(input, defaults);
    expect(after.groups[1]).toEqual(d.groups[1]);
    expect(after.groups[2]?.results[0]?.sim?.benchmark).toBeCloseTo(
      (100 / (120 * 1.0015) - 1) * 100,
    );
    expect(after.selected.sim?.curve.slice(0, 70)).toEqual(
      d.selected.sim?.curve.slice(0, 70),
    );
  });
  it("完成交易與掛在段末的未平倉分開計數，平手不算贏", () => {
    const input = bars(7);
    input[1]!.ma5 = 101;
    input[4]!.ma5 = 101;
    input[5]!.ma5 = 101;
    const x = simulate(input, 0, 0);
    expect(x).toMatchObject({
      orders: 3,
      holding: true,
      closed: 1,
      winRate: 0,
      wins: 0,
    });
  });
  it("不足 20 筆的後段不製造零報酬，暖機不足只影響該策略", () => {
    const input = bars(60);
    input[0]!.ma60 = null;
    const result = backtest(input, defaults);
    expect(result.selected.sim?.total).toBe(0);
    expect(result.current.results[1]?.issue).toContain("60 日");
    const late = strategyReport(input, { ...defaults, segment: "late" });
    expect(late.issue).toContain("少於 20");
    expect(late.total).toBeUndefined();
  });
  it("助手摘要與圖表值一致，只有明確要求才回傳完整逐日序列", () => {
    const sample = bars(90);
    const options = { ...defaults, segment: "late", rule: "ma20" } as const;
    const summary = strategyReport(sample, options);
    const chart = strategyReport(sample, options, true);
    expect(summary.comparisons).toHaveLength(3);
    expect(summary.curve).toHaveLength(0);
    expect(chart.curve).toHaveLength(chart.count);
    expect(chart.count).toBe(27);
    expect(chart.assessment).toContain("沒有完整");
    expect(chart.total).toEqual(summary.total);
    expect(chart.benchmark).toEqual(chart.curve.at(-1)?.benchmark);
    expect(summary.warning).toContain("無法評估");
  });
  it("回測設定隨網址切換，非法成本不退回預設值", () => {
    const s = {
      ...defaults,
      buyBps: 0,
      slippageBps: 2.75,
      segment: "late",
      rule: "rsi",
    } as const;
    const q = new URLSearchParams({ tab: "strategy", ...strategyParams(s) });
    expect(currentView(q).strategy).toEqual(s);
    q.set("tab", "overview");
    expect(currentView(q).strategy).toBeUndefined();
    for (const v of ["", "-1", "abc", "500.01", "1.111"])
      expect(strategyView(new URLSearchParams("buyBps=" + v))).toBeNull();
    expect(strategyView(new URLSearchParams())).toEqual(defaults);
  });
});
