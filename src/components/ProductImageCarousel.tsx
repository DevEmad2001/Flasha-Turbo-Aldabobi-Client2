import { useCallback, useState } from "react";
import { ChevronLeft, ChevronRight, ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ProductImageCarouselProps {
  image?: string | null;
  alt: string;
  productId: string;
  className?: string;
  showArrows?: boolean;
  noImageText?: string;
}

export function ProductImageCarousel({
  image,
  alt,
  productId,
  className = "",
  showArrows = true,
  noImageText = "لا توجد صورة",
}: ProductImageCarouselProps) {
  const hasImage = Boolean(image && image.trim());
  const images = hasImage ? [image!.trim()] : [];

  const [currentIndex, setCurrentIndex] = useState(0);
  const [hasError, setHasError] = useState(false);

  const displaySrc = images[currentIndex] || "";
  const canShowArrows = showArrows && images.length > 1;

  const goPrev = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (images.length > 1) {
        setCurrentIndex((i) => (i - 1 + images.length) % images.length);
        setHasError(false);
      }
    },
    [images.length]
  );

  const goNext = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (images.length > 1) {
        setCurrentIndex((i) => (i + 1) % images.length);
        setHasError(false);
      }
    },
    [images.length]
  );

  const handleError = useCallback(() => {
    setHasError(true);
  }, []);

  // لا توجد صورة مرفوعة (أو فشل تحميلها) - عرض placeholder فقط بدون demo
  if (!hasImage || hasError) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-muted text-muted-foreground ${className}`}
      >
        <ImageIcon size={40} className="opacity-40 mb-1" />
        <span className="text-xs opacity-70">{noImageText}</span>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden group ${className}`}>
      <img
        src={displaySrc}
        alt={alt}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        loading="lazy"
        decoding="async"
        onError={handleError}
      />
      {canShowArrows && (
        <>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full opacity-0 group-hover:opacity-90 transition-opacity shadow-md"
            onClick={goPrev}
            aria-label="الصورة السابقة"
          >
            <ChevronRight size={18} />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="absolute left-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full opacity-0 group-hover:opacity-90 transition-opacity shadow-md"
            onClick={goNext}
            aria-label="الصورة التالية"
          >
            <ChevronLeft size={18} />
          </Button>
        </>
      )}
    </div>
  );
}
