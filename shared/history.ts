import { z } from "zod";

export const reportType = z.enum(["income", "balance", "cash", "flows"]);
export const quarterCount = z.enum(["4", "8", "12"]);
export const tradingDays = z.enum(["5", "20", "60"]);
export type Section = z.infer<typeof reportType>;
export const sections: Record<Section, string> = {
  income: "單季損益",
  balance: "資產負債",
  cash: "現金流量",
  flows: "區間法人",
};
export function historyView(params: URLSearchParams) {
  const section = reportType.safeParse(params.get("report")).data;
  if (!section) return null;
  return {
    section,
    quarters: quarterCount.safeParse(params.get("quarters")).data ?? "8",
    days: tradingDays.safeParse(params.get("days")).data ?? "20",
  };
}
export type HistoryView = NonNullable<ReturnType<typeof historyView>>;
