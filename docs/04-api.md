# HTTP / WebSocket API

默认地址：`http://<control-host>:8080`。

## 1. 认证

### 管理员

```http
Authorization: Bearer <jwt>
```

登录：

```http
POST /api/auth/login
Content-Type: application/json

{ "username": "admin", "password": "change-me" }
```

响应：

```json
{ "token": "eyJ...", "username": "admin", "role": "admin" }
```

### 设备

电视 WS 使用查询参数：

```text
/ws/device?deviceId=TV-01&token=<device-token>&appVersion=0.1.0
```

服务端比对设备 token 哈希。

### 页面

内容页 WS：

```text
/ws/content?screenId=screen-1&token=<page-token>
```

### 平板

REST：

```http
X-Tablet-Token: <tablet-token>
```

WS：

```text
/ws/tablet?token=<tablet-token>
```

## 2. 管理接口

### 2.1 概览

```http
GET /api/dashboard
```

返回：

```json
{
  "screens": 5,
  "devices": 5,
  "onlineDevices": 2,
  "configVersion": { "version": 3, "note": "..." },
  "realtime": {
    "contentScreens": 5,
    "deviceConnections": 2,
    "tabletConnections": 1
  },
  "recentAudit": [],
  "media": {
    "rtmpBase": "rtmp://127.0.0.1:1935",
    "webrtcBase": "http://127.0.0.1:8889",
    "rtspBase": "rtsp://127.0.0.1:8554",
    "hlsBase": "http://127.0.0.1:8888"
  }
}
```

### 2.2 画面

```http
GET  /api/screens
POST /api/screens
PATCH /api/screens/{id}
DELETE /api/screens/{id}
```

创建请求：

```json
{
  "name": "大堂主屏",
  "streamPath": "screen4",
  "pageUrl": "http://127.0.0.1:8080/pages/screen.html?screenId=screen-4&token=...",
  "sourceHost": "stream-host-01",
  "enabled": true,
  "sortOrder": 40
}
```

返回字段包含：

```json
{
  "id": "screen-...",
  "name": "大堂主屏",
  "streamPath": "screen4",
  "status": "online",
  "playback": {
    "rtmp": "rtmp://127.0.0.1:1935/screen4",
    "webrtc": "http://127.0.0.1:8889/screen4/whep",
    "rtsp": "rtsp://127.0.0.1:8554/screen4",
    "hls": "http://127.0.0.1:8888/screen4/index.m3u8"
  }
}
```

`DELETE` 实际执行停用，并清空关联电视的当前画面。

### 2.3 设备

```http
GET  /api/devices
POST /api/devices
PATCH /api/devices/{id}
DELETE /api/devices/{id}
POST /api/devices/{id}/commands
GET  /api/devices/{id}/commands
```

创建设备：

```json
{ "name": "电视 1", "groupName": "一层", "id": "TV-01" }
```

创建响应包含一次性 `token`：

```json
{
  "id": "TV-01",
  "name": "电视 1",
  "token": "dt-..."
}
```

### 2.4 设备指令

```http
POST /api/devices/TV-01/commands
```

播放：

```json
{ "type": "play", "screenId": "screen-3" }
```

打开页面：

```json
{ "type": "open_page", "url": "http://..." }
```

停止/重启：

```json
{ "type": "stop" }
{ "type": "restart" }
```

响应：

```json
{
  "commandId": "uuid",
  "delivered": true,
  "payload": {
    "type": "play",
    "screenId": "screen-3",
    "streamPath": "screen3",
    "url": "rtsp://127.0.0.1:8554/screen3"
  }
}
```

`delivered=false` 表示电视当前不在线，指令已保存为 pending。

查询指令记录（默认最近 100 条，最多 500 条，可按设备/状态筛选）：

```http
GET /api/commands?deviceId=TV-01&status=success&limit=100
```

响应：

```json
[
  {
    "id": "uuid",
    "deviceId": "TV-01",
    "deviceName": "电视 1",
    "type": "play",
    "payload": "{\"type\":\"play\",\"screenId\":\"screen-1\",\"url\":\"rtsp://192.168.1.100:8554/screen1\"}",
    "status": "success",
    "createdAt": "2026-12-09T03:39:22.749Z",
    "deliveredAt": "2026-12-09T03:39:22.750Z",
    "executedAt": "2026-12-09T03:39:22.778Z"
  }
]
```

状态流转：`pending`（排队）→ `delivered`（已送达）→ `success` / `failed`（电视回执）。

### 2.5 配置

#### 全局定义

```http
GET /api/config
```

返回定义和最新版本；敏感项 `currentValue` 为 `********`。

更新全局值：

```http
PUT /api/config
```

```json
{
  "updates": [
    { "key": "stream.fps", "value": "30" },
    { "key": "preview.max_simultaneous", "value": "4" }
  ]
}
```

#### 有效配置

```http
GET /api/config/effective?scopeType=global
GET /api/config/effective?scopeType=screen&scopeId=screen-1
GET /api/config/effective?scopeType=device&scopeId=TV-01
```

每项返回：

```json
{
  "key": "stream.fps",
  "effective_value": "60",
  "source": "override"
}
```

#### 覆盖

```http
PUT /api/config/overrides
```

```json
{
  "scopeType": "device",
  "scopeId": "TV-01",
  "key": "preview.max_simultaneous",
  "value": "4"
}
```

删除覆盖：

```http
DELETE /api/config/overrides?scopeType=device&scopeId=TV-01&key=preview.max_simultaneous
```

#### 版本

```http
GET  /api/config/versions
POST /api/config/publish
POST /api/config/rollback
```

发布：

```json
{ "note": "切换 1080p30" }
```

回滚：

```json
{ "version": 3 }
```

### 2.6 审计

```http
GET /api/audit?limit=100&offset=0
```

### 2.7 健康检查

```http
GET /api/health
```

## 3. 平板接口

### 3.1 Bootstrap

```http
GET /api/tablet/bootstrap
X-Tablet-Token: <token>
```

返回：

```json
{
  "screens": [
    { "id": "screen-1", "name": "画面 1", "streamPath": "screen1", "status": "online", "sortOrder": 10 }
  ],
  "devices": [
    { "id": "TV-01", "name": "电视 1", "status": "online", "currentScreenId": "screen-1", "currentScreenName": "画面 1" }
  ],
  "config": {
    "preview.max_simultaneous": "6",
    "preview.resolution": "720p",
    "touch.max_events_per_sec": "60"
  }
}
```

### 3.2 触控

```http
POST /api/tablet/touch
X-Tablet-Token: <token>
Content-Type: application/json
```

```json
{
  "screenId": "screen-1",
  "eventId": "evt-abc123",
  "action": "down",
  "x": 0.4723,
  "y": 0.6318,
  "pointerId": 1,
  "timestamp": 1796717000000
}
```

`action`：`down | move | up | cancel`。`x/y` 为 0～1 的归一化坐标，相对于视频有效画面，不包含黑边。

响应：

```json
{ "delivered": true }
```

`delivered=false` 表示目标内容页当前没有连接。

### 3.3 平板切流

```http
POST /api/tablet/devices/TV-01/play
X-Tablet-Token: <token>

{ "screenId": "screen-3" }
```

## 4. WebSocket

### 4.1 内容页

```text
ws://host:8080/ws/content?screenId=screen-1&token=<page-token>
```

服务端消息：

```json
{ "type": "hello", "screenId": "screen-1" }
```

```json
{
  "type": "touch",
  "screenId": "screen-1",
  "eventId": "evt-abc123",
  "action": "down",
  "x": 0.4723,
  "y": 0.6318,
  "pointerId": 1,
  "timestamp": 1796717000000
}
```

页面可以发送：

```json
{ "type": "ping" }
```

服务端返回 `pong`。

### 4.2 电视

```text
ws://host:8080/ws/device?deviceId=TV-01&token=<device-token>&appVersion=0.1.0
```

服务端 hello：

```json
{
  "type": "hello",
  "deviceId": "TV-01",
  "heartbeatIntervalSec": 15,
  "serverTime": "2026-12-08T08:00:00.000Z",
  "currentScreenId": "screen-1"
}
```

电视上报：

```json
{ "type": "heartbeat", "appVersion": "0.1.0" }
```

```json
{ "type": "status", "screenId": "screen-1", "playing": true }
```

```json
{ "type": "command_result", "commandId": "uuid", "success": true }
```

服务端指令：

```json
{
  "type": "command",
  "commandId": "uuid",
  "command": {
    "type": "play",
    "screenId": "screen-1",
    "streamPath": "screen1",
    "url": "rtsp://127.0.0.1:8554/screen1"
  }
}
```

`open_page` / `restart` / `stop` 结构同理。

### 4.3 管理后台

```text
ws://host:8080/ws/admin?token=<admin-jwt>
```

用于推送画面/电视状态变化。消息示例：

```json
{ "type": "screens_changed" }
{ "type": "devices_changed" }
{ "type": "device_changed", "deviceId": "TV-01" }
{ "type": "screens_status", "screenIds": ["screen-1"] }
{ "type": "command_changed", "commandId": "uuid" }
```

`command_changed` 在指令创建、送达和电视回执时推送，管理后台的「指令记录」页据此实时刷新。

控制服务默认每 2 秒读取 MediaMTX `/v3/paths/list`，按 `stream_path` 的 ready 状态更新画面在线状态。

### 4.4 平板

```text
ws://host:8080/ws/tablet?token=<tablet-token>
```

平板发送：

```json
{
  "type": "play",
  "requestId": "req-1",
  "deviceId": "TV-01",
  "screenId": "screen-3"
}
```

服务端返回：

```json
{
  "type": "play_result",
  "requestId": "req-1",
  "commandId": "uuid",
  "delivered": true,
  "payload": {}
}
```

## 5. 状态码

| 状态码 | 含义 |
|---:|---|
| 200 | 成功 |
| 201 | 创建成功 |
| 400 | 参数/校验错误 |
| 401 | 未认证 |
| 404 | 对象不存在 |
| 500 | 服务内部错误 |

错误结构：

```json
{ "error": "BAD_REQUEST", "message": "错误说明" }
```

## 6. 版本与兼容

- 所有列表接口返回数组或 `{items,total}`，不假定固定数量；
- `screenId` 是不透明字符串，客户端不得解析含义；
- 新字段遵循向后兼容，客户端忽略未知字段；
- WebSocket 消息必须包含 `type`；
- 当前无 OpenAPI 文件，后续建议由 Fastify schema 生成。
