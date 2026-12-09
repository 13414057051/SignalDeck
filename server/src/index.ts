import fs from "node:fs";
import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { settings } from "./config.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerRealtimeRoutes } from "./routes/ws.js";
import { startMediaMonitor } from "./media-monitor.js";

const defaultSecrets = settings.security.usingDefaultSecrets;
if (defaultSecrets.length > 0) {
  const message = `Development secrets in use: ${defaultSecrets.join(", ")}. Copy server/.env.example to server/.env and replace them before exposing the service.`;
  if (settings.security.nodeEnv === "production") {
    console.error(`[fatal] ${message}`);
    process.exit(1);
  }
  console.warn(`[security] ${message}`);
}

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? "info",
  },
  bodyLimit: 2 * 1024 * 1024,
});

await app.register(cors, {
  origin: true,
  credentials: true,
});

await app.register(jwt, {
  secret: settings.jwtSecret,
});

await app.register(websocket);

if (fs.existsSync(settings.pagesRoot)) {
  await app.register(fastifyStatic, {
    root: settings.pagesRoot,
    prefix: "/pages/",
    decorateReply: false,
  });
}

if (fs.existsSync(settings.adminDist)) {
  await app.register(fastifyStatic, {
    root: settings.adminDist,
    prefix: "/admin/",
    decorateReply: false,
  });
}

app.get("/", async (_request, reply) => {
  return reply.redirect("/admin/");
});

await registerAdminRoutes(app);
await registerRealtimeRoutes(app);

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);
  if (reply.sent) return;
  void reply.code(500).send({
    error: "INTERNAL_ERROR",
    message: error.message,
  });
});

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "shutting down");
  await app.close();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ port: settings.port, host: settings.host });
  startMediaMonitor();
  app.log.info(
    {
      admin: `http://127.0.0.1:${settings.port}/admin/`,
      pages: `http://127.0.0.1:${settings.port}/pages/`,
      seedDemo: settings.seedDemo,
    },
    "multi-screen control service started",
  );
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
