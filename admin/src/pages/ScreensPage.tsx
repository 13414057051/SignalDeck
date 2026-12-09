import { useEffect, useState } from "react";
import {
  App,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Popover,
  Segmented,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { CopyOutlined, EditOutlined, PlusOutlined, PoweroffOutlined } from "@ant-design/icons";
import { api } from "../api";
import { useAdminEvents } from "../useAdminEvents";
import type { Screen } from "../types";

const { Text, Link } = Typography;

function statusTag(status: string) {
  if (status === "online") {
    return (
      <span className="tally is-live">
        <i />
        推流中
      </span>
    );
  }
  if (status === "offline") {
    return (
      <span className="tally is-warn">
        <i />
        离线
      </span>
    );
  }
  return (
    <span className="tally is-idle">
      <i />
      未知
    </span>
  );
}

export default function ScreensPage() {
  const { message, modal } = App.useApp();
  const [items, setItems] = useState<Screen[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Screen | null>(null);
  const [view, setView] = useState<"online" | "all" | "disabled">("online");
  const [form] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      setItems(await api<Screen[]>("/api/screens"));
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
    form.setFieldsValue({ enabled: true, sortOrder: 0 });
    setOpen(true);
  };

  const openEdit = (screen: Screen) => {
    setEditing(screen);
    form.setFieldsValue({
      name: screen.name,
      streamPath: screen.streamPath,
      pageUrl: screen.pageUrl,
      sourceHost: screen.sourceHost,
      enabled: screen.enabled,
      sortOrder: screen.sortOrder,
    });
    setOpen(true);
  };

  const submit = async () => {
    const values = await form.validateFields();
    const body = {
      name: values.name,
      streamPath: values.streamPath || undefined,
      pageUrl: values.pageUrl || undefined,
      sourceHost: values.sourceHost || undefined,
      enabled: Boolean(values.enabled),
      sortOrder: Number(values.sortOrder ?? 0),
    };

    setSaving(true);
    try {
      if (editing) {
        await api(`/api/screens/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        message.success("画面已更新");
      } else {
        await api("/api/screens", { method: "POST", body: JSON.stringify(body) });
        message.success("画面已创建");
        setView("all");
      }
      setOpen(false);
      await load();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const disable = (screen: Screen) => {
    modal.confirm({
      title: `停用画面「${screen.name}」？`,
      content: "停用后电视将无法再切换到该画面，关联电视的当前画面会被清空。",
      okText: "停用",
      okButtonProps: { danger: true },
      cancelText: "取消",
      onOk: async () => {
        await api(`/api/screens/${screen.id}`, { method: "DELETE" });
        message.success("画面已停用");
        await load();
      },
    });
  };

  const columns: ColumnsType<Screen> = [
    {
      title: "画面",
      key: "screen",
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text strong>{row.name}</Text>
          <Text type="secondary" className="mono">
            {row.id}
          </Text>
        </Space>
      ),
    },
    {
      title: "推流路径",
      dataIndex: "streamPath",
      render: (value: string) => <Text copyable className="mono">{value}</Text>,
    },
    {
      title: "内容页",
      dataIndex: "pageUrl",
      width: 240,
      render: (value: string) =>
        value ? (
          <Link href={value} target="_blank" className="mono" ellipsis>
            {value}
          </Link>
        ) : (
          <Text type="secondary">未配置</Text>
        ),
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 90,
      render: statusTag,
    },
    {
      title: "推流/播放地址",
      key: "playback",
      width: 140,
      render: (_, row) => (
        <Popover
          title="推流 / 播放地址"
          content={
            <Space direction="vertical" size={4}>
              <Text type="secondary">OBS 推流</Text>
              <Text copyable className="mono">{row.playback.rtmp}</Text>
              <Text type="secondary">WHEP</Text>
              <Text copyable className="mono">{row.playback.webrtc}</Text>
              <Text type="secondary">RTSP</Text>
              <Text copyable className="mono">{row.playback.rtsp}</Text>
              <Text type="secondary">HLS</Text>
              <Text copyable className="mono">{row.playback.hls}</Text>
            </Space>
          }
        >
          <Button icon={<CopyOutlined />} size="small">
            地址
          </Button>
        </Popover>
      ),
    },
    {
      title: "启用",
      dataIndex: "enabled",
      width: 80,
      render: (value: boolean) =>
        value ? <Tag color="success">启用</Tag> : <Tag>停用</Tag>,
    },
    {
      title: "操作",
      key: "actions",
      width: 150,
      render: (_, row) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)}>
            编辑
          </Button>
          <Button
            size="small"
            danger
            icon={<PoweroffOutlined />}
            disabled={!row.enabled}
            onClick={() => disable(row)}
          />
        </Space>
      ),
    },
  ];

  const onlineItems = items.filter((item) => item.enabled && item.status === "online");
  const enabledItems = items.filter((item) => item.enabled);
  const disabledItems = items.filter((item) => !item.enabled);
  const visibleItems =
    view === "online" ? onlineItems : view === "all" ? enabledItems : disabledItems;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="eyebrow">SIGNAL / SOURCE REGISTRY</div>
          <h1 className="page-title">画面管理</h1>
          <p className="page-desc">
            默认只显示推流中的画面；注册但未推流的画面放在“全部注册”里
          </p>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新增画面
        </Button>
      </div>

      <div style={{ marginBottom: 14 }}>
        <Segmented
          value={view}
          onChange={(value) => setView(value as typeof view)}
          options={[
            { label: `推流中 ${onlineItems.length}`, value: "online" },
            { label: `全部注册 ${enabledItems.length}`, value: "all" },
            { label: `已停用 ${disabledItems.length}`, value: "disabled" },
          ]}
        />
      </div>

      <Table
        rowKey="id"
        loading={loading}
        dataSource={visibleItems}
        columns={columns}
        pagination={false}
        scroll={{ x: 1100 }}
        locale={{
          emptyText:
            view === "online"
              ? "当前没有推流中的画面。推流启动后会自动出现在这里。"
              : "没有符合条件的画面",
        }}
      />

      <Modal
        title={editing ? `编辑 ${editing.name}` : "新增画面"}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => void submit()}
        confirmLoading={saving}
        okText="保存"
        cancelText="取消"
        width={620}
        destroyOnClose
      >
        <Form form={form} layout="vertical" style={{ marginTop: 18 }}>
          <Form.Item
            label="画面名称"
            name="name"
            rules={[{ required: true, message: "请输入画面名称" }]}
          >
            <Input placeholder="例如：大堂主屏" />
          </Form.Item>
          <Form.Item
            label="推流路径"
            name="streamPath"
            tooltip="OBS 串流密钥，例如 screen1。留空时自动生成。"
          >
            <Input placeholder="screen1" className="mono" />
          </Form.Item>
          <Form.Item
            label="内容页地址"
            name="pageUrl"
            tooltip="OBS Browser Source 加载的地址。留空时使用默认测试页。"
          >
            <Input placeholder="http://127.0.0.1:8080/pages/screen.html?..." className="mono" />
          </Form.Item>
          <Space size={20} style={{ width: "100%" }}>
            <Form.Item label="来源主机" name="sourceHost" style={{ flex: 1 }}>
              <Input placeholder="stream-host-01" />
            </Form.Item>
            <Form.Item label="排序" name="sortOrder">
              <InputNumber min={0} max={100000} />
            </Form.Item>
            <Form.Item label="启用" name="enabled" valuePropName="checked">
              <Switch />
            </Form.Item>
          </Space>
        </Form>
      </Modal>
    </div>
  );
}
