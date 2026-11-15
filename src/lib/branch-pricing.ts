import { supabase } from "@/integrations/supabase/client";

export type BranchPrices = Record<string, number>;

const LOCAL_STORAGE_BRANCH_PRICES_KEY = "app_product_branch_prices";

/**
 * Normalisasi nama cabang untuk pencarian yang konsisten (case-insensitive & trimmed)
 */
export function normalizeBranchName(name?: string | null): string {
  if (!name) return "";
  return name.trim();
}

/**
 * Ambil semua harga cabang yang tersimpan secara lokal (sebagai fallback/cache)
 */
export function getLocalBranchPricesMap(): Record<string, BranchPrices> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_BRANCH_PRICES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/**
 * Simpan harga cabang ke cache lokal
 */
export function setLocalBranchPrices(productId: string, prices: BranchPrices) {
  if (typeof window === "undefined" || !productId) return;
  try {
    const map = getLocalBranchPricesMap();
    if (!prices || Object.keys(prices).length === 0) {
      delete map[productId];
    } else {
      map[productId] = prices;
    }
    localStorage.setItem(LOCAL_STORAGE_BRANCH_PRICES_KEY, JSON.stringify(map));
  } catch (e) {
    console.warn("Gagal simpan branch prices ke localStorage:", e);
  }
}

/**
 * Bersihkan object harga cabang: hanya simpan nilai angka positif (> 0)
 */
export function cleanBranchPrices(prices?: Record<string, any> | null): BranchPrices {
  if (!prices || typeof prices !== "object") return {};
  const cleaned: BranchPrices = {};
  for (const [key, val] of Object.entries(prices)) {
    const cleanKey = key.trim();
    const numVal = Number(val);
    if (cleanKey && !isNaN(numVal) && numVal > 0) {
      cleaned[cleanKey] = numVal;
    }
  }
  return cleaned;
}

/**
 * Dapatkan daftar harga per cabang untuk sebuah produk.
 * Mengutamakan data dari kolom `branch_prices` di Supabase,
 * dan fallback ke cache lokal jika kolom belum tersedia.
 */
export function getProductBranchPrices(product?: any): BranchPrices {
  if (!product) return {};

  let pricesFromProduct: BranchPrices = {};

  if (product.branch_prices) {
    if (typeof product.branch_prices === "string") {
      try {
        pricesFromProduct = JSON.parse(product.branch_prices);
      } catch {
        pricesFromProduct = {};
      }
    } else if (typeof product.branch_prices === "object") {
      pricesFromProduct = product.branch_prices;
    }
  }

  // Jika produk memiliki data di objeknya
  if (pricesFromProduct && Object.keys(pricesFromProduct).length > 0) {
    return cleanBranchPrices(pricesFromProduct);
  }

  // Fallback ke local storage
  if (product.id) {
    const localMap = getLocalBranchPricesMap();
    if (localMap[product.id]) {
      return cleanBranchPrices(localMap[product.id]);
    }
  }

  return {};
}

/**
 * Dapatkan harga efektif produk untuk cabang tertentu.
 * Jika cabang memiliki harga khusus (> 0), gunakan harga tersebut.
 * Jika tidak, fallback ke harga dasar produk (`product.price`).
 */
export function getProductPriceForBranch(
  product?: any,
  branchName?: string | null
): { price: number; isCustom: boolean } {
  if (!product) return { price: 0, isCustom: false };
  const basePrice = Number(product.price) || 0;

  if (!branchName || branchName.toLowerCase() === "all" || branchName.toLowerCase() === "semua") {
    return { price: basePrice, isCustom: false };
  }

  const cleanTarget = branchName.trim().toLowerCase();
  const branchPrices = getProductBranchPrices(product);

  for (const [bName, customPrice] of Object.entries(branchPrices)) {
    if (bName.trim().toLowerCase() === cleanTarget) {
      const numPrice = Number(customPrice);
      if (!isNaN(numPrice) && numPrice > 0) {
        return { price: numPrice, isCustom: true };
      }
    }
  }

  return { price: basePrice, isCustom: false };
}

/**
 * Simpan harga cabang untuk sebuah produk ke Supabase & cache lokal
 */
export async function saveProductBranchPrices(
  productId: string,
  prices: BranchPrices
): Promise<boolean> {
  const cleaned = cleanBranchPrices(prices);
  setLocalBranchPrices(productId, cleaned);

  try {
    const { error } = await supabase
      .from("products")
      .update({
        branch_prices: cleaned,
        updated_at: new Date().toISOString(),
      } as any)
      .eq("id", productId);

    if (error) {
      console.warn("Update branch_prices column warning (mungkin kolom belum dimigrasi di DB):", error);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("saveProductBranchPrices error:", err);
    return false;
  }
}

