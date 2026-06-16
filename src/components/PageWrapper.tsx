import { ReactNode } from "react";

interface PageWrapperProps {
  children: ReactNode;
  title?: string;
  description?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  gradient?: string;
}

export default function PageWrapper({ 
  children, 
  title, 
  description, 
  icon,
  actions,
  gradient = "from-primary to-accent"
}: PageWrapperProps) {
  return (
    <div className="app-page-root">
      {/* Animated Background Elements — clamped so they never widen the viewport */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute top-0 right-0 h-72 w-72 max-w-[90vw] bg-primary/5 blur-3xl animate-pulse sm:h-96 sm:w-96" />
        <div className="absolute bottom-0 left-0 h-64 w-64 max-w-[90vw] bg-accent/5 blur-3xl animate-pulse animation-delay-200 sm:h-80 sm:w-80" />
        <div className="absolute left-1/2 top-1/2 h-[min(100vw,800px)] w-[min(100vw,800px)] -translate-x-1/2 -translate-y-1/2 bg-gradient-to-r from-primary/3 to-accent/3 blur-3xl animate-spin-slow opacity-30" />
      </div>
      
      <div className="space-y-4 animate-fade-in sm:space-y-6">
        {(title || description || icon || actions) && (
          <div className="mobile-page-header-row">
          <div className="mobile-page-header-brand">
            {icon && (
              <div className={`mobile-page-icon group bg-gradient-to-br ${gradient}`}>
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                <div className="text-white">
                  {icon}
                </div>
                {/* Glow effect */}
                <div className={`absolute -inset-1 rounded-2xl bg-gradient-to-br ${gradient} opacity-30 blur-lg -z-10`} />
              </div>
            )}
            <div className="min-w-0">
              {title && (
                <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-foreground animate-slide-in-right" style={{ animationDelay: '100ms' }}>
                  {title}
                </h1>
              )}
              {description && (
                <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 sm:mt-1 animate-slide-in-right" style={{ animationDelay: '200ms' }}>
                  {description}
                </p>
              )}
            </div>
          </div>
          
          {actions && (
            <div className="w-full sm:w-auto shrink-0 animate-scale-in" style={{ animationDelay: '300ms' }}>
              {actions}
            </div>
          )}
          </div>
        )}
        
        {/* Content with staggered animation */}
        <div className="animate-fade-in-up" style={{ animationDelay: '150ms' }}>
          {children}
        </div>
      </div>
    </div>
  );
}
