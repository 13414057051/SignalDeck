# 多屏控制项目文档

局域网内多路 3D/网页画面推流、任意 Android TV 切流、Android 平板预览与触控的统一控制项目。

当前代码已实现 M0 的全部软件链路，并完成两轮真机/模拟器验证；真实目标电视硬解、5/8/12 路规模仍是未完成项。

## 1. 当前状态（2026-12-09）

| 模块 | 状态 |
|---|---|
| 媒体链路 | OBS → MediaMTX → RTSP/WHEP/HLS 已跑通 |
| 推流实例 | 2 路：screen1（真实 3D 页面）、screen2（数字孪生 demo 页） |
| 控制服务 | Fastify + SQLite，REST/WS、配置中心、指令记录、审计正常 |
| 管理后台 | 运行概览、画面/电视管理、指令记录、配置中心、审计 |
| 平板 App | RTSP 网格预览、WHEP 全屏、触控/缩放/视角、浮球沉浸 UI |
| 电视 App | Media3 RTSP、心跳、指令、断线自动重连；TV2 变体可同机共存 |
| 硬件验证 | TV-01 模拟器、TV-02 小米手机已通过；小米电视 4A 待实测 |

已完成项、未完成项和风险清单以 [08-status-and-roadmap.md](08-status-and-roadmap.md) 为准。

## 2. 阅读顺序

| 顺序 | 文档 | 内容 |
|---:|---|---|
| 1 | [01-architecture.md](01-architecture.md) | 组件、数据流、身份模型、端口 |
| 2 | [02-implementation-plan.md](02-implementation-plan.md) | 代码结构、数据库、阶段任务 |
| 3 | [03-admin-and-config-center.md](03-admin-and-config-center.md) | 后台页面规格、配置中心 |
| 4 | [04-api.md](04-api.md) | REST / WebSocket 接口 |
| 5 | [05-android-apps.md](05-android-apps.md) | 平板/电视 App、构建、TV2 变体 |
| 6 | [07-deployment.md](07-deployment.md) | 部署、启动、多 OBS、运维 |
| 7 | [09-decisions.md](09-decisions.md) | 关键技术决策记录 |
| 8 | [11-capacity-sizing.md](11-capacity-sizing.md) | 10 路推流主机选型 |
| 9 | [12-troubleshooting.md](12-troubleshooting.md) | 常见问题与已踩过的坑 |
| 10 | [06-m0-m5-verification.md](06-m0-m5-verification.md) | M0～M5 验证计划 |
| 11 | [10-m0-results.md](10-m0-results.md) | 实际验证结果与截图 |
| 12 | [08-status-and-roadmap.md](08-status-and-roadmap.md) | 当前状态、未完成项、下一步 |

按角色：

- 产品和项目负责人：README → 01 → 08；
- 后端开发：01 → 03 → 04 → 07；
- Android 开发：01 → 04 → 05 → 12；
- 测试与部署：06 → 07 → 10 → 12。

## 3. 部署示例（按实际环境替换）

| 项目 | 示例值 |
|---|---|
| 控制服务 | `http://<stream-host>:8080`（管理后台 `/admin/`） |
| RTMP 推流 | `rtmp://<stream-host>:1935/{streamPath}` |
| RTSP 播放 | `rtsp://<stream-host>:8554/{streamPath}` |
| WHEP 播放 | `http://<stream-host>:8889/{streamPath}/whep` |
| HLS 备用 | `http://<stream-host>:8888/{streamPath}/index.m3u8` |
| MediaMTX API | `http://127.0.0.1:9997`（仅本机） |
| OBS 实例 1 | 独立 Portable 目录，CDP 9333 → screen1 |
| OBS 实例 2 | 第二个 Portable 目录，CDP 9334 → screen2 |

默认账号、令牌等开发凭据在 `server/.env.example` 中；上线前必须全部更换。
OBS 页面 URL 可能带有时效 ticket，不写入文档。
实机截图和录屏因包含真实客户画面，不随公开仓库提供。

## 4. 快速启动

```powershell
# 1. 启动 MediaMTX + 控制服务 + OBS（按需改 deploy\system.json）
powershell -File deploy\scripts\start-all.ps1

# 2. 管理后台
# 浏览器打开 http://<host>:8080/admin/

# 3. 平板 / 电视
# 平板安装 android\tablet\build\outputs\apk\debug\tablet-debug.apk
# 电视安装 android\tv\build\outputs\apk\debug\tv-debug.apk
```

停止：

```powershell
powershell -File deploy\scripts\stop-all.ps1
```

构建：

```bat
cd android
gradlew.bat :tablet:assembleDebug
gradlew.bat :tv:assembleDebug      :: 默认 TV-01，minSdk 23
gradlew.bat :tv:assembleTv2        :: TV-02 变体，包名独立

cd ..\admin
npm run build                      :: 输出 admin\dist，由控制服务托管
```

## 5. 文档维护约定

- 行为或接口变化：同步更新 01/03/04；
- 新增技术取舍：追加到 09；
- 完成一轮验证：追加到 10，并更新 08 的已完成/未完成；
- 新环境数据（IP、端口、实例路径）：更新本文件第 3 节；
- 新踩坑：追加到 12，写清现象、原因、处理。

## 6. 术语

| 术语 | 含义 |
|---|---|
| `screenId` | 稳定画面 ID，例如 `screen-1`，不依赖下标含义 |
| `streamPath` | MediaMTX 路径，例如 `screen1`，与 screenId 分离 |
| `deviceId` | 电视设备 ID，例如 `TV-01` |
| 内容页 | OBS Browser Source 加载并渲染的网页 |
| 触控路由 | 平板按 `screenId` 把归一化坐标发送到对应内容页 |
| 配置作用域 | `global` / `screen` / `device` 三层配置覆盖 |
| 配置版本 | 一次发布形成的全局配置 + 覆盖快照，可回滚 |
| TV2 变体 | 与默认 TV 包共存的第二电视 App，独立包名和设备 ID |
