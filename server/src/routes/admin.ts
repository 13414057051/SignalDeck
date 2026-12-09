import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  createConfigVersion,
  db,
  getConfigDefinition,
  listConfigDefinitions,
  writeAudit,
  type DeviceRow,
  type ScreenRow,
} from "../db.js";
import {
  deleteOverride,
  getEffectiveConfig,
  setGlobalValue,
  setOverride,
  validateValue,
} from "../config-values.js";
import {
  createToken,
  hashToken,
  requireAdmin,
} from "../auth.js";
import {
  broadcastAdmin,
  broadcastTablet,
  realtimeStats,
  sendToDevice,
} from "../realtime.js";
import { issuePlayCommand } from "../device-commands.js";
import { nowIso, settings } from "../config.js";

const screenCreateSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(80),
  streamPath: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,64}$/)
    .optional(),
  pageUrl: z.string().trim().url().optional(),
  sourceHost: z.string().trim().max(120).optional(),
  enabled: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
});

const screenPatchSchema = screenCreateSchema.partial().omit({ id: true });

const deviceCreateSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(80),
  groupName: z.string().trim().max(80).optional(),
});

const devicePatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  groupName: z.string().trim().max(80).optional(),
});

const commandSchema = z.object({
  type: z.enum(["play", "open_page", "stop", "restart"]),
  screenId: z.string().trim().min(1).optional(),
  url: z.string().trim().url().optional(),
});

function badRequest(reply: FastifyReply, message: string) {
  return reply.code(400).send({ error: "BAD_REQUEST", message });
}

function notFound(reply: FastifyReply, message = "资源不存在") {
  return reply.code(404).send({ error: "NOT_FOUND", message });
}

function mediaBases() {
  const config = getEffectiveConfig("global");
  const configValue = (key: string, fallback: string) =>
    config.find((item) => item.key === key)?.effective_value ?? fallback;
  return {
    rtmpBase: configValue("media.rtmp_base_url", settings.media.rtmpBase),
    webrtcBase: configValue("media.webrtc_base_url", settings.media.webrtcBase),
    rtspBase: configValue("media.rtsp_base_url", settings.media.rtspBase),
    hlsBase: configValue("media.hls_base_url", settings.media.hlsBase),
  };
}

function screenToApi(row: ScreenRow) {
  const { rtmpBase, webrtcBase, rtspBase, hlsBase } = mediaBases();

  return {
    id: row.id,
    name: row.name,
    streamPath: row.stream_path,
    pageUrl: row.page_url,
    sourceHost: row.source_host,
    enabled: Boolean(row.enabled),
    sortOrder: row.sort_order,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    playback: {
      rtmp: `${rtmpBase}/${row.stream_path}`,
      webrtc: `${webrtcBase}/${row.stream_path}/whep`,
      rtsp: `${rtspBase}/${row.stream_path}`,
      hls: `${hlsBase}/${row.stream_path}/index.m3u8`,
    },
  };
}

function deviceToApi(row: DeviceRow & { current_screen_name?: string | null }) {
  return {
    id: row.id,
    name: row.name,
    groupName: row.group_name,
    appVersion: row.app_version,
    ipAddress: row.ip_address,
    status: row.status,
    currentScreenId: row.current_screen_id,
    currentScreenName: row.current_screen_name ?? null,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function maskDefinition(definition: ReturnType<typeof listConfigDefinitions>[number]) {
  return {
    key: definition.key,
    groupName: definition.group_name,
    label: definition.label,
    description: definition.description,
    type: definition.type,
    defaultValue: definition.default_value,
    currentValue: definition.secret ? "********" : definition.current_value,
    validation: JSON.parse(definition.validation || "{}"),
    secret: Boolean(definition.secret),
    restartRequired: Boolean(definition.restart_required),
    sortOrder: definition.sort_order,
    updatedAt: definition.updated_at,
  };
}

function actorOf(request: FastifyRequest): string {
  const user = request.user as { sub?: string } | undefined;
  return user?.sub ?? "admin";
}

function broadcastClients(payload: unknown): void {
  broadcastTablet(payload);
  broadcastAdmin(payload);
}

export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/auth/login", async (request, reply) => {
    const body = z
      .object({ username: z.string(), password: z.string() })
      .safeParse(request.body);
    if (!body.success) return badRequest(reply, "用户名或密码不能为空");

    const valid =
      body.data.username === settings.adminUsername &&
      body.data.password === settings.adminPassword;
    if (!valid) {
      return reply.code(401).send({ error: "INVALID_CREDENTIALS", message: "用户名或密码错误" });
    }

    const token = app.jwt.sign(
      { sub: settings.adminUsername, role: "admin" },
      { expiresIn: "12h" },
    );
    return { token, username: settings.adminUsername, role: "admin" };
  });

  app.get("/api/auth/me", { preHandler: requireAdmin }, async (request) => {
    return request.user;
  });

  app.get("/api/dashboard", { preHandler: requireAdmin }, async () => {
    const screenCount = db
      .prepare("SELECT COUNT(*) AS count FROM screens WHERE enabled = 1")
      .get() as { count: number };
    const onlineScreenCount = db
      .prepare(
        "SELECT COUNT(*) AS count FROM screens WHERE enabled = 1 AND status = 'online'",
      )
      .get() as { count: number };
    const deviceCount = db
      .prepare("SELECT COUNT(*) AS count FROM devices")
      .get() as { count: number };
    const onlineDevices = db
      .prepare("SELECT COUNT(*) AS count FROM devices WHERE status = 'online'")
      .get() as { count: number };
    const latestVersion = db
      .prepare("SELECT version, note, created_by, created_at FROM config_versions ORDER BY version DESC LIMIT 1")
      .get();
    const recentAudit = db
      .prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 10")
      .all();

    return {
      screens: screenCount.count,
      screensOnline: onlineScreenCount.count,
      screensTotal: screenCount.count,
      devices: deviceCount.count,
      onlineDevices: onlineDevices.count,
      configVersion: latestVersion ?? null,
      realtime: realtimeStats(),
      recentAudit,
      media: {
        ...mediaBases(),
        apiUrl: settings.media.apiUrl,
        apiUser: settings.media.apiUser,
        apiPassword: settings.media.apiPassword,
      },
    };
  });

  app.get("/api/screens", { preHandler: requireAdmin }, async () => {
    const rows = db
      .prepare("SELECT * FROM screens ORDER BY sort_order, id")
      .all() as ScreenRow[];
    return rows.map(screenToApi);
  });

  app.post("/api/screens", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = screenCreateSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.issues[0]?.message ?? "参数错误");

    const input = parsed.data;
    const id = input.id ?? `screen-${crypto.randomUUID().slice(0, 8)}`;
    const streamPath =
      input.streamPath ?? `screen${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const pageToken = encodeURIComponent(settings.pageToken);
    const pageUrl =
      input.pageUrl ??
      `http://127.0.0.1:${settings.port}/pages/screen.html?screenId=${encodeURIComponent(id)}&token=${pageToken}`;

    try {
      db.prepare(`
        INSERT INTO screens
          (id, name, stream_path, page_url, source_host, enabled, sort_order, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'unknown', ?, ?)
      `).run(
        id,
        input.name,
        streamPath,
        pageUrl,
        input.sourceHost ?? "",
        input.enabled === false ? 0 : 1,
        input.sortOrder ?? 0,
        nowIso(),
        nowIso(),
      );
    } catch (error) {
      return badRequest(reply, `画面 ID 或推流路径已存在: ${(error as Error).message}`);
    }

    writeAudit(actorOf(request), "screen.create", "screen", id, input);
    broadcastClients({ type: "screens_changed" });
    const row = db.prepare("SELECT * FROM screens WHERE id = ?").get(id) as ScreenRow;
    return reply.code(201).send(screenToApi(row));
  });

  app.patch("/api/screens/:id", { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare("SELECT * FROM screens WHERE id = ?").get(id) as
      | ScreenRow
      | undefined;
    if (!row) return notFound(reply, "画面不存在");

    const parsed = screenPatchSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.issues[0]?.message ?? "参数错误");
    const input = parsed.data;

    try {
      db.prepare(`
        UPDATE screens SET
          name = ?, stream_path = ?, page_url = ?, source_host = ?,
          enabled = ?, sort_order = ?, updated_at = ?
        WHERE id = ?
      `).run(
        input.name ?? row.name,
        input.streamPath ?? row.stream_path,
        input.pageUrl ?? row.page_url,
        input.sourceHost ?? row.source_host,
        input.enabled === undefined ? row.enabled : input.enabled ? 1 : 0,
        input.sortOrder ?? row.sort_order,
        nowIso(),
        id,
      );
    } catch (error) {
      return badRequest(reply, `更新失败: ${(error as Error).message}`);
    }

    writeAudit(actorOf(request), "screen.update", "screen", id, input);
    broadcastClients({ type: "screens_changed" });
    const updated = db.prepare("SELECT * FROM screens WHERE id = ?").get(id) as ScreenRow;
    return screenToApi(updated);
  });

  app.delete("/api/screens/:id", { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare("SELECT * FROM screens WHERE id = ?").get(id) as
      | ScreenRow
      | undefined;
    if (!row) return notFound(reply, "画面不存在");

    db.prepare("UPDATE screens SET enabled = 0, updated_at = ? WHERE id = ?").run(
      nowIso(),
      id,
    );
    db.prepare("UPDATE devices SET current_screen_id = NULL WHERE current_screen_id = ?").run(
      id,
    );
    writeAudit(actorOf(request), "screen.disable", "screen", id, {});
    broadcastClients({ type: "screens_changed" });
    return { success: true };
  });

  app.get("/api/devices", { preHandler: requireAdmin }, async () => {
    const rows = db
      .prepare(`
        SELECT d.*, s.name AS current_screen_name
        FROM devices d
        LEFT JOIN screens s ON s.id = d.current_screen_id
        ORDER BY d.group_name, d.id
      `)
      .all() as Array<DeviceRow & { current_screen_name: string | null }>;
    return rows.map(deviceToApi);
  });

  app.post("/api/devices", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = deviceCreateSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.issues[0]?.message ?? "参数错误");
    const input = parsed.data;
    const id = input.id ?? `TV-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const token = createToken("dt");

    try {
      db.prepare(`
        INSERT INTO devices
          (id, name, group_name, token_hash, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'offline', ?, ?)
      `).run(
        id,
        input.name,
        input.groupName ?? "默认分组",
        hashToken(token),
        nowIso(),
        nowIso(),
      );
    } catch (error) {
      return badRequest(reply, `设备 ID 已存在: ${(error as Error).message}`);
    }

    writeAudit(actorOf(request), "device.create", "device", id, input);
    broadcastClients({ type: "devices_changed" });
    const row = db.prepare("SELECT * FROM devices WHERE id = ?").get(id) as DeviceRow;
    return reply.code(201).send({ ...deviceToApi(row), token });
  });

  app.patch("/api/devices/:id", { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare("SELECT * FROM devices WHERE id = ?").get(id) as
      | DeviceRow
      | undefined;
    if (!row) return notFound(reply, "设备不存在");

    const parsed = devicePatchSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.issues[0]?.message ?? "参数错误");
    const input = parsed.data;

    db.prepare(`
      UPDATE devices SET name = ?, group_name = ?, updated_at = ? WHERE id = ?
    `).run(input.name ?? row.name, input.groupName ?? row.group_name, nowIso(), id);
    writeAudit(actorOf(request), "device.update", "device", id, input);
    broadcastClients({ type: "devices_changed" });
    const updated = db.prepare("SELECT * FROM devices WHERE id = ?").get(id) as DeviceRow;
    return deviceToApi(updated);
  });

  app.delete("/api/devices/:id", { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare("SELECT id FROM devices WHERE id = ?").get(id);
    if (!row) return notFound(reply, "设备不存在");
    db.prepare("DELETE FROM devices WHERE id = ?").run(id);
    writeAudit(actorOf(request), "device.delete", "device", id, {});
    broadcastClients({ type: "devices_changed" });
    return { success: true };
  });

  app.post(
    "/api/devices/:id/commands",
    { preHandler: requireAdmin },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const device = db.prepare("SELECT * FROM devices WHERE id = ?").get(id) as
        | DeviceRow
        | undefined;
      if (!device) return notFound(reply, "设备不存在");

      const parsed = commandSchema.safeParse(request.body);
      if (!parsed.success) {
        return badRequest(reply, parsed.error.issues[0]?.message ?? "参数错误");
      }
      const input = parsed.data;

      if (input.type === "play") {
        if (!input.screenId) return badRequest(reply, "play 命令必须提供 screenId");
        try {
          return issuePlayCommand(id, input.screenId, actorOf(request));
        } catch (error) {
          return notFound(reply, (error as Error).message);
        }
      }

      if (input.type === "open_page" && !input.url) {
        return badRequest(reply, "open_page 命令必须提供 url");
      }

      const commandId = crypto.randomUUID();
      const payload =
        input.type === "open_page"
          ? { type: "open_page", url: input.url }
          : { type: input.type };
      db.prepare(`
        INSERT INTO commands (id, device_id, type, payload, status, created_at)
        VALUES (?, ?, ?, ?, 'pending', ?)
      `).run(commandId, id, input.type, JSON.stringify(payload), nowIso());
      const delivered = sendToDevice(id, {
        type: "command",
        commandId,
        command: payload,
      });
      if (delivered) {
        db.prepare("UPDATE commands SET status = 'delivered', delivered_at = ? WHERE id = ?").run(
          nowIso(),
          commandId,
        );
      }
      writeAudit(actorOf(request), `device.${input.type}`, "device", id, {
        commandId,
        delivered,
      });
      broadcastClients({ type: "device_changed", deviceId: id });
      broadcastClients({ type: "command_changed", commandId });
      return { commandId, delivered, payload };
    },
  );

  app.get(
    "/api/devices/:id/commands",
    { preHandler: requireAdmin },
    async (request) => {
      const { id } = request.params as { id: string };
      return db
        .prepare("SELECT * FROM commands WHERE device_id = ? ORDER BY created_at DESC LIMIT 100")
        .all(id);
    },
  );

  app.get("/api/commands", { preHandler: requireAdmin }, async (request) => {
    const query = request.query as {
      deviceId?: string;
      status?: string;
      limit?: string;
    };
    const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500);
    const conditions: string[] = [];
    const params: Array<string | number> = [];
    if (query.deviceId) {
      conditions.push("c.device_id = ?");
      params.push(query.deviceId);
    }
    if (query.status) {
      conditions.push("c.status = ?");
      params.push(query.status);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    return db
      .prepare(`
        SELECT c.id, c.device_id AS deviceId, d.name AS deviceName,
               c.type, c.payload, c.status,
               c.created_at AS createdAt, c.delivered_at AS deliveredAt,
               c.executed_at AS executedAt
        FROM commands c
        LEFT JOIN devices d ON d.id = c.device_id
        ${where}
        ORDER BY c.created_at DESC
        LIMIT ?
      `)
      .all(...params, limit);
  });

  app.get("/api/config", { preHandler: requireAdmin }, async () => {
    const definitions = listConfigDefinitions();
    return {
      definitions: definitions.map(maskDefinition),
      latestVersion: db
        .prepare("SELECT version, note, created_by, created_at FROM config_versions ORDER BY version DESC LIMIT 1")
        .get(),
    };
  });

  app.put("/api/config", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = z
      .object({
        updates: z.array(z.object({ key: z.string(), value: z.string() })).min(1),
      })
      .safeParse(request.body);
    if (!parsed.success) return badRequest(reply, "配置更新格式不正确");

    const applied: string[] = [];
    try {
      const apply = db.transaction(() => {
        for (const update of parsed.data.updates) {
          const definition = getConfigDefinition(update.key);
          if (!definition) throw new Error(`未知配置项: ${update.key}`);
          const value =
            definition.secret && update.value === "********"
              ? definition.current_value
              : update.value;
          validateValue(definition, value);
          setGlobalValue(update.key, value);
          applied.push(update.key);
        }
      });
      apply();
    } catch (error) {
      return badRequest(reply, (error as Error).message);
    }

    writeAudit(actorOf(request), "config.update", "config", "global", {
      keys: applied,
    });
    return { success: true, applied };
  });

  app.get(
    "/api/config/effective",
    { preHandler: requireAdmin },
    async (request, reply) => {
      const parsed = z
        .object({
          scopeType: z.enum(["global", "screen", "device"]).default("global"),
          scopeId: z.string().default(""),
        })
        .safeParse(request.query);
      if (!parsed.success) return badRequest(reply, "作用域参数错误");
      const { scopeType, scopeId } = parsed.data;
      if (scopeType !== "global" && !scopeId) return badRequest(reply, "缺少 scopeId");
      return getEffectiveConfig(scopeType, scopeId).map((item) => ({
        ...item,
        current_value: item.secret ? "********" : item.current_value,
        effective_value: item.secret ? "********" : item.effective_value,
      }));
    },
  );

  app.put(
    "/api/config/overrides",
    { preHandler: requireAdmin },
    async (request, reply) => {
      const parsed = z
        .object({
          scopeType: z.enum(["screen", "device"]),
          scopeId: z.string().min(1),
          key: z.string().min(1),
          value: z.string(),
        })
        .safeParse(request.body);
      if (!parsed.success) return badRequest(reply, "覆盖配置格式不正确");
      try {
        setOverride(parsed.data.scopeType, parsed.data.scopeId, parsed.data.key, parsed.data.value);
      } catch (error) {
        return badRequest(reply, (error as Error).message);
      }
      writeAudit(actorOf(request), "config.override", parsed.data.scopeType, parsed.data.scopeId, parsed.data);
      return { success: true };
    },
  );

  app.delete(
    "/api/config/overrides",
    { preHandler: requireAdmin },
    async (request, reply) => {
      const parsed = z
        .object({
          scopeType: z.enum(["screen", "device"]),
          scopeId: z.string().min(1),
          key: z.string().min(1),
        })
        .safeParse(request.query);
      if (!parsed.success) return badRequest(reply, "覆盖配置格式不正确");
      deleteOverride(parsed.data.scopeType, parsed.data.scopeId, parsed.data.key);
      writeAudit(actorOf(request), "config.override.delete", parsed.data.scopeType, parsed.data.scopeId, parsed.data);
      return { success: true };
    },
  );

  app.get("/api/config/versions", { preHandler: requireAdmin }, async () => {
    return db
      .prepare("SELECT id, version, note, created_by, created_at FROM config_versions ORDER BY version DESC")
      .all();
  });

  app.post("/api/config/publish", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = z.object({ note: z.string().max(500).default("") }).safeParse(request.body ?? {});
    if (!parsed.success) return badRequest(reply, "备注格式不正确");
    const version = createConfigVersion(parsed.data.note, actorOf(request));
    writeAudit(actorOf(request), "config.publish", "config", String(version), {
      note: parsed.data.note,
    });
    return { success: true, version };
  });

  app.post("/api/config/rollback", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = z.object({ version: z.number().int().positive() }).safeParse(request.body);
    if (!parsed.success) return badRequest(reply, "版本号不正确");
    const row = db
      .prepare("SELECT * FROM config_versions WHERE version = ?")
      .get(parsed.data.version) as { snapshot: string } | undefined;
    if (!row) return notFound(reply, "配置版本不存在");

    try {
      const snapshot = JSON.parse(row.snapshot) as {
        definitions: Array<{ key: string; current_value: string }>;
        overrides: Array<{
          scope_type: "screen" | "device";
          scope_id: string;
          config_key: string;
          value: string;
        }>;
      };
      const restore = db.transaction(() => {
        for (const definition of snapshot.definitions) {
          const current = getConfigDefinition(definition.key);
          if (!current) continue;
          validateValue(current, definition.current_value);
          db.prepare("UPDATE config_defs SET current_value = ?, updated_at = ? WHERE key = ?").run(
            definition.current_value,
            nowIso(),
            definition.key,
          );
        }
        db.prepare("DELETE FROM config_overrides").run();
        for (const override of snapshot.overrides ?? []) {
          db.prepare(`
            INSERT INTO config_overrides (scope_type, scope_id, config_key, value, updated_at)
            VALUES (?, ?, ?, ?, ?)
          `).run(
            override.scope_type,
            override.scope_id,
            override.config_key,
            override.value,
            nowIso(),
          );
        }
      });
      restore();
    } catch (error) {
      return badRequest(reply, `回滚失败: ${(error as Error).message}`);
    }

    writeAudit(actorOf(request), "config.rollback", "config", String(parsed.data.version), {});
    return { success: true };
  });

  app.get("/api/audit", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = z
      .object({
        limit: z.coerce.number().int().min(1).max(500).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .safeParse(request.query);
    if (!parsed.success) return badRequest(reply, "分页参数错误");
    const rows = db
      .prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(parsed.data.limit, parsed.data.offset);
    const total = db.prepare("SELECT COUNT(*) AS count FROM audit_logs").get() as {
      count: number;
    };
    return { items: rows, total: total.count, ...parsed.data };
  });

  app.get("/api/health", async () => {
    return {
      ok: true,
      uptimeSec: Math.floor(process.uptime()),
      timestamp: nowIso(),
      realtime: realtimeStats(),
    };
  });
}
