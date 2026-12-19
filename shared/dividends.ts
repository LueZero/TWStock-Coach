import { z } from "zod";

import { stockKey, sumMoney, todayTW } from "./journal";
import { dividend, sameStock, type Book, type Dividend } from "./market";

const receipt = z.object({
  item: dividend,
  confirmDuplicate: z.boolean().default(false),
});
export const changeDividend = z.discriminatedUnion("op", [
  receipt.extend({ op: z.literal("add") }),
  receipt.extend({ op: z.literal("edit") }),
  z.object({ op: z.literal("delete"), id: z.uuid() }),
]);
export type ChangeDividend = z.infer<typeof changeDividend>;

export function similarReceipt(rows: Dividend[], item: Dividend) {
  return rows.some(
    (x) =>
      x.id !== item.id &&
      sameStock(x, item) &&
      x.date === item.date &&
      x.net === item.net,
  );
}
export function editDividends(
  data: Book,
  change: ChangeDividend,
  today = todayTW(),
): Book {
  const dividends = data.dividends.slice();
  const id = change.op === "delete" ? change.id : change.item.id;
  const index = dividends.findIndex((x) => x.id === id);
  if (change.op !== "add" && index < 0)
    throw new Error("找不到原始股利紀錄，請重新整理。");
  if (change.op === "delete") dividends.splice(index, 1);
  else {
    const item = dividend.parse(change.item);
    if (item.date > today) throw new Error("只能登記已入帳的股利。");
    if (change.op === "add" && index >= 0)
      throw new Error("這筆股利已儲存，請重新整理。");
    if (change.op === "edit" && !sameStock(dividends[index]!, item))
      throw new Error("不能更換原紀錄的股票或市場。");
    if (!change.confirmDuplicate && similarReceipt(dividends, item))
      throw new Error("同一股票已有同日同金額的股利，請先確認是否重複。");
    if (index < 0) dividends.push(item);
    else dividends[index] = item;
  }
  return { ...data, revision: data.revision + 1, dividends };
}

export function grossDividend(item: Pick<Dividend, "net" | "deductions">) {
  return item.deductions === null
    ? null
    : sumMoney([item.net, item.deductions]);
}
export function dividendReport(
  source: Dividend[],
  filter: {
    ticker?: string;
    from?: string | undefined;
    to?: string | undefined;
  } = {},
) {
  const rows = source
    .filter(
      (x) =>
        (!filter.ticker || stockKey(x) === filter.ticker) &&
        (!filter.from || x.date >= filter.from) &&
        (!filter.to || x.date <= filter.to),
    )
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date));
  const months = new Map<string, number>();
  for (const d of rows) {
    const month = d.date.slice(0, 7);
    months.set(month, sumMoney([months.get(month) ?? 0, d.net]));
  }
  const net = sumMoney(rows.map((d) => d.net));
  const missing = rows.filter((d) => d.deductions === null).length;
  const deductions = missing ? null : sumMoney(rows.map((d) => d.deductions!));
  return {
    rows,
    totals: {
      net,
      missing,
      deductions,
      gross: deductions === null ? null : sumMoney([net, deductions]),
      stocks: new Set(rows.map(stockKey)).size,
    },
    months: Array.from(months, ([month, net]) => ({ month, net })).reverse(),
  };
}
