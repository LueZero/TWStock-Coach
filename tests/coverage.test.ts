import { it, expect, describe } from "vitest";

import { parseHoldings, holdings } from "../server/stock/holdings";
import {
  collectNews,
  newsDay,
  indexDays,
  stockNews,
} from "../server/stock/news";
import { coverageView, dateIssue } from "../shared/coverage";
import { currentView } from "../shared/market";
const d = "2026-12-15",
  now = Date.parse("2026-12-15T22:00:00+08:00");
const base = {
  ticker: "2330.TW",
  name: "台積電",
  weighting: "16.06",
  date: "2026/11/01",
};
function page(rows: unknown[]) {
  const data = {
    basicInfo: { symbol: "00927.TW" },
    isValidETF: true,
    portfolio: {
      top10Holdings: { date: "2026/11/01", holdingDetail: rows },
      assetAllocation: {
        date: "2026/12/05",
        cash: "0",
        stock: "99.20",
        bond: null,
      },
    },
  };
  return (
    "<script>root.App.main = " +
    JSON.stringify({
      context: {
        dispatcher: { stores: { QuoteETFStore: { etfInfo: { data } } } },
      },
    }) +
    ";\n}(this));</script>"
  );
}
describe("ETF 快照", () => {
  it("持股與配置日期分離，辨識台股市場並保持權重單位", () => {
    const r = parseHoldings(
      page([
        base,
        { ...base, ticker: "6488.TWO", name: "環球晶", weighting: "1.24" },
      ]),
      "00927.TW",
      d,
    );
    expect(r.date).toBe("2026-11-01");
    expect(r.total).toBe(17.3);
    expect(r.rows.map((r) => r.target)).toEqual([
      { market: "TWSE", symbol: "2330" },
      { market: "TPEX", symbol: "6488" },
    ]);
    expect(r.allocation).toMatchObject({
      date: "2026-12-05",
      cash: 0,
      bond: null,
      stock: 99.2,
    });
  });
  it("境外部位不跳轉台股，缺權重不推算合計", () => {
    const r = parseHoldings(
      page([{ ...base, ticker: "US1234", weighting: "-" }]),
      "00927.TW",
      d,
    );
    expect(r.total).toBeNull();
    expect(r.rows[0]?.target).toBeNull();
  });
  it("錯誤代號、重複或異日資料不得混合", async () => {
    expect(() => parseHoldings(page([base]), "0050.TW", d)).toThrow();
    expect(() => parseHoldings(page([base, base]), "00927.TW", d)).toThrow();
    expect(() =>
      parseHoldings(page([{ ...base, date: "2026/11/02" }]), "00927.TW", d),
    ).toThrow();
    expect(() =>
      parseHoldings("<script>bad</script>", "00927.TW", d),
    ).toThrow();
    expect((await holdings({ market: "TWSE", symbol: "2330" })).status).toBe(
      "notApplicable",
    );
  });
});
const article = {
  stock_id: "3189",
  title: "測試標題",
  date: "2026-12-14 16:00:00",
  source: "測試新聞",
  link: "https://example.com/1",
};
const day = (rows: unknown[], date = "2026-12-14") =>
  newsDay({ status: 200, data: rows }, "3189", date);
describe("新聞索引", () => {
  it("台北午夜包含前一日的 UTC 索引，不納入區間外或未來新聞", () => {
    expect(indexDays(d, d, now)).toEqual([d, "2026-12-14"]);
    expect(indexDays(d, d, Date.parse(d + "T03:00:00+08:00"))).toEqual([
      "2026-12-14",
    ]);
    const early = day([
      article,
      {
        ...article,
        title: "太早",
        date: "2026-12-14 15:59:59",
        link: "https://example.com/0",
      },
    ]);
    const later = day(
      [
        {
          ...article,
          date: "2026-12-15 15:00:00",
          title: "尚未發生",
          link: "https://example.com/2",
        },
      ],
      d,
    );
    expect(
      collectNews([early, later], d, d, "media", now).map((r) => r.publishedAt),
    ).toEqual(["2026-12-15T00:00:00+08:00"]);
  });
  it("同標題、相同連結去重，社群分流，非 HTTPS 或夾帶憑證連結略過", () => {
    const a = day([
      article,
      { ...article, title: "另一標題" },
      { ...article, link: "https://example.com/3" },
      { ...article, title: "討論", link: "https://example.com/forum/2" },
      { ...article, link: "javascript:alert(1)" },
      { ...article, link: "https://x:y@example.com/" },
    ]);
    expect(a.discarded).toBe(2);
    expect(collectNews([a], d, d, "media", now)).toHaveLength(1);
    expect(collectNews([a], d, d, "community", now)[0]?.title).toBe("討論");
    expect(collectNews([a], d, d, "all", now)).toHaveLength(2);
    expect(() => day([{ ...article, stock_id: "2330" }])).toThrow();
  });
  it("限制至七個日曆日，錯誤範圍不發出查詢", async () => {
    expect(dateIssue("2026-12-09", d, d)).toBe("");
    expect(dateIssue("2026-12-08", d, d)).not.toBe("");
    expect(dateIssue("2026-02-30", d, d)).not.toBe("");
    expect(
      (
        await stockNews({
          symbol: "3189",
          market: "TWSE",
          from: d,
          to: "2026-12-14",
        })
      ).status,
    ).toBe("invalid");
  });
  it("助手只在個股研究取得分頁與查詢期間", () => {
    expect(coverageView(new URLSearchParams("report=news"), now)).toEqual({
      report: "news",
      from: "2026-12-13",
      to: d,
      kind: "media",
    });
    expect(
      currentView(
        new URLSearchParams("tab=company&report=holdings&symbol=00927"),
      ).coverage,
    ).toEqual({ report: "holdings" });
    expect(
      currentView(new URLSearchParams("tab=intraday&report=news")).coverage,
    ).toBeUndefined();
  });
});
