import {
  callAction,
  useActionQuery,
  useSession,
} from "@agent-native/core/client/hooks";
import { editDividends, type ChangeDividend } from "@shared/dividends";
import { portfolio, stockKey, type Entry } from "@shared/journal";
import {
  sameStock,
  type Book,
  type Listing,
  type Position,
  type Selection,
} from "@shared/market";
import { IconStar, IconRefresh } from "@tabler/icons-react";
import { useMemo, useState } from "react";

import { State, fmt, tone, type Open } from "./display";
import { DividendForm, type DividendEditor } from "./DividendForm";
import { DividendHistory } from "./DividendHistory";
import {
  InvestmentForm,
  revise,
  type Editor,
  type Target,
  type Write,
} from "./InvestmentForm";
import { InvestmentList } from "./InvestmentList";
import { TradeHistory } from "./TradeHistory";
type Wallet = { data: Book; quotes: Listing[] };
export function Investments({ stock, open }: { stock: Selection; open: Open }) {
  const session = useSession();
  if (session.status !== "authenticated")
    return (
      <State query={{ isError: !session.isLoading, refetch: session.retry }} />
    );
  return <Account key={stockKey(stock)} stock={stock} open={open} />;
}
function Account({ stock, open }: { stock: Selection; open: Open }) {
  const target = { market: stock.market, symbol: stock.symbol };
  const result = useActionQuery<Wallet>("investment-book", target, {
    method: "POST",
    uiOnly: true,
    staleTime: 0,
    retry: 1,
    refetchOnWindowFocus: false,
  });
  const [pending, setPending] = useState(false);
  const [error, fail] = useState("");
  const [message, notify] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [tab, setTab] = useState<"held" | "watch" | "history" | "dividends">(
    "held",
  );
  const [payment, setPayment] = useState<DividendEditor | null>(null);
  const [paymentReset, resetPayments] = useState(0);
  const [ticker, setTicker] = useState("");
  const wallet = result.data;
  const view = useMemo(
    () => wallet && portfolio(wallet.data, wallet.quotes),
    [wallet],
  );
  if (!wallet || !view) return <State query={result} />;
  const { data, quotes } = wallet;
  const { summary, items } = view;
  const held = items.filter((x) => x.shares > 0);
  const watches = items.filter((x) => x.watched);
  const current = view.records.find((x) => sameStock(x, stock));
  const listing = quotes.find((x) => sameStock(x, stock));
  const saved = data.items.find((x) => sameStock(x, stock));
  const watching = current?.watched ?? false;
  function inspect(key: string) {
    setTicker(key);
    setTab("history");
  }
  function watch(x: Target, enabled: boolean) {
    void write({
      item: { market: x.market, symbol: x.symbol, shares: 0, cost: 0 },
      remove: !enabled,
    });
  }
  function removeOpening(item: Position) {
    if (
      window.confirm(
        "移除 " +
          item.symbol +
          " 的期初 " +
          fmt(item.shares, 0) +
          " 股？現有成交將保留並重新計算。若已實際賣出，請改登記賣出。",
      )
    )
      void write({ item, remove: true });
  }
  const dates = Array.from(
    new Set(items.filter((x) => x.shares && x.date).map((x) => x.date)),
  ).sort();
  function changeEditor(next: Editor | null) {
    setEditor(next);
    fail("");
    notify("");
  }
  function changePayment(next: DividendEditor | null) {
    setPayment(next);
    fail("");
    notify("");
  }
  async function write(action: Write | { payment: ChangeDividend }) {
    if (pending) return;
    fail("");
    notify("");
    try {
      portfolio(
        "payment" in action
          ? editDividends(data, action.payment)
          : revise(data, action),
        [],
      );
    } catch (err) {
      fail(err instanceof Error ? err.message : "請核對紀錄。");
      return;
    }
    setPending(true);
    let done = false;
    try {
      const options = { method: "POST", uiOnly: true } as const;
      if ("payment" in action)
        await callAction(
          "save-dividend",
          { revision: data.revision, change: action.payment },
          options,
        );
      else if ("change" in action)
        await callAction(
          "save-trade",
          { revision: data.revision, change: action.change },
          options,
        );
      else
        await callAction(
          "save-position",
          { revision: data.revision, item: action.item, remove: action.remove },
          options,
        );
      done = true;
      setEditor(null);
      setPayment(null);
      const reloaded = await result.refetch({ throwOnError: true });
      if (!reloaded.data || reloaded.data.data.revision <= data.revision)
        throw new Error();
      if ("payment" in action) {
        if (action.payment.op !== "delete") resetPayments((n) => n + 1);
        setTab("dividends");
        notify(
          action.payment.op === "delete"
            ? "已刪除股利紀錄。"
            : "已更新股利，實收金額已計入含息損益。",
        );
      } else if ("change" in action) {
        notify("已更新買賣紀錄並重算庫存。");
      } else if (!action.item.shares) {
        if (!action.remove) setTab("watch");
        notify(
          action.item.symbol +
            (action.remove
              ? " 已移除自選，庫存與成交不變。"
              : " 已手動加入自選。"),
        );
      } else {
        setTab("held");
        notify(
          action.item.symbol +
            (action.remove
              ? " 已移除期初庫存，成交紀錄保留。"
              : " 已更新期初庫存。"),
        );
      }
    } catch {
      fail(
        done
          ? "已儲存，但無法重新讀取。請重新整理，勿重複登記。"
          : "無法確認儲存結果，請重新整理核對紀錄及帳戶容量。",
      );
    } finally {
      setPending(false);
    }
  }
  const locked = pending || result.isFetching;
  const cards = [
    ["庫存市值", summary.value, false],
    ["庫存成本", summary.basis, false],
    ["未實現損益", summary.unrealized, true],
    ["已實現損益", summary.realized, true],
    ["實收股利", summary.dividendCount ? summary.dividendNet : null, true],
    ["含息損益", summary.total, true],
  ] as const;
  function remove(t: Entry) {
    if (
      window.confirm(
        "確定刪除 " +
          t.date +
          " " +
          t.time +
          " " +
          t.symbol +
          " " +
          (t.side === "buy" ? "買入" : "賣出") +
          " " +
          t.shares +
          " 股？後續成交將重新計算。",
      )
    )
      void write({ change: { op: "delete", id: t.id } });
  }
  return (
    <div className="ledger">
      <section className="coach-panel">
        <div className="coach-title">
          <h3>
            投資總覽 <small>　{summary.holdings} 檔持股 · 新台幣</small>
          </h3>
          <button
            className="coach-row"
            disabled={locked}
            onClick={() => {
              fail("");
              notify("");
              void result.refetch();
            }}
          >
            <small>
              {dates.length ? "收盤 " + dates.join("、") : "更新估值"}
            </small>
            <IconRefresh size={16} />
          </button>
        </div>
        <div className="ledger-stats">
          {cards.map(([label, value, colored]) => (
            <div key={label}>
              <span>{label}</span>
              <b className={colored ? tone(value) : ""}>{fmt(value)}</b>
            </div>
          ))}
        </div>
        {summary.missing > 0 && (
          <p className="vol">
            {summary.missing} 檔缺收盤價，暫不合計市值、未實現及總損益。
          </p>
        )}
        <small>
          含息損益為已實現、未實現與已登記實收股利的合計。依最近可得收盤估值，未扣未來賣出費用。
        </small>
      </section>
      <section className="coach-panel">
        <div className="coach-title">
          <div>
            <small>
              {stock.market} · {stock.symbol}　從上方搜尋換股
            </small>
            <h2>
              {listing?.name ?? stock.symbol}{" "}
              <span>{fmt(current?.shares ?? 0, 0)} 股</span>
            </h2>
            <small>
              持有均價 {current?.shares ? fmt(current.cost, 4) : "—"}
              {" · "}累計已實現{" "}
              <b className={tone(current?.realized)}>
                {fmt(current?.realized ?? 0)} 元
              </b>
              {current?.dividendCount ? (
                <>
                  {" "}
                  · 實收股利{" "}
                  <b className="rise">{fmt(current.dividendNet)} 元</b>
                </>
              ) : null}
            </small>
          </div>
          <div className="coach-row ledger-buttons">
            <button
              className="coach-btn"
              disabled={locked}
              onClick={() => watch(target, !watching)}
            >
              <IconStar size={16} fill={watching ? "currentColor" : "none"} />
              {watching ? "取消自選" : "加入自選"}
            </button>

            <button
              className="coach-btn"
              disabled={locked}
              onClick={() => changeEditor({ mode: "opening", stock: target })}
            >
              期初庫存
            </button>
            <button
              className="coach-btn"
              data-side="buy"
              disabled={locked}
              onClick={() => changeEditor({ mode: "buy", stock: target })}
            >
              ＋ 買入
            </button>
            <button
              className="coach-btn"
              data-side="sell"
              disabled={locked}
              onClick={() => changeEditor({ mode: "sell", stock: target })}
            >
              － 賣出
            </button>
          </div>
        </div>
        {saved?.shares ? (
          <small>
            期初 {fmt(saved.shares, 0)} 股 · 每股 {fmt(saved.cost, 4)}{" "}
            元，已納入計算。補登歷史買入前請先核對期初數量。
          </small>
        ) : null}
        {!editor && !payment && (error || result.isError) && (
          <p className="rise" role="alert">
            {error || "更新失敗，請重新整理後核對帳本。"}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        <div className="seg ledger-tabs">
          <button aria-pressed={tab === "held"} onClick={() => setTab("held")}>
            目前庫存 · {held.length}
          </button>
          <button
            aria-pressed={tab === "watch"}
            onClick={() => setTab("watch")}
          >
            自選清單 · {watches.length}
          </button>
          <button aria-pressed={tab === "history"} onClick={() => inspect("")}>
            買賣紀錄 · {view.trades.length}
          </button>
          <button
            aria-pressed={tab === "dividends"}
            onClick={() => setTab("dividends")}
          >
            現金股利 · {data.dividends.length}
          </button>
        </div>
        {tab === "dividends" ? (
          <DividendHistory
            key={paymentReset}
            records={view.records}
            payments={data.dividends}
            pending={locked}
            add={() => changePayment({ stock: target })}
            edit={(d) => changePayment({ stock: d, existing: d })}
            remove={(d) => {
              if (
                window.confirm(
                  "確定刪除 " +
                    d.date +
                    " " +
                    d.symbol +
                    " 的實收股利 " +
                    fmt(d.net) +
                    " 元？",
                )
              )
                void write({ payment: { op: "delete", id: d.id } });
            }}
          />
        ) : tab === "history" ? (
          <TradeHistory
            key={ticker}
            initialTicker={ticker}
            portfolio={view}
            edit={(t) => changeEditor({ mode: t.side, stock: t, existing: t })}
            remove={remove}
            pending={locked}
          />
        ) : (
          <InvestmentList
            stock={stock}
            open={open}
            pending={locked}
            watching={tab === "watch"}
            rows={tab === "watch" ? watches : held}
            openings={data.items}
            removeOpening={removeOpening}
            removeWatch={(x) => watch(x, false)}
            inspect={inspect}
          />
        )}
      </section>
      {payment && (
        <DividendForm
          editor={payment}
          rows={data.dividends}
          name={quotes.find((x) => sameStock(x, payment.stock))?.name}
          pending={locked}
          error={error}
          close={() => changePayment(null)}
          save={(change) => void write({ payment: change })}
        />
      )}
      {editor && (
        <InvestmentForm
          editor={editor}
          name={quotes.find((x) => sameStock(x, editor.stock))?.name}
          data={data}
          pending={locked}
          error={error}
          close={() => changeEditor(null)}
          save={write}
        />
      )}
    </div>
  );
}
