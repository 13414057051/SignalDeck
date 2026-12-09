import { useState } from "react";
import { Alert, App, Button, Form, Input } from "antd";
import { LockOutlined, UserOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import { ApiError, login } from "../api";

export default function LoginPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const onFinish = async (values: { username: string; password: string }) => {
    setLoading(true);
    setError("");
    try {
      await login(values.username, values.password);
      message.success("登录成功");
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "登录失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <section className="login-art">
        <div className="login-kicker">Multi Screen Control / Local Bus</div>
        <h1 className="login-title">
          Every screen.
          <br />
          One signal bus.
        </h1>
        <p className="login-copy">
          画面、电视、平板触控和运行参数都在同一条局域网控制链路上。配置按版本发布，变更可追溯、可回滚。
        </p>

        <div className="login-route" aria-hidden="true">
          <div className="login-route-node">
            <span>01</span>
            <strong>SOURCE</strong>
            <small>OBS × N</small>
          </div>
          <div className="login-route-line">
            <i />
            <em>RTMP</em>
          </div>
          <div className="login-route-node">
            <span>02</span>
            <strong>MEDIA CORE</strong>
            <small>WebRTC / RTSP</small>
          </div>
          <div className="login-route-line">
            <i />
            <em>TALLY</em>
          </div>
          <div className="login-route-node">
            <span>03</span>
            <strong>DISPLAYS</strong>
            <small>TABLET + TV</small>
          </div>
        </div>

        <div className="login-points">
          <span>DYNAMIC N CHANNELS</span>
          <span>LIVE DEVICE TALLY</span>
          <span>VERSIONED CONFIG</span>
        </div>
      </section>

      <section className="login-side">
        <div className="login-card">
          <div className="brand" style={{ padding: "0 0 24px" }}>
            <div className="brand-mark">
              <span>MS</span>
              <i />
            </div>
            <div>
              <div className="brand-title">多屏控制中心</div>
              <div className="brand-subtitle">Signal Desk / Operator Access</div>
            </div>
          </div>

          <div className="login-eyebrow">AUTHORIZED OPERATOR</div>

          {error ? (
            <Alert
              type="error"
              showIcon
              message={error}
              style={{ marginBottom: 18 }}
            />
          ) : null}

          <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
            <Form.Item
              label="管理员账户"
              name="username"
              rules={[{ required: true, message: "请输入用户名" }]}
            >
              <Input prefix={<UserOutlined />} placeholder="admin" autoComplete="username" />
            </Form.Item>
            <Form.Item
              label="密码"
              name="password"
              rules={[{ required: true, message: "请输入密码" }]}
            >
              <Input.Password
                prefix={<LockOutlined />}
                placeholder="请输入密码"
                autoComplete="current-password"
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={loading} size="large">
              进入控制台
            </Button>
          </Form>

          <div className="login-foot mono">
            <span>LAN CONTROL PLANE</span>
            <span>BUILD 0.1.0 / M0</span>
          </div>
        </div>
      </section>
    </div>
  );
}
