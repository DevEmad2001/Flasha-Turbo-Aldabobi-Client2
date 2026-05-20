import * as React from "react";
import { createPortal } from "react-dom";

interface SimpleModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}

export function SimpleModal({ open, onClose, title, description, children }: SimpleModalProps) {
  /**
   * Lock scroll only while open. Do not set overflow when closed: assigning
   * `body.style.overflow = 'unset'` leaves an inline rule that overrides
   * global CSS (e.g. overflow-x on body) and leaks to every route after
   * leaving the page that mounted this modal.
   */
  React.useEffect(() => {
    if (!open) return;
    const body = document.body;
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open) return <div aria-hidden style={{ display: 'none' }} />;

  const modalContent = (
    <div 
      className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fixed inset-0 bg-black/80" aria-hidden />
      <div 
        className="relative z-10 flex max-h-[min(90dvh,calc(100dvh-2rem))] w-full max-w-[calc(100vw-2rem)] min-w-0 flex-col overflow-hidden rounded-lg border bg-background shadow-lg sm:max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b px-3 py-2 sm:px-4 sm:py-3">
          <div className="min-w-0 pe-2">
            <h2 className="text-base font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          <button 
            onClick={onClose} 
            className="shrink-0 rounded p-1.5 hover:bg-muted"
            aria-label="Close"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-2 sm:px-4 sm:py-3">
          {children}
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
