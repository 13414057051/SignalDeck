import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(serverRoot, "..");

const envFile = path.join(serverRoot, ".env");
if (fs.existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

function env(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.trim() ? value : fallback;
}

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
}

function resolveFromServer(value: string): string {
  return path.isAbsolute(value) ? value : path.resolve(serverRoot, value);
}

const DEV_DEFAULTS = {
  jwtSecret: "dev-only-change-me-please",
  adminPassword: "change-me",
  pageToken: "dev-page-token",
  tabletToken: "dev-tablet-token",
  deviceTokenPepper: "dev-device-pepper",
} as const;

const jwtSecretConfigured =
  Boolean(process.env.JWT_SECRET?.trim()) &&
  process.env.JWT_SECRET !== DEV_DEFAULTS.jwtSecret;

const usingDefaultSecrets: string[] = [];
if (!jwtSecretConfigured) usingDefaultSecrets.push("JWT_SECRET (generated per process)");
if (env("ADMIN_PASSWORD", DEV_DEFAULTS.adminPassword) === DEV_DEFAULTS.adminPassword) {
  usingDefaultSecrets.push("ADMIN_PASSWORD");
}
if (env("PAGE_TOKEN", DEV_DEFAULTS.pageToken) === DEV_DEFAULTS.pageToken) {
  usingDefaultSecrets.push("PAGE_TOKEN");
}
if (env("TABLET_TOKEN", DEV_DEFAULTS.tabletToken) === DEV_DEFAULTS.tabletToken) {
  usingDefaultSecrets.push("TABLET_TOKEN");
}
if (
  env("DEVICE_TOKEN_PEPPER", DEV_DEFAULTS.deviceTokenPepper) ===
  DEV_DEFAULTS.deviceTokenPepper
) {
  usingDefaultSecrets.push("DEVICE_TOKEN_PEPPER");
}

export const settings = {
  port: envInt("PORT", 8080),
  host: env("HOST", "0.0.0.0"),
  jwtSecret: jwtSecretConfigured
    ? process.env.JWT_SECRET!.trim()
    : crypto.randomBytes(32).toString("hex"),
  adminUsername: env("ADMIN_USERNAME", "admin"),
  adminPassword: env("ADMIN_PASSWORD", DEV_DEFAULTS.adminPassword),
  pageToken: env("PAGE_TOKEN", DEV_DEFAULTS.pageToken),
  tabletToken: env("TABLET_TOKEN", DEV_DEFAULTS.tabletToken),
  deviceTokenPepper: env("DEVICE_TOKEN_PEPPER", DEV_DEFAULTS.deviceTokenPepper),
  seedDemo: env("SEED_DEMO", "true") === "true",
  security: {
    nodeEnv: process.env.NODE_ENV ?? "development",
    usingDefaultSecrets,
  },
  serverRoot,
  projectRoot,
  dataDir: resolveFromServer(env("DATA_DIR", "./data")),
  pagesRoot: path.join(projectRoot, "pages"),
  adminDist: path.join(projectRoot, "admin", "dist"),
  media: {
    rtmpBase: env("MEDIAMTX_RTMP_BASE", "rtmp://127.0.0.1:1935"),
    webrtcBase: env("MEDIAMTX_WEBRTC_BASE", "http://127.0.0.1:8889"),
    rtspBase: env("MEDIAMTX_RTSP_BASE", "rtsp://127.0.0.1:8554"),
    hlsBase: env("MEDIAMTX_HLS_BASE", "http://127.0.0.1:8888"),
    apiUrl: env("MEDIAMTX_API_URL", "http://127.0.0.1:9997"),
    apiUser: env("MEDIAMTX_API_USER", "msc-api"),
    apiPassword: env("MEDIAMTX_API_PASSWORD", "change-this-api-password"),
  },
};

export function nowIso(): string {
  return new Date().toISOString();
}
