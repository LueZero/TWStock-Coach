import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";

import { request, chromium } from "playwright-core";

// Never contact the normal desktop profile or authorize a model in this test.
const port = randomInt(20000, 49000);
const origin = "http://127.0.0.1:" + port;
const child = spawn(
  process.execPath,
  ["scripts/local.mjs", String(port), "--test-profile"],
  { stdio: ["ignore", "pipe", "inherit"] },
);
const clients = [];
async function client() {
  const c = await request.newContext({
    baseURL: origin,
    extraHTTPHeaders: { origin, Accept: "application/json" },
    timeout: 60000,
    maxRedirects: 0,
  });
  clients.push(c);
  return c;
}
async function json(c, path, data) {
  const res = await c.fetch("/_agent-native/" + path, {
    method: data ? "POST" : "GET",
    data,
  });
  assert(res.ok(), path + " HTTP " + res.status());
  return res.json();
}
async function account() {
  const c = await client();
  await json(c, "auth/ba/sign-up/email", {
    email: randomUUID() + "@example.test",
    password: randomUUID() + "1!",
    name: "測試",
  });
  return c;
}
try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error("啟動逾時")), 30000);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      reject(Error("啟動失敗 " + code));
    });
    child.stdout.on("data", (chunk) => {
      if (chunk.toString().includes(origin)) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
  const guest = await client();
  const denied = await guest.post("/_agent-native/actions/my-stocks", {
    data: {},
  });
  assert(
    [401, 403].includes(denied.status()),
    "未登入讀取持股 HTTP " + denied.status(),
  );
  const a = await account();
  const page = await a.get("/home");
  assert.equal(page.status(), 200);
  assert.match(await page.text(), /股票智能助手/);
  await json(a, "actions/set-lab", {
    key: "chatgpt-subscription",
    enabled: true,
  });
  const status = await json(a, "actions/get-chatgpt-subscription-status");
  assert.equal(status.supported, true, status.supportReason);
  assert.equal(status.localLoopback, true);
  assert.equal(status.connected, false);
  console.log("OK 個人工作區、首頁及 ChatGPT 本機方案入口（未授權）");
  const stock = { market: "TWSE", symbol: "00927" };
  const forbidden = await a.post("/_agent-native/actions/save-position", {
    data: {
      revision: 0,
      item: { ...stock, shares: 13, cost: 20 },
      remove: false,
    },
  });
  assert.equal(forbidden.status(), 403);
  for (const [name, params] of [
    ["investment-book", stock],
    [
      "save-dividend",
      { revision: 0, change: { op: "delete", id: randomUUID() } },
    ],
    ["save-trade", { revision: 0, change: { op: "delete", id: randomUUID() } }],
  ]) {
    const response = await a.post("/_agent-native/actions/" + name, {
      data: params,
    });
    assert.equal(response.status(), 403, name);
  }
  console.log("OK 未登入不可查持股，登入後一般 HTTP 請求不可改寫持股");
  if (process.argv.includes("--live")) {
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
    });
    try {
      const ui = await browser.newPage({
        storageState: await a.storageState(),
        viewport: { width: 1400, height: 900 },
      });
      ui.on("pageerror", (err) => console.error(err.message.slice(0, 150)));
      await ui.goto(origin + "/home?tab=positions&market=TWSE&symbol=00927", {
        waitUntil: "domcontentloaded",
      });
      {
        const press = (name) =>
          ui.getByRole("button", { name, exact: true }).click();
        const field = (name, value) =>
          ui.locator('dialog input[name="' + name + '"]').fill(value);
        const checkRows = (n) =>
          ui
            .getByRole("button", { name: "買賣紀錄 · " + n, exact: true })
            .waitFor();
        const parallel = await browser.newPage({
          storageState: await a.storageState(),
        });
        await parallel.goto(ui.url(), { waitUntil: "domcontentloaded" });
        await parallel
          .getByRole("button", { name: "加入自選", exact: true })
          .waitFor();
        await press("期初庫存");
        await field("shares", "13");
        await field("cost", "20");
        await press("儲存期初庫存");
        await ui
          .getByText(/期初 13 股 ·/)
          .first()
          .waitFor();
        await parallel
          .getByRole("button", { name: "加入自選", exact: true })
          .click();
        await parallel
          .getByRole("alert")
          .filter({ hasText: "請重新整理" })
          .waitFor({ timeout: 8000 });
        const firstBook = await json(a, "actions/my-stocks", {});
        assert.equal(firstBook.revision, 1);
        assert.equal(firstBook.items[0].shares, 13);
        await parallel.close();
        const checkTab = (name) =>
          ui.getByRole("button", { name, exact: true }).waitFor();
        await press("自選清單 · 1");
        await press("移除自選 00927");
        await checkTab("自選清單 · 0");
        await press("目前庫存 · 1");
        const muted = await json(a, "actions/my-stocks", {});
        assert.equal(muted.items[0].shares, 13);
        assert.equal(muted.items[0].watched, false);
        ui.once("dialog", (d) => d.accept());
        await press("移除期初 00927");
        await checkTab("目前庫存 · 0");
        await press("加入自選");
        await press("移除自選 00927");
        await checkTab("自選清單 · 0");
        await press("期初庫存");
        await field("shares", "13");
        await field("cost", "20");
        await press("儲存期初庫存");
        await ui
          .getByText(/期初 13 股，|期初 13 股 ·/)
          .first()
          .waitFor();
        await checkTab("自選清單 · 1");
        console.log("OK 同一帳戶兩個分頁，舊版本無法覆蓋新庫存");
        await press("＋ 買入");
        await field("shares", "7");
        await field("price", "30");
        await field("date", "2025-06-10");
        await field("fee", "2");
        await field("note", "=私人筆記");
        await press("記錄買入");
        await checkRows(1);
        await press("－ 賣出");
        await field("shares", "21");
        await field("price", "27");
        await field("date", "2025-06-11");
        await ui.getByText(/僅持有 20 股/).waitFor();
        assert(await ui.getByRole("button", { name: "記錄賣出" }).isDisabled());
        await field("shares", "7");
        await field("fee", "2");
        await field("tax", "1");
        await ui
          .locator("dialog .ledger-preview")
          .getByText("20.80 元")
          .waitFor();
        if (process.argv.includes("--journal-shots"))
          await ui.screenshot({ path: ".tmp/jform.png" });
        await press("記錄賣出");
        await checkRows(2);
        await press("2 筆紀錄");
        assert.equal(
          await ui.getByLabel("交易標的").inputValue(),
          "TWSE-00927",
        );
        const details = await json(a, "actions/my-stocks", {
          history: true,
          stock,
          from: "2025-06-11",
        });
        assert.equal(details.history.total, 1);
        assert.equal(details.summary.realized, 20.8);
        assert.equal(details.items[0].shares, 13);
        assert.equal(details.history.rows[0].remainingCost, 306.8);
        assert.equal(details.history.rows[0].net, 186);
        const raw = await json(a, "actions/my-stocks", { history: true });
        assert(!JSON.stringify(raw).includes("私人筆記"));
        assert.equal(
          (await json(a, "actions/my-stocks", {})).history,
          undefined,
        );
        if (process.argv.includes("--journal-shots"))
          await ui.screenshot({ path: ".tmp/jwide.png" });
        await ui.getByLabel("成交起日").fill("2025-06-11");
        await ui.locator(".ledger-preview").getByText("1 筆").waitFor();
        await ui.getByLabel("成交起日").fill("");
        const [record] = await Promise.all([
          ui.waitForEvent("download"),
          press("匯出 CSV"),
        ]);
        const csv = await (
          await import("node:fs/promises")
        ).readFile(await record.path(), "utf8");
        assert(
          csv.includes("00927") &&
            csv.includes("'=私人筆記") &&
            csv.includes("20.8"),
        );
        await ui
          .getByRole("button", { name: "更正", exact: true })
          .first()
          .click();
        await field("price", "28");
        ui.once("dialog", (d) => d.accept());
        await press("儲存更正");
        await ui
          .locator(".ledger-stats")
          .getByText("27.80", { exact: true })
          .first()
          .waitFor();
        await ui.setViewportSize({ width: 390, height: 900 });
        if (process.argv.includes("--journal-shots"))
          await ui
            .locator(".ledger tbody")
            .first()
            .screenshot({ path: ".tmp/jmob.png" });
        assert(
          await ui
            .locator(".ledger,.ledger .coach-table")
            .evaluateAll(
              (nodes) =>
                nodes.length === 2 &&
                nodes.every((el) => el.scrollWidth <= el.clientWidth + 1),
            ),
          "投資頁面超出手機寬度",
        );
        await ui.setViewportSize({ width: 1400, height: 900 });
        ui.once("dialog", (d) => d.accept());
        await ui
          .getByRole("button", { name: "刪除", exact: true })
          .first()
          .click();
        await checkRows(1);
        await ui.reload({ waitUntil: "domcontentloaded" });
        await checkRows(1);
        await press("－ 賣出");
        await field("shares", "7");
        await field("price", "27");
        await field("date", "2025-06-11");
        await field("fee", "2");
        await field("tax", "1");
        await press("記錄賣出");
        await checkRows(2);
        await press("－ 賣出");
        await field("shares", "13");
        await field("price", "28");
        await field("date", "2025-06-12");
        await press("記錄賣出");
        await checkRows(3);
        await checkTab("目前庫存 · 0");
        await checkTab("自選清單 · 0");
        const closed = await json(a, "actions/my-stocks", { history: true });
        assert.equal(closed.items.length, 0);
        assert.equal(closed.summary.realized, 78);
        assert.equal(closed.history.total, 3);
        await ui.reload({ waitUntil: "domcontentloaded" });
        await checkTab("目前庫存 · 0");
        await press("現金股利 · 0");
        await press("＋ 登記股利");
        await field("date", "2025-07-01");
        await field("net", "93.45");
        await field("deductions", "6.55");
        await field("note", "=私人股利備註");
        await field("exDate", "2025-07-02");
        await ui.getByText("除息日不能晚於入帳日。", { exact: true }).waitFor();
        await field("exDate", "2025-06-10");
        await ui
          .locator("dialog .ledger-preview")
          .getByText("100.00 元", { exact: true })
          .waitFor();
        await press("儲存股利");
        await checkTab("現金股利 · 1");
        await checkTab("目前庫存 · 0");
        await checkTab("自選清單 · 0");
        await ui
          .locator(".ledger-stats")
          .getByText("171.45", { exact: true })
          .waitFor();
        await press("＋ 登記股利");
        await field("date", "2025-07-01");
        await field("net", "93.45");
        await ui.getByText(/已有同日、同額/).waitFor();
        ui.once("dialog", (d) => d.dismiss());
        await press("儲存股利");
        await field("date", "2024-11-25");
        await field("net", "20");
        await press("儲存股利");
        await checkTab("現金股利 · 2");
        await ui.getByText(/有 1 筆未填扣款/).waitFor();
        const income = await json(a, "actions/my-stocks", {
          stock,
          history: true,
          dividends: true,
          from: "2025-07-01",
          to: "2025-07-01",
        });
        assert.equal(income.dividends.total, 1);
        assert.equal(income.dividends.totals.net, 93.45);
        assert.equal(income.dividends.rows[0].gross, 100);
        assert.equal(income.summary.dividendNet, 113.45);
        assert.equal(income.summary.realized, 78);
        assert.equal(income.summary.total, 191.45);
        assert.equal(income.history.total, 0);
        assert(!JSON.stringify(income).includes("私人股利備註"));
        assert.equal(
          (
            await json(a, "actions/my-stocks", {
              dividends: true,
              stock: { ...stock, symbol: "2330" },
            })
          ).dividends.total,
          0,
        );
        await ui.getByLabel("股利標的").selectOption("TWSE-00927");
        await ui.getByLabel("入帳年度").selectOption("2025");
        assert.equal(await ui.locator(".cash-months button").count(), 1);
        await ui.getByLabel("入帳年度").selectOption("");
        await ui
          .locator(".cash-months button")
          .filter({ hasText: "2025-07" })
          .click();
        assert.equal(await ui.locator(".ledger tbody").count(), 1);
        const [distribution] = await Promise.all([
          ui.waitForEvent("download"),
          press("匯出股利 CSV"),
        ]);
        const receiptCsv = await (
          await import("node:fs/promises")
        ).readFile(await distribution.path(), "utf8");
        assert(
          receiptCsv.includes("00927") &&
            receiptCsv.includes("'=私人股利備註") &&
            !receiptCsv.includes("2024-11-25"),
        );
        await press("更正");
        await field("net", "94.45");
        await press("儲存更正");
        await ui
          .locator(".ledger-stats")
          .getByText("192.45", { exact: true })
          .waitFor();
        if (process.argv.includes("--journal-shots"))
          await ui.screenshot({ path: ".tmp/dividend-desktop.png" });
        await ui.setViewportSize({ width: 390, height: 880 });
        await ui.locator(".cash-months").scrollIntoViewIfNeeded();
        if (process.argv.includes("--journal-shots"))
          await ui.screenshot({ path: ".tmp/dividend-mobile.png" });
        assert(
          await ui
            .locator(".ledger,.ledger .coach-table,.ledger-tabs")
            .evaluateAll(
              (nodes) =>
                nodes.length === 3 &&
                nodes.every((el) => el.scrollWidth <= el.clientWidth + 1),
            ),
          "手機股利版面超出寬度",
        );
        await ui.setViewportSize({ width: 1400, height: 900 });
        ui.once("dialog", (d) => d.accept());
        await ui
          .getByRole("button", { name: "刪除", exact: true })
          .last()
          .click();
        await checkTab("現金股利 · 1");
        await ui.reload({ waitUntil: "domcontentloaded" });
        await checkTab("現金股利 · 1");
        await ui
          .locator(".ledger-stats")
          .getByText("172.45", { exact: true })
          .waitFor();
        console.log(
          "OK 出清後入帳、股利檢核、跨年篩選、含息損益、股利更正與刪除、手機、匯出及助手範圍",
        );
        await press("買賣紀錄 · 3");
        await ui.getByLabel("交易標的").selectOption("TWSE-00927");
        await ui.locator(".ledger-preview").getByText("3 筆").waitFor();
        ui.once("dialog", (d) => d.accept());
        await ui
          .getByRole("button", { name: "刪除", exact: true })
          .first()
          .click();
        await checkRows(2);
        await press("目前庫存 · 1");
        await checkTab("自選清單 · 1");
        if (process.argv.includes("--journal-shots"))
          await ui.screenshot({ path: ".tmp/active-held.png" });
        await press("自選清單 · 1");
        await ui.setViewportSize({ width: 390, height: 900 });
        await checkTab("移除自選 00927");
        if (process.argv.includes("--journal-shots"))
          await ui
            .locator(".ledger tbody")
            .first()
            .screenshot({ path: ".tmp/active-watch.png" });
        assert(
          await ui
            .locator(".ledger,.ledger .coach-table")
            .evaluateAll((nodes) =>
              nodes.every((el) => el.scrollWidth <= el.clientWidth + 1),
            ),
        );
        await ui.setViewportSize({ width: 1400, height: 900 });
        console.log(
          "OK 移除期初、自選與庫存分離、出清後保留歷史及損益、撤銷賣出恢復庫存及追蹤",
        );
        console.log(
          "OK 期初庫存、成交費稅、禁止超賣、重算損益、明細篩選、更正刪除、手機、CSV 與助手查詢",
        );
      }
      await ui.goto(origin + "/home?tab=overview&market=TWSE&symbol=00927", {
        waitUntil: "domcontentloaded",
      });
      await ui.locator(".candles canvas").first().waitFor();
      await ui.locator(".brief .close-key").waitFor();
      await ui
        .getByRole("button", { name: "日 K 與指標", exact: true })
        .click();
      await ui.locator(".candles .chart-legend button").first().waitFor();
      await ui.getByRole("button", { name: "收盤與月線", exact: true }).click();
      await ui
        .locator(".brief-evidence")
        .getByText("持有部位", { exact: true })
        .waitFor();
      assert.equal(
        await ui
          .locator(".brief-evidence")
          .getByText("營收成長", { exact: true })
          .count(),
        0,
      );
      await ui.locator(".brief-evidence summary").first().click();
      await ui.locator(".brief-evidence details[open]").first().waitFor();
      const [overviewDownload] = await Promise.all([
        ui.waitForEvent("download"),
        ui.getByRole("button", { name: "下載報告", exact: true }).click(),
      ]);
      assert(overviewDownload.suggestedFilename().endsWith(".md"));
      console.log("OK 研究總覽、日線切換、ETF 證據與報告下載");
      const review = ui.locator(".close-review");
      await review.getByText("歷史回看", { exact: true }).waitFor();
      const saveReview = review.getByRole("button", { name: "追蹤這次收盤" });
      if (await saveReview.isEnabled()) {
        await saveReview.click();
        await review.getByText("本次已追蹤").waitFor();
        await ui.reload({ waitUntil: "domcontentloaded" });
        await review.getByText("本次已追蹤").waitFor();
        const [savedReport] = await Promise.all([
          ui.waitForEvent("download"),
          review.getByRole("button", { name: "原始報告" }).click(),
        ]);
        assert(savedReport.suggestedFilename().includes("00927"));
        await review.getByRole("button", { name: "移除追蹤" }).click();
        await review.getByRole("button", { name: "確認移除" }).click();
        await review.getByText("歷史回看", { exact: true }).waitFor();
        console.log("OK 本機保存、重載、原始報告與移除");
      } else {
        console.log("略過保存，公開資料未通過追蹤條件");
      }
      await ui.getByRole("link", { name: "連接 ChatGPT" }).waitFor();
      await ui.getByRole("button", { name: "驗證交叉策略" }).click();
      await ui.locator(".sim-plot canvas").first().waitFor();
      assert.equal(await ui.locator(".sim-picker button").count(), 3);
      await ui.getByLabel("單側滑價", { exact: true }).fill("3.25");
      await ui.getByRole("button", { name: "重新回測", exact: true }).click();
      await ui
        .locator(".sim-meta")
        .getByText(/滑價 3.25/)
        .waitFor();
      const button = ui
        .locator(".sim-picker button")
        .filter({ hasText: "MA20 × MA60" });
      await button.click();
      await ui.locator(".sim-aside h3").getByText("MA20 × MA60").waitFor();
      await ui
        .getByRole("button", { name: "後段 30%", exact: true })
        .first()
        .click();
      await ui
        .locator(".sim-lab .seg button[aria-pressed=true]")
        .filter({ hasText: "後段" })
        .waitFor();
      const params = new URL(ui.url()).searchParams;
      assert.equal(params.get("slippageBps"), "3.25");
      assert.equal(params.get("rule"), "ma20");
      assert.equal(params.get("segment"), "late");
      const comparison = await json(a, "actions/test-strategy", {
        ...stock,
        period: "6m",
        rule: "ma20",
        segment: "late",
        buyBps: 15,
        sellBps: 45,
        slippageBps: 3.25,
        detail: true,
      });
      assert.equal(comparison.curve.length, comparison.count);
      assert.equal(comparison.comparisons.length, 3);
      assert.equal(
        await ui.locator(".sim-split p strong").innerText(),
        comparison.assessment,
      );
      assert.equal(comparison.curve.at(-1).benchmark, comparison.benchmark);
      assert.equal(
        await button.locator("b").innerText(),
        (comparison.total > 0 ? "+" : "") +
          comparison.total.toLocaleString("zh-TW", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }) +
          "%",
      );
      await ui.setViewportSize({ width: 390, height: 840 });
      await ui.locator(".sim-picker button").filter({ hasText: "RSI" }).click();
      await ui.locator(".sim-aside h3").filter({ hasText: "RSI" }).waitFor();
      await ui.locator(".sim-plot canvas").first().waitFor();
      assert(
        await ui
          .locator(".sim-page")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        "回測版面超出手機範圍",
      );
      await ui.getByRole("button", { name: "1月", exact: true }).click();
      await ui
        .getByText(/後段少於 20 筆/)
        .first()
        .waitFor();
      assert.equal(await ui.locator(".sim-plot").count(), 0);
      await ui.setViewportSize({ width: 1400, height: 900 });
      await ui.goto(
        origin + "/home?tab=strategy&market=TWSE&symbol=00927&period=2y",
        { waitUntil: "domcontentloaded" },
      );
      await ui.locator(".sim-plot canvas").first().waitFor();
      const [csv] = await Promise.all([
        ui.waitForEvent("download"),
        ui.getByRole("button", { name: "下載成交 CSV" }).click(),
      ]);
      assert.match(csv.suggestedFilename(), /^00927_ma5_full_.*\.csv$/);
      const csvStream = await csv.createReadStream();
      const csvChunks = [];
      for await (const chunk of csvStream) csvChunks.push(chunk);
      const csvText = Buffer.concat(csvChunks).toString();
      assert.match(csvText, /TWSE,00927,MA5/);
      assert.equal(
        csvText.split("\r\n").length,
        (await ui.locator(".sim-orders tbody tr").count()) + 1,
      );
      console.log("OK 三種回測、滑價、分段、手機寬度、CSV 與助手結果一致");
      await ui.goto(origin + "/home?tab=overview&market=TWSE&symbol=00927", {
        waitUntil: "domcontentloaded",
      });
      await ui.getByRole("button", { name: "分 K 與五檔" }).click();
      await ui.locator(".intraday-chart canvas").first().waitFor();
      await ui.locator(".depth-row").nth(5).waitFor();
      await ui.getByRole("button", { name: "近五日", exact: true }).click();
      await ui.getByRole("button", { name: "15 分", exact: true }).click();
      await ui.getByRole("heading", { name: "15 分 K", exact: true }).waitFor();
      assert.equal(new URL(ui.url()).searchParams.get("days"), "5");
      await ui.getByRole("checkbox", { name: "每 15 秒查詢" }).check();
      await ui.getByRole("checkbox", { name: "每 15 秒查詢" }).uncheck();
      await ui.getByRole("button", { name: "台指期日盤", exact: true }).click();
      await ui
        .locator(".tape-head")
        .getByText(/TXF[A-L]\d-F/)
        .waitFor();
      await ui.locator(".intraday-chart canvas").first().waitFor();
      await ui.getByRole("button", { name: "台指期夜盤", exact: true }).click();
      await ui
        .locator(".tape-head")
        .getByText(/TXF[A-L]\d-M/)
        .waitFor();
      await ui.locator(".intraday-chart canvas").first().waitFor();
      await ui.getByLabel("契約月份").selectOption({ index: 2 });
      await ui.locator(".depth-row").nth(5).waitFor();
      const chosen = new URL(ui.url()).searchParams.get("month");
      assert(
        chosen && (await ui.locator(".tape-head").innerText()).includes(chosen),
      );
      await ui.setViewportSize({ width: 390, height: 840 });
      await ui.waitForTimeout(400);
      assert(
        await ui
          .locator(".tape")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      await ui.setViewportSize({ width: 1400, height: 900 });
      await ui.getByRole("button", { name: "個股", exact: true }).click();
      await ui.locator(".tape-head").getByText(/00927/).first().waitFor();
      console.log("OK 分 K、近五日、台指期日夜盤切換、換月、五檔與手機寬度");
      await ui.getByRole("button", { name: "財務與籌碼" }).click();
      await ui.getByText("此商品不適用公司財報").waitFor();
      await ui.locator(".flow-bar").first().waitFor();
      await ui.getByRole("button", { name: "股", exact: true }).click();
      await ui.getByText("單日淨買賣超 · 股").waitFor();
      await ui.getByRole("button", { name: "ETF 持股", exact: true }).click();
      await ui.locator(".holding-list li").first().waitFor();
      await ui.setViewportSize({ width: 390, height: 840 });
      assert(
        await ui
          .locator(".etf-panel")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      await ui.locator(".holding-list button").first().click();
      assert.notEqual(new URL(ui.url()).searchParams.get("symbol"), "00927");
      await ui.goBack();
      await ui.locator(".holding-list li").first().waitFor();
      await ui.setViewportSize({ width: 1400, height: 900 });
      await ui.getByRole("searchbox").fill("3189");
      await ui
        .locator(".coach-pop button")
        .filter({ hasText: "3189" })
        .first()
        .click();
      await ui.getByLabel("指定比較代號").fill("3037,8046");
      await ui.getByRole("button", { name: "套用比較" }).click();
      await ui
        .locator(".compare-panel tbody")
        .getByText(/欣興.*3037/)
        .waitFor();
      await ui
        .locator(".compare-panel tbody")
        .getByText(/南電.*8046/)
        .waitFor();
      assert.equal(new URL(ui.url()).searchParams.get("compare"), "3037,8046");
      await ui.locator(".balance").waitFor();
      const checkWidth = async () =>
        assert(
          await ui
            .locator(".research-report")
            .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          "個股研究版面超出可視範圍",
        );
      await checkWidth();
      await ui.locator(".coach-agent").click();
      await ui.waitForTimeout(700);
      await checkWidth();
      await ui.locator(".coach-agent").click();
      await ui.setViewportSize({ width: 390, height: 840 });
      await checkWidth();
      await ui.getByRole("button", { name: "綜合健診", exact: true }).click();
      await ui.locator(".review-summary").waitFor();
      await checkWidth();
      const readCount = async () =>
        Number(
          (await ui.locator(".review-first small").first().innerText()).match(
            /(\d+) 筆/,
          )?.[1],
        );
      const sixMonths = await readCount();
      await ui.getByRole("button", { name: "1 個月", exact: true }).click();
      await ui
        .getByRole("button", { name: "1 個月", exact: true, pressed: true })
        .waitFor();
      await ui.locator(".review-summary").waitFor();
      const oneMonth = await readCount();
      assert(oneMonth > 0 && oneMonth <= 32 && oneMonth < sixMonths);
      const save = async (name) => {
        const [download] = await Promise.all([
          ui.waitForEvent("download"),
          ui.getByRole("button", { name, exact: true }).click(),
        ]);
        const stream = await download.createReadStream();
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        return Buffer.concat(chunks);
      };
      const snap = await save("儲存 JSON");
      const item = JSON.parse(snap.toString());
      assert.equal(item.symbol, "3189");
      assert.equal(item.period, "1m");
      assert.equal(item.count, oneMonth);
      assert(item.metrics.close.value > 0);
      assert(
        (await save("下載 Markdown")).toString().includes(item.confirmedDate),
      );
      const input = ui.locator(".review-save input");
      await input.setInputFiles({
        name: "saved.json",
        mimeType: "application/json",
        buffer: snap,
      });
      await ui.locator(".review-compare tbody tr").first().waitFor();
      await checkWidth();
      await input.setInputFiles({
        name: "other.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify({ ...item, symbol: "2330" })),
      });
      await ui.locator(".review-save [role=alert]").waitFor();
      assert.equal(await ui.locator(".review-compare").count(), 0);
      await ui.getByRole("button", { name: "最新快照", exact: true }).click();
      console.log("OK 綜合健診、切換期間、下載及本機匯入比對、拒絕跨股匯入");
      await ui.getByRole("button", { name: "自動挑選" }).click();
      await ui.getByText(/同月營收金額最接近/).waitFor();
      for (const [tab, span, n] of [
        ["現金流量", "近 4 季", 4],
        ["區間法人", "近 5 日", 5],
      ]) {
        await ui.getByRole("button", { name: tab, exact: true }).click();
        await ui.locator(".history-panel tbody tr").first().waitFor();
        await ui.getByRole("button", { name: span, exact: true }).click();
        await ui.waitForFunction(
          (n) =>
            document.querySelectorAll(".history-panel tbody tr").length === n,
          n,
        );
        await ui.locator(".history-bars").waitFor();
        await checkWidth();
      }
      await ui.getByRole("button", { name: "最新快照", exact: true }).click();

      await ui.getByRole("button", { name: "相關新聞", exact: true }).click();
      await ui.locator(".news-list a").first().waitFor();
      assert.match(
        await ui.locator(".news-list a").first().getAttribute("href"),
        /^https:\/\//,
      );
      await checkWidth();
      await ui.getByLabel("新聞起日").fill("2025-01-01");
      await ui.getByLabel("新聞迄日").fill("2025-01-09");
      assert(
        await ui
          .getByRole("button", { name: "套用區間", exact: true })
          .isDisabled(),
      );
      await ui.getByRole("button", { name: "今天", exact: true }).click();
      await ui.getByRole("button", { name: "社群", exact: true }).click();
      assert.equal(new URL(ui.url()).searchParams.get("kind"), "community");
      await checkWidth();
      console.log(
        "OK ETF 持股連動、新聞區間與分類、法人單位、換股、跨產業比較、歷史現金流、法人區間、側欄及窄螢幕",
      );
      // Reopen a redacted legacy conversation in the actual client without
      // reading the desktop profile or sending a prompt to a model.
      const id = randomUUID();
      const marker = "歷史對話回歸測試訊息";
      const threadData = JSON.stringify({
        agentKit: {
          messages: [
            {
              id: randomUUID(),
              threadId: id,
              runId: "quota-turn",
              role: "user",
              parts: [{ type: "text", text: marker }],
              createdAt: new Date().toISOString(),
            },
          ],
          runs: [
            {
              id: "quota-turn",
              threadId: id,
              lastSequence: 0,
              status: "failed",
              startedAt: new Date().toISOString(),
              error: {
                code: "runtime_error",
                message:
                  "Error: The ChatGPT user has reached their Subscription Sharing usage limit.",
              },
            },
          ],
          suggestions: [
            { id: "hidden", runId: "private", omitFromPersistedHistory: true },
            { id: "empty", label: " ", prompt: "不顯示的私人追問" },
            { id: "ok", label: "查詢成交量", prompt: "最近成交量如何？" },
          ],
        },
      });
      await ui.route("**/threads/" + id + "*", (route) => {
        const req = route.request();
        return req.method() === "GET" &&
          new URL(req.url()).pathname.endsWith("/threads/" + id)
          ? route.fulfill({
              json: {
                id,
                title: "測試舊對話",
                createdAt: Date.now(),
                updatedAt: Date.now(),
                threadData,
              },
            })
          : route.continue();
      });
      await ui.goto(origin + "/chat/" + id, { waitUntil: "domcontentloaded" });
      await ui
        .getByText(marker, { exact: true })
        .first()
        .waitFor({ timeout: 12000 });
      assert.doesNotMatch(
        await ui.locator("body").innerText(),
        /threadSnapshot\.suggestions|不顯示的私人追問/,
      );
      const usage = ui.getByRole("link", { name: /查看 ChatGPT 用量/ }).first();
      await usage.waitFor({ timeout: 9000 });
      assert.equal(
        await usage.getAttribute("href"),
        "https://chatgpt.com/settings/usage",
      );
      console.log(
        "OK 已建置聊天頁可重開含遮蔽、空白追問的舊對話，並顯示訂閱用量入口",
      );
    } finally {
      await browser.close();
    }
    const b = await account();
    const other = await json(b, "actions/my-stocks", {
      history: true,
      dividends: true,
    });
    assert.equal(other.dividends.total, 0);
    assert.equal(other.history.total, 0);
    assert.deepEqual(other.items, []);
    assert.equal(other.revision, 0);
    console.log("OK 未登入拒絕存取、零股寫入、跨帳戶隔離");
    for (const target of [
      { market: "TWSE", symbol: "2330" },
      { market: "TPEX", symbol: "6488" },
      { market: "TWSE", symbol: "2883" },
    ]) {
      const r = await json(a, "actions/company-research", target);
      assert.equal(r.income.status, "ready", target.symbol + " 財報");
      assert.equal(r.valuation.status, "ready", target.symbol + " 估值");
      if (target.symbol !== "2883") assert(r.comparison.rows.length > 0);
      const f = await json(a, "actions/stock-flows", target);
      assert(
        f.institutions.value?.date &&
          !f.institutions.value.mismatch &&
          f.credit.value?.date,
        target.symbol +
          " 法人 " +
          f.institutions.status +
          " / 資券 " +
          f.credit.status +
          " / 合計異常 " +
          String(f.institutions.value?.mismatch),
      );
    }
    console.log("OK 上市、上櫃及金控的財報、估值、法人與資券");
    const spec = { ...stock, period: "3m" };
    const data = await json(a, "actions/stock-research", {
      ...spec,
      detail: false,
    });
    assert(data.samples > 20 && data.confirmed.final);
    const checkup = await json(a, "actions/stock-checkup", spec);
    assert.equal(checkup.confirmedDate, data.confirmed.date);
    assert(checkup.sections.some((section) => section.title === "持有部位"));
    assert(!checkup.sections.some((section) => section.title === "營收成長"));
    const test = await json(a, "actions/test-strategy", {
      ...spec,
      buyBps: 15,
      sellBps: 45,
    });
    assert.equal(test.end, data.confirmed.date);
    const indices = await json(a, "actions/global-markets");
    assert.equal(indices.length, 6);
    assert(indices.every((i) => i.date && i.price > 0));
    const search = await json(a, "actions/find-stocks?query=00927");
    assert.equal(search.matches[0].symbol, stock.symbol);
    const book = await json(a, "actions/my-stocks", {});
    assert.equal(book.items[0].shares, 13);
    assert(book.items[0].price > 0);
    console.log(
      "OK 上市查詢、持股估值、六個指數、00927 日線與回測",
      data.confirmed.date,
      data.samples,
    );
  }
} finally {
  child.kill();
  if (child.exitCode === null && child.signalCode === null)
    await once(child, "exit");
  await Promise.all(clients.map((c) => c.dispose()));
}
