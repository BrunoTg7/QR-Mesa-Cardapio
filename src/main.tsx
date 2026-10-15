import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import MonitoringBoundary from "./MonitoringBoundary";
import { initMonitoring } from "./lib/monitoring";
import "./index.css";

// Monitoria: no-op sem VITE_SENTRY_DSN (ver src/lib/monitoring.ts).
initMonitoring();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <MonitoringBoundary>
      <App />
    </MonitoringBoundary>
  </React.StrictMode>,
);
