import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import MonitoringBoundary from "./MonitoringBoundary";
import Toasts from "./Toasts";
import { initMonitoring } from "./lib/monitoring";
import "./index.css";

// Monitoria: no-op sem VITE_SENTRY_DSN (ver src/lib/monitoring.ts).
initMonitoring();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <MonitoringBoundary>
      <App />
    </MonitoringBoundary>
    {/* Toasts globais (auditoria 2026-10-29, item 12): fora do App e do
        boundary para valer em qualquer rota - painel, menu do cliente e
        caixa - e sobreviver a uma tela de erro. */}
    <Toasts />
  </React.StrictMode>,
);
