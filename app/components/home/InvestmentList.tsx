import { stockKey, type Portfolio } from "@shared/journal";
import {
  sameStock,
  type Book,
  type Position,
  type Selection,
} from "@shared/market";

import { fmt, tone, type Open } from "./display";

type Props = {
  stock: Selection;
  open: Open;
  pending: boolean;
  watching: boolean;
  rows: Portfolio["items"];
  openings: Book["items"];
  removeOpening: (item: Position) => void;
  removeWatch: (target: SelectionKey) => void;
  inspect: (ticker: string) => void;
};
type SelectionKey = Pick<Selection, "symbol" | "market">;

export function InvestmentList({
  stock,
  open,
  pending,
  watching,
  rows,
  openings,
  removeOpening,
  removeWatch,
  inspect,
}: Props) {
  const headings = watching
    ? ["股票", "追蹤方式", "持有股數", "收盤／日期", "操作"]
    : [
        "股票",
        "持有股數",
        "持有均價",
        "收盤／日期",
        "庫存成本",
        "庫存市值",
        "未實現",
        "已實現",
        "管理",
      ];
  return (
    <>
      <small>
        {watching
          ? "持有時自動追蹤，出清後自動移除。手動加入的股票會保留，移除自選不影響庫存。"
          : "買賣紀錄會自動更新股數。出清後保留成交及已實現損益。若登記錯誤，請從該股紀錄更正或刪除。"}
      </small>
      {rows.length ? (
        <div className="coach-table">
          <table aria-label={watching ? "自選清單" : "目前庫存"}>
            <thead>
              <tr>
                {headings.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => {
                const key = stockKey(x);
                const target = { market: x.market, symbol: x.symbol };
                const opening = openings.find((o) => sameStock(o, x));
                return (
                  <tr key={key} aria-current={sameStock(x, stock)}>
                    <td data-label="股票">
                      <button onClick={() => open(target, "positions")}>
                        {x.name ?? x.symbol}
                        <small>
                          {x.market} · {x.symbol}
                        </small>
                      </button>
                    </td>
                    {watching && (
                      <td data-label="追蹤方式">
                        {x.pinned ? "手動加入" : "持有中自動追蹤"}
                      </td>
                    )}
                    <td data-label="持有股數">
                      {fmt(x.shares, 0)}
                      {!watching && opening && (
                        <small>期初 {fmt(opening.shares, 0)} 股</small>
                      )}
                    </td>
                    {!watching && (
                      <td data-label="持有均價">{fmt(x.cost, 4)}</td>
                    )}
                    <td data-label="收盤／日期">
                      {fmt(x.price)}
                      <small>{x.date}</small>
                    </td>
                    {!watching && (
                      <>
                        <td data-label="庫存成本">{fmt(x.basis)}</td>
                        <td data-label="庫存市值">{fmt(x.value)}</td>
                        <td data-label="未實現" className={tone(x.pnl)}>
                          {fmt(x.pnl)}
                        </td>
                        <td data-label="已實現" className={tone(x.realized)}>
                          {fmt(x.realized)}
                        </td>
                      </>
                    )}
                    <td
                      data-label={watching ? "操作" : "管理"}
                      className="ledger-actions"
                    >
                      <button onClick={() => open(target, "overview")}>
                        看盤
                      </button>
                      {watching ? (
                        <button
                          disabled={pending}
                          aria-label={"移除自選 " + x.symbol}
                          onClick={() => removeWatch(target)}
                        >
                          移除自選
                        </button>
                      ) : (
                        <>
                          {x.count > 0 && (
                            <button onClick={() => inspect(key)}>
                              {x.count} 筆紀錄
                            </button>
                          )}
                          {opening && (
                            <button
                              aria-label={"移除期初 " + x.symbol}
                              disabled={pending}
                              onClick={() => removeOpening(opening)}
                            >
                              移除期初
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p>
          {watching
            ? "目前沒有自選股票。登記買入會自動追蹤，也可搜尋股票後加入自選。"
            : "目前沒有持股。按「＋ 買入」登記成交，庫存會自動帶出。"}
        </p>
      )}
    </>
  );
}
