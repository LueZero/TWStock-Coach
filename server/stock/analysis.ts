import type { Bar, Selection } from "../../shared/market";

export function enrich(rows: Bar[]) {
  const means = (i: number, n: number) =>
    i < n - 1
      ? null
      : rows.slice(i + 1 - n, i + 1).reduce((a, b) => a + b.close, 0) / n;
  let gain = 0,
    loss = 0;
  return rows.map((b, i) => {
    const delta = i ? b.close - rows[i - 1]!.close : 0;
    gain =
      i <= 14
        ? gain + Math.max(delta, 0) / 14
        : (13 * gain + Math.max(delta, 0)) / 14;
    loss =
      i <= 14
        ? loss + Math.max(-delta, 0) / 14
        : (13 * loss + Math.max(-delta, 0)) / 14;
    return {
      ...b,
      ma5: means(i, 5),
      ma20: means(i, 20),
      ma60: means(i, 60),
      rsi: i < 14 || gain + loss === 0 ? null : (100 * gain) / (gain + loss),
    };
  });
}
export type Row = ReturnType<typeof enrich>[number];
export function cross(a: Row, b: Row) {
  if (
    a.ma5 === null ||
    a.ma20 === null ||
    b.ma5 === null ||
    b.ma20 === null ||
    !a.final ||
    !b.final
  )
    return null;
  if (a.ma5 <= a.ma20 && b.ma5 > b.ma20) return "黃金交叉";
  if (a.ma5 >= a.ma20 && b.ma5 < b.ma20) return "死亡交叉";
  return null;
}
export function inRange(rows: Row[], period: Selection["period"]) {
  const end = rows.at(-1);
  if (!end) return [];
  const day = new Date(end.date + "T00:00:00Z");
  const monthOffset = { "1m": 1, "3m": 3, "6m": 6, "1y": 12, "2y": 24 }[period];
  const date = day.getUTCDate();
  day.setUTCDate(1);
  day.setUTCMonth(day.getUTCMonth() - monthOffset);
  const limit = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0),
  ).getUTCDate();
  day.setUTCDate(Math.min(limit, date));
  const start = day.toISOString().slice(0, 10);
  return rows.filter((r) => r.date >= start);
}
export function summarize(rows: Row[]) {
  const completed = rows.filter((r) => r.final);
  const last = completed.at(-1);
  const recent = completed.slice(-20);
  const latest = rows.at(-1);
  const previous = rows.at(-2);
  const events = rows.flatMap((b, i) => {
    const signal = i ? cross(rows[i - 1]!, b) : null;
    return signal ? [{ date: b.date, signal }] : [];
  });
  let trend = "均線資料不足";
  if (last && last.ma5 !== null && last.ma20 !== null && last.ma60 !== null) {
    trend =
      last.ma5 > last.ma20 && last.ma20 > last.ma60
        ? "多頭排列"
        : last.ma5 < last.ma20 && last.ma20 < last.ma60
          ? "空頭排列"
          : "均線交錯";
  }
  return {
    latest,
    previousClose: previous?.close ?? null,
    confirmed: last ?? null,
    trend,
    events,
    range20:
      recent.length === 20
        ? {
            low: Math.min(...recent.map((r) => r.low)),
            high: Math.max(...recent.map((r) => r.high)),
          }
        : null,
    change:
      latest && previous ? 100 * (latest.close / previous.close - 1) : null,
  };
}

// Signal at completed close, execution at the next recorded open. No liquidation on the last bar.
export function simulate(input: Row[], buyBps: number, sellBps: number) {
  const rows = input.filter((b) => b.final);
  if (rows.length < 3 || rows[0]!.ma20 === null)
    throw new Error("完整日線或均線暖機資料不足");
  let cash = 1,
    shares = 0,
    peak = 1,
    drawdown = 0;
  const trades: {
    date: string;
    price: number;
    side: string;
    signalDate: string;
  }[] = [];
  const curve = rows.map((r, i) => {
    const signal = i >= 2 ? cross(rows[i - 2]!, rows[i - 1]!) : null;
    if (signal === "黃金交叉" && cash > 0) {
      shares = cash / (r.open * (1 + buyBps / 10000));
      cash = 0;
      trades.push({
        date: r.date,
        price: r.open,
        side: "買入",
        signalDate: rows[i - 1]!.date,
      });
    } else if (signal === "死亡交叉" && shares > 0) {
      cash = shares * r.open * (1 - sellBps / 10000);
      shares = 0;
      trades.push({
        date: r.date,
        price: r.open,
        side: "賣出",
        signalDate: rows[i - 1]!.date,
      });
    }
    const value = cash + shares * r.close;
    peak = Math.max(value, peak);
    drawdown = Math.min(drawdown, value / peak - 1);
    return { date: r.date, value: (value - 1) * 100 };
  });
  return {
    curve,
    trades,
    holding: shares > 0,
    total: curve.at(-1)!.value,
    maxDrawdown: 100 * drawdown,
    benchmark:
      100 * (rows.at(-1)!.close / (rows[0]!.open * (1 + buyBps / 10000)) - 1),
    start: rows[0]!.date,
    end: rows.at(-1)!.date,
    buyBps,
    sellBps,
    assumptions:
      "區間起始空手，僅交易區間內新交叉，次一有資料的開盤成交。允許小數股，期末依收盤市值計，未模擬滑價、停牌或漲跌停限制。採來源日線，不含現金股息。",
  };
}
