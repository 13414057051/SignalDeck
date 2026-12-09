import crypto from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { settings } from "./config.js";

export function hashToken(token: string): string {
  return crypto
    .createHash("sha256")
    .update(`${settings.deviceTokenPepper}:${token}`)
    .digest("hex");
}

export function createToken(prefix = "dev"): string {
  return `${prefix}-${crypto.randomBytes(24).toString("base64url")}`;
}

export function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export async function requireAdmin(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    await reply.code(401).send({ error: "UNAUTHORIZED", message: "请先登录" });
  }
}

export function isPageToken(token: unknown): boolean {
  return typeof token === "string" && constantTimeEqual(token, settings.pageToken);
}

export function isTabletToken(token: unknown): boolean {
  return (
    typeof token === "string" &&
    constantTimeEqual(token, settings.tabletToken)
  );
}
