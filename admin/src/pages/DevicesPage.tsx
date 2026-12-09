import { useEffect, useState } from "react";
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Space,
  Table,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ControlOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { api } from "../api";
import { useAdminEvents } from "../useAdminEvents";
import type { Device, Screen } from "../types";

const { Text } = Typography;

function formatTime(value: string | null): string {
  if (!value) return "从未";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

export default function DevicesPage() {
  const { message, modal } = App.useApp();
  const [devices, setDevices] = useState<Device[]>([]);
  const [screens, setScreens] = useState<Screen[]>([]);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<Device | null>(null);
  const [saving, setSaving] = useState(false);
  const [commandDevice, setCommandDevice] = useState<Device | null>(null);
  const [commandScreenId, setCommandScreenId] = useState<string>();
  const [view, setView] = useState<"online" | "all" | "offline">("online");
  const [form] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      const [deviceList, screenList] = await Promise.all([
        api<Device[]>("/api/devices"),
        api<Screen[]>("/api/screens"),
      ]);
      setDevices(deviceList);
      setScreens(screenList.filter((item) => item.enabled));
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useAdminEvents(() => void load());

  useEffect(() => {
    void load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ groupName: "默认分组" });
    setEditOpen(true);
  };

  const openEdit = (device: Device) => {
    setEditing(device);
    form.setFieldsValue({ name: device.name, groupName: device.groupName });
    setEditOpen(true);
  };

  const submit = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      if (editing) {
        await api(`/api/devices/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(values),
        });
        message.success("设备已更新");
        setEditOpen(false);
      } else {
        const created = await api<Device>("/api/devices", {
          method: "POST",
          body: JSON.stringify(values),
        });
        setEditOpen(false);
        modal.info({
          title: `设备 ${created.id} 已创建`,
          width: 580,
          content: (
            <div>
              <p style={{ color: "#91a7c7" }}>
                请把设备 ID 和配对令牌写入电视 App。令牌只在此处显示一次。
              </p>
              <p>
                设备 ID：<Text code>{created.id}</Text>
              </p>
              <p>
                配对令牌：
                <br />
                <Text code copyable style={{ wordBreak: "break-all" }}>
                  {created.token}
                </Text>
              </p>
            </div>
          ),
        });
      }
      await load();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const openCommand = (device: Device) => {
    setCommandDevice(device);
    setCommandScreenId(device.currentScreenId ?? undefined);
  };

  const sendPlay = async () => {
    if (!commandDevice || !commandScreenId) {
      message.warning("请选择画面");
      return;
    }
    try {
      const result = await api<{ delivered: boolean; commandId: string }>(
        `/api/devices/${commandDevice.id}/commands`,
        {
          method: "POST",
          body: JSON.stringify({ type: "play", screenId: commandScreenId }),
        },
      );
      message.success(result.delivered ? "指令已下发" : "设备离线，指令已排队");
      setCommandDevice(null);
      await load();
    } catch (error) {
      message.error((error as Error).message);
    }
  };

  const restartDevice = (device: Device) => {
    modal.confirm({
      title: `重启 ${device.name} 的 App？`,
      content: "该操作只会重启电视端播放 App，不会重启电视系统。",
      okText: "重启",
      cancelText: "取消",
      onOk: async () => {
        const result = await api<{ delivered: boolean }>(
          `/api/devices/${device.id}/commands`,
          { method: "POST", body: JSON.stringify({ type: "restart" }) },
        );
        message.success(result.delivered ? "重启指令已下发" : "设备离线，指令已排队");
      },
    });
  };

  const columns: ColumnsType<Device> = [
    {
      title: "设备",
      key: "device",
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text strong>{row.name}</Text>
          <Text type="secondary" className="mono">
            {row.id}
          </Text>
        </Space>
      ),
    },
    { title: "分组", dataIndex: "groupName", width: 120 },
    {
      title: "状态",
      dataIndex: "status",
      width: 90,
      render: (value: string) =>
        value === "online" ? (
          <span className="tally is-live">
            <i />
            在线
          </span>
        ) : (
          <span className="tally is-idle">
            <i />
            离线
          </span>
        ),
    },
    {
      title: "当前画面",
      key: "current",
      render: (_, row) =>
        row.currentScreenName ? (
          <Space direction="vertical" size={0}>
            <Text>{row.currentScreenName}</Text>
            <Text type="secondary" className="mono">
              {row.currentScreenId}
            </Text>
          </Space>
        ) : (
          <Text type="secondary">未分配</Text>
        ),
    },
    { title: "App 版本", dataIndex: "appVersion", width: 110, render: (v) => v || "-" },
    { title: "IP", dataIndex: "ipAddress", width: 130, render: (v) => v || "-" },
    {
      title: "最后心跳",
      dataIndex: "lastSeenAt",
      width: 180,
      render: (value: string | null) => (
        <span className="mono" style={{ color: "#8298b8" }}>
          {formatTime(value)}
        </span>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 240,
      render: (_, row) => (
        <Space>
          <Button
            size="small"
            type="primary"
            icon={<ControlOutlined />}
            onClick={() => openCommand(row)}
          >
            切流
          </Button>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} />
          <Button
            size="small"
            icon={<ThunderboltOutlined />}
            onClick={() => restartDevice(row)}
          />
        </Space>
      ),
    },
  ];

  const onlineItems = devices.filter((device) => device.status === "online");
  const offlineItems = devices.filter((device) => device.status !== "online");
  const visibleItems =
    view === "online" ? onlineItems : view === "all" ? devices : offlineItems;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="eyebrow">OUTPUT / DEVICE FLEET</div>
          <h1 className="page-title">电视设备</h1>
          <p className="page-desc">
            设备配对、在线状态、当前画面和远程指令；默认只显示在线电视
          </p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>
            刷新
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增设备
          </Button>
        </Space>
      </div>

      <div style={{ marginBottom: 14 }}>
        <Segmented
          value={view}
          onChange={(value) => setView(value as typeof view)}
          options={[
            { label: `在线 ${onlineItems.length}`, value: "online" },
            { label: `全部 ${devices.length}`, value: "all" },
            { label: `离线 ${offlineItems.length}`, value: "offline" },
          ]}
        />
      </div>

      <Table
        rowKey="id"
        loading={loading}
        dataSource={visibleItems}
        columns={columns}
        pagination={false}
        scroll={{ x: 1200 }}
        locale={{
          emptyText:
            view === "online"
              ? "当前没有在线电视。电视 App 启动并连接控制服务后会出现在这里。"
              : view === "offline"
                ? "没有离线设备"
                : "还没有注册电视设备",
        }}
      />

      <Modal
        title={editing ? `编辑 ${editing.name}` : "新增电视设备"}
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        onOk={() => void submit()}
        confirmLoading={saving}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          {!editing ? (
            <Form.Item label="设备 ID" name="id" tooltip="留空自动生成">
              <Input placeholder="TV-01" className="mono" />
            </Form.Item>
          ) : null}
          <Form.Item
            label="设备名称"
            name="name"
            rules={[{ required: true, message: "请输入设备名称" }]}
          >
            <Input placeholder="例如：一层大厅电视" />
          </Form.Item>
          <Form.Item label="分组" name="groupName">
            <Input placeholder="默认分组" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={commandDevice ? `切换 ${commandDevice.name} 的画面` : "切换画面"}
        open={Boolean(commandDevice)}
        onCancel={() => setCommandDevice(null)}
        onOk={() => void sendPlay()}
        okText="下发指令"
        cancelText="取消"
      >
        <Select
          style={{ width: "100%", marginTop: 16 }}
          placeholder="选择目标画面"
          value={commandScreenId}
          onChange={setCommandScreenId}
          options={screens.map((screen) => ({
            label: `${screen.name}  (${screen.id})`,
            value: screen.id,
          }))}
        />
      </Modal>
    </div>
  );
}
