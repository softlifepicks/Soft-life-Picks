import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { Product } from '../types/cms';

interface QuickViewContextValue {
  activeProduct: Product | null;
  openQuickView: (product: Product) => void;
  closeQuickView: () => void;
}

const QuickViewContext = createContext<QuickViewContextValue>({
  activeProduct: null,
  openQuickView: () => {},
  closeQuickView: () => {},
});

export function QuickViewProvider({ children }: { children: React.ReactNode }) {
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);

  const openQuickView = useCallback((product: Product) => {
    setActiveProduct(product);
  }, []);

  const closeQuickView = useCallback(() => {
    setActiveProduct(null);
  }, []);

  const value = useMemo(
    () => ({ activeProduct, openQuickView, closeQuickView }),
    [activeProduct, openQuickView, closeQuickView]
  );

  return <QuickViewContext.Provider value={value}>{children}</QuickViewContext.Provider>;
}

export function useQuickView() {
  return useContext(QuickViewContext);
}
