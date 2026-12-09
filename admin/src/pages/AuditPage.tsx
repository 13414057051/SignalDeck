import { useEffect, useState } from "react";
import { App, Button, Space, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ReloadOutlined } from "@ant-design/icons";
import { api } from "../api";
import type { AuditLog } from "../types";

const { Text } = Typography;

interface AuditResponse {
  items: AuditLog[];
  total: number;
  limit: number;
  offset: number;
}

export default function AuditPage() {
  const { message } = App.useApp();
  const [data, setData] = useState<AuditResponse>({ items: [], total: 0, limit: 100, offset: 0 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  const load = async (nextPage = page) => {
    setLoading(true);
    try {
      const limit = 100;
      const offset = (nextPage - 1) * limit;
      setData(
        await api<AuditResponse>(`/api/audit?limit=${limit}&offset=${offset}`),
      );
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(page);
  }, [page]);

  const columns: ColumnsType<AuditLog> = [
    {
      title: "时间",
      dataIndex: "created_at",
      width: 190,
      render: (value: string) => (
        <span className="mono">{new Date(value).toLocaleString("zh-CN", { hour12: false })}</span>
      ),
    },
    { title: "操作者", dataIndex: "actor", width: 120 },
    {
      title: "动作",
      dataIndex: "action",
      width: 180,
      render: (value: string) => <Tag color="blue">{value}</Tag>,
    },
    {
      title: "目标",
      key: "target",
      width: 240,
      render: (_, row) => (
        <Text>
          {row.target_type}:{row.target_id || "-"}
        </Text>
      ),
    },
    {
      title: "详情",
      dataIndex: "detail",
      render: (value: string) => (
        <Text type="secondary" className="mono" ellipsis={{ tooltip: value }}>
          {value}
        </Text>
      ),
    },
  ];

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="eyebrow">SECURITY / EVENT LEDGER</div>
          <h1 className="page-title">审计日志</h1>
          <p className="page-desc">画面、设备、配置和指令的变更记录</p>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => void load()}>
          刷新
        </Button>
      </div>

      <Space direction="vertical" style={{ width: "100%" }} size={12}>
        <Text type="secondary">共 {data.total} 条记录</Text>
        <Table
          rowKey="id"
          loading={loading}
          dataSource={data.items}
          columns={columns}
          pagination={{
            current: page,
            pageSize: 100,
            total: data.total,
            showSizeChanger: false,
            onChange: setPage,
          }}
          scroll={{ x: 1000 }}
        />
      </Space>
    </div>
  );
}
