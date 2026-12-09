# Android 双端设计

## 1. 模块

```text
android/
├─ shared/    Kotlin 数据模型、ServerConfig、URL 构造
├─ tablet/    平板 App（Jetpack Compose）
└─ tv/        Android TV App（Compose + Media3 ExoPlayer）
```

统一 Kotlin、Kotlin DSL、JDK 17 target、compileSdk 35；minSdk：平板 26，电视 23。

## 2. Shared 模块

当前提供：

- `ScreenDto`、`DeviceDto`、`TabletBootstrapDto`；
- `TouchEvent`、`PlayRequest`、`PlayResult`；
- `DeviceCommand`、`DeviceCommandEnvelope`；
- `ServerConfig`：HTTP/WS/内容页/播放 URL 构造。

后续必须补：

- OkHttp/WebSocket 重连状态机；
- `ControlService` 接口，封装 bootstrap、切流、触控；
- 统一错误模型和日志；
- token 本地加密存储；
- `screenId`/`deviceId` 校验。

`ServerConfig` 中的 `webrtcBase`、`rtspBase` 应该来自服务器有效配置，而不是写死在 App 中。

## 3. 平板 App

### 3.1 当前实现（M0 真机）

- Compose 横屏双栏：左侧动态预览网格，右侧电视控制列表；
- 从 `/api/tablet/bootstrap` 读取动态画面/设备；
- 原生 Media3/ExoPlayer 播放 MediaMTX RTSP 预览；
- **小屏卡片只用于预览，点击进入全屏；全屏改为新建 WHEP 会话，原 RTSP 预览释放**；
- **全屏单指拖动发送左键事件，双指捏合发送滚轮缩放，顶部“视角”键切换后单指拖动发送右键事件**；
- **全屏默认只显示可拖动的浮动球**：点击浮球才展开上、下横幅；上横幅“隐藏”按钮收回横幅，恢复浮球；
- 坐标按有效视频区域归一化，通过 WebSocket `/ws/tablet` 发送，服务端按顺序注入内容页；
- 电视设备点击后调用 `/api/tablet/devices/{id}/play`；
- 设置弹窗配置控制服务地址和平板令牌；
- 已在 Xiaomi 真机运行。

全屏实机截图因包含真实客户画面，未随公开仓库提供。

验证结果：小屏点击后约 2 秒内显示全屏 3D 画面；顶部显示“退出全屏”、画面名称和触控投递状态，底部显示操作提示。触控请求可到达控制服务；由于第三方 3D 页面未接入 `/ws/content`，当前返回“触控已发出，但内容页未接入通道”。

小屏预览仍使用 RTSP；全屏预览已切换为原生 WHEP。实测状态 `WHEP / ICE: CONNECTED`，视频正常显示。WHEP 会话在进入全屏时建立，关闭全屏时释放；后续可以继续加预连接以减少首次打开等待。

全屏视频视图固定为 16:9 并居中（`Modifier.aspectRatio(16f / 9f)`）。之前用 `fillMaxSize` 铺满窗口，在 20:9 手机、16:10 平板上 WebRTC 会按填充方式裁切画面，导致页面显示不全；现在非 16:9 屏幕会留黑边，页面完整显示，触控坐标也按同一 16:9 区域归一化。

全屏进入沉浸模式：隐藏状态栏/通知栏和导航栏，下滑可临时呼出；退出全屏自动恢复。默认只显示可拖动的浮动球（“控”），点击浮球展开上、下横幅；上横幅“隐藏”按钮收回横幅。

真机全屏默认状态（仅浮球，无通知栏）与点击浮球后的横幅状态截图，均未随公开仓库提供。

当前未完成：

- 多路预览全部切 WHEP；
- 5 路同时预览的硬解上限；
- 多指拖动和复杂触控；
- 全屏 kiosk、开机自启；
- token 加密存储。

### 3.2 目标结构

```text
TabletApp
├─ App Shell
│  ├─ 服务器地址配置
│  ├─ 平板 token
│  ├─ 全屏/常亮
│  └─ 网络状态
├─ BootstrapRepository
│  ├─ GET /api/tablet/bootstrap
│  └─ 缓存画面/设备/配置
├─ PreviewGrid
│  ├─ 动态分页
│  ├─ LazyVerticalGrid
│  ├─ 可见卡片建立 PeerConnection
│  └─ 不可见卡片 release
├─ Player

├─ WHEP session manager
│  ├─ POST /{streamPath}/whep
│  ├─ setRemoteDescription
│  ├─ ICE 完成
│  └─ SurfaceViewRenderer
├─ TouchLayer
│  ├─ pointerInput
│  ├─ 视频有效区域计算
│  ├─ 归一化
│  └─ WebSocket 节流发送
└─ TvControl
   ├─ 设备列表
   ├─ 当前画面
   └─ POST /api/tablet/devices/{id}/play
```

### 3.3 多路播放

每个可见画面一个 `PeerConnection`，不要复用同一个 PeerConnection 拉多路不同流。

建议：

- `remember` 与 `DisposableEffect` 管理播放器生命周期；
- 卡片滑出屏幕后 `close()`；
- 同时播放路数由 `preview.max_simultaneous` 限制；
- 记录每路 `onFrameResolutionChanged` 和丢帧；
- 失败时显示“重连中”，不要静默黑屏。

### 3.4 触控坐标

推荐每个卡片固定 16:9，视频区域本身就是有效画面：

```kotlin
val x = (offset.x / size.width).coerceIn(0f, 1f).toDouble()
val y = (offset.y / size.height).coerceIn(0f, 1f).toDouble()
```

如果有黑边：

```text
videoAspect = videoWidth / videoHeight
viewAspect  = viewWidth / viewHeight
if videoAspect > viewAspect:
  contentH = viewWidth / videoAspect
  contentW = viewWidth
  offsetY = (viewHeight - contentH) / 2
  offsetX = 0
else:
  contentW = viewHeight * videoAspect
  contentH = viewHeight
  offsetX = (viewWidth - contentW) / 2
  offsetY = 0
```

事件发送：

```kotlin
TouchEvent(
  screenId = screen.id,
  eventId = UUID.randomUUID().toString(),
  action = "down",
  x = x,
  y = y,
  pointerId = pointerId,
)
```

拖动节流 `touch.max_events_per_sec`；点击不节流但需要 `eventId` 去重。

### 3.5 电视控制

- 进页面加载 `/api/tablet/bootstrap`；
- 设备卡片显示在线、当前画面；
- 选择画面后调用 `/api/tablet/devices/{id}/play`；
- 显示“指令已下发”和“电视已确认”两个阶段；
- 断线时缓存待发送操作，但不要无限重试。

## 4. Android TV App

### 4.1 当前实现

- Compose TV 外壳；
- Media3 ExoPlayer + RTSP 扩展；
- **ExoPlayer 在 Activity 启动时初始化并由 Activity 持有，启动后常驻等待控制指令**；
- 设备设置弹窗：控制服务地址、deviceId、deviceToken；
- 自动连接 `/ws/device`；
- 接收 `play(screenId,url)` 指令，仅替换 MediaItem 和 prepare，不重建播放器；
- 上报心跳、播放状态和 `command_result`；
- 设置页可修改设备身份后重新连接。

尚未完成：

- 真实 Android TV 上的完整验收；
- 开机自启、断电恢复；
- 断流后的指数退避重连；
- `open_page` 的页面打开实现；
- TV 端全屏 kiosk 与遥控器焦点策略。

### 4.2 目标结构

```text
TvApp
├─ BootReceiver          开机启动
├─ DeviceSession
│  ├─ 读取 deviceId/token
│  ├─ WS /ws/device
│  ├─ heartbeat
│  └─ status
├─ PlayerScreen
│  ├─ ExoPlayer RTSP
│  ├─ HLS fallback
│  ├─ 全屏/常亮
│  └─ reconnect
└─ CommandHandler
   ├─ play
   ├─ stop
   ├─ open_page
   └─ restart
```

### 4.3 播放选型

首选 `Media3 ExoPlayer + RTSP`：

```kotlin
val player = ExoPlayer.Builder(context).build()
player.setMediaItem(MediaItem.fromUri("rtsp://server:8554/screen1"))
player.prepare()
player.play()
```

RTSP over TCP 优先，避免局域网 UDP 丢包造成花屏。若目标电视 RTSP 兼容性差，M0 对比 libVLC，切换成本只影响播放器封装层。

### 4.4 心跳和状态

- 连接后发送 `heartbeat`；
- 每 10～15 秒一次；
- OkHttp `pingInterval=15s` 检测半开连接；
- 播放开始/失败/切换时发送 `status`；
- 执行命令后发送 `command_result`；
- 断线 3 秒自动重连，旧连接不会触发重复重连；
- 断线时界面显示“连接中断，正在重连…”，恢复后显示“已连接控制服务”，不再直接暴露底层 SocketException 文案；
- 前台播放时 `FLAG_KEEP_SCREEN_ON`，避免息屏触发 Doze 断开连接；
- 服务端以 WS close + 心跳超时标记离线。

手机作为第二台电视（tv2 变体）时，MIUI 等系统仍可能回收后台进程；需要后台常驻时应改为前台服务并加入电池白名单。

### 4.5 开机自启

需要 `BOOT_COMPLETED` 广播接收器和前台/全屏 Activity。Android TV 厂商可能限制后台启动，M4 在目标电视上逐台验证；必要时提供“开机引导页”作为兜底。

## 5. 构建

Android Studio 打开 `android/` 目录，或在 `android/` 下执行：

```bash
./gradlew :tablet:assembleDebug
./gradlew :tv:assembleDebug
```

Windows：

```bat
gradlew.bat :tablet:assembleDebug
gradlew.bat :tv:assembleDebug
```

当前开发机已验证构建通过，产物：

```text
android/tablet/build/outputs/apk/debug/tablet-debug.apk
android/tv/build/outputs/apk/debug/tv-debug.apk
android/tv/build/outputs/apk/tv2/tv-tv2.apk
```

模块 minSdk：平板 26；电视 23（兼容 Android 6.0 的小米电视 4A 等老设备）。

### 5.1 多台电视/第二台设备（tv2 变体）

默认 TV App 包名 `com.multiscreen.tv`，内置默认设备 ID `TV-01`、令牌 `tv-1-token`。
同一台手机/平板上再装一台电视时，使用 `tv2` 变体：包名 `com.multiscreen.tv.tv2`，
默认 `TV-02` / `tv-2-token`，应用名“多屏电视终端 2”，可与默认包共存。

```bat
gradlew.bat :tv:assembleTv2
adb install -r android\tv\build\outputs\apk\tv2\tv-tv2.apk
adb shell am start -n com.multiscreen.tv.tv2/com.multiscreen.tv.MainActivity
```

注意：同一 `deviceId` 只能有一个进程在线，否则两个连接会互相顶掉；不同设备请使用不同包或不同设备 ID。

`local.properties` 需要指向本机 Android SDK。仓库中的 `local.properties` 仅适用于当前开发机，提交前应保留为忽略文件。

## 6. M0/M3/M4 完成边界

| 阶段 | 平板 | 电视 |
|---|---|---|
| M0 | 坐标、1～N 路 WebRTC 验证 | RTSP 硬解、重连验证 |
| M3 | 动态列表、预览、触控、切流 | 无 |
| M4 | 无 | 配对、心跳、指令、自启 |
| M5 | 5/8/12 路联调 | 100 次切流、24h 稳定性 |

**当前代码不宣称已完成上述阶段，只是工程入口。**
