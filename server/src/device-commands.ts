import crypto from "node:crypto";
import { db, writeAudit, type DeviceRow, type ScreenRow } from "./db.js";
import { getEffectiveConfig } from "./config-values.js";
import { broadcastAdmin, broadcastTablet, sendToDevice } from "./realtime.js";
import { nowIso, settings } from "./config.js";

export interface PlayCommandResult {
  commandId: string;
  delivered: boolean;
  payload: {
    type: "play";
    screenId: string;
    streamPath: string;
    url: string;
  };
}

export function issuePlayCommand(
  deviceId: string,
  screenId: string,
  actor: string,
): PlayCommandResult {
  const device = db.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as
    | DeviceRow
    | undefined;
  if (!device) throw new Error("设备不存在");

  const screen = db
    .prepare("SELECT * FROM screens WHERE id = ? AND enabled = 1")
    .get(screenId) as ScreenRow | undefined;
  if (!screen) throw new Error("目标画面不存在或已禁用");

  const config = getEffectiveConfig("device", deviceId);
  const rtspBase =
    config.find((item) => item.key === "media.rtsp_base_url")?.effective_value ??
    settings.media.rtspBase;

  const payload = {
    type: "play" as const,
    screenId: screen.id,
    streamPath: screen.stream_path,
    url: `${rtspBase}/${screen.stream_path}`,
  };
  const commandId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO commands (id, device_id, type, payload, status, created_at)
    VALUES (?, ?, 'play', ?, 'pending', ?)
  `).run(commandId, deviceId, JSON.stringify(payload), nowIso());

  const delivered = sendToDevice(deviceId, {
    type: "command",
    commandId,
    command: payload,
  });
  if (delivered) {
    db.prepare(
      "UPDATE commands SET status = 'delivered', delivered_at = ? WHERE id = ?",
    ).run(nowIso(), commandId);
  }

  writeAudit(actor, "device.play", "device", deviceId, {
    screenId: screen.id,
    commandId,
    delivered,
  });
  broadcastTablet({ type: "device_changed", deviceId });
  broadcastAdmin({ type: "device_changed", deviceId });
  broadcastAdmin({ type: "command_changed", commandId });
  return { commandId, delivered, payload };
}
