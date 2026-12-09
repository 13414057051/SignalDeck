export interface PlaybackUrls {
  rtmp: string;
  webrtc: string;
  rtsp: string;
  hls: string;
}

export interface Screen {
  id: string;
  name: string;
  streamPath: string;
  pageUrl: string;
  sourceHost: string;
  enabled: boolean;
  sortOrder: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  playback: PlaybackUrls;
}

export interface Device {
  id: string;
  name: string;
  groupName: string;
  appVersion: string;
  ipAddress: string;
  status: string;
  currentScreenId: string | null;
  currentScreenName: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
  token?: string;
}

export interface AuditLog {
  id: number;
  actor: string;
  action: string;
  target_type: string;
  target_id: string;
  detail: string;
  created_at: string;
}

export interface DashboardData {
  screens: number;
  screensOnline: number;
  screensTotal: number;
  devices: number;
  onlineDevices: number;
  configVersion: {
    version: number;
    note: string;
    created_by: string;
    created_at: string;
  } | null;
  realtime: {
    contentScreens: number;
    deviceConnections: number;
    tabletConnections: number;
  };
  recentAudit: AuditLog[];
  media: {
    rtmpBase: string;
    webrtcBase: string;
    rtspBase: string;
    hlsBase: string;
  };
}

export interface ConfigDefinition {
  key: string;
  groupName: string;
  label: string;
  description: string;
  type: "string" | "int" | "bool" | "json";
  defaultValue: string;
  currentValue: string;
  validation: {
    min?: number;
    max?: number;
    pattern?: string;
    enum?: string[];
  };
  secret: boolean;
  restartRequired: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface EffectiveConfigItem {
  key: string;
  group_name: string;
  label: string;
  description: string;
  type: "string" | "int" | "bool" | "json";
  default_value: string;
  current_value: string;
  validation: string;
  secret: number;
  restart_required: number;
  sort_order: number;
  updated_at: string;
  effective_value: string;
  source: "global" | "override";
}

export interface ConfigVersion {
  id: number;
  version: number;
  note: string;
  created_by: string;
  created_at: string;
}

export interface CommandRecord {
  id: string;
  deviceId: string;
  deviceName: string | null;
  type: string;
  payload: string;
  status: string;
  createdAt: string;
  deliveredAt: string | null;
  executedAt: string | null;
}
