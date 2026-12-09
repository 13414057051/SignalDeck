# 常见问题与已踩坑记录

更新日期：2026-12-09

按“现象 → 原因 → 处理”记录开发和现场已经踩过的坑，避免重复排查。

## 1. 媒体与推流

### 1.1 MediaMTX 建立 WebRTC 后立刻关闭，日志提示 B 帧

- 现象：WebRTC session 建立后立刻断开，日志 `WebRTC doesn't support H264 streams with B-frames`。
- 原因：OBS x264 默认包含 B 帧。
- 处理：OBS 33 在 Profile 下写 `streamEncoder.json`：

```json
{
  "rate_control": "CBR",
  "bitrate": 6000,
  "keyint_sec": 1,
  "preset": "veryfast",
  "tune": "zerolatency",
  "profile": "high",
  "x264opts": "bframes=0"
}
```

重启 OBS 后确认 `keyint=30`、`bframes=0`。

### 1.2 RTMP 路径不一致

- 现象：OBS 推 `rtmp://host:1935/live/screen1`，MediaMTX 里路径变成 `live/screen1`。
- 原因：MediaMTX 把 RTMP app 前缀算进路径。
- 处理：统一使用 `rtmp://host:1935/{streamPath}`，不带 `/live`。

### 1.3 ffmpeg / ffprobe 拉 MediaMTX RTSP 失败

- 现象：ffmpeg 8.0.1 连接 8554 后立即 `Failed reading RTSP data: End of file`，而电视 App（Media3）和 VLC 正常播放。
- 原因：该版本 ffmpeg 的 RTSP 客户端与 MediaMTX 1.22 的握手不兼容（服务端返回异常帧），不是媒体流本身的问题。
- 处理：用 TV App、平板或 VLC 验证 RTSP；不要用 ffmpeg 作为唯一的 RTSP 连通性测试。需要抽帧时改用其他客户端。

### 1.4 第二路 OBS 首次加载停在错误页

- 现象：便携副本首次启动，浏览器源显示错误页，日志 `chrome-error://chromewebdata`；页面地址为纯 HTTP。
- 原因：Chromium 150 可能先尝试 HTTPS 再回退，首次启动偶发不回退。
- 处理：OBS 里右键浏览器源“刷新”，或通过 CDP `Page.navigate` 重新加载；长期可考虑本地反向代理或升级 OBS 版本后再评估。
- 相关：第二实例启动参数、便携配置见 [07-deployment.md](07-deployment.md) 5.1。

## 2. 平板

### 2.1 全屏 WHEP 页面被裁切

- 现象：20:9 手机、16:10 平板上，全屏后 3D 页面上下或左右被切掉。
- 原因：视频视图 `fillMaxSize` 铺满非 16:9 窗口，WebRTC 按填充方式裁切。
- 处理：视频视图固定 `Modifier.aspectRatio(16f / 9f)` 并居中；触控坐标按同一 16:9 区域归一化。

### 2.2 全屏还显示通知栏

- 现象：进入全屏后状态栏/导航栏仍可见。
- 处理：进入全屏时 `WindowInsetsControllerCompat.hide(systemBars())`，退出时恢复。

### 2.3 触控一直显示“发送中”

- 原因一：WebSocket 消息漏了 `type:"touch"`，服务端直接忽略；
- 原因二：回执在 OkHttp 线程更新 Compose 状态，UI 不刷新。
- 处理：消息包裹 `type`；回执切主线程；`move` 回执不更新 UI。

### 2.4 平板打不开后台（Failed to connect 127.0.0.1）

- 原因：默认地址仍是本机回环，局域网设备没有 ADB reverse。
- 处理：默认服务器改为局域网 IP，并提供设置弹窗持久化。

## 3. 电视

### 3.1 TV 黑屏，后台显示在线

- 原因：设备级配置的 RTSP 基地址仍是 `127.0.0.1`，电视拉到的是自己。
- 处理：设备/全局配置改为局域网 IP；电视强制 RTP over TCP。

### 3.2 TV 重启后不恢复画面

- 现象：TV App 重启后停在“等待控制服务下发画面”，后台仍显示旧画面。
- 原因：TV App 不持久化上次画面；服务端 pending 指令暂不自动重放。
- 处理：后台/平板重新下发一次 `play`；自动恢复列在 M4 待办。

### 3.3 手机上的 TV2 报 “software caused connection abort”

- 原因：手机后台进程被 MIUI 冻结、网络切换或控制服务重启，WebSocket 被系统中断；旧版本直接显示原始 SocketException。
- 处理（已实现）：
  - 3 秒自动重连，旧连接不触发重复重连；
  - OkHttp `pingInterval=15s`；
  - 提示改为“连接中断，正在重连…”，恢复后“已连接控制服务”；
  - 前台播放 `FLAG_KEEP_SCREEN_ON`。
- 仍需注意：手机长时间后台运行可能被系统回收，需要前台服务 + 电池白名单；作为电视使用时保持前台。

### 3.4 小米电视 4A 安装失败

- 现象：`INSTALL_FAILED_OLDER_SDK` 或安装按钮不可用。
- 原因：4A（2017）是 Android 6.0（API 23），TV App 原 `minSdk=26`。
- 处理：TV 模块已降到 `minSdk=23`；重新构建 `:tv:assembleDebug` 后的 APK 可安装。

### 3.5 MIUI 安装提示 `INSTALL_FAILED_USER_RESTRICTED`

- 原因：手机锁屏或未允许 USB 安装。
- 处理：解锁并保持亮屏，在手机上确认安装弹窗；或把 APK 推到 `Download` 目录手动安装。

## 4. 后台与配置

### 4.1 后台显示静态/旧数据

- 原因：没有实时数据源。
- 处理：MediaMTX 每 2 秒轮询 `/v3/paths/list` 更新画面状态；`/ws/admin` 推送变化；后台订阅后自动刷新。

### 4.2 概览媒体地址是 127.0.0.1，局域网设备不可用

- 原因：概览读取 `.env`，与实际切流使用的配置中心值不一致。
- 处理：概览统一读取配置中心；检测到 `127.0.0.1`/`localhost` 时显示“仅本机”并支持一键改用当前访问 IP。

### 4.3 改了配置但 OBS/MediaMTX 行为没变

- 原因：runtime applier 未实现，配置中心目前只影响控制服务读取的地址和 App 行为。
- 处理：涉及 OBS/MediaMTX 的参数仍需手动修改并重启对应进程；applier 列在 M1 待办。

### 4.4 电视显示在线但实际没连接

- 原因：服务重启后数据库保留了旧 `online`。
- 处理：服务启动时把所有设备重置为 offline；每 2 秒按心跳超时清理；WS close 立即置离线。

## 5. 设备与安装

### 5.1 同一 deviceId 两个进程互相顶掉

- 原因：模拟器和手机都使用 TV-01。
- 处理：不同设备使用不同 TV 包或不同设备 ID；参考 [05-android-apps.md](05-android-apps.md) 的 TV2 变体。

### 5.2 无线 ADB 端口变化

- 现象：`adb connect IP:端口` 失败。
- 处理：`adb mdns services` 查看当前端口后重连；MIUI 重新开关无线调试后端口会变化。
