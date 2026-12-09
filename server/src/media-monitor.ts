import { db, type ScreenRow } from "./db.js";
import { settings, nowIso } from "./config.js";
import { getEffectiveConfig } from "./config-values.js";
import { broadcastAdmin, broadcastTablet } from "./realtime.js";

let timer: NodeJS.Timeout | null = null;
let polling = false;

async function pollOnce(): Promise<void> {
  if (polling) return;
  polling = true;
  expireOfflineDevices();
  try {
    const auth = Buffer.from(
      `${settings.media.apiUser}:${settings.media.apiPassword}`,
    ).toString("base64");
    const response = await fetch(`${settings.media.apiUrl}/v3/paths/list`, {
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) throw new Error(`MediaMTX API ${response.status}`);
    const data = (await response.json()) as {
      items?: Array<{ name?: string; ready?: boolean }>;
    };
    const readyPaths = new Set(
      (data.items ?? []).filter((item) => item.ready && item.name).map((item) => item.name as string),
    );

    const screens = db
      .prepare("SELECT * FROM screens WHERE enabled = 1")
      .all() as ScreenRow[];
    const update = db.prepare(
      "UPDATE screens SET status = ?, updated_at = ? WHERE id = ?",
    );
    const changed: string[] = [];
    for (const screen of screens) {
      const status = readyPaths.has(screen.stream_path) ? "online" : "offline";
      if (screen.status !== status) {
        update.run(status, nowIso(), screen.id);
        changed.push(screen.id);
      }
    }
    if (changed.length > 0) {
      broadcastAdmin({ type: "screens_status", screenIds: changed });
      broadcastTablet({ type: "screens_status", screenIds: changed });
    }
  } catch {
    // Keep last known status when MediaMTX API is temporarily unavailable.
  } finally {
    polling = false;
  }
}

function expireOfflineDevices(): void {
  const config = getEffectiveConfig("global");
  const timeoutSec = Number(
    config.find((item) => item.key === "device.heartbeat_timeout_sec")
      ?.effective_value ?? 15,
  );
  const cutoff = new Date(Date.now() - Math.max(5, timeoutSec) * 1000).toISOString();
  const stale = db
    .prepare(
      "SELECT id FROM devices WHERE status = 'online' AND (last_seen_at IS NULL OR last_seen_at < ?)",
    )
    .all(cutoff) as Array<{ id: string }>;
  if (stale.length === 0) return;
  db.prepare("UPDATE devices SET status = 'offline', updated_at = ? WHERE status = 'online' AND (last_seen_at IS NULL OR last_seen_at < ?)")
    .run(nowIso(), cutoff);
  broadcastAdmin({ type: "devices_changed" });
  broadcastTablet({ type: "devices_changed" });
}

export function startMediaMonitor(): void {
  if (timer) return;
  void pollOnce();
  timer = setInterval(() => void pollOnce(), 2000);
  timer.unref?.();
}

export function stopMediaMonitor(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
