import { dividendReport, grossDividend } from "@shared/dividends";
import { stockKey, type Portfolio } from "@shared/journal";
import type { Dividend } from "@shared/market";
import { IconDownload } from "@tabler/icons-react";
import { useState } from "react";

import { fmt } from "./display";
import { ledgerCsv } from "./ledger-csv";

function download(rows: Dividend[]) {
  ledgerCsv("現金股利.csv", [
    [
      "入帳日",
      "除息日",
      "市場",
      "代號",
      "扣款前金額",
      "扣款合計",
      "實收金額",
      "備註",
    ],
    ...rows.map((d) => [
      d.date,
      d.exDate,
      d.market,
      d.symbol,
      grossDividend(d),
      d.deductions,
      d.net,
      d.note,
    ]),
  ]);
}

type Props = {
  payments: Dividend[];
  records: Portfolio["records"];
  pending: boolean;
  add: () => void;
  edit: (row: Dividend) => void;
  remove: (row: Dividend) => void;
};
export function DividendHistory({
  payments,
  records,
  pending,
  add,
  edit,
  remove,
}: Props) {
  const [filter, setFilter] = useState({
    year: "",
    ticker: "",
    month: "",
    limit: 20,
  });
  const years = [...new Set(payments.map((p) => p.date.slice(0, 4)))]
    .sort()
    .reverse();
  const stocks = records.filter((x) => x.dividendCount);
  const year = years.includes(filter.year) ? filter.year : "";
  const ticker = stocks.some((x) => stockKey(x) === filter.ticker)
    ? filter.ticker
    : "";
  const report = dividendReport(payments, {
    ticker,
    from: year ? year + "-01-01" : undefined,
    to: year ? year + "-12-31" : undefined,
  });
  const { months, totals } = report;
  const month = months.some((m) => m.month === filter.month)
    ? filter.month
    : "";
  const rows = month
    ? report.rows.filter((d) => d.date.startsWith(month))
    : report.rows;
  const peak = Math.max(1, ...months.map((m) => m.net));
  const switchMonth = (value: string) =>
    setFilter({ ...filter, month: month === value ? "" : value, limit: 20 });
  return (
    <>
      <div className="coach-title">
        <div className="coach-row ledger-filters">
          <select
            aria-label="股利標的"
            value={ticker}
            onChange={(e) =>
              setFilter({ ticker: e.target.value, year, month: "", limit: 20 })
            }
          >
            <option value="">全部股票</option>
            {stocks.map((x) => (
              <option key={stockKey(x)} value={stockKey(x)}>
                {x.symbol} {x.name} · {x.market}
              </option>
            ))}
          </select>
          <select
            aria-label="入帳年度"
            value={year}
            onChange={(e) =>
              setFilter({ ticker, year: e.target.value, month: "", limit: 20 })
            }
          >
            <option value="">全部年度</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y} 年
              </option>
            ))}
          </select>
        </div>
        <div className="coach-row">
          <button
            className="coach-btn"
            disabled={!rows.length}
            onClick={() => download(rows)}
          >
            <IconDownload size={15} />
            匯出股利 CSV
          </button>
          <button className="solid" disabled={pending} onClick={add}>
            ＋ 登記股利
          </button>
        </div>
      </div>
      {!report.rows.length ? (
        <p>
          {payments.length
            ? "這個範圍沒有入帳紀錄。"
            : "尚未登記現金股利。用上方搜尋選擇股票或 ETF，再按「＋ 登記股利」。已出清的股票也可以補登。"}
        </p>
      ) : (
        <>
          <div className="ledger-preview">
            <span>
              實收合計 <b className="rise">{fmt(totals.net)} 元</b>
            </span>
            <span>
              {totals.stocks} 檔 · {report.rows.length} 筆
            </span>
            <span>扣款前 {fmt(totals.gross)}</span>
            <span>扣款 {fmt(totals.deductions)}</span>
          </div>
          {!!totals.missing && (
            <small>有 {totals.missing} 筆未填扣款，僅合計實收金額。</small>
          )}
          <div className="coach-title">
            <h3>每月實收</h3>
            <small>只列有入帳紀錄的月份，點選月份可篩選下方明細。</small>
          </div>
          <div className="cash-months">
            {months.map((m) => (
              <button
                key={m.month}
                aria-pressed={m.month === month}
                onClick={() => switchMonth(m.month)}
              >
                <span>{m.month}</span>
                <b>{fmt(m.net)}</b>
                <i aria-hidden="true">
                  <i style={{ width: (100 * m.net) / peak + "%" }} />
                </i>
              </button>
            ))}
          </div>
          <div className="coach-title">
            <h3>
              {month || "入帳"}明細 <small> · {rows.length} 筆</small>
            </h3>
            {month && (
              <button className="coach-btn" onClick={() => switchMonth("")}>
                顯示全部月份
              </button>
            )}
          </div>
          <div className="coach-table">
            <table aria-label="股利入帳明細">
              <thead>
                <tr>
                  {[
                    "入帳日",
                    "股票",
                    "除息日",
                    "扣款前金額",
                    "扣款合計",
                    "實收金額",
                    "管理",
                  ].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              {rows.slice(0, filter.limit).map((d) => (
                <tbody key={d.id}>
                  <tr>
                    <td data-label="入帳日">{d.date}</td>
                    <td data-label="股票">
                      {d.symbol}
                      <small>
                        {d.market}{" "}
                        {stocks.find((x) => stockKey(x) === stockKey(d))?.name}
                      </small>
                    </td>
                    <td data-label="除息日">{d.exDate ?? "—"}</td>
                    <td data-label="扣款前金額">{fmt(grossDividend(d))}</td>
                    <td data-label="扣款合計">{fmt(d.deductions)}</td>
                    <td data-label="實收金額" className="rise">
                      {fmt(d.net)}
                    </td>
                    <td data-label="管理" className="ledger-actions">
                      <button disabled={pending} onClick={() => edit(d)}>
                        更正
                      </button>
                      <button disabled={pending} onClick={() => remove(d)}>
                        刪除
                      </button>
                    </td>
                  </tr>
                  {d.note && (
                    <tr>
                      <td className="ledger-note" colSpan={7}>
                        備註　{d.note}
                      </td>
                    </tr>
                  )}
                </tbody>
              ))}
            </table>
          </div>
          {rows.length > filter.limit && (
            <button
              className="coach-btn"
              onClick={() => setFilter({ ...filter, limit: filter.limit + 20 })}
            >
              顯示更多
            </button>
          )}
          <small>以實際入帳日歸屬月份，匯出包含篩選後的全部明細。</small>
        </>
      )}
    </>
  );
}
