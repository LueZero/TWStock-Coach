import {
  grossDividend,
  similarReceipt,
  type ChangeDividend,
} from "@shared/dividends";
import { todayTW } from "@shared/journal";
import { dividend, type Dividend } from "@shared/market";
import { IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { fmt } from "./display";
import type { Target } from "./InvestmentForm";

export type DividendEditor = { stock: Target; existing?: Dividend };
type Props = {
  editor: DividendEditor;
  name: string | undefined;
  rows: Dividend[];
  pending: boolean;
  error: string;
  close: () => void;
  save: (change: ChangeDividend) => void;
};
export function DividendForm({
  editor,
  name,
  rows,
  pending,
  error,
  close,
  save,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const { stock, existing } = editor;
  const [id] = useState(() => existing?.id ?? crypto.randomUUID());
  const [date, setDate] = useState(existing?.date ?? todayTW());
  const [exDate, setExDate] = useState(existing?.exDate ?? "");
  const [net, setNet] = useState(String(existing?.net ?? ""));
  const [deductions, setDeductions] = useState(
    String(existing?.deductions ?? ""),
  );
  const [note, setNote] = useState(existing?.note ?? "");
  const parsed = dividend.safeParse({
    id,
    market: stock.market,
    symbol: stock.symbol,
    date,
    exDate: exDate || null,
    net: Number(net),
    deductions: deductions === "" ? null : Number(deductions),
    note,
  });
  const issue =
    date > todayTW()
      ? "入帳日不能晚於台北今天。"
      : exDate && exDate > date
        ? "除息日不能晚於入帳日。"
        : net && !parsed.success
          ? "請核對入帳日期和金額，金額最多兩位小數。"
          : "";
  const duplicate = parsed.success && similarReceipt(rows, parsed.data);
  return (
    <dialog
      ref={dialog}
      className="coach-panel ledger-dialog"
      aria-labelledby="payment-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) close();
      }}
    >
      <div className="coach-title">
        <div>
          <small>
            {stock.market} · {stock.symbol}　{name}
          </small>
          <h3 id="payment-heading">
            {existing ? "更正現金股利" : "登記現金股利"}
          </h3>
        </div>
        <button
          type="button"
          aria-label="關閉"
          disabled={pending}
          onClick={close}
        >
          <IconX size={19} />
        </button>
      </div>
      <p>填寫這次實際收到的總金額。已扣除的款項不用再從實收額扣一次。</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!parsed.success || pending || issue) return;
          if (
            duplicate &&
            !window.confirm(
              "已有同一檔股票、同日、同金額的股利。確定是另一筆入帳？",
            )
          )
            return;
          save({
            op: existing ? "edit" : "add",
            item: parsed.data,
            confirmDuplicate: duplicate,
          });
        }}
      >
        <fieldset disabled={pending}>
          <label>
            入帳日
            <input
              name="date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              max={todayTW()}
            />
          </label>
          <label>
            實收金額（元）
            <input
              name="net"
              type="number"
              min="0.01"
              max={1e10}
              step="0.01"
              placeholder="整筆入帳金額"
              value={net}
              onChange={(e) => setNet(e.target.value)}
              required
            />
          </label>
          <label>
            除息日（選填）
            <input
              name="exDate"
              type="date"
              max={date}
              value={exDate}
              onChange={(e) => setExDate(e.target.value)}
            />
          </label>
          <label>
            扣款合計（選填）
            <input
              name="deductions"
              type="number"
              min="0"
              step="0.01"
              max={1e10}
              placeholder="未知可留空"
              value={deductions}
              onChange={(e) => setDeductions(e.target.value)}
            />
          </label>
          <label className="ledger-wide">
            備註（選填）
            <input
              name="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={100}
              placeholder="例如配息期別，限 100 字"
            />
          </label>
        </fieldset>
        {parsed.success && !issue && (
          <div className="ledger-preview">
            <span>
              扣款前金額
              <strong>
                {parsed.data.deductions === null
                  ? "扣款待補"
                  : fmt(grossDividend(parsed.data)) + " 元"}
              </strong>
            </span>
            <span>
              本筆計入損益
              <strong className="rise">{fmt(parsed.data.net)} 元</strong>
            </span>
          </div>
        )}
        {duplicate && (
          <p className="vol">已有同日、同額的股利紀錄，請確認是否重複。</p>
        )}
        {(issue || error) && (
          <p role="alert" className="rise">
            {issue || error}
          </p>
        )}
        <div className="coach-title">
          <small>不會變更股數或持有均價</small>
          <button
            className="solid"
            disabled={pending || !parsed.success || !!issue}
          >
            {pending ? "儲存中…" : existing ? "儲存更正" : "儲存股利"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
