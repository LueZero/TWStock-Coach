import { useSession } from "@agent-native/core/client/hooks";
import { periods, type Checkup } from "@shared/checkup";
import { taipei } from "@shared/intraday";
import type { Selection } from "@shared/market";
import {
  captureReview,
  verifyReview,
  parseReviews,
  reviewKey,
  type ReviewRow,
  type SavedReview,
} from "@shared/review";
import {
  IconBookmark,
  IconCheck,
  IconDownload,
  IconHistory,
  IconMinus,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";

import { downloadText } from "./Checkup";
import type { Open } from "./display";

type Props = {
  stock: Selection;
  rows: ReviewRow[];
  report: Checkup | undefined;
  blocked: boolean;
  open: Open;
};
export function CloseReview(props: Props) {
  const { session, status } = useSession();
  const user = session?.authUserId ?? session?.userId;
  const key =
    status === "authenticated" && user ? reviewKey(user, props.stock) : null;
  return <LocalReview key={key ?? "guest"} {...props} storageKey={key} />;
}
function LocalReview({
  stock,
  rows,
  report,
  blocked,
  open,
  storageKey,
}: Props & { storageKey: string | null }) {
  const [saved, setSaved] = useState<SavedReview[]>([]);
  const [choice, select] = useState<string | null>(null);
  const [error, fail] = useState("");
  const [confirm, ask] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!storageKey) return;
    function refresh() {
      if (!storageKey) return;
      try {
        setSaved(parseReviews(localStorage.getItem(storageKey)));
        setLoaded(true);
        fail("");
      } catch {
        setLoaded(false);
        fail("無法讀取本機追蹤紀錄，已停止寫入。仍可查看最近兩次收盤。");
      }
      ask(false);
    }
    refresh();
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) refresh();
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [storageKey]);
  const current =
    choice === null ? saved[0] : saved.find((s) => s.date === choice);
  const draft = report && !blocked ? captureReview(rows, report) : null;
  const tracked = saved.some((r) => r.date === report?.confirmedDate);
  const review =
    report && !blocked
      ? verifyReview(
          rows,
          report.reviewDays ?? [],
          current,
          !!report.brief?.conflict,
        )
      : null;
  function update(item: SavedReview, remove: boolean) {
    if (!storageKey || !loaded) return;
    try {
      const existing = parseReviews(localStorage.getItem(storageKey));
      const prior = existing.find((r) => r.date === item.date);
      if (remove && prior?.generatedAt !== item.generatedAt) {
        setSaved(existing);
        ask(false);
        fail("其他分頁已更動紀錄，請重新確認。");
        return;
      }
      const next = remove
        ? existing.filter((r) => r.date !== item.date)
        : prior
          ? existing
          : [item, ...existing];
      if (next.length) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
      setSaved(next);
      select(remove ? null : item.date);
      ask(false);
      fail("");
    } catch {
      fail("瀏覽器未能儲存變更。請確認網站儲存權限與剩餘空間。");
    }
  }
  return (
    <section className="coach-panel close-review" aria-label="收盤追蹤">
      <div className="brief-line">
        <h3>
          <IconHistory size={20} />
          收盤追蹤
        </h3>
        <div className="coach-row">
          {saved.length > 0 && (
            <select
              aria-label="追蹤紀錄"
              value={current?.date ?? ""}
              onChange={(e) => {
                select(e.target.value);
                ask(false);
              }}
            >
              <option value="">最近兩次收盤</option>
              {saved.map((r) => (
                <option key={r.date} value={r.date}>
                  {r.date} · 已保存
                </option>
              ))}
            </select>
          )}
          <button
            className={tracked ? "coach-btn" : "solid"}
            disabled={!loaded || !draft || tracked}
            onClick={() => draft && update(draft, false)}
          >
            {tracked ? <IconCheck size={16} /> : <IconBookmark size={16} />}
            {tracked ? "本次已追蹤" : "追蹤這次收盤"}
          </button>
        </div>
      </div>
      <div className="review-label" role="status">
        <b>{current ? "已保存的觀察" : "歷史回看"}</b>
        {review?.label ??
          (blocked
            ? "目前行情與報告無法核對，請重新查詢。"
            : "等待日線及加權指數資料…")}
        {review?.state === "outside" && stock.period !== "2y" && (
          <button className="coach-btn" onClick={() => open({ period: "2y" })}>
            查看近兩年
          </button>
        )}
      </div>
      {current && (
        <div className="review-original">
          <div>
            <strong>{current.headline}</strong>
            <br />
            <small>
              原始期間 {periods[current.period]}　報告產生於{" "}
              {taipei(Date.parse(current.generatedAt))
                .slice(0, 16)
                .replace("T", " ")}
            </small>
          </div>
          <div className="coach-row">
            {confirm ? (
              <>
                <span>移除 {current.date} 的紀錄？</span>
                <button className="coach-btn" onClick={() => ask(false)}>
                  取消
                </button>
                <button
                  className="coach-btn"
                  onClick={() => update(current, true)}
                >
                  確認移除
                </button>
              </>
            ) : (
              <>
                <button
                  className="coach-btn"
                  onClick={() =>
                    downloadText(
                      current.markdown,
                      stock.market +
                        "_" +
                        stock.symbol +
                        "_" +
                        current.date +
                        ".md",
                      "text/markdown;charset=utf-8",
                    )
                  }
                >
                  <IconDownload size={15} />
                  原始報告
                </button>
                <button className="coach-btn" onClick={() => ask(true)}>
                  移除追蹤
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {review?.state === "ready" && (
        <div className="review-cards">
          {review.checks.map((r) => (
            <div key={r.title}>
              <div>
                <b>{r.title}</b>
                <span data-pass={r.pass}>
                  {r.pass ? <IconCheck size={14} /> : <IconMinus size={14} />}
                  {r.pass ? "成立" : "未成立"}
                </span>
              </div>
              <strong>{r.value}</strong>
              <small>{r.detail}</small>
            </div>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {report && !blocked && !draft && !tracked && (
        <p>完成日線、均價或大盤日期未通過核對，暫不開放新增追蹤。</p>
      )}
      <small>
        {current
          ? "依最新取得的日線重新核對。"
          : "歷史回看使用已知行情，未事先預測。"}
        追蹤僅存於本機瀏覽器，同一檔每日保留一份。價格未還原除權息。
      </small>
    </section>
  );
}
