import { useState, useMemo, useEffect, useCallback } from "react";

interface UseProductFilterOptions {
  products: any[];
  storageKey?: string;
  categoryField?: string;
}

export interface ProductFilterState {
  selectedCategories: string[];
  searchQuery: string;
  displayCount: number;
}

export function useProductFilter({
  products,
  storageKey,
  categoryField = "category",
}: UseProductFilterOptions) {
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
  const [displayCount, setDisplayCount] = useState(50);

  // Save categories to localStorage
  useEffect(() => {
    if (storageKey) {
      localStorage.setItem(`productFilter_${storageKey}_categories`, JSON.stringify(selectedCategories));
    }
  }, [selectedCategories, storageKey]);

  // Get unique categories
  const categories = useMemo(() => {
    return [...new Set(products.map(p => p[categoryField]))];
  }, [products, categoryField]);

  // Filter products by categories and search
  const filteredProducts = useMemo(() => {
    let result = products;
    
    // Filter by categories
    if (selectedCategories.length > 0) {
      result = result.filter(p => selectedCategories.includes(p[categoryField]));
    }
    
    // Filter by search query (including versions)
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(p => 
        (p.name && p.name.toLowerCase().includes(query)) ||
        (p.id && p.id.toLowerCase().includes(query)) ||
        (p.barcode && p.barcode.toLowerCase().includes(query)) ||
        (p.sku && p.sku.toLowerCase().includes(query)) ||
        (p.versions && Array.isArray(p.versions) && p.versions.some(v => v.toLowerCase().includes(query)))
      );
    }
    
    return result;
  }, [products, selectedCategories, searchQuery, categoryField]);

  // Paginated products for performance
  const displayedProducts = useMemo(() => {
    return filteredProducts.slice(0, displayCount);
  }, [filteredProducts, displayCount]);

  const handleCategoryToggle = useCallback((category: string) => {
    setSelectedCategories(prev => 
      prev.includes(category)
        ? prev.filter(c => c !== category)
        : [...prev, category]
    );
    setDisplayCount(50); // Reset pagination
  }, []);

  const handleSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
    setDisplayCount(50); // Reset pagination
  }, []);

  const clearCategories = useCallback(() => {
    setSelectedCategories([]);
  }, []);

  const loadMore = useCallback(() => {
    setDisplayCount(prev => prev + 50);
  }, []);

  const hasMoreProducts = displayCount < filteredProducts.length;

  return {
    // State
    selectedCategories,
    searchQuery,
    displayCount,
    categories,
    filteredProducts,
    displayedProducts,
    hasMoreProducts,
    // Actions
    setSelectedCategories,
    handleCategoryToggle,
    handleSearchChange,
    clearCategories,
    loadMore,
  };
}
