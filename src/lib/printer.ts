import ReceiptPrinterEncoder from "@point-of-sale/receipt-printer-encoder";
import type { Order } from "../data";
import { buildTicket, ticketColumns, type TicketOptions } from "./print";

// S7 - camada B: ESC/POS direto. Encoder leve (sem transporte embutido,
// D5) + transporte próprio fino em WebUSB e Web Serial (fallback do bloqueio
// de driver do Windows). Chrome/Edge desktop apenas - onde não há suporte a
// camada B fica oculta e a camada A (diálogo) continua valendo (D7).

// --------------------------------------------------------------- transporte
// O TS não traz tipos de WebUSB/Web Serial em lib.dom; declarando só o que
// usamos aqui, sem depender de @types/w3c-web-usb.
type UsbEndpoint = { direction: "in" | "out"; endpointNumber: number; type: string };
type UsbAlternate = { endpoints: UsbEndpoint[] };
type UsbInterface = { interfaceNumber: number; alternates: UsbAlternate[] };
type UsbConfiguration = { interfaces: UsbInterface[] };
type UsbDevice = {
  opened: boolean;
  configuration: UsbConfiguration | null;
  productName?: string | null;
  manufacturerName?: string | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  transferOut(
    endpointNumber: number,
    data: Uint8Array,
  ): Promise<{ status: string; bytesWritten: number }>;
};
type UsbApi = {
  requestDevice(options: { filters: { vendorId?: number }[] }): Promise<UsbDevice>;
  getDevices(): Promise<UsbDevice[]>;
};

type SerialWriter = { write(data: Uint8Array): Promise<void>; releaseLock(): void };
type SerialPort = {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readonly writable: { getWriter(): SerialWriter } | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
};
type SerialApi = {
  requestPort(options?: { filters: unknown[] }): Promise<SerialPort>;
  getPorts(): Promise<SerialPort[]>;
};

const usbApi = (): UsbApi | undefined => (navigator as Navigator & { usb?: UsbApi }).usb;
const serialApi = (): SerialApi | undefined =>
  (navigator as Navigator & { serial?: SerialApi }).serial;

export const isPrinterSupported = () =>
  typeof navigator !== "undefined" && (usbApi() !== undefined || serialApi() !== undefined);

// -------------------------------------------------------------------- estado
export type PrinterStatus = "disconnected" | "connected" | "error";
export type PrinterState = { status: PrinterStatus; label?: string };

type UsbTransport = { kind: "usb"; device: UsbDevice; interfaceNumber: number; endpoint: number };
type SerialTransport = { kind: "serial"; port: SerialPort };
type Transport = UsbTransport | SerialTransport;

// Estado de módulo (memória da sessão). O navegador só lembra o dispositivo
// enquanto a autorização durar - nada é persistido por nós.
let transport: Transport | null = null;
let state: PrinterState = { status: "disconnected" };
const listeners = new Set<() => void>();

const setState = (next: PrinterState) => {
  state = next;
  for (const listener of listeners) listener();
};

export const getPrinterState = (): PrinterState => state;

export function subscribePrinter(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const UNSUPPORTED = "Impressão direta disponível só em Chrome/Edge (desktop).";

const usbLabel = (device: UsbDevice) =>
  [device.manufacturerName, device.productName]
    .map((value) => (value ?? "").trim())
    .filter(Boolean)
    .join(" ")
    .trim() || "Impressora USB";

const serialLabel = (port: SerialPort) => {
  const info = port.getInfo?.() ?? {};
  if (!info.usbVendorId) return "Impressora serial";
  const vid = info.usbVendorId.toString(16).toUpperCase().padStart(4, "0");
  return `Impressora serial (VID ${vid})`;
};

function usbErrorText(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (name === "NotFoundError") return "Nenhuma impressora foi selecionada.";
  if (name === "SecurityError") return "O navegador bloqueou o acesso à impressora.";
  // Windows instala impressoras térmicas com o driver `usbprint.sys`, que
  // impede o claim da interface. Serial é o caminho alternativo (CH340/CP2102).
  if (/claim|interface|access|in use/i.test(message))
    return "Não foi possível acessar a impressora (driver do Windows). Tente Conectar (Serial) ou instale o driver WinUSB com o Zadig.";
  return message || "Falha ao conectar na impressora.";
}

function printErrorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message
    ? `Não foi possível enviar a comanda: ${message}`
    : "Não foi possível enviar a comanda para a impressora.";
}

async function claimUsbDevice(device: UsbDevice) {
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  const configuration = device.configuration;
  if (!configuration) throw new Error("A impressora não expôs uma configuração USB.");
  for (const item of configuration.interfaces) {
    for (const alternate of item.alternates) {
      const endpoint =
        alternate.endpoints.find((entry) => entry.direction === "out" && entry.type === "bulk") ??
        alternate.endpoints.find((entry) => entry.direction === "out");
      if (!endpoint) continue;
      await device.claimInterface(item.interfaceNumber);
      return { interfaceNumber: item.interfaceNumber, endpoint: endpoint.endpointNumber };
    }
  }
  throw new Error("Nenhuma saída de dados encontrada na impressora.");
}

async function release(item: Transport) {
  try {
    if (item.kind === "usb") {
      try {
        await item.device.releaseInterface(item.interfaceNumber);
      } catch {
        // interface já liberada
      }
      if (item.device.opened) await item.device.close();
    } else {
      await item.port.close();
    }
  } catch {
    // conexão já tinha caído - nada a fazer
  }
}

export async function connectUsb(): Promise<string | null> {
  const api = usbApi();
  if (!api) return UNSUPPORTED;
  let opened: { device: UsbDevice; interfaceNumber: number; endpoint: number } | null = null;
  try {
    const device = await api.requestDevice({ filters: [] });
    // Reescolher a impressora já conectada não reivindica a interface de novo
    // (o claim anterior continuaria válido e voltar a reclamar derruba tudo).
    const current = transport;
    const claimed =
      current && current.kind === "usb" && current.device === device
        ? { interfaceNumber: current.interfaceNumber, endpoint: current.endpoint }
        : await claimUsbDevice(device);
    opened = { device, ...claimed };
  } catch (error) {
    // Chooser cancelado ou driver bloqueando: a conexão anterior segue de pé.
    if (!transport) setState({ status: "error" });
    return usbErrorText(error);
  }
  const previous = transport;
  transport = { kind: "usb", ...opened };
  setState({ status: "connected", label: usbLabel(opened.device) });
  if (previous && !(previous.kind === "usb" && previous.device === opened.device))
    await release(previous);
  return null;
}

export async function connectSerial(): Promise<string | null> {
  const api = serialApi();
  if (!api) return UNSUPPORTED;
  const current = transport;
  let port: SerialPort;
  try {
    port = await api.requestPort({ filters: [] });
    if (!(current && current.kind === "serial" && current.port === port))
      await port.open({ baudRate: 9600 });
  } catch (error) {
    if (!transport) setState({ status: "error" });
    const message = error instanceof Error ? error.message : String(error ?? "");
    return message || "Falha ao abrir a porta serial.";
  }
  const previous = transport;
  transport = { kind: "serial", port };
  setState({ status: "connected", label: serialLabel(port) });
  if (previous && !(previous.kind === "serial" && previous.port === port)) await release(previous);
  return null;
}

// Reconexão sem chooser na montagem do KDS: só o que o navegador já
// autorizou nesta origem. A promise fica compartilhada - o StrictMode do
// dev monta o efeito duas vezes e duas tentativas simultâneas brigariam
// pelo mesmo `claimInterface`.
let restoreInFlight: Promise<void> | null = null;

async function restoreOnce(): Promise<void> {
  const usb = usbApi();
  if (usb) {
    let devices: UsbDevice[] = [];
    try {
      devices = await usb.getDevices();
    } catch {
      devices = [];
    }
    for (const device of devices) {
      try {
        const claimed = await claimUsbDevice(device);
        transport = { kind: "usb", device, ...claimed };
        setState({ status: "connected", label: usbLabel(device) });
        return;
      } catch {
        // tenta a próxima autorizada
      }
    }
  }
  const serial = serialApi();
  if (serial) {
    let ports: SerialPort[] = [];
    try {
      ports = await serial.getPorts();
    } catch {
      ports = [];
    }
    for (const port of ports) {
      try {
        await port.open({ baudRate: 9600 });
        transport = { kind: "serial", port };
        setState({ status: "connected", label: serialLabel(port) });
        return;
      } catch {
        // tenta a próxima autorizada
      }
    }
  }
}

export function restorePrinter(): Promise<void> {
  if (transport) return Promise.resolve();
  if (!restoreInFlight)
    restoreInFlight = restoreOnce().finally(() => {
      restoreInFlight = null;
    });
  return restoreInFlight;
}

export async function disconnect(): Promise<void> {
  const current = transport;
  transport = null;
  setState({ status: "disconnected" });
  if (current) await release(current);
}

export async function print(bytes: Uint8Array): Promise<string | null> {
  const current = transport;
  if (!current) return "Impressora não conectada.";
  try {
    if (current.kind === "usb") {
      const result = await current.device.transferOut(current.endpoint, bytes);
      if (result?.status && result.status !== "ok") throw new Error(`status ${result.status}`);
    } else {
      const writable = current.port.writable;
      if (!writable) throw new Error("a porta serial não está disponível.");
      const writer = writable.getWriter();
      try {
        await writer.write(bytes);
      } finally {
        writer.releaseLock();
      }
    }
    if (state.status !== "connected") setState({ status: "connected", label: state.label });
    return null;
  } catch (error) {
    // Nada de estado corrompido: marca o erro e deixa o usuário reconectar.
    setState({ status: "error", label: state.label });
    return printErrorText(error);
  }
}

// ------------------------------------------------------------------ encoder
// Comandos mínimos (D10): init, texto, negrito, tamanho, feed e corte com
// fallback - modelo sem corte imprime sem cortar em vez de falhar.
export function ticketEscpos(order: Order, options: TicketOptions): Uint8Array {
  const columns = ticketColumns(options.paperWidth);
  const lines = buildTicket(order, options.restaurantName, columns);
  const render = (withCut: boolean) => {
    const encoder = new ReceiptPrinterEncoder({ columns, language: "esc-pos" });
    encoder.initialize();
    encoder.codepage("auto");
    encoder.align("left");
    encoder.size(1, 1);
    for (const line of lines) encoder.bold(Boolean(line.bold)).line(line.text);
    encoder.bold(false);
    encoder.newline(3);
    if (withCut) {
      try {
        encoder.cut("partial");
      } catch {
        // modelo sem corte: segue sem
      }
    }
    return encoder.encode();
  };
  try {
    return render(true);
  } catch {
    return render(false);
  }
}

// ------------------------------------------------ ponte de rede (TCP 9100)
// Navegadores não abrem socket TCP 9100 diretamente. A ponte local
// (`scripts/print-bridge.mjs`) recebe os mesmos bytes ESC/POS em base64 via
// HTTP e encaminha para a impressora Wi-Fi/Ethernet na rede do restaurante.
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export const isBridgeConfigured = (
  settings: { bridgeUrl?: string | null } | null | undefined,
): boolean => Boolean(settings?.bridgeUrl?.trim());

// Aceita "192.168.0.50:9123", "http://127.0.0.1:9123" ou a URL completa.
// Sem caminho, assume /print (rota que a ponte expõe).
export function normalizeBridgeUrl(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  try {
    const url = new URL(withProtocol);
    if (url.protocol !== "http:" && url.protocol !== "https:") return raw;
    if (!url.pathname || url.pathname === "/") url.pathname = "/print";
    return url.toString();
  } catch {
    return raw;
  }
}

export type BridgeTestResult = { ok: boolean; message: string };

// Testa se a ponte está de pé (GET /health no mesmo host/porta da URL /print).
export async function testBridge(input: {
  bridgeUrl: string;
  token?: string;
}): Promise<BridgeTestResult> {
  const raw = input.bridgeUrl.trim();
  if (!raw) {
    return { ok: false, message: "Informe a URL da ponte (ex.: http://127.0.0.1:9123/print)." };
  }
  let healthUrl: string;
  try {
    const parsed = new URL(normalizeBridgeUrl(raw));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("protocol");
    parsed.pathname = "/health";
    parsed.search = "";
    parsed.hash = "";
    healthUrl = parsed.toString();
  } catch {
    return { ok: false, message: "URL da ponte inválida. Use o formato http://127.0.0.1:9123/print." };
  }
  try {
    const headers: Record<string, string> = {};
    if (input.token?.trim()) headers.Authorization = `Bearer ${input.token.trim()}`;
    const response = await fetch(healthUrl, { method: "GET", headers });
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean;
      printerHost?: string | null;
      printerPort?: number;
      error?: string;
    } | null;
    if (!response.ok || !payload?.ok) {
      return { ok: false, message: payload?.error || `A ponte respondeu HTTP ${response.status}.` };
    }
    const printer = payload.printerHost
      ? ` Impressora padrão da ponte: ${payload.printerHost}:${payload.printerPort ?? 9100}.`
      : " A ponte não tem impressora padrão; informe o IP da impressora abaixo.";
    return { ok: true, message: `Ponte online.${printer}` };
  } catch {
    return {
      ok: false,
      message:
        "Não foi possível conectar à ponte. Verifique se o print-bridge.mjs está rodando neste computador.",
    };
  }
}

export async function printViaBridge(input: {
  bridgeUrl: string;
  bytes: Uint8Array;
  host?: string;
  port?: number;
  token?: string;
}): Promise<string | null> {
  const raw = input.bridgeUrl?.trim() ?? "";
  if (!raw) return "Configure a URL da ponte de impressão (ex.: http://127.0.0.1:9123/print).";
  const url = normalizeBridgeUrl(raw);
  if (!/^https?:\/\//i.test(url)) {
    return "URL da ponte inválida. Use o formato http://127.0.0.1:9123/print.";
  }
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (input.token?.trim()) headers.Authorization = `Bearer ${input.token.trim()}`;
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        host: input.host?.trim() || undefined,
        port: input.port ?? 9100,
        base64: bytesToBase64(input.bytes),
      }),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      return payload?.error || `Ponte respondeu HTTP ${response.status}.`;
    }
    return null;
  } catch {
    return "Não foi possível conectar à ponte de impressão local (TCP 9100). Verifique se a ponte print-bridge.mjs está rodando neste computador.";
  }
}
