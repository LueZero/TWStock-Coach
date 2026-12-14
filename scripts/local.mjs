// Desktop-local host for a direct loopback socket. Vite's worker proxy
// cannot establish Agent Native's ChatGPT plan access on Windows.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
const built = resolve(".output/server/index.mjs");
if (!existsSync(built)) throw Error("請先執行 pnpm build");
const port = Number(process.argv[2] || 8080);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error("無效的連接埠");
const profile =
  process.argv[3] === "--test-profile" ? ".tmp/desktop-qa" : "data/desktop";
mkdirSync(profile, { recursive: true, mode: 0o700 });
const secret = resolve(profile, "auth-secret");
if (!existsSync(secret))
  writeFileSync(secret, randomBytes(32).toString("hex"), {
    mode: 0o600,
    flag: "wx",
  });
const origin = "http://127.0.0.1:" + port;
Object.assign(process.env, {
  DATABASE_URL: "pglite:./" + profile + "/postgres",
  APP_NAME: "twstock-coach",
  HOST: "127.0.0.1",
  NITRO_HOST: "127.0.0.1",
  PORT: String(port),
  NITRO_PORT: String(port),
  AGENT_NATIVE_DEPLOYMENT_ENVIRONMENT: "local",
  AUTH_DISABLED: "false",
  AUTO_CREATE_DEFAULT_ORG: "false",
  APP_URL: origin,
  BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: readFileSync(secret, "utf8").trim(),
});
await import("../.output/server/index.mjs");
