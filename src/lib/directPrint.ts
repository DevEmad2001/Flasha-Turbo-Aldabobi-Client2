/** Direct thermal printing settings & Web Bluetooth ESC/POS helpers (per-device, localStorage). */

import { htmlToPngDataUrl, pngDataUrlToEscPosRasterChunks } from "./printAsImage";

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

/** Common BLE thermal printer services (58/80mm portable ESC/POS). */
const BLE_SERVICE_UUIDS = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  "0000fee7-0000-1000-8000-00805f9b34fb",
  "0000ffd0-0000-1000-8000-00805f9b34fb",
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ab00-0000-1000-8000-00805f9b34fb",
  "0000ab80-0000-1000-8000-00805f9b34fb",
];

const BLE_WRITE_CHAR_UUIDS = [
  "0000ae01-0000-1000-8000-00805f9b34fb",
  "49535343-8841-43f4-a8d4-ecbe34729bb3",
  "0000ff02-0000-1000-8000-00805f9b34fb",
  "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
  "0000fee8-0000-1000-8000-00805f9b34fb",
  "0000ffd1-0000-1000-8000-00805f9b34fb",
  "0000fff1-0000-1000-8000-00805f9b34fb",
  "0000ab01-0000-1000-8000-00805f9b34fb",
  "0000ab81-0000-1000-8000-00805f9b34fb",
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

  // Fallback: scan every GATT service (covers unknown 80mm portable models).
  try {
    const services = await server.getPrimaryServices();
    for (const service of services) {
      try {
        const chars = await service.getCharacteristics();
        const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
        if (writable) return writable;
      } catch {
        /* try next */
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** Infer paper width from Bluetooth device name (80mm portable vs 58mm cashier). */
export function inferPaperWidthFromDeviceName(name: string): PaperWidthMm | null {
  const n = name || "";
  if (/\b(58|M35|2\s*inch|2")\b/i.test(n)) return 58;
  if (/\b(80|3\s*inch|3"|M08|PL81|ER-80|OCPP|portable|محمول|xprinter|xp-)/i.test(n)) return 80;
  return null;
}

export function shouldPreferBluetoothThermalPrint(): boolean {
  const s = getDirectPrintSettings();
  return s.connectionType === "bluetooth" && isWebBluetoothSupported();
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
  const paperPatch: Partial<DirectPrintSettings> = {
    deviceName: name,
    enabled: true,
    connectionType: "bluetooth",
  };
  const inferred = inferPaperWidthFromDeviceName(name);
  if (inferred) paperPatch.paperWidthMm = inferred;
  saveDirectPrintSettings(paperPatch);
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

/** Disable GB2312 on Chinese/EVELON thermal printers before raster image. */
function escCancelChineseMode(): Uint8Array {
  return new Uint8Array([0x1c, 0x2e]);
}

function escAlignLeft(): Uint8Array {
  return new Uint8Array([0x1b, 0x61, 0x00]);
}

function escAlignCenter(): Uint8Array {
  return new Uint8Array([0x1b, 0x61, 0x01]);
}

/** Tight line spacing — cleaner raster on 58/80mm printers. */
function escLineSpacingDefault(): Uint8Array {
  return new Uint8Array([0x1b, 0x33, 0x00]);
}

function escFeed(lines = 3): Uint8Array {
  return new Uint8Array([0x1b, 0x64, Math.min(255, Math.max(0, lines))]);
}

function escCut(partial = false): Uint8Array {
  return new Uint8Array([0x1d, 0x56, partial ? 1 : 0]);
}

async function writeEscPos(data: Uint8Array): Promise<void> {
  if (!writeCharacteristic) throw new Error("الطابعة غير مربوطة");

  const chunkSize = writeCharacteristic.properties.writeWithoutResponse ? 180 : 100;
  const delayMs = writeCharacteristic.properties.writeWithoutResponse ? 35 : 60;
  for (let i = 0; i < data.length; i += chunkSize) {
    const chunk = data.slice(i, i + chunkSize);
    if (writeCharacteristic.properties.writeWithoutResponse) {
      await writeCharacteristic.writeValueWithoutResponse(chunk);
    } else {
      await writeCharacteristic.writeValue(chunk);
    }
    if (i + chunkSize < data.length) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

export function isMobileThermalPrintContext(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 0 && window.innerWidth < 1024);
}

/**
 * Prompt BLE pairing when needed. Works on phone and laptop — no separate driver app required.
 */
export async function ensureBluetoothPrinterForPrint(): Promise<boolean> {
  if (!isWebBluetoothSupported()) return false;
  if (isPrinterConnected()) return true;

  saveDirectPrintSettings({ enabled: true, connectionType: "bluetooth" });

  try {
    await connectBluetoothPrinter();
    return isPrinterConnected();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/cancel|abort/i.test(msg)) return false;
    throw err;
  }
}

/** Try ESC/POS Bluetooth print for thermal receipts (any page, any device). */
export async function tryBluetoothThermalPrint(pngDataUrl: string): Promise<boolean> {
  if (!shouldPreferBluetoothThermalPrint()) return false;
  if (!isPrinterConnected()) {
    const connected = await ensureBluetoothPrinterForPrint();
    if (!connected) return false;
  }
  await sendDirectPrintFromPng(pngDataUrl);
  return true;
}

export async function tryDirectThermalPrint(pngDataUrl: string): Promise<boolean> {
  if (!isWebBluetoothSupported()) return false;
  if (!isPrinterConnected()) return false;
  await sendDirectPrintFromPng(pngDataUrl);
  return true;
}

export function shouldUseDirectPrint(): boolean {
  const s = getDirectPrintSettings();
  if (!s.enabled) return false;
  if (s.connectionType === "system") return false;
  if (s.connectionType === "bluetooth") return isPrinterConnected();
  return false;
}

export async function sendDirectPrintFromPng(pngDataUrl: string): Promise<void> {
  const settings = getDirectPrintSettings();
  const rasters = await pngDataUrlToEscPosRasterChunks(pngDataUrl, settings.paperWidthMm);

  await writeEscPos(
    concatBytes(escInit(), escCancelChineseMode(), escLineSpacingDefault(), escAlignLeft())
  );

  for (const raster of rasters) {
    await writeEscPos(raster);
  }

  const tail: Uint8Array[] = [escFeed(4)];
  if (settings.cutAfterPrint) tail.push(escCut(false));
  await writeEscPos(concatBytes(...tail));
}

function buildDirectTestReceiptHtml(isAr: boolean, paperWidthMm: PaperWidthMm): string {
  const now = new Date().toLocaleString(isAr ? "ar-EG" : "en-US");
  const title = isAr ? "طباعة اختبار" : "Test print";
  const dateLabel = isAr ? "التاريخ" : "Date";
  const connLabel = isAr ? "الاتصال" : "Connection";
  const okLabel = isAr ? "الطباعة المباشرة تعمل بنجاح" : "Direct printing works";
  const connValue = isAr ? "بلوتوث ESC/POS (صورة)" : "Bluetooth ESC/POS (image)";

  return `<!DOCTYPE html>
<html dir="${isAr ? "rtl" : "ltr"}" lang="${isAr ? "ar" : "en"}">
<head>
  <meta charset="UTF-8" />
  <style>
    @page { margin: 0; size: ${paperWidthMm}mm auto; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: "Tajawal", system-ui, "Segoe UI", Tahoma, Arial, sans-serif;
      background: #fff; color: #000;
      font-size: 12px; line-height: 1.5;
      width: ${paperWidthMm}mm; padding: 8px;
    }
    .title { text-align: center; font-weight: 700; font-size: 16px; margin-bottom: 4px; }
    .sub { text-align: center; font-size: 11px; color: #555; margin-bottom: 8px; }
    .line { display: flex; justify-content: space-between; padding: 3px 0; }
    .dash { border: none; border-top: 1px dashed #000; margin: 6px 0; }
    .ok { text-align: center; font-weight: 600; margin-top: 8px; }
  </style>
</head>
<body>
  <div class="title">FLASHA</div>
  <div class="sub">${title} — ${paperWidthMm}mm</div>
  <hr class="dash" />
  <div class="line"><span>${dateLabel}</span><span>${now}</span></div>
  <div class="line"><span>${connLabel}</span><span>${connValue}</span></div>
  <hr class="dash" />
  <div class="ok">${okLabel}</div>
</body>
</html>`;
}

/** Test print via PNG raster — Arabic-safe on Chinese thermal printers. */
export async function printDirectTestReceipt(language: "ar" | "en"): Promise<void> {
  const settings = getDirectPrintSettings();
  const isAr = language === "ar";
  const html = buildDirectTestReceiptHtml(isAr, settings.paperWidthMm);
  const pngDataUrl = await htmlToPngDataUrl(html, settings.paperWidthMm);
  await sendDirectPrintFromPng(pngDataUrl);
}
