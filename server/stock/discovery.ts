import { z } from "zod";

import { universe } from "./sources";
export const conditions = z.object({
  query: z.string().trim().max(40).default(""),
  sort: z.enum(["volume", "up", "down"]).default("volume"),
  board: z.enum(["TWSE", "TPEX", "all"]).default("all"),
});
export async function discover(input: z.infer<typeof conditions>) {
  const { rows, missing } = await universe();
  const query = input.query.toUpperCase();
  const filtered = rows.filter(
    (x) =>
      (input.board === "all" || input.board === x.market) &&
      (x.symbol.startsWith(query) || x.name.toUpperCase().includes(query)),
  );
  const items = filtered.map((x) => ({
    ...x,
    pct:
      x.price && x.change !== null && x.price > x.change
        ? (100 * x.change) / (x.price - x.change)
        : null,
  }));
  const sortKey = (x: (typeof items)[number]) =>
    input.sort === "volume"
      ? x.volume
      : x.pct === null
        ? null
        : input.sort === "up"
          ? x.pct
          : -x.pct;
  const matches = items
    .filter((x) => query || sortKey(x) !== null)
    .sort(
      (a, b) =>
        Number(b.symbol === query) - Number(a.symbol === query) ||
        (sortKey(b) ?? -Infinity) - (sortKey(a) ?? -Infinity),
    );
  return {
    matches: matches.slice(0, 30),
    total: matches.length,
    missing,
    source: "TWSE / TPEx 日行情",
    dates: [...new Set(matches.map((x) => x.date))],
  };
}
export type Discovery = Awaited<ReturnType<typeof discover>>;
