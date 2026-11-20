import { Product, ProductSize } from '../types';

export const CLOTHING_SIZE_PRESETS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
export const SHOE_SIZE_PRESETS = ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45'];

const SIZES_MARKER = '__TAJER_SIZES__:';

export function normalizeSizes(sizes?: ProductSize[] | null): ProductSize[] | undefined {
  if (!Array.isArray(sizes) || sizes.length === 0) return undefined;

  const map = new Map<string, ProductSize>();
  for (const entry of sizes) {
    const label = String(entry?.size || '').trim();
    if (!label) continue;
    const key = label.toUpperCase();
    const qty = Math.max(0, Math.round((Number(entry?.stock) || 0) * 1000) / 1000);
    const existing = map.get(key);
    if (existing) {
      existing.stock = Math.round((existing.stock + qty) * 1000) / 1000;
    } else {
      map.set(key, { size: label, stock: qty });
    }
  }

  const normalized = Array.from(map.values());
  return normalized.length > 0 ? normalized : undefined;
}

export function sumSizesStock(sizes?: ProductSize[] | null): number {
  if (!Array.isArray(sizes) || sizes.length === 0) return 0;
  const total = sizes.reduce((sum, s) => sum + (Number(s.stock) || 0), 0);
  return Math.round(total * 1000) / 1000;
}

export function encodeSizesToDescription(
  description?: string | null,
  sizes?: ProductSize[] | null
): string | null {
  const { plainDescription } = decodeSizesFromDescription(description);
  const cleanSizes = normalizeSizes(sizes);

  if (!cleanSizes || cleanSizes.length === 0) {
    return plainDescription ? plainDescription : null;
  }

  const encodedMarker = `${SIZES_MARKER}${JSON.stringify(cleanSizes)}`;
  return plainDescription ? `${plainDescription}\n${encodedMarker}` : encodedMarker;
}

export function decodeSizesFromDescription(description?: string | null): {
  plainDescription?: string;
  sizes?: ProductSize[];
} {
  if (!description || typeof description !== 'string') {
    return { plainDescription: undefined, sizes: undefined };
  }

  const markerIndex = description.indexOf(SIZES_MARKER);
  if (markerIndex === -1) {
    const trimmed = description.trim();
    return { plainDescription: trimmed || undefined, sizes: undefined };
  }

  const before = description.slice(0, markerIndex).trim();
  const jsonStr = description.slice(markerIndex + SIZES_MARKER.length).trim();

  try {
    const parsed = JSON.parse(jsonStr);
    const cleanSizes = normalizeSizes(Array.isArray(parsed) ? parsed : undefined);
    return {
      plainDescription: before || undefined,
      sizes: cleanSizes,
    };
  } catch {
    return { plainDescription: before || undefined, sizes: undefined };
  }
}

export function hydrateProductSizes(product: Product): Product {
  if (Array.isArray(product.sizes) && product.sizes.length > 0) {
    const clean = normalizeSizes(product.sizes);
    return {
      ...product,
      sizes: clean,
      current_stock: clean ? sumSizesStock(clean) : product.current_stock,
    };
  }

  if (product.description && product.description.includes(SIZES_MARKER)) {
    const { sizes } = decodeSizesFromDescription(product.description);
    if (sizes && sizes.length > 0) {
      return {
        ...product,
        sizes,
        current_stock: sumSizesStock(sizes),
      };
    }
  }

  return product;
}

export function adjustProductSizeStock(
  product: Product,
  size: string | undefined,
  delta: number,
  clampMinZero: boolean = false
): void {
  const cleanDelta = Math.round(delta * 1000) / 1000;

  if (Array.isArray(product.sizes) && product.sizes.length > 0) {
    const targetLabel = (size || '').trim();
    if (targetLabel) {
      const idx = product.sizes.findIndex(
        s => s.size.trim().toUpperCase() === targetLabel.toUpperCase()
      );
      if (idx !== -1) {
        const nextStock = Math.round((product.sizes[idx].stock + cleanDelta) * 1000) / 1000;
        product.sizes[idx].stock = clampMinZero ? Math.max(0, nextStock) : nextStock;
      } else if (cleanDelta > 0) {
        product.sizes.push({ size: targetLabel, stock: cleanDelta });
      }
      const total = sumSizesStock(product.sizes);
      product.current_stock = clampMinZero ? Math.max(0, total) : total;
    } else {
      const nextTotal = Math.round((product.current_stock + cleanDelta) * 1000) / 1000;
      product.current_stock = clampMinZero ? Math.max(0, nextTotal) : nextTotal;
    }
    product.description = encodeSizesToDescription(product.description, product.sizes) || undefined;
  } else {
    const nextTotal = Math.round((product.current_stock + cleanDelta) * 1000) / 1000;
    product.current_stock = clampMinZero ? Math.max(0, nextTotal) : nextTotal;
  }
}

export function getCartLineKey(productId: string, size?: string): string {
  return `${productId}__${(size || '').trim().toUpperCase()}`;
}
