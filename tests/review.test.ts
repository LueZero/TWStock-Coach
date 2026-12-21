import { describe, expect, it } from "vitest";

import { readClose } from "../shared/brief";
import type { Checkup } from "../shared/checkup";
import {
  captureReview,
  parseReviews,
  reviewKey,
  verifyReview,
} from "../shared/review";
const dates = [
  "2026-12-14",
  "2026-12-15",
  "2026-12-16",
  "2026-12-17",
  "2026-12-18",
  "2026-12-21",
  "2026-12-22",
];
const rows = dates.map((date, i) => ({
  date,
  close: [12, 15, 17, 16, 15, 16, 9][i]!,
  ma5: i === 5 ? 15.8 : 15,
  ma20: i === 5 ? 16.1 : 15.5,
  final: true,
  volume: null,
}));
const index = dates.map((date, i) => ({ date, close: 100 + i }));
const initial = rows.slice(0, 5);
const stock = { symbol: "00927", market: "TWSE", period: "3m" } as const;
const report: Checkup = {
  ...stock,
  version: 1,
  generatedAt: "2026-12-18T07:00:00.000Z",
  firstDate: dates[0]!,
  confirmedDate: dates[4]!,
  count: 5,
  name: "測試",
  summary: "原始摘要",
  watch: "看月線",
  metrics: {
    close: { date: dates[4]!, value: 15 },
    ma20: { date: dates[4]!, value: 15.5 },
  },
  brief: readClose(initial, undefined, {
    date: dates[4]!,
    previousDate: dates[3]!,
    change: 1,
  }),
  issues: [],
  sections: [],
  basis: "",
  markets: [],
  reviewDays: index.slice(0, 5),
};
const saved = captureReview(initial, report)!;
describe("收盤追蹤", () => {
  it("只保存已完成資料，保留代號、當時的均價與原始報告", () => {
    expect(saved.markdown).toContain("00927");
    expect(saved.markdown).toContain("原始摘要");
    expect(saved.outgoing).toBe(12);
    expect(
      captureReview([...initial, { ...rows[5]!, final: false }], report),
    ).toEqual(saved);
    expect(parseReviews(JSON.stringify([saved]))).toEqual([saved]);
  });
  it("不同帳號、市場與代號分開，切換期間仍能找到原始紀錄", () => {
    const key = reviewKey("a", stock);
    expect(key).not.toBe(reviewKey("b", stock));
    expect(key).not.toBe(reviewKey("a", { ...stock, market: "TPEX" }));
    expect(key).not.toBe(reviewKey("a", { ...stock, symbol: "2330" }));
    expect(key).toBe(reviewKey("a", { ...stock, period: "2y" }));
  });
  it("拒絕重複與損毀資料", () => {
    expect(() => parseReviews(JSON.stringify([saved, saved]))).toThrow();
    expect(() => parseReviews("[{}]")).toThrow();
    expect(parseReviews(null)).toEqual([]);
  });
  it("日線過舊、價格衝突、期數或日期不一致時不新增", () => {
    for (const patch of [
      { count: 6 },
      { firstDate: dates[2]! },
      { reviewDays: index },
      { generatedAt: "2026-12-30T10:00:00Z" },
      { brief: { ...report.brief!, conflict: true } },
      { brief: { ...report.brief!, behind: true } },
      { brief: null },
    ]) {
      expect(captureReview(initial, { ...report, ...patch })).toBeNull();
    }
  });
  it("週五追蹤核對週一，不能挑週二或沿用週五的月線", () => {
    const review = verifyReview(rows, index, saved, false);
    expect(review.label).toBe("2026-12-18 → 2026-12-21");
    expect(review.checks.map((r) => r.pass)).toEqual([false, true, true]);
    expect(review.checks[0]?.detail).toContain("16.10");
    expect(verifyReview(rows, index, undefined, false).label).toBe(
      "2026-12-21 → 2026-12-22",
    );
  });
  it("形成中等待，缺日不跳過，衝突不判斷", () => {
    const forming = [...initial, { ...rows[5]!, final: false }];
    expect(verifyReview(forming, index.slice(0, 5), saved, false).state).toBe(
      "pending",
    );
    expect(
      verifyReview([...initial, rows[6]!], index, saved, false).state,
    ).toBe("gap");
    expect(verifyReview(rows, [], saved, false).checks).toEqual([]);
    expect(verifyReview(rows.slice(0, 6), index, saved, true).checks).toEqual(
      [],
    );
    expect(verifyReview(rows.slice(5), index, saved, false).state).toBe(
      "outside",
    );
  });
  it("基準資料修訂暫停核對", () => {
    for (const patch of [
      { close: 16 },
      { ma5: 13 },
      { ma20: 16 },
      { outgoing: 14 },
    ]) {
      expect(
        verifyReview(rows, index, { ...saved, ...patch }, false).state,
      ).toBe("changed");
    }
  });
  it("站上或高於不包括相等", () => {
    const equal = [...initial, { ...rows[5]!, close: 15, ma20: 15, ma5: 15 }];
    const flat = index.map((r) => ({ ...r, close: 100 }));
    expect(
      verifyReview(equal, flat, saved, false).checks.map((r) => r.pass),
    ).toEqual([false, false, false]);
  });
});
