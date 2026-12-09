import type { WebSocket } from "ws";

const contentClients = new Map<string, Set<WebSocket>>();
const deviceClients = new Map<string, WebSocket>();
const tabletClients = new Set<WebSocket>();
const adminClients = new Set<WebSocket>();

export function addContentClient(screenId: string, socket: WebSocket): void {
  const clients = contentClients.get(screenId) ?? new Set<WebSocket>();
  clients.add(socket);
  contentClients.set(screenId, clients);

  socket.on("close", () => {
    const current = contentClients.get(screenId);
    current?.delete(socket);
    if (current?.size === 0) contentClients.delete(screenId);
  });
}

export function sendToContent(screenId: string, payload: unknown): boolean {
  const clients = contentClients.get(screenId);
  if (!clients || clients.size === 0) return false;
  const message = JSON.stringify(payload);
  for (const client of clients) {
    if (client.readyState === client.OPEN) client.send(message);
  }
  return true;
}

export function addDeviceClient(deviceId: string, socket: WebSocket): void {
  const previous = deviceClients.get(deviceId);
  if (previous && previous !== socket && previous.readyState === previous.OPEN) {
    previous.close(4001, "replaced by a new connection");
  }
  deviceClients.set(deviceId, socket);

  socket.on("close", () => {
    if (deviceClients.get(deviceId) === socket) deviceClients.delete(deviceId);
  });
}

export function removeDeviceClient(deviceId: string): void {
  deviceClients.delete(deviceId);
}

export function isCurrentDeviceSocket(deviceId: string, socket: WebSocket): boolean {
  return deviceClients.get(deviceId) === socket;
}

export function hasContentClient(screenId: string): boolean {
  return (contentClients.get(screenId)?.size ?? 0) > 0;
}

export function sendToDevice(deviceId: string, payload: unknown): boolean {
  const client = deviceClients.get(deviceId);
  if (!client || client.readyState !== client.OPEN) return false;
  client.send(JSON.stringify(payload));
  return true;
}

export function addTabletClient(socket: WebSocket): void {
  tabletClients.add(socket);
  socket.on("close", () => tabletClients.delete(socket));
}

export function broadcastTablet(payload: unknown): void {
  const message = JSON.stringify(payload);
  for (const client of tabletClients) {
    if (client.readyState === client.OPEN) client.send(message);
  }
}

export function addAdminClient(socket: WebSocket): void {
  adminClients.add(socket);
  socket.on("close", () => adminClients.delete(socket));
}

export function broadcastAdmin(payload: unknown): void {
  const message = JSON.stringify(payload);
  for (const client of adminClients) {
    if (client.readyState === client.OPEN) client.send(message);
  }
}

export function realtimeStats(): {
  contentScreens: number;
  deviceConnections: number;
  tabletConnections: number;
  adminConnections: number;
} {
  return {
    contentScreens: contentClients.size,
    deviceConnections: deviceClients.size,
    tabletConnections: tabletClients.size,
    adminConnections: adminClients.size,
  };
}
