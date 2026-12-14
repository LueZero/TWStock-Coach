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
      await ui.locator('input[name="shares"]').fill("13");
      await ui.locator('input[name="cost"]').fill("20");
      await ui.getByRole("button", { name: "加入清單" }).click();
      await ui.getByRole("button", { name: "移除 00927" }).waitFor();
      await ui.goto(origin + "/home?tab=overview&market=TWSE&symbol=00927", {
        waitUntil: "domcontentloaded",
      });
      await ui.locator(".candles canvas").first().waitFor();
      await ui.getByRole("link", { name: "連接 ChatGPT" }).waitFor();
    } finally {
      await browser.close();
    }
    const b = await account();
    const other = await json(b, "actions/my-stocks", {});
    assert.deepEqual(other.items, []);
    assert.equal(other.revision, 0);
    console.log("OK 未登入拒絕存取、零股寫入、跨帳戶隔離");
    const spec = { ...stock, period: "3m" };
    const data = await json(a, "actions/stock-research", {
      ...spec,
      detail: false,
    });
    assert(data.samples > 20 && data.confirmed.final);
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
