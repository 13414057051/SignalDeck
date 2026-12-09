import { useEffect, useState } from "react";
import { App, Button, Spin, Table, Tag, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { api } from "../api";
import { useAdminEvents } from "../useAdminEvents";
import type { AuditLog, DashboardData } from "../types";

const { Text } = Typography;

function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

interface SignalNodeProps {
  index: string;
  label: string;
  value: string;
  unit?: string;
  detail: string;
  live?: boolean;
}

function SignalNode({ index, label, value, unit, detail, live = true }: SignalNodeProps) {
  return (
    <div className="signal-node">
      <div className="signal-node-top">
        <span className="signal-index">{index}</span>
        <span className={`tally ${live ? "is-live" : "is-idle"}`}>
          <i />
          {live ? "LIVE" : "IDLE"}
        </span>
      </div>
      <div className="signal-node-label">{label}</div>
      <div className="signal-node-value">
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      <div className="signal-node-detail">{detail}</div>
    </div>
  );
}

export default function DashboardPage() {
  const { message } = App.useApp();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [fixing, setFixing] = useState(false);
  const lanHost = window.location.hostname;
  const selfIsLocal = lanHost === "127.0.0.1" || lanHost === "localhost";

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      setData(await api<DashboardData>("/api/dashboard"));
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const isLocalUrl = (url?: string) =>
    Boolean(url && (url.includes("127.0.0.1") || url.includes("localhost")));

  const applyLanHost = async () => {
    if (!data) return;
    setFixing(true);
    try {
      const replaceHost = (value: string) =>
        value.replace("127.0.0.1", lanHost).replace("localhost", lanHost);
      await api("/api/config", {
        method: "PUT",
        body: JSON.stringify({
          updates: [
            { key: "media.rtmp_base_url", value: replaceHost(data.media.rtmpBase) },
            { key: "media.webrtc_base_url", value: replaceHost(data.media.webrtcBase) },
            { key: "media.rtsp_base_url", value: replaceHost(data.media.rtspBase) },
            { key: "media.hls_base_url", value: replaceHost(data.media.hlsBase) },
          ],
        }),
      });
      message.success(`媒体地址已切换为 ${lanHost}`);
      await load();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setFixing(false);
    }
  };

  useAdminEvents(() => void load(true));

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(true), 10000);
    return () => window.clearInterval(timer);
  }, []);

  if (loading && !data) {
    return (
      <div className="page">
        <div className="loading-state">
          <Spin size="large" />
          <span className="mono">SYNCING TELEMETRY…</span>
        </div>
      </div>
    );
  }

  const mediaValues = data
    ? [data.media.rtmpBase, data.media.webrtcBase, data.media.rtspBase, data.media.hlsBase]
    : [];
  const hasLocalMedia = mediaValues.some(isLocalUrl);

  const auditColumns = [    {
      title: "TIME",
      dataIndex: "created_at",
      width: 170,
      render: (value: string) => <span className="mono ledger-time">{formatTime(value)}</span>,
    },
    {
      title: "ACTOR",
      dataIndex: "actor",
      width: 100,
      render: (value: string) => <span className="mono">{value.toUpperCase()}</span>,
    },
    {
      title: "EVENT",
      dataIndex: "action",
      width: 150,
      render: (value: string) => <Tag className="event-tag">{value}</Tag>,
    },
    {
      title: "TARGET",
      render: (_: unknown, row: AuditLog) => (
        <span className="mono">
          {row.target_type}:{row.target_id || "—"}
        </span>
      ),
    },
  ];

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="eyebrow">MULTI SCREEN / OPERATIONS</div>
          <h1 className="page-title">运行概览</h1>
          <p className="page-desc">画面、终端和配置链路的集中状态面板</p>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => void load()}>
          刷新数据
        </Button>
      </div>

      <section className="signal-board panel-enter">
        <header className="signal-board-head">
          <div>
            <div className="eyebrow">SIGNAL ROUTE / LIVE TOPOLOGY</div>
            <h2>OBS 源 → 媒体核心 → 显示终端</h2>
          </div>
          <div className="signal-board-meta">
            <span className={`tally ${data?.screensOnline ? "is-live" : "is-idle"}`}>
              <i />
              {data?.screensOnline ? "SYSTEM NOMINAL" : "NO LIVE SOURCE"}
            </span>
            <span className="mono">
              CONFIG / {data?.configVersion ? `v${data.configVersion.version}` : "UNPUBLISHED"}
            </span>
            <span className="mono">
              LIVE / {data?.screensOnline ?? 0} · REGISTERED / {data?.screensTotal ?? 0}
            </span>
          </div>
        </header>

        <div className="signal-chain">
          <SignalNode
            index="01"
            label="SOURCE BUS"
            value={String(data?.screensOnline ?? 0)}
            unit="路"
            detail={`${data?.screensTotal ?? 0} 个注册画面 · ${data?.realtime.contentScreens ?? 0} 个内容页接入触控`}
            live={Boolean(data?.screensOnline)}
          />
          <div className="signal-link" aria-hidden="true">
            <span>RTMP</span>
            <div className="signal-line">
              <i />
            </div>
            <span>INGEST</span>
          </div>
          <SignalNode
            index="02"
            label="MEDIA CORE"
            value="MTX"
            detail="单进程分发 / WebRTC · RTSP · HLS"
            live
          />
          <div className="signal-link" aria-hidden="true">
            <span>WEBRTC</span>
            <div className="signal-line">
              <i />
            </div>
            <span>RTSP</span>
          </div>
          <SignalNode
            index="03"
            label="DISPLAY FLEET"
            value={String(data?.onlineDevices ?? 0)}
            unit={`/ ${data?.devices ?? 0}`}
            detail={`${data?.realtime.deviceConnections ?? 0} 条电视长连接`}
            live={Boolean(data?.onlineDevices)}
          />
        </div>

        <footer className="signal-board-foot">
          <span>
            <em>RTMP</em>
            <code>{data?.media.rtmpBase}</code>
          </span>
          <span>
            <em>WEBRTC</em>
            <code>{data?.media.webrtcBase}</code>
          </span>
          <span>
            <em>RTSP</em>
            <code>{data?.media.rtspBase}</code>
          </span>
        </footer>
      </section>

      <div className="dashboard-grid">
        <section className="instrument-panel ledger-panel">
          <header className="panel-head">
            <div>
              <div className="eyebrow">OPERATIONS / RECENT</div>
              <h3>最近操作</h3>
            </div>
            <span className="mono panel-note">ALL CHANGES AUDITED</span>
          </header>
          <Table
            rowKey="id"
            size="small"
            pagination={false}
            dataSource={data?.recentAudit ?? []}
            columns={auditColumns}
            locale={{ emptyText: "暂无操作记录" }}
          />
        </section>

        <div className="dashboard-side">
          <section className="instrument-panel terminal-panel">
            <header className="panel-head">
              <div>
                <div className="eyebrow">MEDIA / ENDPOINTS</div>
                <h3>媒体地址</h3>
              </div>
            </header>
            <div className="endpoint-list">
              {hasLocalMedia ? (
                <div className="media-warning">
                  <span>媒体地址是仅本机地址，局域网电视/平板无法访问。</span>
                  <Button
                    size="small"
                    type="primary"
                    loading={fixing}
                    disabled={selfIsLocal}
                    onClick={() => void applyLanHost()}
                  >
                    {selfIsLocal ? "请用局域网 IP 访问后台" : `改用 ${lanHost}`}
                  </Button>
                </div>
              ) : null}
              {[
                ["RTMP", data?.media.rtmpBase],
                ["WEBRTC", data?.media.webrtcBase],
                ["RTSP", data?.media.rtspBase],
                ["HLS", data?.media.hlsBase],
              ].map(([protocol, url]) => (
                <div className="endpoint-row" key={protocol}>
                  <span className="endpoint-protocol">{protocol}</span>
                  <Text copyable className="mono endpoint-url">
                    {url ?? "—"}
                  </Text>
                  {isLocalUrl(url) ? <Tag color="gold">仅本机</Tag> : null}
                </div>
              ))}
            </div>
          </section>

          <section className="instrument-panel link-panel">
            <header className="panel-head">
              <div>
                <div className="eyebrow">CONTROL / LINKS</div>
                <h3>实时连接</h3>
              </div>
            </header>
            <div className="link-grid">
              <div className="link-readout">
                <span>电视</span>
                <strong>{data?.realtime.deviceConnections ?? 0}</strong>
              </div>
              <div className="link-readout">
                <span>平板</span>
                <strong>{data?.realtime.tabletConnections ?? 0}</strong>
              </div>
              <div className="link-readout">
                <span>内容页</span>
                <strong>{data?.realtime.contentScreens ?? 0}</strong>
              </div>
            </div>
            <div className="signal-meter" aria-hidden="true">
              {Array.from({ length: 18 }).map((_, index) => (
                <i
                  key={index}
                  className={
                    index <
                    Math.min(
                      18,
                      (data?.realtime.contentScreens ?? 0) +
                        (data?.realtime.deviceConnections ?? 0) +
                        (data?.realtime.tabletConnections ?? 0),
                    )
                      ? "on"
                      : ""
                  }
                />
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
