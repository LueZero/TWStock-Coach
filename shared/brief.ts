import { numberText as fmt } from "./checkup";
import type { Listing } from "./market";

type Close = { date: string; close: number; final: boolean };
type Daily = Close & {
  ma5: number | null;
  ma20: number | null;
  volume: number | null;
};
type Benchmark = { date: string; previousDate: string; change: number };

// The displayed lookback can include a forming bar. All comparisons share the same completed observations.
export function priceStats(rows: Close[]) {
  const completed = rows.filter((r) => r.final);
  let peak = 0,
    worst = 0;
  for (const r of completed) {
    peak = Math.max(peak, r.close);
    worst = Math.min(worst, 100 * (r.close / peak - 1));
  }
  const first = completed[0],
    last = completed.at(-1);
  return {
    count: completed.length,
    firstDate: first?.date ?? null,
    change:
      first && last && completed.length > 1
        ? 100 * (last.close / first.close - 1)
        : null,
    drawdown: completed.length > 1 ? worst : null,
  };
}

const difference = (a: number, b: number) => Number((a - b).toFixed(4));
const precise = (value: number) => fmt(value, Math.abs(value) < 0.1 ? 4 : 2);

export function readClose(rows: Daily[], listing?: Listing, index?: Benchmark) {
  const bars = rows.filter((r) => r.final);
  const last = bars.at(-1),
    prev = bars.at(-2);
  if (!last) return null;
  const issues: string[] = [];
  const sameDate = listing?.date === last.date;
  const conflict =
    sameDate &&
    listing.price != null &&
    Math.abs(last.close - listing.price) >= 0.005;
  if (conflict) issues.push("交易所與日線收盤價不同，暫停方向與大盤比較。");
  const behind = !!listing && listing.date > last.date;
  if (behind) issues.push("交易所已列出較新的交易日，日線僅供回看。");
  if (
    sameDate &&
    listing.volume != null &&
    last.volume != null &&
    listing.volume !== last.volume
  )
    issues.push(
      "成交量待核對。交易所 " +
        fmt(listing.volume, 0) +
        " 股，日線 " +
        fmt(last.volume, 0) +
        " 股，暫不解讀量能。",
    );
  const change = prev && !conflict ? 100 * (last.close / prev.close - 1) : null;
  const benchmark =
    change !== null &&
    index?.date === last.date &&
    index.previousDate === prev?.date
      ? { ...index, relative: change - index.change }
      : null;
  const gap = last.ma20 == null ? null : difference(last.close, last.ma20);
  const oldGap = prev?.ma20 == null ? null : difference(prev.close, prev.ma20);
  const slope =
    prev?.ma5 == null || last.ma5 == null
      ? null
      : difference(last.ma5, prev.ma5);
  let headline = "日線樣本不足，先看已知收盤價";
  let explain = "至少需要兩根完成日線和 20 日均價，才能說明近期變化。";
  let watch = "等日線和均價補齊，再比較前後兩次收盤。";
  let second = "先核對來源日期與缺漏，避免用盤中價格判讀收盤。";
  if (conflict) {
    headline = "收盤價尚待核對";
    explain =
      "交易所收盤 " +
      fmt(listing.price) +
      " 元，日線來源為 " +
      fmt(last.close) +
      " 元。圖表使用日線來源。";
    watch = "重新查詢同一交易日的收盤價，確認兩個來源一致。";
  } else if (prev && gap !== null && change !== null) {
    const direction =
      change > 0 ? "收盤上漲" : change < 0 ? "收盤下跌" : "收盤持平";
    headline =
      gap === 0
        ? direction + "，正好落在月線上"
        : oldGap !== null && oldGap <= 0 && gap > 0
          ? "收盤站上月線，高出 " + precise(gap) + " 元"
          : oldGap !== null && oldGap >= 0 && gap < 0
            ? "收盤跌破月線，低了 " + precise(-gap) + " 元"
            : direction +
              (gap < 0 ? "，距離月線還差 " : "，高於月線 ") +
              precise(Math.abs(gap)) +
              " 元";
    const relation =
      last.ma5 == null
        ? ""
        : difference(last.close, last.ma5) > 0
          ? "高於"
          : difference(last.close, last.ma5) < 0
            ? "低於"
            : "等於";
    explain = relation
      ? "收盤" + relation + " 5 日均價 " + fmt(last.ma5) + " 元。"
      : "短期均價資料不足。";
    if (slope !== null) {
      explain +=
        "5 日均價" +
        (slope === 0 ? "持平" : slope > 0 ? "上升" : "下降") +
        "。";
      const old = bars.at(-6);
      if (old && change * slope < 0)
        explain +=
          "最新收盤取代了五個交易日前的 " +
          fmt(old.close) +
          " 元，所以均價與當日漲跌方向相反。";
    }
    watch =
      gap > 0
        ? "本次月線為 " +
          fmt(last.ma20) +
          " 元。下次要用更新後的月線，確認收盤是否還在上方。"
        : "本次月線為 " +
          fmt(last.ma20) +
          " 元。下次收盤若站上更新後的月線，才算回到近 20 日均價之上。";
    const outgoing = bars.at(-5);
    second =
      outgoing && last.ma5 != null
        ? "下一筆收盤將取代 " +
          outgoing.date.slice(5).replace("-", "/") +
          " 的 " +
          fmt(outgoing.close) +
          " 元。高於這個價，5 日均價就會上升，低於則下降。"
        : "等 5 筆完成日線齊備，再看短期均價的方向。";
  }
  return {
    flowNote: null as string | null,
    behind,
    conflict,
    headline,
    explain,
    watch,
    second,
    change,
    benchmark,
    issues,
  };
}
export type Brief = NonNullable<ReturnType<typeof readClose>>;
