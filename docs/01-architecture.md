# 总体架构

## 1. 目标与边界

系统面向局域网，初始场景是多路 3D/网页画面推流到多台 Android TV，一台 Android 平板承担三种职责：

1. 预览所有画面；
2. 把任意画面分配给任意电视；
3. 在预览画面上触控，事件回传到真正的推流内容页。

画面数量不固定为 5，使用动态 N；电视数量使用 M。系统不依赖公网，不引入虚拟 NDI/SRT 矩阵，不做逐路 FFmpeg 换源中继。

## 2. 组件

```mermaid
flowchart LR
  subgraph Host[推流 / 媒体主机]
    OBS1[OBS 1 + Browser Source]
    OBSN[OBS N + Browser Source]
    MTX[MediaMTX]
    CTL[控制与交互服务]
    OBS1 -->|RTMP| MTX
    OBSN -->|RTMP| MTX
    CTL --- MTX
  end

  subgraph Clients[局域网客户端]
    TAB[Android 平板 App]
    TV1[Android TV 1]
    TVM[Android TV M]
    ADMIN[统一管理后台]
  end

  MTX -->|WebRTC/WHEP| TAB
  MTX -->|RTSP / HLS| TV1
  MTX -->|RTSP / HLS| TVM
  TAB <-->|HTTP / WebSocket| CTL
  TV1 <-->|WebSocket / HTTP| CTL
  TVM <-->|WebSocket / HTTP| CTL
  ADMIN <-->|HTTP / WebSocket| CTL
```

### 2.1 媒体平面

- 每个画面一个 OBS Portable 实例；
- 每个 OBS 通过 Browser Source 加载一个内容页；
- OBS 使用 H.264 编码，通过 RTMP 推到 MediaMTX 的独立路径；
- MediaMTX 同时提供 WebRTC、RTSP、HLS 输出；
- 平板使用 WebRTC/WHEP 做多路预览；
- TV 使用 RTSP 单路播放，HLS 作为兼容回退；
- 切换电视画面时只更换播放 URL，不重建媒体服务。

### 2.2 控制平面

控制与交互服务是一个进程，内部包含：

- 管理后台 API 和 JWT 管理认证；
- 画面注册表；
- 设备注册表、在线状态和播放映射；
- 平板触控 API/WS；
- 内容页 WS 路由；
- 电视指令和心跳 WS；
- 配置定义、作用域覆盖、配置版本和审计。

### 2.3 呈现层

- **管理后台**：浏览器访问，负责运维配置，不承担平板实时操作；
- **平板 App**：Kotlin 原生，负责预览、触控、电视切流；
- **电视 App**：Kotlin 原生，负责配对、心跳、播放和重连。

## 3. 身份模型

| ID | 来源 | 稳定性 | 用途 |
|---|---|---|---|
| `screenId` | 管理后台创建 | 稳定，不随排序变化 | 触控目标、播放目标、配置作用域 |
| `streamPath` | 画面创建时生成/填写 | 可改，但需同步 OBS | MediaMTX 路径 |
| `deviceId` | 管理后台创建 | 稳定 | 电视身份、指令目标 |
| `commandId` | 每次下发生成 | 一次性 | 指令幂等和结果追踪 |
| `eventId` | 平板每次触控生成 | 一次性 | 触控去重 |

**规则：设备只认 `screenId`，媒体路径变化不影响设备绑定。**

## 4. 关键数据流

### 4.1 推流

```text
内容页(localhost:8080/pages/...) 
  → OBS Browser Source 采集
  → H.264 编码
  → RTMP rtmp://host:1935/{streamPath}
  → MediaMTX
```

### 4.2 平板预览

```text
MediaMTX screen1..N
  → 小屏卡片：RTSP（低延迟、单个 ExoPlayer）
  → 全屏：WHEP /{streamPath}/whep（原生 WebRTC）
  → 平板按画面建立/释放播放器
  → 播放器视图显示
```

全屏 WHEP 的视频视图固定 16:9 并居中，非 16:9 屏幕留黑边；触控坐标按同一 16:9 有效区域归一化。
平板预览当前为“全部同屏”，分页/懒加载尚未实现，因此 N 较大时每个画面都会建立播放。

### 4.3 平板触控

```text
用户在视频卡片上 pointer down/move/up
  → 计算有效视频区域的归一化 x/y
  → WS /ws/tablet {type:"touch", screenId, x, y}
  → 控制服务按 screenId 查内容页连接
  → 优先 WS /ws/content 推送 touch
  → 页面未接入 WS 时通过 OBS CEF CDP 注入鼠标事件
  → 内容页触发 DOM/3D 事件
  → OBS 采集新像素并编码
  → 平板和电视看到变化
```

归一化坐标必须排除黑边。若视频卡片固定 16:9 且无内黑边，可以直接用 `x/width`、`y/height`；否则按 `videoWidth/videoHeight` 计算有效区域。

OBS Browser Source 没有接入 `/ws/content` 时，控制服务按该画面的 `touch.cdp_port` 连接对应 OBS 实例的 CEF 调试端口，通过 `Input.dispatchMouseEvent` 注入点击/拖动；CDP 端口只绑定 `127.0.0.1`。每个 OBS 实例必须使用唯一端口，例如 screen-1 → 9333、screen-2 → 9334，并在配置中心做画面级覆盖。

### 4.4 电视切流

```mermaid
sequenceDiagram
  participant A as 管理后台/平板
  participant C as 控制服务
  participant D as 电视 App
  participant M as MediaMTX
  A->>C: POST /api/devices/TV-01/commands {type:"play",screenId}
  C->>C: 校验画面、生成 commandId、保存映射
  C-->>A: delivered / pending
  C->>D: WS command {commandId,url}
  D->>D: 停止旧播放
  D->>M: RTSP 拉流
  D-->>C: WS status / command_result
  C-->>A: WS device_changed / 状态查询
```

`delivered=true` 只表示指令已到达电视连接，不表示画面已经成功播放；最终以电视上报的 `status` 和 `command_result` 为准。

## 5. 配置中心架构

配置中心采用三层作用域：

```text
default ──▶ global ──▶ screen/device override
```

- `config_defs` 保存可定义的键、类型、默认值、校验规则、是否敏感、是否需重启；
- `config_overrides` 保存画面/设备级覆盖；
- `config_versions` 保存“全局值 + 覆盖”的不可变快照；
- `audit_logs` 记录配置更新、覆盖、发布、回滚；
- `GET /api/config/effective` 返回合并后的有效值。

当前版本已经实现配置的存储、校验、版本和回滚。**将配置自动应用到 OBS/MediaMTX/App 的 runtime applier 还未完成**，见 [实现状态](08-status-and-roadmap.md)。

## 6. 部署拓扑与端口

```text
千兆局域网
├─ 推流机（建议固定 IP）
│  ├─ N × OBS Portable
│  ├─ MediaMTX
│  └─ 控制与交互服务
├─ 管理 PC / 平板
└─ Android TV × M
```

| 端口 | 服务 | 用途 |
|---:|---|---|
| 1935 | MediaMTX | RTMP 推流 |
| 8554 | MediaMTX | RTSP 播放 |
| 8889 | MediaMTX | WebRTC/WHEP |
| 8888 | MediaMTX | HLS 备用 |
| 8890 | MediaMTX | SRT（预留） |
| 8080 | 控制服务 | 管理后台、REST、WebSocket、内容页 |
| 9997 | MediaMTX API | 仅本机管理时启用 |

## 7. 容量与扩展

### 7.1 带宽粗算

```text
推流上行 ≈ N × 单路码率
观看下行 ≈ 同时观看端数量 × 单路码率
```

例如 N=8，单路 8 Mbps，平板同时看 4 路、5 台电视各看 1 路：

```text
推流：64 Mbps
观看：9 × 8 = 72 Mbps
合计：约 136 Mbps
```

千兆交换机余量充足；瓶颈更可能出现在 GPU 编码器、Browser Source 渲染和平板硬解。

### 7.2 OBS 扩容

| N | 建议 |
|---:|---|
| ≤ 6 | 单推流机 |
| 7～12 | 单高性能推流机或按画面分机 |
| > 12 | 多推流机，统一推送到 MediaMTX |

每个画面一个 OBS 实例，数量增加会线性增加编码和浏览器渲染资源。10 路主机实测基线与推荐配置见 [11-capacity-sizing.md](11-capacity-sizing.md)。

### 7.3 平板预览

- 可见卡片才建立 PeerConnection；
- 不可见卡片释放播放器；
- 记录平板可稳定硬解的最大路数；
- 如果必须全部同屏，增加低分辨率预览转码或降低源分辨率。

## 8. 故障处理

| 故障 | 行为 |
|---|---|
| 内容页 WS 断开 | 页面重连，服务端重新绑定 `screenId` |
| 电视 WS 断开 | 电视重连并上报状态；控制服务标记离线 |
| MediaMTX 重启 | 电视播放器重试 RTSP；OBS 按配置重连 |
| 控制服务重启 | 配置和映射从 SQLite 恢复；平板/电视 3 秒级自动重连 |
| OBS 崩溃 | 启动脚本/守护进程重启对应实例 |
| 平板网络中断 | 停止可见播放器并重试，恢复后刷新 bootstrap |
| 指令离线 | 指令保存为 pending；**当前不会自动重放**，设备上线后需重新下发 |

## 9. 安全边界

- 仅内网可达，禁止直接暴露公网；
- 管理后台使用 JWT，当前为单管理员；
- 设备使用一设备一 token；
- 页面使用独立 page token，避免任意页面注入触控事件；
- 生产环境必须换掉默认密码和全部默认令牌；
- 建议在反代层启用 HTTPS/WSS；局域网也可通过固定 IP + 防火墙限制来源。
