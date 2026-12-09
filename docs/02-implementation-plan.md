# 具体实现计划

本文件描述“代码怎么落地”，而不是功能愿望。当前仓库已经包含可运行骨架，未完成部分在 [08-status-and-roadmap.md](08-status-and-roadmap.md) 中单独列出。

## 1. 仓库结构

```text
multi-screen-control/
├─ package.json                  npm workspaces 根配置
├─ admin/                        统一管理后台（React + Ant Design）
│  ├─ src/App.tsx                路由与整体布局
│  ├─ src/pages/                 概览/画面/设备/配置/审计
│  ├─ src/api.ts                 JWT API 客户端
│  └─ src/types.ts               API 类型
├─ server/                       控制与交互服务（Fastify + SQLite）
│  ├─ src/index.ts               服务入口、静态资源、路由注册
│  ├─ src/config.ts              环境变量与路径
│  ├─ src/db.ts                  表结构、演示种子数据
│  ├─ src/auth.ts                管理员 JWT、令牌哈希
│  ├─ src/realtime.ts            WS 连接注册表
│  ├─ src/config-values.ts       配置校验、作用域合并
│  ├─ src/device-commands.ts     电视播放指令
│  ├─ src/routes/admin.ts        管理后台 REST API
│  └─ src/routes/ws.ts           触控/电视/平板 WS 与平板 API
├─ android/
│  ├─ shared/                    Kotlin 数据模型与 URL 构造
│  ├─ tablet/                    Android 平板 M0 骨架
│  └─ tv/                        Android TV M0 播放器骨架
├─ pages/screen.html             OBS Browser Source 测试内容页
├─ deploy/
│  ├─ mediamtx/mediamtx.yml      MediaMTX 配置模板
│  ├─ scripts/start-all.ps1      一键启动
│  ├─ scripts/stop-all.ps1       一键停止
│  └─ system.example.json        本地机器路径示例
└─ docs/                         本目录
```

## 2. 后端实现

### 2.1 技术栈

| 层 | 选型 | 原因 |
|---|---|---|
| HTTP | Fastify 4 | 轻量、插件成熟、WS 支持好 |
| 校验 | zod | API 边界清晰，错误可读 |
| WebSocket | @fastify/websocket + ws | 触控/设备同一进程通道 |
| 持久化 | SQLite + better-sqlite3 | 单机部署、无外部数据库 |
| 鉴权 | JWT（管理员）+ 设备/页面/平板 token | 局域网场景足够起步 |
| 管理后台 | React 18 + Ant Design 5 + Vite | 快速搭建高密度运维界面 |

### 2.2 进程职责

```text
server/src/index.ts
├─ 加载 server/.env
├─ 静态托管 /admin/（构建后的管理后台）
├─ 静态托管 /pages/（内容页）
├─ 注册管理 API
├─ 注册 WebSocket
└─ 启动 8080
```

控制服务不直接解码、转码或转发视频。视频只经过 MediaMTX。

### 2.3 数据库表

#### `screens`

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT PK | `screen-*` |
| `name` | TEXT | 展示名 |
| `stream_path` | TEXT UNIQUE | MediaMTX 路径 |
| `page_url` | TEXT | Browser Source 地址 |
| `source_host` | TEXT | 推流主机标识，为多机扩容预留 |
| `enabled` | INTEGER | 1 启用，0 停用 |
| `sort_order` | INTEGER | 平板/后台排序 |
| `status` | TEXT | 内容页连接状态，当前由 page WS 更新 |
| `created_at/updated_at` | TEXT | ISO 时间 |

#### `devices`

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT PK | `TV-*` |
| `name` | TEXT | 电视名 |
| `group_name` | TEXT | 分组 |
| `token_hash` | TEXT | 设备 token 的 SHA-256(pepper) |
| `app_version` | TEXT | App 上报 |
| `ip_address` | TEXT | WS 连接来源 |
| `status` | TEXT | `online` / `offline` |
| `current_screen_id` | TEXT | 当前播放画面 |
| `last_seen_at` | TEXT | 心跳时间 |

#### `config_defs`

保存配置键、分组、类型、默认值、当前全局值、校验 JSON、敏感标记、重启标记。

#### `config_overrides`

`(scope_type, scope_id, config_key)` 联合主键，`scope_type` 为 `screen` 或 `device`。

#### `config_versions`

保存配置发布快照：

```json
{
  "definitions": [{ "key": "...", "current_value": "..." }],
  "overrides": [{ "scope_type": "...", "scope_id": "...", "config_key": "...", "value": "..." }]
}
```

#### `audit_logs` / `commands`

- `audit_logs` 记录操作人、动作、目标、详情；
- `commands` 记录设备指令、投递/执行状态和 `commandId`。

索引建议（后续补）：

```sql
CREATE INDEX idx_devices_status ON devices(status);
CREATE INDEX idx_devices_screen ON devices(current_screen_id);
CREATE INDEX idx_commands_device_time ON commands(device_id, created_at DESC);
CREATE INDEX idx_audit_time ON audit_logs(created_at DESC);
```

### 2.4 认证

```text
管理员：POST /api/auth/login -> JWT(12h) -> Authorization: Bearer
设备：   deviceId + token -> hashToken(token) 比对 token_hash
页面：   page token(env) -> /ws/content 查询参数校验
平板：   tablet token(env) -> X-Tablet-Token / WS 查询参数
```

生产待补：管理员账户表、密码哈希、角色、令牌轮换、审计登录失败。

### 2.5 触控链路

1. 平板调用 `GET /api/tablet/bootstrap` 获取画面、设备、有效配置；
2. 平板在可见视频视图中计算归一化坐标；
3. 触控通过 `POST /api/tablet/touch` 或 `/ws/tablet` 进入服务；
4. 服务端校验 `screenId`、`x/y`，查找内容页 WS；
5. 内容页收到 `type=touch` 并处理；
6. 页面刷新后 WS 重连，服务端更新 `screens.status`。

服务端不解释按钮/3D 对象，只做坐标校验和路由。

### 2.6 设备指令

`issuePlayCommand` 是唯一播放指令入口：

```text
校验 device -> 校验 enabled screen -> 读取 device 有效配置
-> 计算 RTSP URL -> 写入 commands
-> WS 发送 command
-> 更新 delivered_at/status
-> 写 audit -> 广播 tablet device_changed
```

电视回传：

```json
{ "type": "command_result", "commandId": "...", "success": true }
```

服务端更新 `commands.status`，不把“已发送”误当成“已播放”。

## 3. 管理后台实现

### 3.1 页面

| 路由 | 页面 | 当前内容 |
|---|---|---|
| `#/` | 运行概览 | 画面数、在线电视、内容页连接、配置版本、媒体地址、最近操作 |
| `#/screens` | 画面管理 | 动态增改停用、路径、内容页、播放地址复制 |
| `#/devices` | 电视设备 | 创建/编辑/切流/重启、在线状态、当前画面 |
| `#/config` | 配置中心 | 全局/画面/设备作用域、编辑、覆盖、版本发布、回滚 |
| `#/audit` | 审计日志 | 分页查看操作 |

### 3.2 前端鉴权

- JWT 存 `localStorage`；
- API 401 自动清 token 并跳登录；
- 开发时 Vite `/api`、`/ws` 代理到 8080；
- 生产构建到 `admin/dist`，控制服务在 `/admin/` 托管。

### 3.3 待补交互

- 画面拖拽排序；
- 设备批量选择和批量切流；
- WebSocket 实时刷新替代当前 10 秒轮询；
- 配置分组搜索、变更 diff、导入导出；
- 角色/操作员账号。

## 4. 配置中心实现

### 4.1 三层合并

```text
value = override(scope) ?? global.current_value
```

`GET /api/config/effective?scopeType=screen&scopeId=screen-1` 返回每一项的 `effective_value` 与 `source`。

### 4.2 类型与校验

支持 `string / int / bool / json`，`validation` 支持：

```json
{ "min": 320, "max": 7680 }
{ "pattern": "^rtmp://" }
{ "enum": ["540p", "720p", "1080p"] }
```

敏感值在管理后台显示为 `********`；保存时若仍为掩码，则保留当前值。

### 4.3 版本与回滚

- 修改全局值或覆盖不会自动产生版本；
- `POST /api/config/publish` 生成版本快照；
- `POST /api/config/rollback` 恢复定义值 + 全部覆盖；
- 发布和回滚都写审计；
- 版本快照不可变。

### 4.4 Runtime Applier（待实现）

配置中心保存值之后，还需要真正作用到运行层。建议在控制服务内增加 `runtime applier` 模块，而不是新增微服务：

```text
publish config
  → 生成 mediamtx.yml（模板 + 端口/路径/协议参数）
  → 生成 OBS 启动参数/Profile 模板（分辨率、帧率、码率）
  → 对需要重启的项提示/触发重启
  → 记录 apply 结果和失败原因
  → 客户端重连后读取 effective config
```

约束：

- OBS/MediaMTX 的“需重启生效”项不能在发布时假装已生效；
- 管理后台需要显示 `pending / applied / failed`；
- 后续可以把 applier 放在推流机的 agent 中，但当前阶段不新增服务。

## 5. Android 实现

详细设计见 [05-android-apps.md](05-android-apps.md)。

### 5.1 共享模块

`android/shared` 提供：

- `ScreenDto`、`DeviceDto`；
- `TouchEvent`、`DeviceCommand`；
- `ServerConfig` URL 构造；
- 后续补：WS 重连状态机、JSON 客户端、错误模型。

### 5.2 平板

- Compose 动态网格；
- 当前骨架支持点击计算归一化坐标；
- M0 接 WebRTC SDK、WHEP 会话管理；
- M3 接 bootstrap、动态列表、懒加载、电视控制。

### 5.3 电视

- Compose TV 外壳 + Media3 ExoPlayer；
- 当前骨架可输入 RTSP URL 播放测试流；
- M4 接设备 token、心跳、WS 指令、开机自启和重连。

## 6. 阶段任务

### M0 技术验证（3～5 天）

开发内容：

- OBS 1 路到 MediaMTX；
- 平板最小 WHEP 播放器；
- 电视 Media3 RTSP 播放器；
- 内容页 + 平板触控模拟；
- 真实设备硬解和延迟记录。

完成标准：见 [06-m0-m5-verification.md](06-m0-m5-verification.md)。

### M1 基础设施（约 1 周）

- MediaMTX 配置和启动脚本；
- OBS Portable 模板；
- 控制服务部署、数据库初始化；
- `.env` 密钥管理；
- 一键启动/停止、日志目录。

### M2 页面与触控（约 1 周）

- 正式内容页接入 WS；
- 触控坐标与 pointer 事件；
- 多画面路由、页面重连；
- 事件去重和限流。

### M3 平板 App（2～3 周）

- 登录/服务器配置；
- bootstrap 动态列表；
- 5/8/12 路分页与懒加载；
- 原生 WebRTC 多路；
- 电视列表和切流；
- 全屏、常亮、断线重连。

### M4 电视 App（1.5～2 周）

- 设备配对/token 存储；
- WebSocket 心跳和指令；
- RTSP 播放、HLS 回退；
- 断流重连、开机自启、全屏；
- 上报实际状态。

### M5 整体联调（约 1 周）

- 5/8/12 路压力；
- 100 次切流；
- 服务/网络/OBS 重启；
- 延迟、资源、日志、验收。

## 7. 开发规范

- 所有画面/设备数量从数据库和 API 获取，不允许在 App、API、UI 写死 5；
- `screenId` 与 `streamPath` 分离；
- API 输入必须经过 zod/等价校验；
- 所有状态变更写审计；
- 设备指令必须带 `commandId`，结果可追踪；
- 触控事件必须带 `eventId`，服务端/页面可去重；
- 配置敏感值不得出现在普通日志；
- 不在前端保存设备 token（仅原生电视 App 安全存储）。
