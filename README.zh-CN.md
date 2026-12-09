# SignalDeck

局域网多屏控制系统：统一管理动态 N 路画面、Android 平板预览/触控、Android TV 播放、配置中心与审计。

[English](README.md) | [文档索引](docs/README.md)

> 当前状态：**M0 软件链路完成，硬件验收进行中**。OBS → MediaMTX → RTSP/WHEP 全链路已跑通，平板支持 RTSP 网格、WHEP 全屏、触控/缩放/视角和浮球沉浸 UI；电视支持 RTSP 播放、断线重连和 TV2 变体；后台具备指令记录、配置中心和局域网地址一键切换。真实电视硬解与 5/8/12 路规模仍待验证。本项目不是生产加固版本。

## 解决什么问题

数字标牌项目解决“按排期播内容”，游戏串流项目解决“单路低延迟”。本项目做的是：**N 路实时可交互画面 + 平板预览并触控真实内容页 + 任意电视按指令切流**。

- 画面数 N、电视数 M 均为动态，不写死 5 路
- 平板：RTSP 小屏网格、原生 WHEP 全屏、双指缩放、右键视角、浮球沉浸 UI
- 触控回传：归一化坐标走 WebSocket；内容页未接入时通过 OBS CEF/CDP 兜底注入
- 电视：Media3 RTSP、心跳、指令生命周期、3 秒自动重连、TV2 双包共存
- 后台：画面/电视/指令记录、三层配置作用域、版本回滚、审计日志
- 全本地运行，不依赖公网和云账号

## 系统结构

```text
OBS × N ──RTMP──▶ MediaMTX ──WebRTC/WHEP──▶ Android 平板 App
                         ├──RTSP──────────▶ Android TV App
                         └──HLS───────────▶ 兼容回退

Android 平板 App ──HTTP/WS──▶ 控制服务 :8080 ──WS──▶ 内容页
管理后台（Web）  ──HTTP/WS──▶ 控制服务 :8080 ──WS──▶ 电视 App
```

推流机常驻进程数为 **N + 2**：N 个 OBS + 1 个 MediaMTX + 1 个控制服务。

| 目录 | 技术栈 | 职责 |
|---|---|---|
| `server/` | Fastify + WebSocket + SQLite | 画面/设备注册、触控路由、指令、配置中心、审计、静态托管 |
| `admin/` | React 18 + Ant Design 5 + Vite | 统一管理后台 |
| `android/shared` | Kotlin + kotlinx.serialization | 协议模型和 URL |
| `android/tablet` | Kotlin + Compose + Media3 + WebRTC | 预览网格、WHEP 全屏、触控、切流 |
| `android/tv` | Kotlin + Compose + Media3 | 配对、心跳、RTSP 播放、自动重连 |
| `pages/` | HTML/JS | OBS Browser Source 测试页 |
| `deploy/` | MediaMTX 配置、PowerShell | 一键启停和实例清单 |
| `docs/` | Markdown | 架构、API、验证记录、决策和踩坑 |

## 快速启动

环境要求：Node.js 22+、npm 10+。

```bash
npm install
npm run build
npm start
```

打开：

```text
管理后台：http://127.0.0.1:8080/admin/
测试页面：http://127.0.0.1:8080/pages/screen.html?screenId=screen-1&token=dev-page-token
```

开发模式：

```bash
npm run dev:server   # 控制服务 :8080
npm run dev:admin    # 管理后台 :5173，代理 API/WS 到 8080
```

默认开发账号与令牌仅用于本地联调：

| 用途 | 默认值 |
|---|---|
| 管理员 | `admin` / `change-me` |
| 推流页面令牌 | `dev-page-token` |
| 平板令牌 | `dev-tablet-token` |
| 演示电视 1～5 | `tv-1-token` ～ `tv-5-token` |

### MediaMTX

仓库**不包含** MediaMTX 二进制。从 [bluenviron/mediamtx](https://github.com/bluenviron/mediamtx/releases) 下载 release，放到 `tools/mediamtx/`，并把 `deploy/system.example.json` 复制为 `deploy/system.json` 后按本机路径修改。

MediaMTX 基线配置见 [deploy/mediamtx/mediamtx.yml](deploy/mediamtx/mediamtx.yml)。端口：RTMP 1935、RTSP 8554、WebRTC 8889、HLS 8888、API 9997（仅本机）。

### OBS

每个画面一个 OBS Portable 实例，通过 Browser Source 加载内容页，推流到：

```text
rtmp://<stream-host>:1935/{streamPath}
```

H.264 CBR、1 秒关键帧、`bframes=0`（MediaMTX WebRTC 不支持 B 帧）、x264 `veryfast`/`zerolatency`。具体 `streamEncoder.json` 见 [docs/10-m0-results.md](docs/10-m0-results.md) 和 [docs/09-decisions.md](docs/09-decisions.md)。

### Android

```bash
cd android
./gradlew :tablet:assembleDebug
./gradlew :tv:assembleDebug
./gradlew :tv:assembleTv2    # 第二电视包，包名后缀 .tv2
```

APK 输出在 `android/*/build/outputs/apk/`。电视模块支持 Android 6.0（API 23）；平板模块面向较新 Android。首次启动在应用内设置推流机局域网地址。

## 安全提示

当前为局域网开发骨架，暴露到不可信网络前必须：

1. 复制 `server/.env.example` 为 `server/.env`，替换全部密钥（管理员密码、JWT secret、页面/平板令牌、设备令牌 pepper、MediaMTX API 密码）。
2. 开发默认值未替换时控制服务会打印警告，且 `NODE_ENV=production` 下拒绝启动。
3. 在控制服务前加 HTTPS/WSS；当前 HTTP/WS 不加密。
4. OBS CEF 调试端口只能绑定 `127.0.0.1`，它本身没有认证。
5. 轮换设备令牌；设备令牌以 SHA-256 + pepper 存储，创建时只返回一次。

威胁模型和漏洞上报流程见 [SECURITY.md](SECURITY.md)。

## 文档

- [文档索引](docs/README.md)
- [总体架构](docs/01-architecture.md)
- [具体实现计划](docs/02-implementation-plan.md)
- [统一管理后台与配置中心](docs/03-admin-and-config-center.md)
- [HTTP / WebSocket API](docs/04-api.md)
- [Android 双端设计](docs/05-android-apps.md)
- [M0～M5 验证计划](docs/06-m0-m5-verification.md)
- [部署与运维](docs/07-deployment.md)
- [当前实现状态与待办](docs/08-status-and-roadmap.md)
- [关键决策记录](docs/09-decisions.md)
- [M0 实机验证记录](docs/10-m0-results.md)
- [推流主机容量与选型](docs/11-capacity-sizing.md)
- [常见问题与已踩坑记录](docs/12-troubleshooting.md)

实机截图因包含真实客户画面，未随公开仓库提供。

## 路线图

- 真实电视硬解（小米电视 4A / API 23）、重启和断网恢复
- 5/8/12 路容量与平板解码上限
- 配置 runtime applier（OBS/MediaMTX 自动应用）
- pending 指令在电视重连后自动重放
- 平板预览分页/懒加载
- 后台角色权限、HTTPS/WSS、限流和防重放

## 许可证

MIT，见 [LICENSE](LICENSE)。

OBS、MediaMTX、Fastify、Ant Design、AndroidX Media3、WebRTC 为独立项目，遵循各自许可证；本仓库不打包 OBS 或 MediaMTX 二进制。
