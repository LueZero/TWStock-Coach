import { z } from "zod";
export const minutes = z.enum(["1", "5", "15", "30", "60"]);
export const spans = z.enum(["1", "5"]);
export const session = z.enum(["day", "night"]);
export const contract = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
export const intradayOptions = z.object({
  minutes: minutes.default("5"),
  detail: z.boolean().default(false),
});
export type Interval = z.infer<typeof minutes>;
export type Session = z.infer<typeof session>;
export function intradayView(params: URLSearchParams) {
  const instrument =
    session.safeParse(params.get("instrument")).data ?? "stock";
  return {
    instrument,
    minutes: minutes.safeParse(params.get("minutes")).data ?? "5",
    days:
      instrument === "stock"
        ? (spans.safeParse(params.get("days")).data ?? "1")
        : "1",
    month:
      instrument === "stock"
        ? undefined
        : contract.safeParse(params.get("month")).data,
  };
}
export type View = ReturnType<typeof intradayView>;
export function taipei(ms: number) {
  return new Date(ms + 28800000).toISOString().slice(0, 19) + "+08:00";
}
