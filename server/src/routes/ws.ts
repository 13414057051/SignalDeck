import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import { z } from "zod";
import { db, type DeviceRow, type ScreenRow } from "../db.js";
import {
  constantTimeEqual,
  hashToken,
  isPageToken,
  isTabletToken,
} from "../auth.js";
import { getEffectiveConfig } from "../config-values.js";
import { nowIso } from "../config.js";
import { injectCdpTouch } from "../cdp-touch.js";
import { issuePlayCommand } from "../device-commands.js";
import {
  addAdminClient,
  addContentClient,
  addDeviceClient,
  addTabletClient,
  broadcastAdmin,
  broadcastTablet,
  hasContentClient,
  isCurrentDeviceSocket,
  sendToContent,
} from "../realtime.js";

const touchSchema = z.object({
  screenId: z.string().min(1),
  eventId: z.string().min(1).max(120),
  action: z.enum(["down", "move", "up", "cancel", "wheel"]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  pointerId: z.number().int().default(0),
  button: z.enum(["left", "right"]).default("left"),
  wheelDelta: z.number().optional(),
  timestamp: z.number().optional(),
});

function socketOf(connection: unknown): WebSocket {
  const value = connection as { socket?: WebSocket };
  return value.socket ?? (connection as WebSocket);
}

function deviceTokenValid(device: DeviceRow, token: string): boolean {
  return constantTimeEqual(device.token_hash, hashToken(token));
}

function closeUnauthorized(socket: WebSocket, reason: string): void {
  socket.send(JSON.stringify({ type: "error", message: reason }));
  socket.close(1008, reason);
}

function updateDevicePresence(deviceId: string, extra: Record<string, unknown> = {}): void {
  const fields = ["status = 'online'", "last_seen_at = ?", "updated_at = ?"];
  const values: unknown[] = [nowIso(), nowIso()];
  if (typeof extra.appVersion === "string") {
    fields.push("app_version = ?");
    values.push(extra.appVersion);
  }
  if (typeof extra.ipAddress === "string") {
    fields.push("ip_address = ?");
    values.push(extra.ipAddress);
  }
  values.push(deviceId);
  db.prepare(`UPDATE devices SET ${fields.join(", ")} WHERE id = ?`).run(...values);
}

function findScreen(screenId: string): ScreenRow | undefined {
  return db.prepare("SELECT * FROM screens WHERE id = ?").get(screenId) as
    | ScreenRow
    | undefined;
}

function contentMessage(screenId: string, event: z.infer<typeof touchSchema>) {
  return {
    type: "touch",
    screenId,
    eventId: event.eventId,
    action: event.action,
    x: Number(event.x.toFixed(5)),
    y: Number(event.y.toFixed(5)),
    pointerId: event.pointerId,
    button: event.button,
    wheelDelta: event.wheelDelta,
    timestamp: event.timestamp ?? Date.now(),
  };
}

async function routeTouch(
  screen: ScreenRow,
  event: z.infer<typeof touchSchema>,
): Promise<{ delivered: boolean; transport: "content-ws" | "cdp" | "none" }> {
  let delivered = sendToContent(
    screen.id,
    contentMessage(screen.id, event),
  );
  let transport: "content-ws" | "cdp" | "none" = delivered ? "content-ws" : "none";
  if (!delivered) {
    delivered = await injectCdpTouch(screen, event);
    if (delivered) transport = "cdp";
  }
  return { delivered, transport };
}

function tabletAuthorized(request: FastifyRequest): boolean {
  const header = request.headers["x-tablet-token"];
  return isTabletToken(header);
}

function tabletDenied(reply: FastifyReply) {
  return reply.code(401).send({ error: "UNAUTHORIZED", message: "平板令牌无效" });
}

export async function registerRealtimeRoutes(app: FastifyInstance): Promise<void> {
  app.get("/ws/admin", { websocket: true }, (connection, request) => {
    const socket = socketOf(connection);
    const query = request.query as { token?: string };
    try {
      const payload = app.jwt.verify(query.token ?? "") as { role?: string };
      if (payload.role !== "admin") throw new Error("not admin");
    } catch {
      closeUnauthorized(socket, "admin token invalid");
      return;
    }
    addAdminClient(socket);
    socket.send(JSON.stringify({ type: "hello", role: "admin" }));
  });

  app.get("/ws/content", { websocket: true }, (connection, request) => {
    const socket = socketOf(connection);
    const query = request.query as { screenId?: string; token?: string };
    const screenId = query.screenId ?? "";
    const screen = screenId ? findScreen(screenId) : undefined;

    if (!isPageToken(query.token) || !screen || !screen.enabled) {
      closeUnauthorized(socket, "page token or screenId invalid");
      return;
    }

    addContentClient(screenId, socket);
    db.prepare("UPDATE screens SET status = 'online', updated_at = ? WHERE id = ?").run(
      nowIso(),
      screenId,
    );
    socket.send(JSON.stringify({ type: "hello", screenId }));

    socket.on("message", (raw) => {
      try {
        const message = JSON.parse(raw.toString()) as { type?: string };
        if (message.type === "ping") {
          socket.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
        }
      } catch {
        // Invalid content messages are ignored; touch events are validated at the API boundary.
      }
    });

    socket.on("close", () => {
      if (!hasContentClient(screenId)) {
        db.prepare("UPDATE screens SET status = 'unknown', updated_at = ? WHERE id = ?").run(
          nowIso(),
          screenId,
        );
      }
    });
  });

  app.get("/ws/device", { websocket: true }, (connection, request) => {
    const socket = socketOf(connection);
    const query = request.query as {
      deviceId?: string;
      token?: string;
      appVersion?: string;
    };
    const deviceId = query.deviceId ?? "";
    const device = deviceId
      ? (db.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as
          | DeviceRow
          | undefined)
      : undefined;

    if (!device || !query.token || !deviceTokenValid(device, query.token)) {
      closeUnauthorized(socket, "device token or deviceId invalid");
      return;
    }

    addDeviceClient(deviceId, socket);
    updateDevicePresence(deviceId, {
      appVersion: query.appVersion,
      ipAddress: request.ip,
    });
    broadcastTablet({ type: "device_changed", deviceId });
    broadcastAdmin({ type: "device_changed", deviceId });

    const config = getEffectiveConfig("device", deviceId);
    const heartbeat =
      Number(
        config.find((item) => item.key === "device.heartbeat_timeout_sec")
          ?.effective_value ?? 15,
      ) || 15;

    socket.send(
      JSON.stringify({
        type: "hello",
        deviceId,
        heartbeatIntervalSec: heartbeat,
        serverTime: nowIso(),
        currentScreenId: device.current_screen_id,
      }),
    );

    socket.on("message", (raw) => {
      try {
        const message = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (message.type === "heartbeat") {
          updateDevicePresence(deviceId, {
            appVersion:
              typeof message.appVersion === "string" ? message.appVersion : undefined,
            ipAddress:
              typeof message.ipAddress === "string" ? message.ipAddress : undefined,
          });
          return;
        }

        if (message.type === "status") {
          const screenId =
            typeof message.screenId === "string" ? message.screenId : null;
          const validScreen = screenId ? findScreen(screenId) : undefined;
          db.prepare(`
            UPDATE devices
            SET current_screen_id = ?, status = 'online', last_seen_at = ?, updated_at = ?
            WHERE id = ?
          `).run(
            validScreen?.id ?? null,
            nowIso(),
            nowIso(),
            deviceId,
          );
          broadcastTablet({ type: "device_changed", deviceId });
          broadcastAdmin({ type: "device_changed", deviceId });
          return;
        }

        if (message.type === "command_result") {
          const commandId =
            typeof message.commandId === "string" ? message.commandId : "";
          const success = message.success === true;
          db.prepare(`
            UPDATE commands SET status = ?, executed_at = ? WHERE id = ?
          `).run(success ? "success" : "failed", nowIso(), commandId);
          broadcastAdmin({ type: "command_changed", commandId });
          broadcastTablet({ type: "command_changed", commandId });
          return;
        }
      } catch {
        // Malformed device messages are ignored; the connection stays alive.
      }
    });

    socket.on("close", () => {
      if (isCurrentDeviceSocket(deviceId, socket)) {
        db.prepare(`
          UPDATE devices SET status = 'offline', last_seen_at = ?, updated_at = ? WHERE id = ?
        `).run(nowIso(), nowIso(), deviceId);
        broadcastTablet({ type: "device_changed", deviceId });
        broadcastAdmin({ type: "device_changed", deviceId });
      }
    });
  });

  app.get("/ws/tablet", { websocket: true }, (connection, request) => {
    const socket = socketOf(connection);
    const query = request.query as { token?: string };
    if (!isTabletToken(query.token)) {
      closeUnauthorized(socket, "tablet token invalid");
      return;
    }

    addTabletClient(socket);
    socket.send(JSON.stringify({ type: "hello", role: "tablet" }));

    socket.on("message", async (raw) => {
      try {
        const message = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (message.type === "ping") {
          socket.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
          return;
        }
        if (message.type === "touch") {
          const parsedTouch = touchSchema.safeParse(message);
          if (!parsedTouch.success) {
            socket.send(JSON.stringify({ type: "touch_result", error: "BAD_TOUCH" }));
            return;
          }
          const screen = findScreen(parsedTouch.data.screenId);
          if (!screen || !screen.enabled) {
            socket.send(
              JSON.stringify({
                type: "touch_result",
                eventId: parsedTouch.data.eventId,
                delivered: false,
                error: "SCREEN_NOT_FOUND",
              }),
            );
            return;
          }
          const result = await routeTouch(screen, parsedTouch.data);
          socket.send(
            JSON.stringify({
              type: "touch_result",
              eventId: parsedTouch.data.eventId,
              action: parsedTouch.data.action,
              ...result,
            }),
          );
          return;
        }
        if (message.type === "play") {
          const deviceId =
            typeof message.deviceId === "string" ? message.deviceId : "";
          const screenId =
            typeof message.screenId === "string" ? message.screenId : "";
          try {
            const result = issuePlayCommand(deviceId, screenId, "tablet");
            socket.send(
              JSON.stringify({ type: "play_result", requestId: message.requestId, ...result }),
            );
          } catch (error) {
            socket.send(
              JSON.stringify({
                type: "play_result",
                requestId: message.requestId,
                error: (error as Error).message,
              }),
            );
          }
        }
      } catch {
        socket.send(JSON.stringify({ type: "error", message: "invalid message" }));
      }
    });
  });

  app.get("/api/tablet/bootstrap", async (request, reply) => {
    if (!tabletAuthorized(request)) return tabletDenied(reply);
    const screens = db
      .prepare("SELECT * FROM screens WHERE enabled = 1 ORDER BY sort_order, id")
      .all() as ScreenRow[];
    const devices = db
      .prepare(`
        SELECT d.*, s.name AS current_screen_name
        FROM devices d
        LEFT JOIN screens s ON s.id = d.current_screen_id
        ORDER BY d.group_name, d.id
      `)
      .all() as Array<DeviceRow & { current_screen_name: string | null }>;
    const config = getEffectiveConfig("global");
    return {
      screens: screens.map((screen) => ({
        id: screen.id,
        name: screen.name,
        streamPath: screen.stream_path,
        status: screen.status,
        sortOrder: screen.sort_order,
      })),
      devices: devices.map((device) => ({
        id: device.id,
        name: device.name,
        groupName: device.group_name,
        status: device.status,
        currentScreenId: device.current_screen_id,
        currentScreenName: device.current_screen_name,
        lastSeenAt: device.last_seen_at,
      })),
      config: Object.fromEntries(
        config.map((item) => [item.key, item.effective_value]),
      ),
    };
  });

  app.post("/api/tablet/touch", async (request, reply) => {
    if (!tabletAuthorized(request)) return tabletDenied(reply);
    const parsed = touchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "BAD_REQUEST", message: "触控事件格式错误" });
    }
    const screen = findScreen(parsed.data.screenId);
    if (!screen || !screen.enabled) {
      return reply.code(404).send({ error: "NOT_FOUND", message: "画面不存在" });
    }
    return routeTouch(screen, parsed.data);
  });

  app.post("/api/tablet/devices/:id/play", async (request, reply) => {
    if (!tabletAuthorized(request)) return tabletDenied(reply);
    const { id } = request.params as { id: string };
    const parsed = z.object({ screenId: z.string().min(1) }).safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "BAD_REQUEST", message: "screenId 不能为空" });
    }
    try {
      return issuePlayCommand(id, parsed.data.screenId, "tablet");
    } catch (error) {
      return reply.code(404).send({ error: "NOT_FOUND", message: (error as Error).message });
    }
  });
}
