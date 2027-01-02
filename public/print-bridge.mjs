#!/usr/bin/env node
// Ponte local HTTP → TCP 9100 para impressoras térmicas de rede (ESC/POS).
// Zero dependências externas: roda com qualquer Node.js >= 18.
//
// Este é o arquivo publicado pelo site em /print-bridge.mjs e oferecido para
// download no painel do QR Mesa Cardápio. O restaurante não precisa do
// repositório nem de `npm install`: baixe este arquivo e rode no PC/Raspberry
// Pi da rede local da impressora.
//
// Uso:
//   node print-bridge.mjs
//   PRINTER_HOST=192.168.0.50 PRINTER_PORT=9100 BRIDGE_PORT=9123 node print-bridge.mjs
//   (Windows PowerShell)
//   $env:PRINTER_HOST="192.168.0.50"; $env:PRINTER_PORT="9100"; $env:BRIDGE_PORT="9123"; node print-bridge.mjs
//
// Depois, no painel do QR Mesa Cardápio, aponte a URL da ponte para:
//   http://127.0.0.1:9123/print  (ou o IP local do servidor na rede)
import http from "node:http";
import net from "node:net";

const BRIDGE_PORT = Number(process.env.BRIDGE_PORT || 9123);
const DEFAULT_HOST = process.env.PRINTER_HOST || "";
const DEFAULT_PORT = Number(process.env.PRINTER_PORT || 9100);
const BRIDGE_TOKEN = process.env.BRIDGE_TOKEN || "";

const sendJson = (res, status, payload) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
    // Chrome/Edge (Private Network Access) exigem este header para o painel
    // em HTTPS chamar a ponte em 127.0.0.1/rede local.
    "Access-Control-Allow-Private-Network": "true",
  });
  res.end(JSON.stringify(payload));
};

function sendRawTcp(host, port, buffer) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    socket.setTimeout(5000);
    socket.once("connect", () => {
      socket.write(buffer, (err) => {
        socket.end();
        if (err) reject(err);
        else resolve();
      });
    });
    socket.once("timeout", () => {
      socket.destroy();
      reject(new Error(`Timeout ao conectar em ${host}:${port}`));
    });
    socket.once("error", reject);
  });
}

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    return sendJson(res, 200, { ok: true });
  }
  if (req.method === "GET" && req.url === "/health") {
    return sendJson(res, 200, { ok: true, printerHost: DEFAULT_HOST || null, printerPort: DEFAULT_PORT });
  }
  if (req.method !== "POST" || !req.url?.startsWith("/print")) {
    return sendJson(res, 404, { ok: false, error: "Rota não encontrada." });
  }
  if (BRIDGE_TOKEN && req.headers.authorization !== `Bearer ${BRIDGE_TOKEN}`) {
    return sendJson(res, 401, { ok: false, error: "Token inválido." });
  }

  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
    if (raw.length > 2_000_000) req.destroy();
  });
  req.on("end", async () => {
    try {
      const body = JSON.parse(raw || "{}");
      const host = String(body.host || DEFAULT_HOST).trim();
      const port = Number(body.port || DEFAULT_PORT);
      if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
        return sendJson(res, 400, { ok: false, error: "Informe host e porta válidos (ex.: 192.168.0.50:9100)." });
      }
      if (!body.base64 || typeof body.base64 !== "string") {
        return sendJson(res, 400, { ok: false, error: "Payload base64 ausente." });
      }
      const bytes = Buffer.from(body.base64, "base64");
      await sendRawTcp(host, port, bytes);
      return sendJson(res, 200, { ok: true, bytes: bytes.length });
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: err instanceof Error ? err.message : "Falha na impressora." });
    }
  });
});

server.listen(BRIDGE_PORT, "0.0.0.0", () => {
  console.log(`[print-bridge] Ativo em http://0.0.0.0:${BRIDGE_PORT}/print (TCP destino padrão: ${DEFAULT_HOST || "via request"}:${DEFAULT_PORT})`);
});
