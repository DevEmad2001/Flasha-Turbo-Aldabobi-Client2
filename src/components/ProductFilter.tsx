import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { Search, Tag, X, Package, ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface ProductFilterProduct {
  id: string;
  name: string;
  category: string;
  stock?: number;
  price?: number;
  versions?: string[];
  [key: string]: any;
}

export interface SelectedProductItem {
  productId: string;
  quantity: number;
  error?: string;
  [key: string]: any;
}

interface ProductFilterProps {
  products: ProductFilterProduct[];
  categories: string[];
  selectedProducts: SelectedProductItem[];
  onProductQuantityChange: (productId: string, quantity: number) => void;
  onCategoriesChange?: (categories: string[]) => void;
  storageKey?: string; // For localStorage persistence
  enableMultiCategory?: boolean;
  enableSearch?: boolean;
  maxStock?: (product: ProductFilterProduct) => number;
  renderProductExtra?: (product: ProductFilterProduct, selected?: SelectedProductItem) => React.ReactNode;
  quantityLabel?: string;
  searchPlaceholder?: string;
  categoryLabel?: string;
  emptyMessage?: string;
  itemsPerPage?: number;
}

export default function ProductFilter({
  products,
  categories,
  selectedProducts,
  onProductQuantityChange,
  onCategoriesChange,
  storageKey,
  enableMultiCategory = true,
  enableSearch = true,
  maxStock,
  renderProductExtra,
  quantityLabel = "الكمية",
  searchPlaceholder = "ابحث عن منتج أو إصدار",
  categoryLabel = "تصفية حسب الفئة",
  emptyMessage = "لا توجد منتجات مطابقة",
  itemsPerPage = 50,
}: ProductFilterProps) {
  // Load saved categories from localStorage
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() => {
    if (storageKey) {
      const saved = localStorage.getItem(`productFilter_${storageKey}_categories`);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {
          return [];
        }
      }
    }
    return [];
  });
  
  const [searchQuery, setSearchQuery] = useState("");
  const [displayCount, setDisplayCount] = useState(itemsPerPage);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  // Save categories to localStorage
  useEffect(() => {
    if (storageKey) {
      localStorage.setItem(`productFilter_${storageKey}_categories`, JSON.stringify(selectedCategories));
    }
    onCategoriesChange?.(selectedCategories);
  }, [selectedCategories, storageKey, onCategoriesChange]);

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        suggestionsRef.current && 
        !suggestionsRef.current.contains(event.target as Node) &&
        searchInputRef.current &&
        !searchInputRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Get products filtered by selected categories only
  const categoryFilteredProducts = useMemo(() => {
    if (selectedCategories.length === 0) return [];
    return products.filter(p => selectedCategories.includes(p.category));
  }, [products, selectedCategories]);

  // Generate search suggestions based on current input
  const suggestions = useMemo(() => {
    if (!searchQuery.trim() || searchQuery.length < 2) return [];
    
    const query = searchQuery.toLowerCase();
    const suggestionSet = new Set<string>();
    const productSuggestions: { type: 'product' | 'version'; text: string; productName?: string }[] = [];
    
    categoryFilteredProducts.forEach(product => {
      // Add product name if matches
      if (product.name.toLowerCase().includes(query)) {
        if (!suggestionSet.has(product.name)) {
          suggestionSet.add(product.name);
          productSuggestions.push({ type: 'product', text: product.name });
        }
      }
      
      // Add matching versions
      if (product.versions && Array.isArray(product.versions)) {
        product.versions.forEach(version => {
          if (version.toLowerCase().includes(query) && !suggestionSet.has(version)) {
            suggestionSet.add(version);
            productSuggestions.push({ type: 'version', text: version, productName: product.name });
          }
        });
      }
    });
    
    return productSuggestions.slice(0, 10); // Limit to 10 suggestions
  }, [searchQuery, categoryFilteredProducts]);

  // Filter products by categories and search
  const filteredProducts = useMemo(() => {
    let result = products;
    
    // Filter by categories
    if (selectedCategories.length > 0) {
      result = result.filter(p => selectedCategories.includes(p.category));
    }
    
    // Filter by search query (including versions)
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(p => 
        p.name.toLowerCase().includes(query) ||
        p.id.toLowerCase().includes(query) ||
        (p.barcode && p.barcode.toLowerCase().includes(query)) ||
        (p.sku && p.sku.toLowerCase().includes(query)) ||
        (p.versions && Array.isArray(p.versions) && p.versions.some(v => v.toLowerCase().includes(query)))
      );
    }
    
    return result;
  }, [products, selectedCategories, searchQuery]);

  // Paginated products for performance
  const displayedProducts = useMemo(() => {
    return filteredProducts.slice(0, displayCount);
  }, [filteredProducts, displayCount]);

  const handleCategoryToggle = useCallback((category: string) => {
    setSelectedCategories(prev => {
      if (enableMultiCategory) {
        return prev.includes(category)
          ? prev.filter(c => c !== category)
          : [...prev, category];
      } else {
        return prev.includes(category) ? [] : [category];
      }
    });
    setDisplayCount(itemsPerPage); // Reset pagination when category changes
  }, [enableMultiCategory, itemsPerPage]);

  const handleSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
    setDisplayCount(itemsPerPage); // Reset pagination when search changes
    setShowSuggestions(value.length >= 2);
  }, [itemsPerPage]);

  const handleSuggestionClick = useCallback((suggestion: string) => {
    setSearchQuery(suggestion);
    setShowSuggestions(false);
    setDisplayCount(itemsPerPage);
  }, [itemsPerPage]);

  const clearCategories = useCallback(() => {
    setSelectedCategories([]);
  }, []);

  const loadMore = useCallback(() => {
    setDisplayCount(prev => prev + itemsPerPage);
  }, [itemsPerPage]);

  const hasMoreProducts = displayCount < filteredProducts.length;

  return (
    <div className="space-y-4">
      {/* Category Filter - Dropdown */}
      <div className="space-y-2">
        <Label className="flex items-center gap-2 text-sm font-medium">
          <Tag size={16} className="text-primary" />
          {categoryLabel}
        </Label>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              role="combobox"
              className="w-full sm:w-auto justify-between min-w-[200px] font-normal"
            >
              <span className="truncate">
                {selectedCategories.length === 0
                  ? "اختر الفئة"
                  : selectedCategories.length === categories.length
                  ? "كل الفئات"
                  : `${selectedCategories.length} فئة مختارة`}
              </span>
              <ChevronDown size={16} className="opacity-50 shrink-0" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
            <ScrollArea className="max-h-60">
              <div className="p-1 space-y-0.5">
                {categories.map(category => {
                  const isSelected = selectedCategories.includes(category);
                  const productCount = products.filter(p => p.category === category).length;
                  return (
                    <div
                      key={category}
                      className={`flex items-center gap-2 px-2 py-2 rounded-md cursor-pointer text-sm hover:bg-muted/50 ${
                        isSelected ? "bg-muted" : ""
                      }`}
                      onClick={() => handleCategoryToggle(category)}
                    >
                      <Checkbox
                        checked={isSelected}
                        className="pointer-events-none h-4 w-4"
                      />
                      <span>{category}</span>
                      <span className="text-xs text-muted-foreground mr-auto">({productCount})</span>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
            {selectedCategories.length > 0 && (
              <div className="border-t p-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full h-7 text-xs"
                  onClick={(e) => {
                    e.preventDefault();
                    clearCategories();
                  }}
                >
                  <X size={12} className="ml-1" />
                  مسح الكل
                </Button>
              </div>
            )}
          </PopoverContent>
        </Popover>
      </div>

      {/* Search Input with Suggestions */}
      {enableSearch && selectedCategories.length > 0 && (
        <div className="relative">
          <Search size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground z-10" />
          <Input
            ref={searchInputRef}
            value={searchQuery}
            onChange={(e) => handleSearchChange(e.target.value)}
            onFocus={() => searchQuery.length >= 2 && setShowSuggestions(true)}
            placeholder={searchPlaceholder}
            className="pr-10"
          />
          {searchQuery && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute left-2 top-1/2 -translate-y-1/2 h-6 w-6 z-10"
              onClick={() => {
                handleSearchChange("");
                setShowSuggestions(false);
              }}
            >
              <X size={14} />
            </Button>
          )}
          
          {/* Suggestions Dropdown */}
          {showSuggestions && suggestions.length > 0 && (
            <div 
              ref={suggestionsRef}
              className="absolute top-full left-0 right-0 mt-1 bg-popover border border-border rounded-lg shadow-lg z-50 overflow-hidden"
            >
              <ScrollArea className="max-h-60">
                <div className="p-1">
                  {suggestions.map((suggestion, index) => (
                    <button
                      key={`${suggestion.type}-${suggestion.text}-${index}`}
                      className="w-full text-right px-3 py-2 hover:bg-muted rounded-md transition-colors flex items-center gap-2"
                      onClick={() => handleSuggestionClick(suggestion.text)}
                    >
                      {suggestion.type === 'version' ? (
                        <>
                          <Badge variant="secondary" className="text-xs shrink-0">إصدار</Badge>
                          <span className="flex-1 truncate">{suggestion.text}</span>
                          {suggestion.productName && (
                            <span className="text-xs text-muted-foreground truncate max-w-32">
                              ({suggestion.productName})
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <Badge variant="outline" className="text-xs shrink-0">منتج</Badge>
                          <span className="flex-1 truncate">{suggestion.text}</span>
                        </>
                      )}
                    </button>
                  ))}
                </div>
              </ScrollArea>
            </div>
          )}
        </div>
      )}

      {/* Products List */}
      {selectedCategories.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-sm font-medium">
              المنتجات ({filteredProducts.length})
            </Label>
            {selectedProducts.length > 0 && (
              <Badge variant="secondary">
                {selectedProducts.filter(sp => sp.quantity > 0).length} منتج مختار
              </Badge>
            )}
          </div>
          
          <ScrollArea className="h-64 rounded-lg border border-border">
            <div className="p-2 space-y-2">
              {displayedProducts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                  <Package size={40} className="mb-2 opacity-50" />
                  <p>{emptyMessage}</p>
                </div>
              ) : (
                <>
                  {displayedProducts.map(product => {
                    const selected = selectedProducts.find(sp => sp.productId === product.id);
                    const max = maxStock ? maxStock(product) : product.stock;
                    
                    return (
                      <div 
                        key={product.id} 
                        className={`flex items-center gap-3 p-3 rounded-lg border transition-all duration-200 ${
                          selected?.error 
                            ? 'border-destructive bg-destructive/5' 
                            : selected?.quantity && selected.quantity > 0
                              ? 'border-primary/50 bg-primary/5'
                              : 'border-border hover:border-primary/30'
                        }`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-medium truncate">{product.name}</p>
                            <Badge variant="secondary" className="text-xs shrink-0">
                              {product.category}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-4 text-sm text-muted-foreground mt-1">
                            {product.price !== undefined && (
                              <span>السعر: {product.price} د.أ</span>
                            )}
                            {max !== undefined && (
                              <span className="text-primary font-medium">
                                المتوفر: {max}
                              </span>
                            )}
                          </div>
                          {renderProductExtra?.(product, selected)}
                          {selected?.error && (
                            <p className="text-destructive text-sm mt-1">
                              {selected.error}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <Input
                            type="number"
                            min="0"
                            max={max}
                            value={selected?.quantity || ""}
                            onChange={(e) => {
                              const qty = Math.max(0, parseInt(e.target.value) || 0);
                              onProductQuantityChange(product.id, qty);
                            }}
                            className={`w-20 text-center ${selected?.error ? 'border-destructive' : ''}`}
                            placeholder={quantityLabel}
                          />
                        </div>
                      </div>
                    );
                  })}
                  
                  {/* Load More Button */}
                  {hasMoreProducts && (
                    <Button
                      variant="outline"
                      className="w-full mt-2"
                      onClick={loadMore}
                    >
                      عرض المزيد ({filteredProducts.length - displayCount} متبقي)
                    </Button>
                  )}
                </>
              )}
            </div>
          </ScrollArea>
        </div>
      )}

      {/* Prompt to select categories */}
      {selectedCategories.length === 0 && (
        <div className="flex flex-col items-center justify-center py-8 text-muted-foreground border border-dashed border-border rounded-lg">
          <Tag size={40} className="mb-2 opacity-50" />
          <p>اختر فئة أو أكثر لعرض المنتجات</p>
        </div>
      )}
    </div>
  );
}