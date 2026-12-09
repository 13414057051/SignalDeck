# 部署与运维

## 1. 部署前提

- Windows 推流主机（也可拆成媒体机 + 推流机）；
- Node.js 22+；
- MediaMTX 可执行文件；
- OBS Studio Portable；
- 固定 IP；
- 千兆交换机，电视优先有线；
- 5 台电视是初始演示规模，实际使用 N/M。

## 2. 安装目录建议

```text
C:\screen-control\
├─ app\               本项目
├─ mediamtx\          MediaMTX
└─ obs\
   ├─ screen1\
   ├─ screen2\
   └─ ...
```

`deploy/system.json` 中的路径可以按本机调整，不要提交到 Git。

## 3. 控制服务

```bash
cd <project>
npm install
npm run build
```

复制环境变量：

```bash
copy server\.env.example server\.env
```

修改：

```dotenv
PORT=8080
ADMIN_USERNAME=admin
ADMIN_PASSWORD=<强密码>
JWT_SECRET=<长随机字符串>
PAGE_TOKEN=<页面令牌>
TABLET_TOKEN=<平板令牌>
DEVICE_TOKEN_PEPPER=<长随机字符串>
DATA_DIR=./data
```

启动：

```bash
npm run start
```

验证：

```text
http://127.0.0.1:8080/api/health
http://127.0.0.1:8080/admin/
```

生产建议把控制服务注册为 Windows 服务，工具可选 NSSM 或任务计划程序。

## 4. MediaMTX

1. 下载 MediaMTX；
2. 使用 `deploy/mediamtx/mediamtx.yml`；
3. 修改需监听的地址和端口；
4. 启动：

```powershell
.\mediamtx.exe .\mediamtx.yml
```

5. 验证：

```text
rtmp://<host>:1935/screen1
http://<host>:8889/screen1          WebRTC
rtsp://<host>:8554/screen1          RTSP
http://<host>:8888/screen1/index.m3u8
```

注意：

- MediaMTX 只接收/分发，不转码；
- 动态路径由 `all_others` 接收；
- 生产环境应限制 MediaMTX API 仅本机访问；
- 若要跨网段，需要额外配置网络和鉴权，不要在公网裸露。

## 5. OBS

每个画面一个 Portable 目录：

```text
OBS-Portable-1\
OBS-Portable-2\
...
```

每个实例配置：

1. Browser Source：`http://127.0.0.1:8080/pages/screen.html?screenId=screen-1&token=<page-token>`；
2. 分辨率 1920×1080；
3. 帧率 30 或 60；
4. H.264 硬件编码；
5. 码率 6～10 Mbps；
6. 关键帧间隔 1 秒；
7. 推流地址：`rtmp://<host>:1935/screenN`；
8. 启动参数增加唯一 CDP 端口，例如 `--remote-debugging-port=9331 --remote-allow-origins=*`。

对应画面在配置中心增加覆盖：

```json
{
  "scopeType": "screen",
  "scopeId": "screen-1",
  "key": "touch.cdp_port",
  "value": "9331"
}
```

这样即使 OBS Browser Source 没有接入 `/ws/content`，控制服务也能通过 CDP 注入平板触控。每个 OBS 实例的端口必须唯一。

建议启用 `--startstreaming`，并使用独立配置目录避免 OBS 多实例/CEF 冲突。

### 5.1 第二路实例实测方法（screen2）

1. 复制整个 OBS 安装目录，例如 `OBS-Studio-...-2`；
2. 在新目录创建便携配置 `config\obs-studio\`：复制 `basic.ini`、`streamEncoder.json`、场景 JSON，把 `service.json` 的 key 改为 `screen2`，浏览器源 URL 改为目标页面；
3. 启动：

```bat
obs64.exe --portable --startstreaming --remote-debugging-port=9334 --remote-allow-origins=* --minimize-to-tray
```

4. 配置中心给 `screen-2` 增加覆盖 `touch.cdp_port=9334`；
5. MediaMTX 路径 `screen2` 变为 ready 后，后台画面状态自动上线。

注意：Chromium 150 起对纯 HTTP 页面可能先尝试 HTTPS 再回退，首次启动偶发停在错误页；此时在 OBS 里右键浏览器源“刷新”一次，或通过 CDP `Page.navigate` 重新加载即可。页面实测为 Three.js 数字孪生场景，1080p30 推流正常。

## 6. 一键启动

复制配置模板：

```powershell
Copy-Item deploy\system.example.json deploy\system.json
```

修改：

- `mediaMtxExe`
- `mediaMtxConfig`
- `obsInstances[].exe`
- `obsInstances[].workingDirectory`
- `controlArgs`

启动：

```powershell
powershell -ExecutionPolicy Bypass -File deploy\scripts\start-all.ps1
```

停止：

```powershell
powershell -ExecutionPolicy Bypass -File deploy\scripts\stop-all.ps1
```

PID 和日志目录：

```text
deploy/.runtime/pids.json
deploy/.runtime/logs/
```

## 7. 端口与防火墙

| 端口 | 协议 | 来源 | 说明 |
|---:|---|---|---|
| 8080 | TCP | 管理 PC、平板、电视、推流机 | 控制服务/后台/页面 |
| 1935 | TCP | OBS 推流机 | MediaMTX RTMP |
| 8554 | TCP | 电视 | RTSP |
| 8889 | TCP/UDP | 平板 | WebRTC/WHEP |
| 8888 | TCP | 兼容客户端 | HLS |
| 8890 | UDP | 预留 | SRT |
| 9997 | TCP | 仅本机 | MediaMTX API |
| 933x | TCP | 仅本机 | OBS CEF CDP（每实例唯一） |

平板 WebRTC 通常需要 UDP 可通；若网络策略复杂，M0/M1 先验证 ICE 连接。

## 8. 进程数量

```text
推流机：
  N × OBS
  1 × MediaMTX
  1 × 控制服务
= N + 2
```

初始 N=5 时为 7 个进程。增加画面时增加对应 OBS 和 MediaMTX path，不增加控制服务实例。

## 9. 日常运维

### 启停

- 先停控制服务，再停 MediaMTX，最后停 OBS；
- 或直接用 `stop-all.ps1`；
- 重启后检查 `/api/health` 和各画面状态。

### 日志

- 控制服务：控制台或重定向日志；
- MediaMTX：stdout 或 `mediamtx.log`；
- OBS：OBS 日志目录；
- Android：`adb logcat`。

### 备份

必须备份：

```text
server/data/control.db
server/.env
deploy/system.json
deploy/mediamtx/mediamtx.yml
```

SQLite WAL 模式下备份时同时复制 `-wal`/`-shm` 或使用 SQLite `.backup`。

### 升级

1. 备份数据库和配置；
2. 构建新版本；
3. 停止服务；
4. 替换 `server/dist`、`admin/dist`；
5. 启动；
6. 验证登录、画面、设备、配置版本。

## 10. 安全清单

- [ ] 修改默认管理员密码；
- [ ] 修改 `JWT_SECRET`；
- [ ] 修改 `PAGE_TOKEN`；
- [ ] 修改 `TABLET_TOKEN`；
- [ ] 修改 `DEVICE_TOKEN_PEPPER`；
- [ ] MediaMTX API 只绑本机；
- [ ] 不上公网；
- [ ] 使用防火墙限制 8080/1935/8554/8889 来源；
- [ ] 固定 IP；
- [ ] 备份数据库；
- [ ] 更换遗失设备 token。
