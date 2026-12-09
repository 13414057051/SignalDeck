# 统一管理后台与配置中心

## 1. 定位

管理后台是运维和配置入口，不是平板操作端的替代品。

| 使用者 | 入口 | 主要职责 |
|---|---|---|
| 管理员 | `http://<host>:8080/admin/` | 画面、设备、配置、版本、审计 |
| 平板操作员 | Android 平板 App | 预览、触控、电视切流 |
| 电视 | Android TV App | 播放、心跳、执行指令 |

管理后台与平板 App 共用控制服务，不直接操作 MediaMTX 文件。

实时数据来源：

- 画面在线状态：控制服务每 2 秒读取 MediaMTX `/v3/paths/list`，按 `stream_path` 是否 ready 更新；
- 电视在线状态：电视 `/ws/device` 连接、心跳和状态上报；
- 画面/设备列表变化：控制服务通过 `/ws/admin` 推送给后台，后台自动刷新，不依赖手动刷新。

## 1.1 当前界面

管理后台截图因包含真实部署数据，未随公开仓库提供；页面规格以本章为准。

## 2. 页面规格

### 2.1 运行概览

接口：`GET /api/dashboard`

展示：

- 已启用画面数；
- 电视总数与在线数；
- 内容页 WS 连接数；
- 最近配置版本和发布说明；
- RTMP/WebRTC/RTSP/HLS 基地址（读取配置中心有效值，与设备实际播放地址一致）；
- 媒体地址为 `127.0.0.1`/`localhost` 时显示“仅本机”告警，并提供“改用当前访问地址”一键写入局域网 IP；
- 实时连接数（电视、平板、内容页）；
- 最近 10 条审计日志。

前端已订阅 `/ws/admin`，服务端变化时实时刷新；10 秒轮询保留为兜底。概览中的画面数量使用 `screensOnline`（推流中），并同时显示 `screensTotal`（注册数）。

### 2.2 画面管理

接口：`GET/POST /api/screens`、`PATCH/DELETE /api/screens/:id`

页面提供三个视图：

- **推流中**：`enabled=1` 且 MediaMTX 路径 ready，默认视图；
- **全部注册**：所有启用画面，包含暂时离线的配置；
- **已停用**：停用但仍保留的注册记录。

因此“推流中”列表数量与实际推流路数一致；没有推流时显示空状态。

字段：

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 画面展示名 |
| `streamPath` | 否 | 留空自动生成，必须唯一 |
| `pageUrl` | 否 | OBS Browser Source 地址 |
| `sourceHost` | 否 | 推流主机，扩容用 |
| `enabled` | 否 | 默认启用 |
| `sortOrder` | 否 | 平板和后台排序 |

删除采用“停用”而不是物理删除，防止历史绑定和日志断链。

### 2.3 电视设备

接口：`GET/POST /api/devices`、`PATCH/DELETE /api/devices/:id`

创建时返回一次明文配对 token：

```json
{
  "id": "TV-01",
  "name": "一层大厅",
  "token": "dt-..."
}
```

展示：

- 页面分为 **在线 / 全部 / 离线** 三个视图，默认只显示在线电视；
- 设备 ID、名称、分组；
- 在线/离线；
- 当前画面；
- App 版本、IP、最后心跳；
- 指令执行结果统一在「指令记录」页查看。

操作：

- 切流：选择 `screenId`，生成 `play` 指令；
- 重启 App：生成 `restart` 指令；
- 删除：从控制面移除设备，不会远程卸载电视 App。

### 2.4 指令记录

接口：`GET /api/commands?deviceId=&status=&limit=`

展示最近 200 条指令（`play / restart / open_page / stop`）：

- 时间、设备（名称 + ID）、指令类型；
- 目标：切流显示 `screenId`，打开页面显示 URL；
- 状态：`排队中 / 已送达 / 执行成功 / 执行失败`；
- 送达时间和电视回执的执行时间。

数据来自 `commands` 表；电视回传 `command_result` 后由服务端更新状态并广播 `command_changed`，页面通过 `/ws/admin` 实时刷新。可按设备和状态筛选。

### 2.5 配置中心

配置中心是本项目运维的核心页面，支持：

- 全局默认配置编辑；
- 画面级、电视级覆盖；
- 配置校验；
- 版本历史、发布、回滚；
- 操作审计；
- 敏感值掩码；
- 需重启生效标记。

#### 作用域

```text
global    所有画面的默认值
screen    指定 screenId 的覆盖值
device    指定 deviceId 的覆盖值
```

查找优先级：`device override > screen override > global > default`。

当前实现先合并 device/screen 覆盖，未同时叠加三层；正式版本需要明确设备覆盖是否再继承画面覆盖。当前建议：**一个配置项只在一个具体作用域覆盖，避免多层冲突。**

#### 配置项目录

| key | 分组 | 类型 | 默认值 | 需重启 | 敏感 |
|---|---|---|---|---:|---:|
| `media.rtmp_base_url` | 媒体服务 | string | `rtmp://127.0.0.1:1935` | 否 | 否 |
| `media.webrtc_base_url` | 媒体服务 | string | `http://127.0.0.1:8889` | 否 | 否 |
| `media.rtsp_base_url` | 媒体服务 | string | `rtsp://127.0.0.1:8554` | 否 | 否 |
| `media.hls_base_url` | 媒体服务 | string | `http://127.0.0.1:8888` | 否 | 否 |
| `media.srt_passphrase` | 媒体服务 | string | 空 | 是 | 是 |
| `stream.width` | 推流参数 | int | `1920` | 是 | 否 |
| `stream.height` | 推流参数 | int | `1080` | 是 | 否 |
| `stream.fps` | 推流参数 | int | `60` | 是 | 否 |
| `stream.video_bitrate_kbps` | 推流参数 | int | `8000` | 是 | 否 |
| `stream.keyframe_interval_sec` | 推流参数 | int | `1` | 是 | 否 |
| `preview.max_simultaneous` | 平板预览 | int | `6` | 否 | 否 |
| `preview.resolution` | 平板预览 | string | `720p` | 否 | 否 |
| `touch.max_events_per_sec` | 触控 | int | `60` | 否 | 否 |
| `touch.coordinate_precision` | 触控 | int | `4` | 否 | 否 |
| `touch.cdp_port` | 触控 | int | `0`（禁用） | 是 | 否 |
| `device.heartbeat_timeout_sec` | 电视设备 | int | `15` | 否 | 否 |
| `device.reconnect_delay_sec` | 电视设备 | int | `3` | 否 | 否 |
| `device.boot_autostart` | 电视设备 | bool | `true` | 是 | 否 |
| `security.device_token_ttl_days` | 安全 | int | `365` | 否 | 否 |

#### 校验规则

`validation` 字段保存 JSON：

```json
{ "min": 1, "max": 120 }
{ "pattern": "^rtsp://" }
{ "enum": ["540p", "720p", "1080p"] }
```

后端在保存时校验；前端根据类型渲染 InputNumber、Switch、Select、Input.Password 或 TextArea。

#### 版本与回滚

- 编辑保存不会自动产生发布版本；
- 点击“发布版本”生成不可变快照；
- 发布记录包含版本号、说明、操作者、时间；
- 回滚恢复全局值和全部覆盖，不删除审计历史；
- 建议发布前先保存，再发布。

#### 配置生效机制

当前已实现“存储 + 有效值查询 + 版本 + 回滚”，**尚未自动改写 OBS/MediaMTX 运行配置**。

正式实现方案：

```text
配置发布
  → runtime applier 读取有效配置
  → 渲染 mediamtx.yml 模板
  → 生成 OBS 启动参数/Profile 模板
  → 按 restartRequired 触发对应服务重启
  → 记录 apply status / error
  → 管理后台展示“待生效/已生效/失败”
```

其中：

- 无需重启的 App 配置：平板/电视启动或重连时重新拉取；
- 需要重启的推流参数：必须明确提示，不允许静默显示成功；
- MediaMTX 路径/协议变化：由控制服务生成配置并热重载或重启；
- OBS 参数变化：写 Portable 配置或启动参数，由 applier 重启对应实例。

`runtime applier` 应作为控制服务内部模块，不新增单独微服务。

### 2.6 审计日志

接口：`GET /api/audit?limit=100&offset=0`

记录：

- 登录成功/失败（后续补失败）；
- 画面创建、修改、停用；
- 设备创建、修改、删除；
- 播放/重启指令；
- 配置修改、覆盖、发布、回滚。

当前审计详情保存 JSON 字符串；管理后台表格可展开查看。

## 3. 认证与权限

当前：

- 单个管理员账号来自环境变量；
- JWT 有效期 12 小时；
- 设备、平板、页面分别使用独立 token；
- 管理接口统一要求 `Authorization: Bearer`。

后续：

- 管理员表 + bcrypt/Argon2；
- 角色：超级管理员、运维、只读；
- 操作员登录与操作归属；
- token 轮换、设备吊销；
- 可选 IP 白名单；
- HTTPS/WSS。

## 4. 错误与状态约定

API 错误统一：

```json
{
  "error": "BAD_REQUEST",
  "message": "可读的中文错误"
}
```

设备指令状态：

```text
pending → delivered → success / failed
```

`delivered` 只代表到达电视 WS；`success` 需要电视回传 `command_result`。

## 5. 当前实现范围

已实现：

- 登录 JWT；
- 概览，含媒体地址“仅本机”提示与一键切换局域网 IP；
- 画面 CRUD（删除为停用）；
- 电视设备 CRUD，列表分为在线 / 全部 / 离线；
- play/restart/open_page 指令；
- 指令记录页（`GET /api/commands`，状态与送达/执行时间）；
- 配置定义、全局值、作用域覆盖、有效值；
- 配置版本发布/回滚；
- 审计日志；
- 内容页/电视/平板 WebSocket；
- 触控 REST/WS 路由；
- `/ws/admin` 实时刷新（画面状态、设备状态、指令变化）；
- 设备心跳超时扫描；
- 管理后台可运行页面。

未实现：

- runtime applier（配置自动应用到 OBS/MediaMTX）；
- 设备配对二维码/配对码流程；
- 角色权限、管理员表；
- 配置导入导出；
- 配置项自定义扩展（当前是代码种子定义）；
- pending 指令自动重放。
