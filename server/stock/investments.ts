import {
  readAppState,
  compareAndSetAppState,
} from "@agent-native/core/application-state";

import { reconcileBook, stockKey } from "../../shared/journal";
import { book, type Book, type Listing } from "../../shared/market";
import { universe } from "./sources";

const key = "coach-positions";
const parse = (raw: unknown) => book.parse(raw ?? { revision: 0, items: [] });
export async function investments(focus?: {
  market: Listing["market"];
  symbol: string;
}) {
  const data = parse(await readAppState(key));
  const wanted = new Set(
    [
      ...data.items,
      ...data.trades,
      ...data.dividends,
      ...data.watch.filter((x) => x.enabled),
    ].map(stockKey),
  );
  if (focus) wanted.add(stockKey(focus));
  const quotes = wanted.size
    ? (await universe().catch(() => ({ rows: [] }))).rows.filter((q) =>
        wanted.has(stockKey(q)),
      )
    : [];
  return { data, quotes };
}
export async function saveInvestment(
  revision: number,
  apply: (data: Book) => Book,
) {
  const previous = await readAppState(key);
  const current = parse(previous);
  const conflict = "其他分頁已更新投資紀錄，請重新整理後再試。";
  if (current.revision !== revision) throw new Error(conflict);
  const next = reconcileBook(apply(current));
  if (Buffer.byteLength(JSON.stringify(next)) > 1024 * 1024)
    throw new Error("投資紀錄已達帳戶容量上限，請先匯出備份。");
  if (!(await compareAndSetAppState(key, previous, next)))
    throw new Error(conflict);
  return { revision: next.revision };
}
