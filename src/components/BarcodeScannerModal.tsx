import { useEffect, useRef, useState, useCallback } from "react";
import { Camera, CameraOff, Upload, X, ScanLine } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetect: (barcode: string) => void;
}

const SUPPORTED_FORMATS = [
  "ean_13", "ean_8", "code_128", "code_39", "code_93",
  "upc_a", "upc_e", "qr_code", "itf", "codabar",
  "data_matrix", "aztec", "pdf417",
];

const isBarcodeDetectorSupported = () =>
  typeof globalThis !== "undefined" &&
  "BarcodeDetector" in globalThis &&
  typeof (globalThis as unknown as { BarcodeDetector: new (...args: unknown[]) => { detect: (...args: unknown[]) => unknown } }).BarcodeDetector.prototype.detect === "function";

type ZxingReader = {
  decodeFromVideoElement: (
    el: HTMLVideoElement,
    cb: (result: { getText: () => string } | null, err?: Error) => void
  ) => void;
  decodeFromImageUrl: (url: string) => Promise<{ getText: () => string }>;
  reset: () => void;
  stop: () => void;
};

export default function BarcodeScannerModal({ open, onClose, onDetect }: BarcodeScannerModalProps) {
  const { t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const zxingRef = useRef<ZxingReader | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const nativeDetector = isBarcodeDetectorSupported();

  const scanLoopRef = useRef<number | null>(null);

  const stopScanLoop = useCallback(() => {
    if (scanLoopRef.current != null) {
      cancelAnimationFrame(scanLoopRef.current);
      scanLoopRef.current = null;
    }
  }, []);

  const stopScan = useCallback(() => {
    stopScanLoop();
    if (zxingRef.current) {
      try { zxingRef.current.stop(); } catch { /* ignore */ }
      try { zxingRef.current.reset(); } catch { /* ignore */ }
      zxingRef.current = null;
    }
  }, [stopScanLoop]);

  const stopCamera = useCallback(() => {
    stopScan();
    setCameraOn(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, [stopScan]);

  const processScan = useCallback(async (code: string) => {
    if (!code) return;
    onDetect(code);
    stopCamera();
    onClose();
  }, [onDetect, onClose, stopCamera]);

  const startScanLoop = useCallback(() => {
    stopScanLoop();
    if (nativeDetector) {
      const BD = globalThis.BarcodeDetector as unknown as new (opts: { formats: string[] }) => {
        detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
      };
      const detector = new BD({ formats: SUPPORTED_FORMATS });

      const tick = async () => {
        const v = videoRef.current;
        if (!v?.srcObject) return;
        try {
          const codes = await detector.detect(v);
          if (codes?.length && codes[0]?.rawValue) {
            await processScan(codes[0].rawValue);
            return;
          }
        } catch {
          /* ignore frame errors */
        }
        scanLoopRef.current = requestAnimationFrame(tick);
      };
      scanLoopRef.current = requestAnimationFrame(tick);
    } else {
      void import("@zxing/library").then(({ BrowserMultiFormatReader }) => {
        const video = videoRef.current;
        if (!video?.srcObject) return;
        const reader = new BrowserMultiFormatReader() as unknown as ZxingReader;
        zxingRef.current = reader;
        reader.decodeFromVideoElement(video, (result) => {
          if (result) {
            const code = result.getText();
            if (code) void processScan(code);
          }
        });
      });
    }
  }, [nativeDetector, processScan, stopScanLoop]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
    } catch (err) {
      const msg = (err as DOMException)?.name === "NotAllowedError"
        ? "تم رفض إذن الكاميرا. يرجى السماح بالوصول إلى الكاميرا."
        : "تعذر فتح الكاميرا. تحقق من الأذونات.";
      setCameraError(msg);
    }
  }, []);

  useEffect(() => {
    if (!cameraOn || !streamRef.current) return;
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    const attach = async () => {
      video.srcObject = streamRef.current;
      try {
        await video.play();
      } catch {
        if (!cancelled) {
          setCameraError("تعذر تشغيل الكاميرا. حاول مرة أخرى.");
        }
        return;
      }
      if (!cancelled) startScanLoop();
    };
    void attach();
    return () => {
      cancelled = true;
      stopScanLoop();
    };
  }, [cameraOn, startScanLoop, stopScanLoop]);

  const handleUploadImage = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      if (nativeDetector) {
        const bitmap = await createImageBitmap(file);
        const BD = globalThis.BarcodeDetector as unknown as new (opts: { formats: string[] }) => {
          detect: (src: ImageBitmap) => Promise<{ rawValue: string }[]>;
        };
        const detector = new BD({ formats: SUPPORTED_FORMATS });
        const codes = await detector.detect(bitmap);
        bitmap.close();
        if (codes?.length && codes[0]?.rawValue) {
          await processScan(codes[0].rawValue);
          return;
        }
      } else {
        const imageUrl = URL.createObjectURL(file);
        const { BrowserMultiFormatReader } = await import("@zxing/library");
        const reader = new BrowserMultiFormatReader() as unknown as ZxingReader;
        const result = await reader.decodeFromImageUrl(imageUrl);
        URL.revokeObjectURL(imageUrl);
        const code = result.getText();
        if (code) {
          await processScan(code);
          return;
        }
      }
      setCameraError("لم يتم العثور على باركود في الصورة.");
    } catch {
      setCameraError("فشل قراءة الصورة. تأكد من وضوح الباركود.");
    }

    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [processScan, nativeDetector]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraError(null);
    }
    return stopCamera;
  }, [open, stopCamera]);

  return (
    <Dialog open={open} onOpenChange={(open) => { if (!open) { stopCamera(); onClose(); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanLine className="h-5 w-5" />
            {t("مسح الباركود", "Barcode Scanner")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div
            ref={containerRef}
            className="relative overflow-hidden rounded-xl bg-black aspect-[4/3] w-full"
          >
            <video
              ref={videoRef}
              className={`absolute inset-0 h-full w-full object-cover ${cameraOn ? "block" : "hidden"}`}
              playsInline
              muted
              autoPlay
            />
            {!cameraOn && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <ScanLine className="h-12 w-12 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">
                  {t("اضغط على زر الكاميرا لبدء المسح المباشر", "Press Camera to start live scanning")}
                </p>
              </div>
            )}

            {cameraOn && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-1/3 w-3/5 rounded-lg border-2 border-primary/60" />
              </div>
            )}

            {cameraError && (
              <div className="absolute inset-x-0 bottom-0 bg-destructive/90 p-2 text-center text-xs text-destructive-foreground">
                {cameraError}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!cameraOn ? (
              <Button type="button" variant="outline" size="sm" onClick={() => void startCamera()}>
                <Camera className="h-4 w-4" />
                {t("كاميرا مباشر", "Live Camera")}
              </Button>
            ) : (
              <Button type="button" variant="secondary" size="sm" onClick={stopCamera}>
                <CameraOff className="h-4 w-4" />
                {t("إيقاف", "Stop")}
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              {t("من صورة", "Upload Image")}
            </Button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleUploadImage}
            />

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mr-auto"
              onClick={() => { stopCamera(); onClose(); }}
            >
              <X className="h-4 w-4" />
              {t("إغلاق", "Close")}
            </Button>
          </div>

          {!nativeDetector && (
            <p className="text-xs text-muted-foreground">
              {t("تم التبديل إلى مكتبة برمجية للمسح — تعمل على جميع المتصفحات", "Fallback to software scanner — works on all browsers")}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
