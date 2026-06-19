import { useEffect, useRef, useState, useCallback } from "react";
import { Camera, CameraOff, Upload, X, Type } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { extractProductNameFromOcr } from "@/lib/ocrProductName";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface TextOcrModalProps {
  open: boolean;
  onClose: () => void;
  onDetect: (text: string) => void;
}

const cleanOcrText = (raw: string): string => {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .trim();
};

export default function TextOcrModal({ open, onClose, onDetect }: TextOcrModalProps) {
  const { t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const stopCamera = useCallback(() => {
    setCameraOn(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const runOcr = useCallback(async (imageSource: string | HTMLCanvasElement) => {
    setScanning(true);
    setCameraError(null);
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("ara+eng");
      const { data } = await worker.recognize(imageSource);
      await worker.terminate();
      const text = extractProductNameFromOcr(cleanOcrText(data.text || ""));
      if (!text) {
        setCameraError(t("لم يتم العثور على نص في الصورة", "No text found in the image"));
        return;
      }
      onDetect(text);
      stopCamera();
      onClose();
    } catch {
      setCameraError(t("فشل قراءة النص. حاول مرة أخرى", "Failed to read text. Try again"));
    } finally {
      setScanning(false);
    }
  }, [onDetect, onClose, stopCamera, t]);

  const captureFromCamera = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    await runOcr(canvas);
  }, [runOcr]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
    } catch (err) {
      const msg = (err as DOMException)?.name === "NotAllowedError"
        ? t("تم رفض إذن الكاميرا", "Camera permission denied")
        : t("تعذر فتح الكاميرا", "Could not open camera");
      setCameraError(msg);
    }
  }, [t]);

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
          setCameraError(t("تعذر تشغيل الكاميرا", "Could not start camera preview"));
        }
      }
    };
    void attach();
    return () => {
      cancelled = true;
    };
  }, [cameraOn, t]);

  const handleUploadImage = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const imageUrl = URL.createObjectURL(file);
    try {
      await runOcr(imageUrl);
    } finally {
      URL.revokeObjectURL(imageUrl);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }, [runOcr]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraError(null);
      setScanning(false);
    }
    return stopCamera;
  }, [open, stopCamera]);

  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) { stopCamera(); onClose(); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Type className="h-5 w-5" />
            {t("قراءة اسم المنتج بالكاميرا", "Read product name with camera")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="relative overflow-hidden rounded-xl bg-black aspect-[4/3] w-full">
            <video
              ref={videoRef}
              className={`absolute inset-0 h-full w-full object-cover ${cameraOn ? "block" : "hidden"}`}
              playsInline
              muted
              autoPlay
            />
            {!cameraOn && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <Type className="h-12 w-12 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">
                  {t("وجّه الكاميرا نحو اسم المنتج ثم التقط صورة", "Point the camera at the product name then capture")}
                </p>
              </div>
            )}

            {cameraError && (
              <div className="absolute inset-x-0 bottom-0 bg-destructive/90 p-2 text-center text-xs text-destructive-foreground">
                {cameraError}
              </div>
            )}
          </div>

          <canvas ref={canvasRef} className="hidden" />

          <div className="flex flex-wrap items-center gap-2">
            {!cameraOn ? (
              <Button type="button" variant="outline" size="sm" onClick={() => void startCamera()} disabled={scanning}>
                <Camera className="h-4 w-4" />
                {t("فتح الكاميرا", "Open Camera")}
              </Button>
            ) : (
              <>
                <Button type="button" variant="default" size="sm" onClick={() => void captureFromCamera()} disabled={scanning}>
                  {scanning ? t("جاري القراءة...", "Reading...") : t("التقاط وقراءة", "Capture & Read")}
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={stopCamera} disabled={scanning}>
                  <CameraOff className="h-4 w-4" />
                  {t("إيقاف", "Stop")}
                </Button>
              </>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={scanning}
            >
              <Upload className="h-4 w-4" />
              {t("من صورة", "From Image")}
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
