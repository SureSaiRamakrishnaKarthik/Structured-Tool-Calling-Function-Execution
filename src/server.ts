import { createApp } from "./app";
import { loadConfig } from "./config/llm";
import { logger } from "./utils/logger";

const config = loadConfig();
const app = createApp();

app.listen(config.port, () => {
  logger.info("server_started", undefined, {
    port: config.port,
    model: config.llmModel,
    base_url: config.llmBaseUrl,
    api_key_configured: Boolean(config.llmApiKey),
  });
});
