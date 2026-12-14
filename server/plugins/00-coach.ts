import {
  defineAppConfig,
  configureAgentNativeEmbeddedEnvironment,
} from "@agent-native/core/server";

// Configure inside the Nitro bundle so the launcher never loads a second
// instance of the framework or its shared document runtime.
const databaseUrl = process.env.DATABASE_URL;
if (
  databaseUrl === "pglite:./data/desktop/postgres" ||
  databaseUrl === "pglite:./.tmp/desktop-qa/postgres"
) {
  if (
    process.env.HOST !== "127.0.0.1" ||
    !process.env.APP_URL?.startsWith("http://127.0.0.1:") ||
    process.env.AGENT_NATIVE_DEPLOYMENT_ENVIRONMENT !== "local"
  )
    throw Error("本機模式僅限 127.0.0.1");
  configureAgentNativeEmbeddedEnvironment({
    databaseUrl,
    appName: "twstock-coach",
  });
}

// ChatGPT plan access requires a personal workspace on direct loopback.
export default defineAppConfig({
  app: { name: "股票智能助手", sourceTemplate: "chat", homePath: "/home" },
  access: { autoCreateDefaultOrg: false },
});
