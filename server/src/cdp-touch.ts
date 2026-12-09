import WebSocket from "ws";
import type { ScreenRow } from "./db.js";
import { getEffectiveConfig } from "./config-values.js";

interface CdpTarget {
  id: string;
  type: string;
  title: string;
  url: string;
  webSocketDebuggerUrl: string;
}

interface TouchPayload {
  screenId: string;
  eventId: string;
  action: "down" | "move" | "up" | "cancel" | "wheel";
  x: number;
  y: number;
  pointerId: number;
  button?: "left" | "right";
  wheelDelta?: number;
}

const clients = new Map<number, CdpClient>();

class CdpClient {
  private sequence = 1;
  private pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (error: Error) => void }
  >();
  viewport: { width: number; height: number } = { width: 1920, height: 1080 };

  constructor(private readonly socket: WebSocket) {
    socket.on("message", (raw) => {
      const message = JSON.parse(raw.toString()) as {
        id?: number;
        result?: unknown;
        error?: { message?: string };
      };
      if (!message.id) return;
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message ?? "CDP error"));
      else entry.resolve(message.result);
    });
    socket.on("close", () => {
      for (const entry of this.pending.values()) entry.reject(new Error("CDP closed"));
      this.pending.clear();
    });
  }

  static async connect(port: number): Promise<CdpClient> {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (!response.ok) throw new Error(`CEF target list ${response.status}`);
    const targets = (await response.json()) as CdpTarget[];
    const target = targets.find((item) => item.type === "page");
    if (!target) throw new Error("no CEF page target");

    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", (error) => reject(error));
    });
    return new CdpClient(socket);
  }

  async send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.sequence++;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, 2500);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        },
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close(): void {
    this.socket.close();
  }
}

async function getClient(port: number): Promise<CdpClient> {
  const existing = clients.get(port);
  if (existing) return existing;
  const client = await CdpClient.connect(port);
  const metrics = await client.send("Runtime.evaluate", {
    expression: "({ width: window.innerWidth, height: window.innerHeight })",
    returnByValue: true,
  });
  const value = metrics?.result?.value as { width?: number; height?: number } | undefined;
  if (value?.width && value.height) {
    client.viewport = { width: value.width, height: value.height };
  }
  clients.set(port, client);
  return client;
}

function cdpPortForScreen(screen: ScreenRow): number {
  const config = getEffectiveConfig("screen", screen.id);
  const value = Number(
    config.find((item) => item.key === "touch.cdp_port")?.effective_value ?? 0,
  );
  return Number.isInteger(value) && value > 0 ? value : 0;
}

export async function injectCdpTouch(
  screen: ScreenRow,
  touch: TouchPayload,
): Promise<boolean> {
  if (touch.action === "cancel") return false;
  const port = cdpPortForScreen(screen);
  if (!port) return false;

  try {
    const client = await getClient(port);
    const x = Math.max(0, Math.min(1, touch.x)) * client.viewport.width;
    const y = Math.max(0, Math.min(1, touch.y)) * client.viewport.height;

    if (touch.action === "wheel") {
      await client.send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x,
        y,
        deltaX: 0,
        deltaY: touch.wheelDelta ?? 0,
        button: "none",
        buttons: 0,
        pointerType: "mouse",
      });
      return true;
    }

    const button = touch.button === "right" ? "right" : "left";
    const type =
      touch.action === "down"
        ? "mousePressed"
        : touch.action === "move"
          ? "mouseMoved"
          : "mouseReleased";

    await client.send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button,
      buttons: touch.action === "up" ? 0 : button === "right" ? 2 : 1,
      clickCount: 1,
      pointerType: "mouse",
    });
    return true;
  } catch {
    clients.delete(port);
    return false;
  }
}
