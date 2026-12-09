import { useEffect, useMemo, useState } from "react";
import { App, Button, Select, Space, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ReloadOutlined } from "@ant-design/icons";
import { api } from "../api";
import { useAdminEvents } from "../useAdminEvents";
import type { CommandRecord, Device } from "../types";

const { Text } = Typography;

const typeLabels: Record<string, string> = {
  play: "切流",
  restart: "重启 App",
  open_page: "打开页面",
  stop: "停止播放",
};

const statusMeta: Record<string, { label: string; color: string }> = {
  pending: { label: "排队中", color: "gold" },
  delivered: { label: "已送达", color: "blue" },
  success: { label: "执行成功", color: "green" },
  failed: { label: "执行失败", color: "red" },
};

function formatTime(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function payloadSummary(command: CommandRecord): string {
  try {
    const payload = JSON.parse(command.payload) as {
      screenId?: string;
      url?: string;
    };
    if (payload.screenId) return payload.screenId;
    if (payload.url) return payload.url;
  } catch {
    // Older rows may not carry JSON payloads.
  }
  return "—";
}

export default function CommandsPage() {
  const { message } = App.useApp();
  const [items, setItems] = useState<CommandRecord[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [deviceId, setDeviceId] = useState<string>();
  const [status, setStatus] = useState<string>();

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const query = new URLSearchParams();
      if (deviceId) query.set("deviceId", deviceId);
      if (status) query.set("status", status);
      query.set("limit", "200");
      setItems(await api<CommandRecord[]>(`/api/commands?${query.toString()}`));
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const loadDevices = async () => {
    try {
      setDevices(await api<Device[]>("/api/devices"));
    } catch {
      // Keep the filter usable even when the device list cannot refresh.
    }
  };

  useAdminEvents(() => void load(true));

  useEffect(() => {
    void loadDevices();
  }, []);

  useEffect(() => {
    void load();
  }, [deviceId, status]);

  const columns: ColumnsType<CommandRecord> = [
    {
      title: "时间",
      dataIndex: "createdAt",
      width: 180,
      render: (value: string) => <span className="mono">{formatTime(value)}</span>,
    },
    {
      title: "设备",
      key: "device",
      width: 200,
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Text>{row.deviceName ?? row.deviceId}</Text>
          <Text type="secondary" className="mono" style={{ fontSize: 11 }}>
            {row.deviceId}
          </Text>
        </Space>
      ),
    },
    {
      title: "指令",
      dataIndex: "type",
      width: 110,
      render: (value: string) => typeLabels[value] ?? value,
    },
    {
      title: "目标",
      key: "target",
      render: (_, row) => <Text className="mono">{payloadSummary(row)}</Text>,
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 110,
      render: (value: string) => {
        const meta = statusMeta[value] ?? { label: value, color: "default" };
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    {
      title: "送达时间",
      dataIndex: "deliveredAt",
      width: 180,
      render: (value: string | null) => (
        <span className="mono" style={{ color: "#8298b8" }}>
          {formatTime(value)}
        </span>
      ),
    },
    {
      title: "执行时间",
      dataIndex: "executedAt",
      width: 180,
      render: (value: string | null) => (
        <span className="mono" style={{ color: "#8298b8" }}>
          {formatTime(value)}
        </span>
      ),
    },
  ];

  const onlineDevices = useMemo(
    () => devices.filter((device) => device.status === "online").length,
    [devices],
  );

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="eyebrow">CONTROL / COMMAND LEDGER</div>
          <h1 className="page-title">指令记录</h1>
          <p className="page-desc">
            切流、重启等指令的下发与执行结果。{onlineDevices} / {devices.length} 台电视在线；
            排队中的指令会在设备上线后由设备端拉取执行。
          </p>
        </div>
        <Space>
          <Select
            allowClear
            placeholder="全部设备"
            style={{ width: 180 }}
            value={deviceId}
            onChange={setDeviceId}
            options={devices.map((device) => ({
              label: `${device.name} (${device.id})`,
              value: device.id,
            }))}
          />
          <Select
            allowClear
            placeholder="全部状态"
            style={{ width: 140 }}
            value={status}
            onChange={setStatus}
            options={Object.entries(statusMeta).map(([value, meta]) => ({
              label: meta.label,
              value,
            }))}
          />
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>
            刷新
          </Button>
        </Space>
      </div>

      <Table
        rowKey="id"
        loading={loading}
        dataSource={items}
        columns={columns}
        pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 1120 }}
        locale={{
          emptyText: "暂无指令记录。从电视设备页切流后会出现在这里。",
        }}
      />
    </div>
  );
}
