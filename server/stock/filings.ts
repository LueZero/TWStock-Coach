import { z } from "zod";

import type { Selection } from "../../shared/market";
import { cached, fetchJson, localDate } from "./sources";

export type Security = Pick<Selection, "market" | "symbol">;
export type Board = Security["market"];
export const tw = "https://openapi.twse.com.tw/v1/";
export const otc = "https://www.tpex.org.tw/openapi/v1/";
export const exchange = "https://www.twse.com.tw/rwd/zh/";
export type Raw = Record<string, unknown>;
export function numeric(v: unknown) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const text = v.trim();
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return null;
  const n = Number(text.replaceAll(",", ""));
  return Number.isFinite(n) ? n : null;
}
export function dateOf(input: unknown) {
  const text = localDate(String(input ?? "").trim());
  const time = Date.parse(text);
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== text
  )
    throw Error("日期格式異常");
  return text;
}
export function objects(data: unknown, required: string[]) {
  const rows = z.array(z.record(z.string(), z.unknown())).min(1).parse(data);
  if (!rows.every((row) => required.every((k) => Object.hasOwn(row, k))))
    throw Error("來源欄名異常");
  return rows;
}
export function table(data: unknown) {
  const input = z
    .object({
      stat: z.literal("OK"),
      date: z.string(),
      fields: z.array(z.string()),
      data: z.array(z.array(z.unknown())).min(1),
    })
    .parse(data);
  return {
    date: dateOf(input.date),
    rows: input.data.map((row) => {
      if (row.length !== input.fields.length) throw Error("報表欄數不符");
      return Object.fromEntries(input.fields.map((k, i) => [k, row[i]])) as Raw;
    }),
  };
}
export type Feed<T> = {
  source: string;
  receivedAt: string;
  rows: Map<string, T>;
};
export async function load<T extends { symbol: string }>(
  source: string,
  parse: (data: unknown) => T[],
  ttl = 300000,
) {
  return cached(source, ttl, async () => {
    const raw = await fetchJson(source);
    const rows = new Map<string, T>();
    for (const item of parse(raw)) {
      if (!item.symbol || rows.has(item.symbol)) throw Error("空白或重複代號");
      rows.set(item.symbol, item);
    }
    if (!rows.size) throw Error("來源無有效列");
    return { source, receivedAt: new Date().toISOString(), rows };
  });
}
export async function capture<T>(task: Promise<Feed<T>>) {
  try {
    return await task;
  } catch {
    return null;
  }
}
export function select<T>(
  feed: Feed<T> | null,
  symbol: string,
  url: string,
  applicable = true,
) {
  const value = feed?.rows.get(symbol) ?? null;
  return {
    status: !applicable
      ? "notApplicable"
      : !feed
        ? "unavailable"
        : value === null
          ? "missing"
          : "ready",
    source: feed?.source ?? url,
    receivedAt: feed?.receivedAt ?? null,
    value,
  };
}
export const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
