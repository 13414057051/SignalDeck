const WebSocket = require("ws");

const baseUrl = process.env.CONTROL_URL || "http://127.0.0.1:8080";
const deviceId = process.env.DEVICE_ID || "TV-01";
const token = process.env.DEVICE_TOKEN || "tv-1-token";
const wsBase = baseUrl.replace(/^http/, "ws");
const url = `${wsBase}/ws/device?deviceId=${encodeURIComponent(deviceId)}&token=${encodeURIComponent(token)}&appVersion=virtual-tv`;

console.log(`[virtual-tv] connecting ${deviceId}`);
const socket = new WebSocket(url);

socket.on("open", () => {
  console.log("[virtual-tv] connected");
  setInterval(() => {
    if (socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify({ type: "heartbeat", appVersion: "virtual-tv" }));
    }
  }, 10000);
});

socket.on("message", (raw) => {
  const message = JSON.parse(raw.toString());
  console.log("[virtual-tv] message", JSON.stringify(message));
  if (message.type === "command" && message.command) {
    const command = message.command;
    if (command.type === "play") {
      console.log(`[virtual-tv] PLAY ${command.screenId} ${command.url}`);
      socket.send(
        JSON.stringify({
          type: "status",
          screenId: command.screenId,
          playing: true,
        }),
      );
    }
    socket.send(
      JSON.stringify({
        type: "command_result",
        commandId: message.commandId,
        success: true,
      }),
    );
  }
});

socket.on("close", (code, reason) => {
  console.log(`[virtual-tv] closed ${code} ${reason}`);
  process.exit(0);
});

socket.on("error", (error) => {
  console.error("[virtual-tv] error", error.message);
  process.exit(1);
});
