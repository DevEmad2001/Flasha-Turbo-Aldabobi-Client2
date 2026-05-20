import { ReactNode } from "react";
import { TrendingUp, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface StatCardProps {
  title: string;
  value: string | number;
  icon: ReactNode;
  trend?: number;
  trendLabel?: string;
  iconBg?: string;
  className?: string;
}

export function StatCard({ 
  title, 
  value, 
  icon, 
  trend, 
  trendLabel, 
  iconBg = "bg-primary/10 text-primary",
  className 
}: StatCardProps) {
  const isPositive = trend && trend > 0;
  const isNegative = trend && trend < 0;

  return (
    <div className={cn(
      "stat-card group cursor-default",
      className
    )}>
      <div className="flex items-start justify-between">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-muted-foreground font-medium truncate">{title}</p>
          <p className="text-2xl sm:text-3xl font-bold mt-2 text-foreground tracking-tight">{value}</p>
          
          {trend !== undefined && (
            <div className="flex items-center gap-2 mt-3">
              <span className={cn(
                "flex items-center gap-1 text-sm font-medium px-2 py-0.5 rounded-full",
                isPositive && "bg-success/10 text-success",
                isNegative && "bg-destructive/10 text-destructive"
              )}>
                {isPositive ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                {Math.abs(trend)}%
              </span>
              {trendLabel && (
                <span className="text-xs text-muted-foreground">{trendLabel}</span>
              )}
            </div>
          )}
        </div>
        
        <div className={cn(
          "p-3 rounded-xl transition-all duration-300 group-hover:scale-110",
          iconBg
        )}>
          {icon}
        </div>
      </div>
    </div>
  );
}
