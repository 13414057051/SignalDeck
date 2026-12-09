import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { nowIso, settings } from "./config.js";
import { hashToken } from "./auth.js";

fs.mkdirSync(settings.dataDir, { recursive: true });

export const db = new Database(path.join(settings.dataDir, "control.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS screens (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    stream_path TEXT NOT NULL UNIQUE,
    page_url TEXT NOT NULL DEFAULT '',
    source_host TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'unknown',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    group_name TEXT NOT NULL DEFAULT '默认分组',
    token_hash TEXT NOT NULL,
    app_version TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'offline',
    current_screen_id TEXT,
    last_seen_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS config_defs (
    key TEXT PRIMARY KEY,
    group_name TEXT NOT NULL,
    label TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL,
    default_value TEXT NOT NULL,
    current_value TEXT NOT NULL,
    validation TEXT NOT NULL DEFAULT '{}',
    secret INTEGER NOT NULL DEFAULT 0,
    restart_required INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS config_overrides (
    scope_type TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    config_key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (scope_type, scope_id, config_key)
  );

  CREATE TABLE IF NOT EXISTS config_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version INTEGER NOT NULL UNIQUE,
    snapshot TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS commands (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    delivered_at TEXT,
    executed_at TEXT
  );
`);

export type ConfigType = "string" | "int" | "bool" | "json";

export interface ConfigDefinition {
  key: string;
  group_name: string;
  label: string;
  description: string;
  type: ConfigType;
  default_value: string;
  current_value: string;
  validation: string;
  secret: number;
  restart_required: number;
  sort_order: number;
  updated_at: string;
}

export interface ScreenRow {
  id: string;
  name: string;
  stream_path: string;
  page_url: string;
  source_host: string;
  enabled: number;
  sort_order: number;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface DeviceRow {
  id: string;
  name: string;
  group_name: string;
  token_hash: string;
  app_version: string;
  ip_address: string;
  status: string;
  current_screen_id: string | null;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

const configSeed: Array<Omit<ConfigDefinition, "updated_at">> = [
  {
    key: "media.rtmp_base_url",
    group_name: "媒体服务",
    label: "RTMP 推流基地址",
    description: "OBS 推流服务器地址，不含串流密钥。",
    type: "string",
    default_value: "rtmp://127.0.0.1:1935",
    current_value: "rtmp://127.0.0.1:1935",
    validation: JSON.stringify({ pattern: "^rtmp://" }),
    secret: 0,
    restart_required: 0,
    sort_order: 10,
  },
  {
    key: "media.webrtc_base_url",
    group_name: "媒体服务",
    label: "WebRTC 播放基地址",
    description: "平板 WebRTC/WHEP 播放地址前缀。",
    type: "string",
    default_value: "http://127.0.0.1:8889",
    current_value: "http://127.0.0.1:8889",
    validation: JSON.stringify({ pattern: "^https?://" }),
    secret: 0,
    restart_required: 0,
    sort_order: 20,
  },
  {
    key: "media.rtsp_base_url",
    group_name: "媒体服务",
    label: "RTSP 播放基地址",
    description: "安卓电视播放地址前缀。",
    type: "string",
    default_value: "rtsp://127.0.0.1:8554",
    current_value: "rtsp://127.0.0.1:8554",
    validation: JSON.stringify({ pattern: "^rtsp://" }),
    secret: 0,
    restart_required: 0,
    sort_order: 30,
  },
  {
    key: "media.hls_base_url",
    group_name: "媒体服务",
    label: "HLS 备用基地址",
    description: "兼容性回退使用的 HLS 地址前缀。",
    type: "string",
    default_value: "http://127.0.0.1:8888",
    current_value: "http://127.0.0.1:8888",
    validation: JSON.stringify({ pattern: "^https?://" }),
    secret: 0,
    restart_required: 0,
    sort_order: 40,
  },
  {
    key: "media.srt_passphrase",
    group_name: "媒体服务",
    label: "SRT 加密口令",
    description: "预留配置；启用 SRT 时必须修改。",
    type: "string",
    default_value: "",
    current_value: "",
    validation: "{}",
    secret: 1,
    restart_required: 1,
    sort_order: 50,
  },
  {
    key: "stream.width",
    group_name: "推流参数",
    label: "推流宽度",
    description: "每路画面的输出宽度。",
    type: "int",
    default_value: "1920",
    current_value: "1920",
    validation: JSON.stringify({ min: 320, max: 7680 }),
    secret: 0,
    restart_required: 1,
    sort_order: 10,
  },
  {
    key: "stream.height",
    group_name: "推流参数",
    label: "推流高度",
    description: "每路画面的输出高度。",
    type: "int",
    default_value: "1080",
    current_value: "1080",
    validation: JSON.stringify({ min: 180, max: 4320 }),
    secret: 0,
    restart_required: 1,
    sort_order: 20,
  },
  {
    key: "stream.fps",
    group_name: "推流参数",
    label: "推流帧率",
    description: "建议 30 或 60。",
    type: "int",
    default_value: "60",
    current_value: "60",
    validation: JSON.stringify({ min: 1, max: 120 }),
    secret: 0,
    restart_required: 1,
    sort_order: 30,
  },
  {
    key: "stream.video_bitrate_kbps",
    group_name: "推流参数",
    label: "视频码率",
    description: "单位 kbps，1080p60 建议 6000～10000。",
    type: "int",
    default_value: "8000",
    current_value: "8000",
    validation: JSON.stringify({ min: 500, max: 50000 }),
    secret: 0,
    restart_required: 1,
    sort_order: 40,
  },
  {
    key: "stream.keyframe_interval_sec",
    group_name: "推流参数",
    label: "关键帧间隔",
    description: "切换和低延迟播放建议设为 1 秒。",
    type: "int",
    default_value: "1",
    current_value: "1",
    validation: JSON.stringify({ min: 1, max: 10 }),
    secret: 0,
    restart_required: 1,
    sort_order: 50,
  },
  {
    key: "preview.max_simultaneous",
    group_name: "平板预览",
    label: "最大同时预览路数",
    description: "受平板硬解能力限制，M0 实测后调整。",
    type: "int",
    default_value: "6",
    current_value: "6",
    validation: JSON.stringify({ min: 1, max: 16 }),
    secret: 0,
    restart_required: 0,
    sort_order: 10,
  },
  {
    key: "preview.resolution",
    group_name: "平板预览",
    label: "平板预览分辨率",
    description: "预览流最大分辨率档位。",
    type: "string",
    default_value: "720p",
    current_value: "720p",
    validation: JSON.stringify({ enum: ["540p", "720p", "1080p"] }),
    secret: 0,
    restart_required: 0,
    sort_order: 20,
  },
  {
    key: "touch.max_events_per_sec",
    group_name: "触控",
    label: "触控事件速率上限",
    description: "拖动事件的节流上限。",
    type: "int",
    default_value: "60",
    current_value: "60",
    validation: JSON.stringify({ min: 1, max: 120 }),
    secret: 0,
    restart_required: 0,
    sort_order: 10,
  },
  {
    key: "touch.coordinate_precision",
    group_name: "触控",
    label: "坐标保留小数位",
    description: "归一化坐标精度，过大没有收益。",
    type: "int",
    default_value: "4",
    current_value: "4",
    validation: JSON.stringify({ min: 2, max: 6 }),
    secret: 0,
    restart_required: 0,
    sort_order: 20,
  },
  {
    key: "touch.cdp_port",
    group_name: "触控",
    label: "OBS CEF 调试端口",
    description: "0 表示禁用。每路 OBS 使用独立端口时，可通过 CDP 向内容页注入触控。",
    type: "int",
    default_value: "0",
    current_value: "0",
    validation: JSON.stringify({ min: 0, max: 65535 }),
    secret: 0,
    restart_required: 1,
    sort_order: 30,
  },
  {
    key: "device.heartbeat_timeout_sec",
    group_name: "电视设备",
    label: "心跳超时",
    description: "超过该时间未收到心跳即判定离线。",
    type: "int",
    default_value: "15",
    current_value: "15",
    validation: JSON.stringify({ min: 5, max: 120 }),
    secret: 0,
    restart_required: 0,
    sort_order: 10,
  },
  {
    key: "device.reconnect_delay_sec",
    group_name: "电视设备",
    label: "重连间隔",
    description: "电视播放器或 WebSocket 断线后的重试间隔。",
    type: "int",
    default_value: "3",
    current_value: "3",
    validation: JSON.stringify({ min: 1, max: 60 }),
    secret: 0,
    restart_required: 0,
    sort_order: 20,
  },
  {
    key: "device.boot_autostart",
    group_name: "电视设备",
    label: "开机自启",
    description: "电视 App 是否随系统启动。",
    type: "bool",
    default_value: "true",
    current_value: "true",
    validation: "{}",
    secret: 0,
    restart_required: 1,
    sort_order: 30,
  },
  {
    key: "security.device_token_ttl_days",
    group_name: "安全",
    label: "设备令牌有效期",
    description: "设备配对令牌的有效天数。",
    type: "int",
    default_value: "365",
    current_value: "365",
    validation: JSON.stringify({ min: 1, max: 3650 }),
    secret: 0,
    restart_required: 0,
    sort_order: 10,
  },
];

function seedConfig(): void {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO config_defs
      (key, group_name, label, description, type, default_value, current_value,
       validation, secret, restart_required, sort_order, updated_at)
    VALUES
      (@key, @group_name, @label, @description, @type, @default_value, @current_value,
       @validation, @secret, @restart_required, @sort_order, @updated_at)
  `);

  const seed = db.transaction(() => {
    for (const item of configSeed) {
      insert.run({
        ...item,
        updated_at: nowIso(),
      });
    }
  });
  seed();
}

function seedScreens(): void {
  if (!settings.seedDemo) return;
  const exists = db.prepare("SELECT COUNT(*) AS count FROM screens").get() as {
    count: number;
  };
  if (exists.count > 0) return;

  const insert = db.prepare(`
    INSERT INTO screens
      (id, name, stream_path, page_url, source_host, enabled, sort_order, status, created_at, updated_at)
    VALUES
      (@id, @name, @stream_path, @page_url, @source_host, 1, @sort_order, 'unknown', @created_at, @updated_at)
  `);

  const seed = db.transaction(() => {
    for (let index = 1; index <= 5; index += 1) {
      const id = `screen-${index}`;
      const streamPath = `screen${index}`;
      insert.run({
        id,
        name: `画面 ${index}`,
        stream_path: streamPath,
        page_url: `http://127.0.0.1:${settings.port}/pages/screen.html?screenId=${encodeURIComponent(id)}&token=${encodeURIComponent(settings.pageToken)}`,
        source_host: "stream-host",
        sort_order: index * 10,
        created_at: nowIso(),
        updated_at: nowIso(),
      });
    }
  });
  seed();
}

function seedDevices(): void {
  if (!settings.seedDemo) return;
  const exists = db.prepare("SELECT COUNT(*) AS count FROM devices").get() as {
    count: number;
  };
  if (exists.count > 0) return;

  const insert = db.prepare(`
    INSERT INTO devices
      (id, name, group_name, token_hash, app_version, ip_address, status, created_at, updated_at)
    VALUES
      (@id, @name, @group_name, @token_hash, '', '', 'offline', @created_at, @updated_at)
  `);

  const seed = db.transaction(() => {
    for (let index = 1; index <= 5; index += 1) {
      const id = `TV-${String(index).padStart(2, "0")}`;
      insert.run({
        id,
        name: `电视 ${index}`,
        group_name: "默认分组",
        token_hash: hashToken(`tv-${index}-token`),
        created_at: nowIso(),
        updated_at: nowIso(),
      });
    }
  });
  seed();
}

function seedConfigVersion(): void {
  const exists = db
    .prepare("SELECT COUNT(*) AS count FROM config_versions")
    .get() as { count: number };
  if (exists.count > 0) return;

  const definitions = listConfigDefinitions();
  const overrides = db
    .prepare("SELECT * FROM config_overrides ORDER BY scope_type, scope_id, config_key")
    .all();
  db.prepare(`
    INSERT INTO config_versions (version, snapshot, note, created_by, created_at)
    VALUES (1, ?, '系统初始化配置', 'system', ?)
  `).run(JSON.stringify({ definitions, overrides }), nowIso());
}

export function listConfigDefinitions(): ConfigDefinition[] {
  return db
    .prepare("SELECT * FROM config_defs ORDER BY group_name, sort_order, key")
    .all() as ConfigDefinition[];
}

export function getConfigDefinition(key: string): ConfigDefinition | undefined {
  return db
    .prepare("SELECT * FROM config_defs WHERE key = ?")
    .get(key) as ConfigDefinition | undefined;
}

export function writeAudit(
  actor: string,
  action: string,
  targetType: string,
  targetId: string,
  detail: unknown,
): void {
  db.prepare(`
    INSERT INTO audit_logs (actor, action, target_type, target_id, detail, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(actor, action, targetType, targetId, JSON.stringify(detail), nowIso());
}

export function createConfigVersion(note: string, actor: string): number {
  const max = db
    .prepare("SELECT COALESCE(MAX(version), 0) AS version FROM config_versions")
    .get() as { version: number };
  const version = max.version + 1;
  const definitions = listConfigDefinitions();
  const overrides = db
    .prepare("SELECT * FROM config_overrides ORDER BY scope_type, scope_id, config_key")
    .all();
  db.prepare(`
    INSERT INTO config_versions (version, snapshot, note, created_by, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(version, JSON.stringify({ definitions, overrides }), note, actor, nowIso());
  return version;
}

seedConfig();
seedScreens();
seedDevices();
seedConfigVersion();

// A process restart drops every device WebSocket; do not keep stale online rows.
db.prepare(
  "UPDATE devices SET status = 'offline', updated_at = ? WHERE status = 'online'",
).run(nowIso());
