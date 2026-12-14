import { callAction, useActionQuery } from "@agent-native/core/client/hooks";
import { sameStock, type Selection, type Position } from "@shared/market";
import { IconX } from "@tabler/icons-react";
import { useState } from "react";

import { State, fmt, tone, type Open } from "./display";
type Holding = Position & {
  name?: string;
  date?: string;
  price: number | null;
  pnl: number | null;
};
type Wallet = { revision: number; items: Holding[] };
export function Investments({ stock, open }: { stock: Selection; open: Open }) {
  const result = useActionQuery<Wallet>(
    "my-stocks",
    {},
    { method: "POST", staleTime: 0 },
  );
  const [pending, save] = useState(false),
    [error, fail] = useState("");
  const wallet = result.data;
  if (!wallet) return <State query={result} />;
  const saved = wallet.items.find((x) => sameStock(x, stock));
  async function write(item: Position, remove: boolean) {
    if (!wallet || pending) return;
    fail("");
    save(true);
    try {
      await callAction(
        "save-position",
        { revision: wallet.revision, remove, item },
        { method: "POST", uiOnly: true },
      );
      await result.refetch({ throwOnError: true });
    } catch {
      fail("儲存或確認結果失敗，請重新整理後核對持股。");
    } finally {
      save(false);
    }
  }
  return (
    <section className="coach-panel">
      <h3>自選與持股快照</h3>
      <p>
        目前選取 {stock.market} · {stock.symbol}
        ，使用上方搜尋更換標的。股數與成本都填 0 即可加入自選。
      </p>
      <form
        key={stock.symbol + stock.market + wallet.revision}
        className="coach-row"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void write(
            {
              symbol: stock.symbol,
              market: stock.market,
              cost: Number(f.get("cost")),
              shares: Number(f.get("shares")),
            },
            false,
          );
        }}
      >
        <label>
          持有股數{" "}
          <input
            name="shares"
            type="number"
            required
            min="0"
            max="1000000000"
            defaultValue={saved?.shares ?? 0}
          />
        </label>
        <label>
          均價（元）{" "}
          <input
            name="cost"
            type="number"
            required
            min="0"
            step="any"
            defaultValue={saved?.cost ?? 0}
          />
        </label>
        <button className="solid" disabled={pending}>
          {pending ? "儲存中" : saved ? "更新快照" : "加入清單"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      <p>
        交易所最近可得收盤價，可能與走勢圖資料日不同 · 帳面損益未計費稅與配息 ·
        不會下單
      </p>
      <div className="coach-table">
        <table>
          <thead>
            <tr>
              {["股票", "股數", "均價", "收盤／日期", "損益（元）", "移除"].map(
                (x) => (
                  <th key={x}>{x}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {wallet.items.map((x) => (
              <tr key={x.symbol + x.market}>
                <td>
                  <button
                    onClick={() =>
                      open({ market: x.market, symbol: x.symbol }, "positions")
                    }
                  >
                    {x.name} {x.symbol}
                  </button>
                </td>
                <td>{x.shares || "自選"}</td>
                <td>{x.shares ? fmt(x.cost) : "—"}</td>
                <td>
                  {fmt(x.price)}　{x.date}
                </td>
                <td className={tone(x.pnl)}>{fmt(x.pnl)}</td>
                <td>
                  <button
                    aria-label={"移除 " + x.symbol}
                    disabled={pending}
                    onClick={() => {
                      if (
                        window.confirm("從清單移除 " + x.symbol + " 的快照？")
                      )
                        void write(x, true);
                    }}
                  >
                    <IconX size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {wallet.items.length === 0 && <p>清單中尚無股票。</p>}
    </section>
  );
}
