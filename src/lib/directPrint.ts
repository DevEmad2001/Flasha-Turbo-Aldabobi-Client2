/** Direct thermal printing settings & Web Bluetooth ESC/POS helpers (per-device, localStorage). */

import { encodeWindows1256 } from "./escPosEncoding";
import { pngDataUrlToEscPosRaster } from "./printAsImage";

export type PrinterConnectionType = "bluetooth" | "usb" | "serial" | "system";

export type PaperWidthMm = 58 | 80;

export interface DirectPrintSettings {
  enabled: boolean;
  connectionType: PrinterConnectionType;
  paperWidthMm: PaperWidthMm;
  cutAfterPrint: boolean;
  /** Last paired device name (display only — BLE must reconnect each session). */
  deviceName?: string;
}

const STORAGE_KEY = "flasha_direct_print_settings";

const DEFAULT_SETTINGS: DirectPrintSettings = {
  enabled: false,
  connectionType: "bluetooth",
  paperWidthMm: 80,
  cutAfterPrint: true,
};

/** Common BLE thermal printer services (58/80mm ESC/POS). */
const BLE_SERVICE_UUIDS = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
];

const BLE_WRITE_CHAR_UUIDS = [
  "0000ae01-0000-1000-8000-00805f9b34fb",
  "49535343-8841-43f4-a8d4-ecbe34729bb3",
  "0000ae01-0000-1000-8000-00805f9b34fb",
  "0000ff02-0000-1000-8000-00805f9b34fb",
];

let connectedDevice: BluetoothDevice | null = null;
let writeCharacteristic: BluetoothRemoteGATTCharacteristic | null = null;

export function getDirectPrintSettings(): DirectPrintSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<DirectPrintSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      paperWidthMm: parsed.paperWidthMm === 58 ? 58 : 80,
      connectionType: parsed.connectionType ?? DEFAULT_SETTINGS.connectionType,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveDirectPrintSettings(patch: Partial<DirectPrintSettings>): DirectPrintSettings {
  const next = { ...getDirectPrintSettings(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* localStorage unavailable */
  }
  return next;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== "undefined" && "bluetooth" in navigator;
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== "undefined" && "serial" in navigator;
}

export function isWebUsbSupported(): boolean {
  return typeof navigator !== "undefined" && "usb" in navigator;
}

export function getConnectedPrinterLabel(): string | null {
  if (connectedDevice?.gatt?.connected) {
    return connectedDevice.name || connectedDevice.id || null;
  }
  return null;
}

export function isPrinterConnected(): boolean {
  return !!(connectedDevice?.gatt?.connected && writeCharacteristic);
}

export async function disconnectPrinter(): Promise<void> {
  try {
    if (connectedDevice?.gatt?.connected) {
      connectedDevice.gatt.disconnect();
    }
  } catch {
    /* ignore */
  }
  connectedDevice = null;
  writeCharacteristic = null;
}

async function findWritableCharacteristic(server: BluetoothRemoteGATTServer): Promise<BluetoothRemoteGATTCharacteristic | null> {
  for (const serviceUuid of BLE_SERVICE_UUIDS) {
    try {
      const service = await server.getPrimaryService(serviceUuid);
      for (const charUuid of BLE_WRITE_CHAR_UUIDS) {
        try {
          const ch = await service.getCharacteristic(charUuid);
          if (ch.properties.write || ch.properties.writeWithoutResponse) return ch;
        } catch {
          /* try next */
        }
      }
      const chars = await service.getCharacteristics();
      const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
      if (writable) return writable;
    } catch {
      /* try next service */
    }
  }
  return null;
}

export async function connectBluetoothPrinter(): Promise<string> {
  if (!isWebBluetoothSupported()) {
    throw new Error("Web Bluetooth غير مدعوم في هذا المتصفح");
  }

  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_SERVICE_UUIDS,
  });

  if (!device.gatt) throw new Error("الجهاز لا يدعم GATT");

  const server = await device.gatt.connect();
  const characteristic = await findWritableCharacteristic(server);
  if (!characteristic) {
    device.gatt.disconnect();
    throw new Error("لم يُعثر على خاصية كتابة للطابعة");
  }

  connectedDevice = device;
  writeCharacteristic = characteristic;

  device.addEventListener("gattserverdisconnected", () => {
    connectedDevice = null;
    writeCharacteristic = null;
  });

  const name = device.name || device.id || "Bluetooth printer";
  saveDirectPrintSettings({ deviceName: name });
  return name;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function escInit(): Uint8Array {
  return new Uint8Array([0x1b, 0x40]);
}

/** Disable GB2312/GBK mode on Chinese-made thermal printers (otherwise UTF-8 Arabic prints as Chinese). */
function escCancelChineseMode(): Uint8Array {
  return new Uint8Array([0x1c, 0x2e]);
}

/** Arabic international character set (ESC R 13). */
function escSelectArabicCharset(): Uint8Array {
  return new Uint8Array([0x1b, 0x52, 13]);
}

/** Windows-1256 code page — matches encodeWindows1256() (ESC t 46 on Epson-compatible printers). */
function escSelectWindows1256CodePage(): Uint8Array {
  return new Uint8Array([0x1b, 0x74, 46]);
}

function escArabicPrintSetup(): Uint8Array {
  return concatBytes(escInit(), escCancelChineseMode(), escSelectArabicCharset(), escSelectWindows1256CodePage());
}

function escAlignCenter(): Uint8Array {
  return new Uint8Array([0x1b, 0x61, 0x01]);
}

function escAlignLeft(): Uint8Array {
  return new Uint8Array([0x1b, 0x61, 0x00]);
}

function escBold(on: boolean): Uint8Array {
  return new Uint8Array([0x1b, 0x45, on ? 1 : 0]);
}

function escFeed(lines = 3): Uint8Array {
  return new Uint8Array([0x1b, 0x64, Math.min(255, Math.max(0, lines))]);
}

function escCut(partial = false): Uint8Array {
  return new Uint8Array([0x1d, 0x56, partial ? 1 : 0]);
}

function escLine(text: string): Uint8Array {
  return concatBytes(encodeWindows1256(`${text}\n`));
}

async function writeEscPos(data: Uint8Array): Promise<void> {
  if (!writeCharacteristic) throw new Error("الطابعة غير مربوطة");

  const chunkSize = writeCharacteristic.properties.writeWithoutResponse ? 512 : 128;
  for (let i = 0; i < data.length; i += chunkSize) {
    const chunk = data.slice(i, i + chunkSize);
    if (writeCharacteristic.properties.writeWithoutResponse) {
      await writeCharacteristic.writeValueWithoutResponse(chunk);
    } else {
      await writeCharacteristic.writeValue(chunk);
    }
    if (data.length > chunkSize) {
      await new Promise((r) => setTimeout(r, 30));
    }
  }
}

export function shouldUseDirectPrint(): boolean {
  const s = getDirectPrintSettings();
  if (!s.enabled) return false;
  if (s.connectionType === "system") return false;
  if (s.connectionType === "bluetooth") return isPrinterConnected();
  return false;
}

function htmlBodyToPlainText(html: string): string {
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch?.[1] ?? html;
  const el = document.createElement("div");
  el.innerHTML = body
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<hr[^>]*>/gi, "\n---\n");
  return (el.innerText || el.textContent || "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function sendDirectPrintFromPng(pngDataUrl: string): Promise<void> {
  const settings = getDirectPrintSettings();
  const raster = await pngDataUrlToEscPosRaster(pngDataUrl, settings.paperWidthMm);
  const parts: Uint8Array[] = [
    escInit(),
    escAlignCenter(),
    raster,
    escFeed(4),
  ];
  if (settings.cutAfterPrint) parts.push(escCut(false));

  await writeEscPos(concatBytes(...parts));
}

export async function sendDirectPrintFromHtml(html: string): Promise<void> {
  const settings = getDirectPrintSettings();
  const text = htmlBodyToPlainText(html);
  const width = settings.paperWidthMm === 58 ? 32 : 48;
  const lines = text.split("\n").flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed) return [""];
    if (trimmed.length <= width) return [trimmed];
    const chunks: string[] = [];
    for (let i = 0; i < trimmed.length; i += width) {
      chunks.push(trimmed.slice(i, i + width));
    }
    return chunks;
  });

  const parts: Uint8Array[] = [escArabicPrintSetup(), escAlignLeft()];
  for (const line of lines) {
    parts.push(escLine(line));
  }
  parts.push(escFeed(4));
  if (settings.cutAfterPrint) parts.push(escCut(false));

  await writeEscPos(concatBytes(...parts));
}

export async function printDirectTestReceipt(language: "ar" | "en"): Promise<void> {
  const settings = getDirectPrintSettings();
  const isAr = language === "ar";
  const title = isAr ? "طباعة اختبار" : "Test print";
  const company = "FLASHA";
  const width = settings.paperWidthMm;
  const now = new Date().toLocaleString(isAr ? "ar-EG" : "en-US");

  const parts: Uint8Array[] = [
    escArabicPrintSetup(),
    escAlignCenter(),
    escBold(true),
    escLine(company),
    escBold(false),
    escLine(title),
    escLine(`${width}mm`),
    escAlignLeft(),
    escLine("---"),
    escLine(isAr ? `التاريخ: ${now}` : `Date: ${now}`),
    escLine(isAr ? "الاتصال: بلوتوث ESC/POS" : "Connection: Bluetooth ESC/POS"),
    escLine(isAr ? "الطباعة المباشرة تعمل بنجاح" : "Direct printing works"),
    escFeed(4),
  ];
  if (settings.cutAfterPrint) parts.push(escCut(false));

  await writeEscPos(concatBytes(...parts));
}
