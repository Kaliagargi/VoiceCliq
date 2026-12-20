import { createApp } from "./app";
import { getConfig } from "./config/env";
import { logger } from "./utils/logger";

const config = getConfig();
const app = createApp();

const server = app.listen(config.port, () => {
  logger.info("DrishtiAI backend started", {
    port: config.port,
    environment: config.environment,
    authMode: config.authMode,
    useMockAws: config.useMockAws,
    useMockAi: config.useMockAi,
  });
});

function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down gracefully`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
