import {
  editTrades,
  journal,
  todayTW,
  type ChangeTrade,
} from "@shared/journal";
import {
  editBook,
  sameStock,
  trade,
  position,
  type Book,
  type Position,
  type Trade,
} from "@shared/market";
import { IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { fmt, tone } from "./display";

export type Target = Pick<Trade, "market" | "symbol">;
export type Editor = {
  stock: Target;
  mode: "opening" | "buy" | "sell";
  existing?: Trade;
};
export type Write =
  | { change: ChangeTrade }
  | { item: Position; remove: boolean };
export function revise(data: Book, write: Write) {
  return "change" in write
    ? editTrades(data, write.change)
    : editBook(data, write.item, write.remove);
}
function preview(data: Book, write: Write) {
  try {
    const ledger = journal(revise(data, write));
    const change = "change" in write ? write.change : null;
    const entry =
      change && change.op !== "delete"
        ? ledger.trades.find((t) => t.id === change.item.id)
        : null;
    return { entry, error: "" };
  } catch (err) {
    return {
      entry: null,
      error: err instanceof Error ? err.message : "請核對輸入內容。",
    };
  }
}
type Props = {
  data: Book;
  editor: Editor;
  name: string | undefined;
  pending: boolean;
  error: string;
  save: (write: Write) => void;
  close: () => void;
};
export function InvestmentForm({
  data,
  editor,
  name,
  pending,
  error,
  save,
  close,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const { stock, mode, existing } = editor;
  const saved = data.items.find((x) => sameStock(x, stock));
  const opening = mode === "opening";
  const [side, setSide] = useState(mode);
  const [id] = useState(() => existing?.id ?? crypto.randomUUID());
  const [fields, setFields] = useState({
    shares: String(existing?.shares ?? (opening ? (saved?.shares ?? "") : "")),
    price: String(existing?.price ?? (opening ? (saved?.cost ?? "") : "")),
    date: existing?.date ?? todayTW(),
    time: existing?.time ?? "09:00:00",
    fee: String(existing?.fee ?? 0),
    tax: String(existing?.tax ?? 0),
    note: existing?.note ?? "",
  });
  function bind(key: keyof typeof fields) {
    return {
      name: key,
      value: fields[key],
      onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
        setFields({ ...fields, [key]: e.target.value }),
    };
  }
  const ref = {
    market: stock.market,
    symbol: stock.symbol,
    shares: Number(fields.shares),
  };
  const base = position.safeParse({ ...ref, cost: Number(fields.price) });
  const fill = trade.safeParse({
    ...ref,
    id,
    side,
    date: fields.date,
    time: fields.time.length === 5 ? fields.time + ":00" : fields.time,
    price: Number(fields.price),
    fee: Number(fields.fee),
    tax: side === "sell" ? Number(fields.tax) : 0,
    note: fields.note,
  });
  const write: Write | null = opening
    ? base.success
      ? base.data.shares
        ? { item: base.data, remove: false }
        : saved
          ? { item: saved, remove: true }
          : null
      : null
    : fill.success
      ? { change: { op: existing ? "edit" : "add", item: fill.data } }
      : null;
  const check = write ? preview(data, write) : null;
  const t = check?.entry;
  const count = data.trades.filter((x) => sameStock(x, stock)).length;
  const label = opening
    ? "儲存期初庫存"
    : existing
      ? "儲存更正"
      : side === "buy"
        ? "記錄買入"
        : "記錄賣出";
  return (
    <dialog
      ref={dialog}
      className="coach-panel ledger-dialog"
      aria-labelledby="ledger-heading"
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
          <h3 id="ledger-heading">
            {opening ? "期初庫存" : existing ? "更正成交紀錄" : "新增成交紀錄"}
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
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!write || check?.error || pending) return;
          if (
            (existing ||
              (opening && (count > 0 || (saved && !base.data?.shares)))) &&
            !window.confirm(
              "將依成交順序重算 " + stock.symbol + " 的成本與損益，確定儲存？",
            )
          )
            return;
          save(write);
        }}
      >
        {opening ? (
          <p>
            僅填第一筆紀錄之前已有的股數與每股成本。已登記的買入請勿重複計入。
            {count > 0 && "修改會重算後續 " + count + " 筆交易。"}{" "}
            {saved && "股數與成本皆填 0 可移除期初，不會新增自選。"}
          </p>
        ) : (
          <div className="seg">
            {(["buy", "sell"] as const).map((s) => (
              <button
                key={s}
                type="button"
                data-side={s}
                aria-pressed={side === s}
                onClick={() => setSide(s)}
              >
                {s === "buy" ? "買入" : "賣出"}
              </button>
            ))}
          </div>
        )}
        <fieldset disabled={pending}>
          {!opening && (
            <>
              <label>
                成交日期
                <input {...bind("date")} type="date" max={todayTW()} required />
              </label>
              <label>
                成交時間（台北）
                <input {...bind("time")} type="time" step="1" required />
              </label>
            </>
          )}
          <label>
            {opening ? "期初股數" : "成交股數"}
            <input
              {...bind("shares")}
              type="number"
              required
              min={opening ? 0 : 1}
              max={1e9}
              step={1}
              placeholder="1 張填 1000"
            />
          </label>
          <label>
            {opening ? "每股成本（元）" : "成交價（元）"}
            <input
              {...bind("price")}
              type="number"
              name={opening ? "cost" : "price"}
              min={opening ? 0 : 0.0001}
              max={1e7}
              step={opening ? "any" : "0.0001"}
              required
            />
          </label>
          {!opening && (
            <>
              <label>
                手續費（元）
                <input
                  {...bind("fee")}
                  type="number"
                  required
                  min={0}
                  max={1e9}
                  step="0.01"
                />
              </label>
              {side === "sell" && (
                <label>
                  交易稅（元）
                  <input
                    {...bind("tax")}
                    type="number"
                    required
                    min={0}
                    max={1e9}
                    step="0.01"
                  />
                </label>
              )}
              <label className="ledger-wide">
                備註（選填）
                <input
                  {...bind("note")}
                  maxLength={100}
                  placeholder="交易原因或檢討，限 100 字"
                />
              </label>
            </>
          )}
        </fieldset>
        {!opening && (
          <small>
            請按成交單填入實際費稅，預設 0 元。同秒成交依登記順序計算。
          </small>
        )}
        {t && (
          <div className="ledger-preview">
            <span>
              本筆淨收付 <strong>{fmt(t.net)} 元</strong>
            </span>
            <span>
              成交後持有 <strong>{fmt(t.remaining, 0)} 股</strong>
            </span>
            {t.realized !== null && (
              <span>
                本筆已實現{" "}
                <strong className={tone(t.realized)}>
                  {fmt(t.realized)} 元
                </strong>
              </span>
            )}
          </div>
        )}
        {(error ||
          check?.error ||
          (!write && fields.shares && fields.price)) && (
          <p role="alert" className="rise">
            {error || check?.error || "請核對股數、價格、時間及費稅。"}
          </p>
        )}
        <div className="coach-title">
          <small>僅記帳，不會下單</small>
          <button
            className="solid"
            type="submit"
            disabled={pending || !write || !!check?.error}
          >
            {pending ? "儲存中…" : label}
          </button>
        </div>
      </form>
    </dialog>
  );
}
