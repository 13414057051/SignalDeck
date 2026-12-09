import { useEffect, useState, type ReactNode } from "react";
import { Layout, Menu, Space } from "antd";
import {
  AuditOutlined,
  DashboardOutlined,
  LogoutOutlined,
  PlaySquareOutlined,
  SendOutlined,
  SettingOutlined,
  MonitorOutlined,
} from "@ant-design/icons";
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { api, getToken, setToken } from "./api";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import ScreensPage from "./pages/ScreensPage";
import DevicesPage from "./pages/DevicesPage";
import ConfigCenterPage from "./pages/ConfigCenterPage";
import CommandsPage from "./pages/CommandsPage";
import AuditPage from "./pages/AuditPage";

const { Sider, Content } = Layout;

const navItems = [
  { key: "/", icon: <DashboardOutlined />, label: "运行概览", code: "OVR" },
  { key: "/screens", icon: <PlaySquareOutlined />, label: "画面管理", code: "SRC" },
  { key: "/devices", icon: <MonitorOutlined />, label: "电视设备", code: "DEV" },
  { key: "/commands", icon: <SendOutlined />, label: "指令记录", code: "CMD" },
  { key: "/config", icon: <SettingOutlined />, label: "配置中心", code: "CFG" },
  { key: "/audit", icon: <AuditOutlined />, label: "审计日志", code: "LOG" },
];

const menuItems = navItems.map((item) => ({
  key: item.key,
  icon: item.icon,
  label: (
    <span className="nav-label">
      <span>{item.label}</span>
      <code>{item.code}</code>
    </span>
  ),
}));

const pageTitles: Record<string, string> = {
  "/": "Overview",
  "/screens": "Screens",
  "/devices": "Devices",
  "/commands": "Commands",
  "/config": "Configuration",
  "/audit": "Audit",
};

function RequireAuth({ children }: { children: ReactNode }) {
  return getToken() ? <>{children}</> : <Navigate to="/login" replace />;
}

function GuestOnly({ children }: { children: ReactNode }) {
  return getToken() ? <Navigate to="/" replace /> : <>{children}</>;
}

function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const [healthy, setHealthy] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        await api("/api/health");
        if (alive) setHealthy(true);
      } catch {
        if (alive) setHealthy(false);
      }
    };
    void check();
    const healthTimer = window.setInterval(() => void check(), 15000);
    const clockTimer = window.setInterval(() => setClock(new Date()), 1000);
    return () => {
      alive = false;
      window.clearInterval(healthTimer);
      window.clearInterval(clockTimer);
    };
  }, []);

  const logout = () => {
    setToken(null);
    navigate("/login", { replace: true });
  };

  return (
    <Layout className="app-shell">
      <a className="skip-link" href="#main-content">
        跳到主内容
      </a>
      <Sider
        className="app-sider"
        width={216}
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        breakpoint="lg"
      >
        <div className="brand">
          <div className="brand-mark">
            <span>MS</span>
            <i />
          </div>
          {!collapsed ? (
            <div>
              <div className="brand-title">多屏控制</div>
              <div className="brand-subtitle">Signal Desk / LAN</div>
            </div>
          ) : null}
        </div>
        <Menu
          className="app-menu"
          mode="inline"
          theme="dark"
          selectedKeys={[location.pathname]}
          items={menuItems}
          onClick={({ key }) => navigate(key)}
        />
        {!collapsed ? (
          <div className="sider-foot">
            <div className="sider-status">
              <span className={`status-dot${healthy ? "" : " warn"}`} />
              <span>{healthy ? "CONTROL LINK NOMINAL" : "CONTROL LINK LOST"}</span>
            </div>
            <div className="sider-meta">
              LOCAL BUS · :8080
              <br />
              BUILD 0.1.0 / M0
            </div>
          </div>
        ) : null}
      </Sider>

      <Layout>
        <div className="topbar">
          <div>
            <div className="topbar-title">
              CONSOLE / {pageTitles[location.pathname] ?? "Overview"}
            </div>
            <div className="topbar-sub">LOCAL AREA CONTROL PLANE</div>
          </div>
          <Space size={14}>
            <span className="topbar-clock mono">
              {clock.toLocaleTimeString("zh-CN", { hour12: false })}
            </span>
            <span className={`tally ${healthy ? "is-live" : "is-warn"}`}>
              <i />
              {healthy ? "NOMINAL" : "NO LINK"}
            </span>
            <span className="admin-chip">ADMIN</span>
            <button className="icon-button" onClick={logout} aria-label="退出登录" title="退出登录">
              <LogoutOutlined />
            </button>
          </Space>
        </div>
        <Content className="app-content" id="main-content">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <GuestOnly>
            <LoginPage />
          </GuestOnly>
        }
      />
      <Route
        element={
          <RequireAuth>
            <Shell />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="/screens" element={<ScreensPage />} />
        <Route path="/devices" element={<DevicesPage />} />
        <Route path="/commands" element={<CommandsPage />} />
        <Route path="/config" element={<ConfigCenterPage />} />
        <Route path="/audit" element={<AuditPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
