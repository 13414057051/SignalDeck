# M0 实机验证记录

日期：2026-12-08  
阶段：M0 技术验证（进行中）

## 1. 环境

| 项目 | 值 |
|---|---|
| OBS | 33.0.3，Windows |
| OBS 输出 | 1920×1080，30fps，H.264/x264，CBR 6000kbps |
| OBS 编码约束 | `bframes=0`，关键帧 1 秒 |
| MediaMTX | v1.22.1，Windows amd64 |
| 控制服务 | Node.js 22 / Fastify，端口 8080 |
| 平板/手机 | Android 13 真机，通过 ADB 与局域网连接 |
| 手机连接方式 | `adb reverse tcp:8080` + `adb reverse tcp:8554` |

## 2. 已验证结果

> 本节原始实机截图包含真实客户画面和内网信息，公开仓库不包含截图。

### M0-1 媒体链路：通过

- OBS Browser Source 成功加载指定 3D 页面；
- OBS 推流到 `rtmp://127.0.0.1:1935/screen1`；
- MediaMTX 路径 `screen1` 状态为 ready；
- 轨道为 H.264 + AAC；
- RTSP 抽帧能看到实际 3D 页面，不是黑屏；
- WebRTC 会话可以建立并读取 `screen1` 的 H.264 轨道；
- 修复了 OBS H.264 B-frames 导致 MediaMTX WebRTC 关闭的问题。

关键修复：

```text
OBS 33 的高级编码参数实际从 Profile 下的 streamEncoder.json 读取。
写入：
{
  "rate_control": "CBR",
  "bitrate": 6000,
  "keyint_sec": 1,
  "preset": "veryfast",
  "tune": "zerolatency",
  "profile": "high",
  "x264opts": "bframes=0"
}
然后重启 OBS，日志确认 keyint=30、bframes=0。
```

RTSP 抽帧：

（实机截图未随公开仓库提供）

### M0-2 平板控制端：部分通过

- Kotlin 平板 App 已安装到真机并启动；
- App 通过 bootstrap 获取 5 个画面注册项和 5 台电视；
- 手机可通过 ADB reverse 播放 MediaMTX RTSP 实时预览；
- 已实测手机与 PC 同网段时，平板 App 直接使用 `http://<stream-host>:8080` 和 RTSP `<stream-host>:8554` 局域网直连；
- 真机已显示实际 3D 页面；
- 画面卡片点击后进入全屏；全屏复用同一个 ExoPlayer，不重新建立 RTSP 连接；
- 全屏支持单指左键点击/拖动；
- 双指捏合发送滚轮缩放事件；
- 顶部“视角”键可切换为右键，单指拖动对应右键视角调整；
- 电视设备列表可点击并调用切流接口；
- 全屏打开时暂停/释放小屏 PlayView；关闭全屏后恢复；
- 平板已订阅 `/ws/tablet`，后台新增画面后 App 自动从 5 路刷新为 6 路（实测通过）；
- 管理后台订阅 `/ws/admin`，实测可收到 `screens_changed` 事件；
- 画面状态改为每 2 秒读取 MediaMTX 路径，`screen-1` 显示 online，未推流的 screen-2～5 显示 offline；
- 平板触控改走 WebSocket，不再每次移动发 HTTP 请求；
- 全屏增加本地触控圆圈，手指移动即时反馈；
- ExoPlayer 使用 300～600ms 低缓冲配置；
- **单路 WHEP 原生测试已通过**：通过 `http://<stream-host>:8889/screen1/whep` 连接，ICE 状态 `CONNECTED`，实际视频显示；
- **全屏预览已接入 WHEP**：小屏仍 RTSP，点击全屏后创建 WHEP 会话，关闭全屏释放；实测全屏状态 `WHEP / ICE: CONNECTED`。
- 真机（20:9）上全屏 WHEP 页面上下被裁切：视频视图用 `fillMaxSize` 铺满非 16:9 窗口，WebRTC 按填充方式裁切。已改为居中 16:9 视图（`WhepTestActivity` 同步修改），新版 APK 已安装到手机，待解锁复验。
- 全屏已进入沉浸模式，隐藏通知栏/导航栏；默认只显示可拖动浮球，点击浮球展开上/下横幅，上横幅“隐藏”收回。真机已截图验证，见 [平板 App 文档](05-android-apps.md)。

全屏 WHEP 截图：

（实机截图未随公开仓库提供）

WHEP 的首次打开仍有建连等待，后续可对当前画面做预连接。小屏网格尚未切 WHEP。

当前验证的设备是手机而非目标平板；只能说明 RTSP 原生预览和触控发送链路成立，不能替代目标平板的硬解上限结论。

真机截图：

（实机截图未随公开仓库提供）

### M0-3 电视 RTSP：部分通过（控制链路已验证）

TV App 已补齐：

- 启动时初始化并常驻 ExoPlayer；
- 设备 ID/token 配置；
- `/ws/device` 连接、心跳；
- 接收 `play` 指令、切换 RTSP、回传状态。

已用虚拟 TV 验证控制链路：

- TV-01 连接 `/ws/device` 后状态变为 online；
- 后台下发 `play(screen-1)`，响应 `delivered:true`；
- 虚拟 TV 回传 `command_result`，指令状态从 pending 变为 success；
- 设备当前画面更新为 screen-1。

当前 TV 模拟器表现：

- TV App 已安装并连接控制服务，TV-01 显示 online；
- 后台下发 `play(screen-1)` 成功；
- 使用局域网地址 `rtsp://<stream-host>:8554/screen1` 后，TV 模拟器实际显示视频，状态为“播放中”；
- 之前黑屏的原因是 TV-01 的设备级配置仍指向 `127.0.0.1`，不是地址不可达；
- 从电视模拟器测试 `<stream-host>:8080` 和 `<stream-host>:8554`，TCP 均可达。

仍未在真实 Android TV 上验证：

- 目标电视硬解；
- 电视重启、断网、断流恢复。

### M0-4 触控注入：通过（CDP 桥）

已验证：

- 真机点击画面产生归一化 `x/y`；
- 内容页未接入 `/ws/content` 时，控制服务自动改用 OBS CEF CDP；
- `POST /api/tablet/touch` 返回 `transport:"cdp"`；
- 在 3D 页面注入 pointerdown 计数器后，发送一次触控，计数从 0 变为 1；
- OBS CDP 端口只监听 `127.0.0.1:9333`；
- 触控改为 WebSocket 通道后，42 个 down/move/up 回执实测 p50 ≈ 17ms，p95 ≈ 35ms；
- CDP 视口只在连接时读取一次，移动事件不再重复 evaluate；
- 右键事件验证：3D 页面收到 `pointerdown(button=2)` 1 次；
- 滚轮事件验证：3D 页面收到 `wheel` 1 次；
- 三种事件均返回 `transport:"cdp"`。

结论：第三方 3D 页面不需要改代码，也可以通过 CDP 接收平板点击/拖动。每个 OBS 实例需要独立 CDP 端口，并在配置中心设置对应 `touch.cdp_port`。输入链路已经不是主要延迟来源，剩余观感延迟主要来自 RTSP 预览和编码链路。

### M0-5 资源与并发：3 路通过（模拟器），真机待测

测试日期：2026-12-09，局域网模式（PC 与手机同网段）。

测试条件：

| 画面 | 来源 | 规格 |
|---|---|---|
| screen1 | OBS 真实 3D 页面 | 1080p30，H.264，CBR 6000kbps |
| screen2 | FFmpeg `testsrc2` | 1080p30，H.264，4000kbps，GOP 30 |
| screen3 | FFmpeg `testsrc2` | 同为 1080p30，4000kbps |

平板 App 运行在 Android 模拟器（`emulator-5554`），3 张卡片同时显示 LIVE，MediaMTX 对 screen2/screen3 各有 3 个 RTSP reader。

实测：3 路并发同时解码，持续 6 分钟以上无解码错误。

| 指标 | 数值 |
|---|---|
| 解码线程 | 3 个 `MediaCodec_loop` 同时工作，编码器 `c2.goldfish.h264.decoder`（模拟器虚拟解码） |
| 平板 App CPU | 114%～118%（占 4 核 400% 的约 29%） |
| 虚拟解码服务 CPU | 30%～36% |
| SurfaceFlinger CPU | 18%～25% |
| 媒体链路总 CPU | 约 45%～50%（4 核） |
| 内存 PSS | 112 MB（6 分钟后回到 112 MB，期间 GC 峰值 123 MB，无持续增长） |
| 内存 RSS | 约 244 MB |
| logcat 解码错误 | 无 |

3 路同时播放截图：

（实机截图未随公开仓库提供）

限制：模拟器使用 `c2.goldfish` 虚拟解码，CPU 数字不能代表真实平板硬解能力；真机（Xiaomi）当时处于图案锁屏，未能远程启动预览，真机 3 路硬解数据待解锁后补测。

尚未测试：

- 真机平板同时解码 3/5/8 路；
- GPU/温度/掉帧；
- 多路切换和 100 次压力。

## 3. 当前网络与协议决策

当前测试网络为 PC 与手机同网段：

- 控制服务 `http://<stream-host>:8080`、RTSP `rtsp://<stream-host>:8554`、WHEP `http://<stream-host>:8889` 均可直连；
- ADB reverse 仅在调试早期使用，现已被局域网直连取代。

## 4. 下一步

1. 解锁目标平板/手机，补测真机 3 路硬解 CPU/内存/掉帧/温度；
2. M0-2：在目标平板测试 5 路同时预览，确认 RTSP/WHEP 上限；
3. M0-5：测试 5/8/12 路推流与平板解码上限；
4. M0-3：真实 Android TV 硬解、重启、断网、断流恢复；
5. 为第 2～N 个 OBS 实例配置不同 CDP 端口和 `touch.cdp_port`（screen2/9334 已完成，见第 5 节）；
6. 全屏 WHEP 预连接，减少首次进入等待；WHEP 失败回退 RTSP。

## 5. 2026-12-09 第二轮验证（后台、平板 UI、第二路推流、TV2）

### 5.1 管理后台

- 新增“指令记录”页和 `GET /api/commands`：时间、设备、指令、目标、状态、送达/执行时间，支持设备/状态筛选；电视回执后 `/ws/admin` 推送 `command_changed`，页面自动刷新；
- 运行概览的媒体地址改为读取配置中心，与设备实际切流地址一致；检测到 `127.0.0.1` 时显示“仅本机”，一键写入当前访问 IP。实测点击后 RTMP/WHEP/RTSP/HLS 全部变为当前访问 IP，告警消失；
- 电视设备页增加“在线 / 全部 / 离线”分段视图，实测行数分别为 1 / 5 / 4；
- 画面管理“地址”弹层补齐 OBS 推流地址与协议标签。

### 5.2 平板全屏

- 16:9 居中修复：20:9 手机上页面不再上下裁切，两侧留黑边，触控坐标一致；
- 沉浸模式：全屏隐藏通知栏/导航栏，退出恢复；
- 浮球 + 横幅：默认只显示可拖动浮球“控”，点击展开上、下横幅，上横幅“隐藏”收回；
- 真机截图因包含真实客户画面，未随公开仓库提供。

### 5.3 第二路推流（screen2）

- 复制 OBS 便携目录作为第二实例，加载一个第三方 3D demo 页面，推流 `rtmp://127.0.0.1:1935/screen2`；
- 启动参数 `--portable --startstreaming --remote-debugging-port=9334 --remote-allow-origins=*`；
- screen-2 的 `touch.cdp_port` 覆盖为 9334；
- MediaMTX `screen2` ready，后台画面状态 2 路在线；
- TV-01 切到 screen-2 实际播放第三方 3D 页面（截图因含真实客户画面，未随公开仓库提供）；
- 已知问题：CEF 150 首次加载纯 HTTP 页面可能先尝试 HTTPS 停在错误页，手动刷新后正常，见 [12-troubleshooting.md](12-troubleshooting.md)。

### 5.4 TV2 变体与电视端可靠性

- 新增 TV2 变体：包名 `com.multiscreen.tv.tv2`，默认 `TV-02/tv-2-token`，应用名“多屏电视终端 2”，已安装到测试手机并与模拟器 TV-01 共存；
- 电视端断线 3 秒自动重连；OkHttp ping 15s；前台播放保持屏幕常亮；
- 断线提示改为“连接中断，正在重连…”，恢复后“已连接控制服务”，不再显示原始 `software caused connection abort`；
- 实测：控制服务重启后，TV2 在后台也自动回到 online；
- TV 模块 `minSdk` 降到 23，兼容 Android 6.0 的小米电视 4A；4A 真机尚未验证。

### 5.5 本轮仍未完成

- 真实电视（含 4A）硬解、重启、断网/断流恢复；
- 平板真机 5/8/12 路与最大同屏路数；
- pending 指令自动重放、TV 重启自动恢复上次画面；
- 配置 runtime applier、多 OBS 批量编排。
