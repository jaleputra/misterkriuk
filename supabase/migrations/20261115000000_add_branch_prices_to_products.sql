-- Migration: Menambahkan kolom branch_prices ke tabel products untuk harga khusus per cabang
ALTER TABLE public.products 
  ADD COLUMN IF NOT EXISTS branch_prices JSONB DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.products.branch_prices IS 'Penyimpanan harga khusus per cabang dalam format JSON {"Cabang 1": 15000, "Cabang 2": 16000}';

