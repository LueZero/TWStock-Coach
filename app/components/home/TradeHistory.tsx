import { stockKey, totals, type Entry, type Portfolio } from "@shared/journal";
import { IconDownload } from "@tabler/icons-react";
import { useState } from "react";

import { fmt, tone } from "./display";
import { ledgerCsv } from "./ledger-csv";
const sideName = (s: Entry["side"]) => (s === "buy" ? "買入" : "賣出");
function download(rows: Entry[]) {
  const lines = [
    [
      "成交日",
      "成交時間",
      "市場",
      "代號",
      "方向",
      "股數",
      "成交價",
      "成交金額",
      "手續費",
      "交易稅",
      "淨收付",
      "已實現損益",
      "成交後股數",
      "剩餘成本",
      "備註",
    ],
    ...rows.map((t) => [
      t.date,
      t.time,
      t.market,
      t.symbol,
      sideName(t.side),
      t.shares,
      t.price,
      t.gross,
      t.fee,
      t.tax,
      t.net,
      t.realized,
      t.remaining,
      t.remainingCost,
      t.note,
    ]),
  ];
  ledgerCsv("買賣紀錄.csv", lines);
}
export function TradeHistory({
  portfolio,
  initialTicker,
  edit,
  remove,
  pending,
}: {
  portfolio: Portfolio;
  initialTicker: string;
  edit: (t: Entry) => void;
  remove: (t: Entry) => void;
  pending: boolean;
}) {
  const [filter, set] = useState({
    from: "",
    to: "",
    ticker: initialTicker,
    side: "",
    limit: 20,
  });
  const bind = (k: "from" | "to" | "ticker" | "side") => ({
    value: filter[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      set({ ...filter, [k]: e.target.value, limit: 20 }),
  });
  const { from, to, side, limit } = filter;
  const ticker = portfolio.records.some(
    (x) => x.count && stockKey(x) === filter.ticker,
  )
    ? filter.ticker
    : "";
  const invalid = !!(from && to && from > to);
  const rows = portfolio.trades
    .filter(
      (t) =>
        (!from || from <= t.date) &&
        (!to || to >= t.date) &&
        (!side || side === t.side) &&
        (!ticker || stockKey(t) === ticker),
    )
    .reverse();
  const stats = totals(rows);
  return (
    <>
      <div className="coach-title">
        <div className="coach-row ledger-filters">
          <select aria-label="交易標的" {...bind("ticker")} value={ticker}>
            <option value="">全部股票</option>
            {portfolio.records
              .filter((x) => x.count)
              .map((x) => (
                <option key={stockKey(x)} value={stockKey(x)}>
                  {x.symbol} {x.name} · {x.market}
                </option>
              ))}
          </select>
          <select aria-label="交易方向" {...bind("side")}>
            <option value="">全部買賣</option>
            <option value="buy">買入</option>
            <option value="sell">賣出</option>
          </select>
          <input type="date" aria-label="成交起日" {...bind("from")} />
          <span>至</span>
          <input type="date" aria-label="成交迄日" {...bind("to")} />
        </div>
        <button
          className="coach-btn"
          disabled={!rows.length}
          onClick={() => download(rows)}
        >
          <IconDownload size={16} />
          匯出 CSV
        </button>
      </div>
      {invalid ? (
        <p role="alert" className="rise">
          成交起日不能晚於迄日。
        </p>
      ) : rows.length ? (
        <>
          <div className="ledger-preview">
            <span>
              篩選結果 <b>{rows.length} 筆</b>
            </span>
            <span>
              已實現{" "}
              <b className={tone(stats.realized)}>{fmt(stats.realized)}</b>
            </span>
            <span>
              淨收付 <b>{fmt(stats.net)}</b>
            </span>
            <span>
              手續費 {fmt(stats.fees)}　交易稅 {fmt(stats.tax)}
            </span>
          </div>
          <div className="coach-table">
            <table aria-label="買賣明細">
              <thead>
                <tr>
                  {[
                    "成交時間",
                    "股票",
                    "買賣",
                    "成交股數",
                    "成交價",
                    "手續費／稅",
                    "淨收付",
                    "已實現",
                    "剩餘股數",
                    "管理",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              {rows.slice(0, limit).map((t) => (
                <tbody key={t.id}>
                  <tr>
                    <td data-label="成交時間">
                      {t.date}
                      <small>{t.time}</small>
                    </td>
                    <td data-label="股票">
                      {t.symbol}
                      <small>
                        {portfolio.records.find(
                          (x) => stockKey(x) === stockKey(t),
                        )?.name ?? t.market}
                      </small>
                    </td>
                    <td
                      data-label="買賣"
                      className={t.side === "buy" ? "rise" : "fall"}
                    >
                      {sideName(t.side)}
                    </td>
                    <td data-label="成交股數">{fmt(t.shares, 0)}</td>
                    <td data-label="成交價">
                      {fmt(
                        t.price,
                        Math.round(t.price * 100) / 100 === t.price ? 2 : 4,
                      )}
                    </td>
                    <td data-label="手續費／稅">
                      {fmt(t.fee)}
                      <small>{fmt(t.tax)}</small>
                    </td>
                    <td data-label="淨收付">{fmt(t.net)}</td>
                    <td data-label="已實現" className={tone(t.realized)}>
                      {fmt(t.realized)}
                    </td>
                    <td data-label="剩餘股數">{fmt(t.remaining, 0)}</td>
                    <td data-label="管理">
                      <button disabled={pending} onClick={() => edit(t)}>
                        更正
                      </button>
                      　
                      <button disabled={pending} onClick={() => remove(t)}>
                        刪除
                      </button>
                    </td>
                  </tr>
                  {t.note && (
                    <tr>
                      <td className="ledger-note" colSpan={10}>
                        備註　{t.note}
                      </td>
                    </tr>
                  )}
                </tbody>
              ))}
            </table>
          </div>
          {rows.length > limit && (
            <button
              className="coach-btn"
              onClick={() => set({ ...filter, limit: limit + 20 })}
            >
              顯示更多
            </button>
          )}
          <p>
            淨收付是買入支出或賣出收入扣除費稅後的金額。已實現損益另扣賣出部位的平均成本，篩選日期不會改變成本。
          </p>
        </>
      ) : (
        <p>
          {portfolio.trades.length
            ? "這段期間沒有符合條件的買賣。"
            : "尚無成交紀錄。上方選擇買入或賣出，即可登記第一筆。"}
        </p>
      )}
    </>
  );
}
