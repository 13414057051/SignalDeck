import React from "react";
import ReactDOM from "react-dom/client";
import { App as AntApp, ConfigProvider, theme } from "antd";
import zhCN from "antd/locale/zh_CN";
import { HashRouter } from "react-router-dom";
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import App from "./App";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: "#f5a524",
          colorInfo: "#75c7dd",
          colorSuccess: "#5bd38a",
          colorWarning: "#f5a524",
          colorError: "#ff667d",
          colorBgBase: "#080a0c",
          colorBgLayout: "#080a0c",
          colorBgContainer: "#0e1216",
          colorBgElevated: "#141b23",
          colorText: "#e9e4d8",
          colorTextSecondary: "#8e9aa6",
          colorTextTertiary: "#68737e",
          colorBorder: "#2a333c",
          colorBorderSecondary: "#1b232b",
          borderRadius: 4,
          borderRadiusLG: 6,
          controlHeight: 36,
          fontFamily:
            '"IBM Plex Sans", "PingFang SC", "Microsoft YaHei", sans-serif',
        },
        components: {
          Layout: {
            siderBg: "#060809",
            headerBg: "transparent",
            bodyBg: "#080a0c",
          },
          Menu: {
            darkItemBg: "transparent",
            darkItemSelectedBg: "rgba(245, 165, 36, 0.09)",
            darkItemSelectedColor: "#f5a524",
            darkItemHoverBg: "rgba(245, 165, 36, 0.05)",
            darkItemColor: "#8e9aa6",
          },
          Card: {
            colorBgContainer: "rgba(14, 18, 22, 0.92)",
            headerBg: "transparent",
          },
          Table: {
            colorBgContainer: "transparent",
            headerBg: "#11171d",
            headerColor: "#98a6b3",
            rowHoverBg: "#141c24",
            borderColor: "#1b232b",
          },
          Button: {
            defaultBg: "rgba(17, 23, 29, 0.9)",
            defaultBorderColor: "#2a333c",
            primaryColor: "#0b0d0f",
          },
          Input: {
            colorBgContainer: "#0b0f13",
            activeBorderColor: "#f5a524",
            hoverBorderColor: "#48535d",
          },
          InputNumber: {
            colorBgContainer: "#0b0f13",
            activeBorderColor: "#f5a524",
            hoverBorderColor: "#48535d",
          },
          Select: {
            colorBgContainer: "#0b0f13",
            optionSelectedBg: "rgba(245, 165, 36, 0.12)",
          },
          Modal: {
            contentBg: "#0e1216",
            headerBg: "#0e1216",
          },
          Drawer: {
            colorBgElevated: "#0a0e12",
          },
          Tag: {
            defaultBg: "#11171d",
            defaultColor: "#98a6b3",
          },
        },
      }}
    >
      <AntApp>
        <HashRouter>
          <App />
        </HashRouter>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>,
);
