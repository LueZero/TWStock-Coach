import { z } from "zod";

import type { Row } from "../server/stock/analysis";

export const rules = z.enum(["ma5", "ma20", "rsi"]);
export type Rule = z.infer<typeof rules>;
export const segments = z.enum(["full", "early", "late"]);
export type Segment = z.infer<typeof segments>;
export const samples = {
  full: "完整區間",
  early: "前段 70%",
  late: "後段 30%",
};
export const strategies = {
  ma5: {
    name: "MA5 × MA20",
    buy: "5 日線上穿 20 日線",
    sell: "5 日線下穿 20 日線",
    warmup: "20 日均線",
  },
  ma20: {
    name: "MA20 × MA60",
    buy: "20 日線上穿 60 日線",
    sell: "20 日線下穿 60 日線",
    warmup: "60 日均線",
  },
  rsi: {
    name: "RSI 14 反轉",
    buy: "RSI 由 30 以下回升至高於 30",
    sell: "RSI 由 70 以上回落至低於 70",
    warmup: "RSI 14",
  },
} as const;
const bps = z.number().min(0).max(500);
export const parameters = z.object({
  buyBps: bps,
  sellBps: bps,
  slippageBps: bps.default(0),
  rule: rules.default("ma5"),
  segment: segments.default("full"),
});
export type Settings = z.infer<typeof parameters>;
export type Costs = Pick<Settings, "buyBps" | "sellBps" | "slippageBps">;
export const defaults: Settings = {
  buyBps: 15,
  sellBps: 45,
  slippageBps: 0,
  rule: "ma5",
  segment: "full",
};
export function strategyView(params: URLSearchParams): Settings | null {
  const input: Record<string, unknown> = { ...defaults };
  for (const k of Object.keys(defaults)) {
    const v = params.get(k);
    if (v !== null)
      input[k] =
        typeof input[k] === "number" && /^\d+(?:\.\d{1,2})?$/.test(v)
          ? Number(v)
          : v;
  }
  return parameters.safeParse(input).data ?? null;
}
export function strategyParams(s: Settings) {
  return {
    rule: s.rule,
    segment: s.segment,
    buyBps: String(s.buyBps),
    sellBps: String(s.sellBps),
    slippageBps: String(s.slippageBps),
  };
}
function crosses(before: number, after: number, low: number, high: number) {
  if (before <= low && after > low) return "買入";
  if (before >= high && after < high) return "賣出";
  return null;
}
export function signal(a: Row, b: Row, rule: Rule) {
  if (!a.final || !b.final) return null;
  if (rule === "rsi")
    return a.rsi === null || b.rsi === null
      ? null
      : crosses(a.rsi, b.rsi, 30, 70);
  const slow = rule === "ma5" ? "ma20" : "ma60";
  const left = a[rule],
    right = b[rule],
    x = a[slow],
    y = b[slow];
  return left === null || right === null || x === null || y === null
    ? null
    : crosses(left - x, right - y, 0, 0);
}
export const assumptions =
  "僅採完成日線。每段起始空手，區間內確認訊號後於下一筆開盤全額成交，允許小數股。滑價提高買價、降低賣價，買賣成本按成交價另計。基準於首日開盤買入，同樣計買入成本與滑價。期末持倉按收盤估值，未扣假設賣出費用。未計股息、稅費細項、停牌或漲跌停限制。";
export const splitNote =
  "依完成日線筆數切段，前 70% 取整數，剩餘為後段。指標沿用既有歷史暖機，持倉及訊號不跨段，兩段報酬不能相加。反覆參照後段調整策略會使驗證失去獨立性。";
export type Trade = {
  date: string;
  signalDate: string;
  price: number;
  open: number;
  side: "買入" | "賣出";
  netPct: number | null;
};
export type Point = { date: string; value: number; benchmark: number };
const percent = (multiple: number) => 100 * (multiple - 1);
function available(r: Row, rule: Rule) {
  return rule === "rsi"
    ? r.rsi !== null
    : rule === "ma5"
      ? r.ma5 !== null && r.ma20 !== null
      : r.ma20 !== null && r.ma60 !== null;
}
function evaluate(rows: Row[], rule: Rule, costs: Costs) {
  const { buyBps, sellBps, slippageBps } = costs;
  const buy = 1 + buyBps / 10000,
    sell = 1 - sellBps / 10000,
    slip = slippageBps / 10000;
  let cash = 1,
    shares = 0,
    peak = 1,
    drawdown = 0,
    entry = 0,
    closed = 0,
    wins = 0,
    held = 0;
  const trades: Trade[] = [];
  const curve: Point[] = [];
  const base = rows[0]!.open * (1 + slip) * buy;
  let basePeak = 1,
    baseDrawdown = 0;
  for (const [i, r] of rows.entries()) {
    const side = i >= 2 ? signal(rows[i - 2]!, rows[i - 1]!, rule) : null;
    if (side === "買入" && cash > 0) {
      const price = r.open * (1 + slip);
      entry = cash;
      shares = cash / (price * buy);
      cash = 0;
      trades.push({
        date: r.date,
        signalDate: rows[i - 1]!.date,
        side,
        open: r.open,
        price,
        netPct: null,
      });
    } else if (side === "賣出" && shares > 0) {
      const price = r.open * (1 - slip);
      cash = shares * price * sell;
      shares = 0;
      const netPct = percent(cash / entry);
      closed++;
      if (netPct > 1e-10) wins++;
      trades.push({
        date: r.date,
        signalDate: rows[i - 1]!.date,
        side,
        open: r.open,
        price,
        netPct,
      });
    }
    if (shares > 0) held++;
    const value = cash + shares * r.close;
    const passive = r.close / base;
    peak = Math.max(value, peak);
    basePeak = Math.max(passive, basePeak);
    drawdown = Math.min(drawdown, percent(value / peak));
    baseDrawdown = Math.min(baseDrawdown, percent(passive / basePeak));
    curve.push({
      date: r.date,
      value: percent(value),
      benchmark: percent(passive),
    });
  }
  const { value: total, benchmark } = curve.at(-1)!;
  return {
    buyBps,
    sellBps,
    slippageBps,
    rule,
    start: rows[0]!.date,
    end: rows.at(-1)!.date,
    count: rows.length,
    total,
    benchmark,
    excess: total - benchmark,
    maxDrawdown: drawdown,
    benchmarkDrawdown: baseDrawdown,
    holding: shares > 0,
    exposurePct: (100 * held) / rows.length,
    orders: trades.length,
    closed,
    wins,
    winRate: closed ? (100 * wins) / closed : null,
    curve,
    trades,
    assumptions,
  };
}
export type Simulation = ReturnType<typeof evaluate>;
export function simulate(
  input: Row[],
  buyBps: number,
  sellBps: number,
  rule: Rule = "ma5",
  slippageBps = 0,
) {
  const options = parameters.parse({ buyBps, sellBps, rule, slippageBps });
  const rows = input.filter((r) => r.final);
  if (rows.length < 3 || !rows.every((r) => available(r, rule)))
    throw new Error("完整日線或指標暖機資料不足");
  return evaluate(rows, rule, options);
}
export function backtest(input: Row[], settings: Settings) {
  const options = parameters.parse(settings);
  const rows = input.filter((r) => r.final);
  const split = Math.floor((rows.length * 7) / 10);
  const ranges = {
    full: rows,
    early: rows.slice(0, split),
    late: rows.slice(split),
  };
  const groups = segments.options.map((segment) => {
    const group = ranges[segment];
    const min = segment === "full" ? 3 : 20;
    const reason =
      segment !== "full" && ranges.late.length < 20
        ? "後段少於 20 筆完成日線，請拉長區間。"
        : group.length < min
          ? "完成日線不足，請拉長區間。"
          : null;
    const results = rules.options.map((rule) => {
      const issue =
        reason ??
        (group.every((r) => available(r, rule))
          ? null
          : strategies[rule].warmup + "資料不足，無法在相同期間比較。");
      const sim = issue ? null : evaluate(group, rule, options);
      return { rule, name: strategies[rule].name, issue, sim };
    });
    return {
      segment,
      count: group.length,
      start: group[0]?.date ?? null,
      end: group.at(-1)?.date ?? null,
      reason,
      results,
    };
  });
  const early = groups[1]!.results.find((r) => r.rule === options.rule)!.sim;
  const late = groups[2]!.results.find((r) => r.rule === options.rule)!.sim;
  const validation =
    !early || !late
      ? "前後段資料不足，無法同時比較。"
      : early.closed === 0 || late.closed === 0
        ? "至少一段沒有完整的買賣紀錄，不能評估交易勝率是否穩定。"
        : early.excess > 0 && late.excess > 0
          ? "兩段報酬都高於同期買入持有，請一併核對回撤與成交筆數。"
          : early.excess > 0
            ? "前段高於買入持有，後段未維持優勢。"
            : late.excess > 0
              ? "只有後段高於買入持有，兩段表現不一致。"
              : "前後兩段都未超越同期買入持有。";
  const thinSample =
    !!early &&
    !!late &&
    Math.min(early.closed, late.closed) > 0 &&
    Math.min(early.closed, late.closed) < 5;
  const assessment =
    validation + (thinSample ? " 至少一段平倉少於五筆，樣本有限。" : "");
  const current = groups.find((g) => g.segment === options.segment)!;
  const selected = current.results.find((r) => r.rule === options.rule)!;
  return { groups, current, selected, assessment };
}

export function strategyReport(
  rows: Row[],
  settings: Settings,
  detail = false,
) {
  const { groups, selected, current, assessment } = backtest(rows, settings);
  const comparisons = groups.map(
    ({ segment, start, end, count, reason, results }) => ({
      segment,
      start,
      end,
      count,
      reason,
      results: results.map(({ rule, name, issue, sim }) => {
        if (!sim) return { rule, name, issue };
        const {
          curve,
          trades,
          assumptions,
          buyBps,
          sellBps,
          slippageBps,
          start,
          end,
          count,
          ...metrics
        } = sim;
        return { name, ...metrics };
      }),
    }),
  );
  const sim = selected.sim;
  return {
    ...settings,
    start: current.start,
    end: current.end,
    count: current.count,
    issue: selected.issue,
    ...sim,
    curve: detail && sim ? sim.curve : [],
    trades: detail && sim ? sim.trades : [],
    assumptions,
    splitNote,
    assessment,
    comparisons,
    warning: !sim
      ? selected.issue
      : sim.closed === 0
        ? "沒有完整來回交易，無法評估勝率。"
        : sim.closed < 5
          ? "完整交易少於五筆，勝率樣本有限。"
          : null,
  };
}
