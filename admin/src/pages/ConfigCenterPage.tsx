import { useEffect, useMemo, useState } from "react";
import {
  App,
  Button,
  Drawer,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  HistoryOutlined,
  ReloadOutlined,
  SaveOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import { api } from "../api";
import type {
  ConfigDefinition,
  ConfigVersion,
  Device,
  EffectiveConfigItem,
  Screen,
} from "../types";

const { Text } = Typography;

interface UiConfigItem {
  key: string;
  groupName: string;
  label: string;
  description: string;
  type: ConfigDefinition["type"];
  defaultValue: string;
  value: string;
  validation: ConfigDefinition["validation"];
  secret: boolean;
  restartRequired: boolean;
  source: "global" | "override";
}

type ScopeType = "global" | "screen" | "device";

function groupItems(items: UiConfigItem[]): Array<[string, UiConfigItem[]]> {
  const groups = new Map<string, UiConfigItem[]>();
  for (const item of items) {
    const list = groups.get(item.groupName) ?? [];
    list.push(item);
    groups.set(item.groupName, list);
  }
  return Array.from(groups.entries());
}

export default function ConfigCenterPage() {
  const { message, modal } = App.useApp();
  const [items, setItems] = useState<UiConfigItem[]>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scopeType, setScopeType] = useState<ScopeType>("global");
  const [scopeId, setScopeId] = useState("");
  const [screens, setScreens] = useState<Screen[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [latestVersion, setLatestVersion] = useState<{ version: number; note: string } | null>(
    null,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState<ConfigVersion[]>([]);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishNote, setPublishNote] = useState("");

  const loadOptions = async () => {
    try {
      const [screenList, deviceList] = await Promise.all([
        api<Screen[]>("/api/screens"),
        api<Device[]>("/api/devices"),
      ]);
      setScreens(screenList.filter((item) => item.enabled));
      setDevices(deviceList);
    } catch (error) {
      message.error((error as Error).message);
    }
  };

  const loadConfig = async () => {
    if (scopeType !== "global" && !scopeId) return;
    setLoading(true);
    try {
      if (scopeType === "global") {
        const data = await api<{
          definitions: ConfigDefinition[];
          latestVersion: { version: number; note: string } | null;
        }>("/api/config");
        setItems(
          data.definitions.map((item) => ({
            key: item.key,
            groupName: item.groupName,
            label: item.label,
            description: item.description,
            type: item.type,
            defaultValue: item.defaultValue,
            value: item.currentValue,
            validation: item.validation,
            secret: item.secret,
            restartRequired: item.restartRequired,
            source: "global",
          })),
        );
        setLatestVersion(data.latestVersion);
      } else {
        const data = await api<EffectiveConfigItem[]>(
          `/api/config/effective?scopeType=${scopeType}&scopeId=${encodeURIComponent(scopeId)}`,
        );
        setItems(
          data.map((item) => ({
            key: item.key,
            groupName: item.group_name,
            label: item.label,
            description: item.description,
            type: item.type,
            defaultValue: item.default_value,
            value: item.effective_value,
            validation: JSON.parse(item.validation || "{}"),
            secret: Boolean(item.secret),
            restartRequired: Boolean(item.restart_required),
            source: item.source,
          })),
        );
      }
      setEdits({});
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOptions();
  }, []);

  useEffect(() => {
    if (scopeType === "global") {
      void loadConfig();
      return;
    }
    if (!scopeId) {
      const first = scopeType === "screen" ? screens[0]?.id : devices[0]?.id;
      if (first) setScopeId(first);
      return;
    }
    void loadConfig();
  }, [scopeType, scopeId, screens, devices]);

  const changed = useMemo(
    () => items.filter((item) => edits[item.key] !== undefined && edits[item.key] !== item.value),
    [items, edits],
  );

  const groups = groupItems(items);
  const scopeLabel =
    scopeType === "global"
      ? "全局默认"
      : scopeType === "screen"
        ? `画面覆盖：${scopeId}`
        : `电视覆盖：${scopeId}`;

  const changeValue = (key: string, value: string) => {
    setEdits((previous) => ({ ...previous, [key]: value }));
  };

  const save = async () => {
    if (!changed.length) {
      message.info("没有需要保存的修改");
      return;
    }
    setSaving(true);
    try {
      if (scopeType === "global") {
        await api("/api/config", {
          method: "PUT",
          body: JSON.stringify({
            updates: changed.map((item) => ({
              key: item.key,
              value: edits[item.key],
            })),
          }),
        });
      } else {
        for (const item of changed) {
          await api("/api/config/overrides", {
            method: "PUT",
            body: JSON.stringify({
              scopeType,
              scopeId,
              key: item.key,
              value: edits[item.key],
            }),
          });
        }
      }
      message.success(`已保存 ${changed.length} 项配置`);
      await loadConfig();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const clearOverride = (item: UiConfigItem) => {
    modal.confirm({
      title: `清除「${item.label}」的设备级覆盖？`,
      content: "清除后将回退到全局默认值。",
      okText: "清除",
      cancelText: "取消",
      onOk: async () => {
        await api(
          `/api/config/overrides?scopeType=${scopeType}&scopeId=${encodeURIComponent(scopeId)}&key=${encodeURIComponent(item.key)}`,
          { method: "DELETE" },
        );
        message.success("已回退到全局配置");
        await loadConfig();
      },
    });
  };

  const openHistory = async () => {
    setHistoryOpen(true);
    try {
      setVersions(await api<ConfigVersion[]>("/api/config/versions"));
    } catch (error) {
      message.error((error as Error).message);
    }
  };

  const publish = async () => {
    try {
      const result = await api<{ version: number }>("/api/config/publish", {
        method: "POST",
        body: JSON.stringify({ note: publishNote || "手动发布" }),
      });
      message.success(`配置版本 v${result.version} 已发布`);
      setPublishOpen(false);
      setPublishNote("");
      await loadConfig();
    } catch (error) {
      message.error((error as Error).message);
    }
  };

  const rollback = (version: ConfigVersion) => {
    modal.confirm({
      title: `回滚到配置 v${version.version}？`,
      content: "回滚会覆盖当前全局配置和所有作用域覆盖，但不会删除审计记录。",
      okText: "确认回滚",
      cancelText: "取消",
      okButtonProps: { danger: true },
      onOk: async () => {
        await api("/api/config/rollback", {
          method: "POST",
          body: JSON.stringify({ version: version.version }),
        });
        message.success(`已回滚到 v${version.version}`);
        await loadConfig();
      },
    });
  };

  const renderInput = (item: UiConfigItem) => {
    const value = edits[item.key] ?? item.value;
    if (item.type === "bool") {
      return (
        <Switch
          checked={value === "true"}
          onChange={(checked) => changeValue(item.key, checked ? "true" : "false")}
        />
      );
    }
    if (item.type === "int") {
      return (
        <InputNumber
          style={{ width: "100%" }}
          value={Number(value)}
          min={item.validation.min}
          max={item.validation.max}
          onChange={(next) => changeValue(item.key, String(next ?? ""))}
        />
      );
    }
    if (item.validation.enum?.length) {
      return (
        <Select
          style={{ width: "100%" }}
          value={value}
          onChange={(next) => changeValue(item.key, next)}
          options={item.validation.enum.map((option) => ({ label: option, value: option }))}
        />
      );
    }
    if (item.type === "json") {
      return (
        <Input.TextArea
          value={value}
          autoSize={{ minRows: 2, maxRows: 6 }}
          onChange={(event) => changeValue(item.key, event.target.value)}
        />
      );
    }
    if (item.secret) {
      return (
        <Input.Password
          value={value}
          onChange={(event) => changeValue(item.key, event.target.value)}
          placeholder="设置新的值"
        />
      );
    }
    return (
      <Input value={value} onChange={(event) => changeValue(item.key, event.target.value)} />
    );
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="eyebrow">SYSTEM / CONFIGURATION</div>
          <h1 className="page-title">配置中心</h1>
          <p className="page-desc">
            全局参数、画面/设备覆盖、发布版本和回滚记录。运行时读取有效配置，不再散落在脚本里。
          </p>
        </div>
        <Space>
          <Button icon={<HistoryOutlined />} onClick={() => void openHistory()}>
            版本历史
          </Button>
          <Button onClick={() => setPublishOpen(true)}>发布版本</Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={saving}
            onClick={() => void save()}
          >
            保存 {changed.length ? `(${changed.length})` : ""}
          </Button>
        </Space>
      </div>

      <section className="scope-console">
        <div className="scope-console-head">
          <div>
            <div className="eyebrow">CONFIG BUS / SCOPE</div>
            <h3>{scopeLabel}</h3>
          </div>
          <div className="scope-console-meta">
            <span className={`tally ${scopeType === "global" ? "is-live" : "is-warn"}`}>
              <i />
              {scopeType === "global" ? "GLOBAL DEFAULT" : "OVERRIDE ACTIVE"}
            </span>
            <span className="mono">
              {latestVersion ? `PUBLISHED / v${latestVersion.version}` : "UNPUBLISHED"}
            </span>
          </div>
        </div>

        <div className="scope-controls">
          <label className="scope-field">
            <span>作用域</span>
            <Select
              value={scopeType}
              onChange={(next) => {
                setScopeType(next);
                setScopeId("");
                setEdits({});
              }}
              options={[
                { label: "全局默认", value: "global" },
                { label: "画面覆盖", value: "screen" },
                { label: "电视覆盖", value: "device" },
              ]}
            />
          </label>
          {scopeType !== "global" ? (
            <label className="scope-field">
              <span>目标对象</span>
              <Select
                value={scopeId || undefined}
                placeholder={scopeType === "screen" ? "选择画面" : "选择电视"}
                onChange={setScopeId}
                options={(scopeType === "screen" ? screens : devices).map((item) => ({
                  label: `${item.name} (${item.id})`,
                  value: item.id,
                }))}
              />
            </label>
          ) : null}
          <div className="scope-note">
            <span>继承顺序</span>
            <code>device → screen → global → default</code>
          </div>
          <Button icon={<ReloadOutlined />} onClick={() => void loadConfig()}>
            刷新
          </Button>
        </div>
      </section>

      {loading ? (
        <div style={{ padding: 60, textAlign: "center", color: "#7186a5" }}>正在加载配置…</div>
      ) : (
        groups.map(([groupName, group]) => (
          <div className="config-group" key={groupName}>
            <div className="config-group-head">
              <span>{groupName}</span>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {group.length} 项
              </Text>
            </div>
            {group.map((item) => {
              const current = edits[item.key] ?? item.value;
              const dirty = current !== item.value;
              return (
                <div className={`config-row${dirty ? " is-dirty" : ""}`} key={item.key}>
                  <div>
                    <div className="config-label">
                      {item.label}
                      {dirty ? (
                        <Tag color="gold" style={{ marginLeft: 8 }}>
                          已修改
                        </Tag>
                      ) : null}
                    </div>
                    <div className="config-desc">{item.description}</div>
                    <div className="config-meta">
                      <Text code className="mono">
                        {item.key}
                      </Text>
                      {item.restartRequired ? <Tag color="orange">需重启生效</Tag> : null}
                      {item.secret ? <Tag color="red">敏感</Tag> : null}
                      {item.source === "override" ? <Tag color="purple">覆盖中</Tag> : null}
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        默认值：{item.secret ? "********" : item.defaultValue || "空"}
                      </Text>
                    </div>
                  </div>
                  <div className="config-input">
                    {renderInput(item)}
                    {scopeType !== "global" && item.source === "override" ? (
                      <Tooltip title="清除覆盖，回退全局">
                        <Button
                          icon={<UndoOutlined />}
                          onClick={() => clearOverride(item)}
                        />
                      </Tooltip>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ))
      )}

      <Drawer
        title="配置版本历史"
        width={640}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
      >
        <Table
          rowKey="id"
          dataSource={versions}
          pagination={false}
          columns={[
            {
              title: "版本",
              dataIndex: "version",
              width: 90,
              render: (version: number) => <Tag color="blue">v{version}</Tag>,
            },
            { title: "说明", dataIndex: "note" },
            { title: "发布人", dataIndex: "created_by", width: 110 },
            {
              title: "时间",
              dataIndex: "created_at",
              width: 180,
              render: (value: string) => (
                <span className="mono">{new Date(value).toLocaleString("zh-CN")}</span>
              ),
            },
            {
              title: "操作",
              key: "action",
              width: 100,
              render: (_: unknown, row: ConfigVersion) => (
                <Button size="small" danger onClick={() => rollback(row)}>
                  回滚
                </Button>
              ),
            },
          ]}
        />
      </Drawer>

      <Modal
        title="发布配置版本"
        open={publishOpen}
        onCancel={() => setPublishOpen(false)}
        onOk={() => void publish()}
        okText="发布"
        cancelText="取消"
      >
        <p style={{ color: "#91a7c7" }}>
          发布会把当前全局配置和所有画面/设备覆盖保存为一个可回滚版本。
        </p>
        <Input
          value={publishNote}
          onChange={(event) => setPublishNote(event.target.value)}
          placeholder="例如：调整 1080p60 码率"
        />
      </Modal>
    </div>
  );
}
