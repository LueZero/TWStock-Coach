import type { Screen, Selection } from "@shared/market";
export const fmt = (n?: number | null, d = 2) =>
  n == null
    ? "—"
    : n.toLocaleString("zh-TW", {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      });
export const tone = (n?: number | null) =>
  n == null || n === 0 ? "" : n > 0 ? "rise" : "fall";
export const pct = (n?: number | null) =>
  n == null ? "—" : (n > 0 ? "+" : "") + fmt(n) + "%";
export type Open = (stock: Partial<Selection>, screen?: Screen) => void;
export const defaults = {
  staleTime: 60000,
  retry: 1,
  refetchOnWindowFocus: false,
};
export function State({
  query,
}: {
  query: { isError: boolean; refetch: () => unknown };
}) {
  return (
    <div className="coach-empty" role="status">
      {query.isError ? (
        <>
          <span>目前無法取得資料，請確認登入、來源及連線。</span>
          <button onClick={() => query.refetch()}>重試</button>
        </>
      ) : (
        "正在查詢資料…"
      )}
    </div>
  );
}
