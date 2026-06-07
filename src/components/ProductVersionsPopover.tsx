import React, { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Package, Plus } from "lucide-react";

// Array of colors for versions - using semantic tokens and variations
const versionColors = [
  "bg-blue-500/20 text-blue-400 border-blue-500/30",
  "bg-green-500/20 text-green-400 border-green-500/30",
  "bg-purple-500/20 text-purple-400 border-purple-500/30",
  "bg-orange-500/20 text-orange-400 border-orange-500/30",
  "bg-pink-500/20 text-pink-400 border-pink-500/30",
  "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
  "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  "bg-red-500/20 text-red-400 border-red-500/30",
  "bg-indigo-500/20 text-indigo-400 border-indigo-500/30",
  "bg-teal-500/20 text-teal-400 border-teal-500/30",
];

interface ProductVersionsPopoverProps {
  productName: string;
  versions: string[];
  children: React.ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  onAdd?: () => void;
  showAddButton?: boolean;
  price?: number;
}

export const ProductVersionsPopover: React.FC<ProductVersionsPopoverProps> = ({
  productName,
  versions,
  children,
  side = "top",
  onAdd,
  showAddButton = false,
  price,
}) => {
  const [open, setOpen] = useState(false);

  const handleAdd = () => {
    if (onAdd) {
      onAdd();
      setOpen(false);
    }
  };

  // If has versions, show popover for version info; otherwise add directly
  if (versions && versions.length > 0) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <div className="cursor-pointer">{children}</div>
        </PopoverTrigger>
        <PopoverContent 
          side={side} 
          className="w-72 p-3" 
          onClick={(e) => e.stopPropagation()}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div className="flex items-center gap-2">
                <Package className="text-primary" size={18} />
                <h4 className="font-semibold text-sm">{productName}</h4>
              </div>
              {price !== undefined && (
                <span className="text-primary font-bold text-sm">{price} د.أ</span>
              )}
            </div>
            
            <div>
              <p className="text-xs text-muted-foreground mb-2">
                الإصدارات المتوافقة ({versions.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {versions.map((version, index) => (
                  <Badge
                    key={index}
                    variant="outline"
                    className={`text-xs px-2 py-0.5 border ${versionColors[index % versionColors.length]}`}
                  >
                    {version}
                  </Badge>
                ))}
              </div>
            </div>

            {showAddButton && onAdd && (
              <Button 
                onClick={handleAdd}
                className="w-full h-9 gap-2"
                size="sm"
              >
                <Plus size={16} />
                إضافة للسلة
              </Button>
            )}
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  // No versions: add directly on click when stock available
  if (showAddButton && onAdd) {
    return (
      <div className="cursor-pointer" onClick={() => { onAdd(); }}>
        {children}
      </div>
    );
  }

  return <>{children}</>;
};

// Helper component to display colored inline versions (for list items)
export const ColoredVersionsList: React.FC<{ 
  versions: string[]; 
  maxShow?: number;
  className?: string;
}> = ({ versions, maxShow = 3, className = "" }) => {
  if (!versions || versions.length === 0) return null;
  
  const displayVersions = versions.slice(0, maxShow);
  const hasMore = versions.length > maxShow;
  
  return (
    <span className={`flex flex-wrap gap-1 mt-0.5 ${className}`}>
      {displayVersions.map((version, index) => (
        <span
          key={index}
          className={`text-[10px] px-1.5 py-0 rounded-sm border ${versionColors[index % versionColors.length]}`}
        >
          {version}
        </span>
      ))}
      {hasMore && (
        <span className="text-[10px] text-muted-foreground">
          +{versions.length - maxShow}
        </span>
      )}
    </span>
  );
};

export default ProductVersionsPopover;
