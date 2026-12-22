// Starts the mock model server: `pnpm mock:models`. See docs/first-run-journey.md.
import { createModelServer } from "./server.ts";

const port = Number(process.env.MODEL_SERVER_PORT ?? 4010);
// Loopback by default. A LiteLLM container on Linux needs MODEL_SERVER_HOST=0.0.0.0 to reach it.
const host = process.env.MODEL_SERVER_HOST ?? "127.0.0.1";

createModelServer().listen(port, host, () => {
  console.log(`Mock model server on http://${host}:${port}/v1 (slots: profiler, judge)`);
});
