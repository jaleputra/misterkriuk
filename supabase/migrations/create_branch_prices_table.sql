-- ============================================================================
-- SQL UNTUK MEMBUAT TABEL BARU 'branch_prices' DI SUPABASE TABLE EDITOR
-- Jalankan di: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

-- 1. Buat tabel baru branch_prices di Supabase
CREATE TABLE IF NOT EXISTS public.branch_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  product_name TEXT,
  branch_name TEXT NOT NULL,
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_product_branch UNIQUE (product_id, branch_name)
);

-- 2. Beri hak akses ke role authenticated dan service_role
GRANT ALL PRIVILEGES ON public.branch_prices TO authenticated;
GRANT ALL ON public.branch_prices TO service_role;

-- 3. Atur RLS (Row Level Security) agar tabel bisa dibaca dan ditulis oleh aplikasi
ALTER TABLE public.branch_prices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all authenticated on branch_prices" ON public.branch_prices;
CREATE POLICY "Allow all authenticated on branch_prices" 
  ON public.branch_prices FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 4. Fungsi Sinkronisasi Otomatis: Saat menu diubah di aplikasi, tabel branch_prices otomatis terupdate
CREATE OR REPLACE FUNCTION public.sync_product_to_branch_prices()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  -- Hapus entri lama produk ini di branch_prices
  DELETE FROM public.branch_prices WHERE product_id = NEW.id;

  -- Masukkan entri baru jika ada branch_prices
  IF NEW.branch_prices IS NOT NULL AND NEW.branch_prices <> '{}'::jsonb THEN
    INSERT INTO public.branch_prices (product_id, product_name, branch_name, price)
    SELECT 
      NEW.id,
      NEW.name,
      key AS branch_name,
      value::numeric AS price
    FROM jsonb_each_text(NEW.branch_prices)
    WHERE value ~ '^[0-9]+(\.[0-9]+)?$';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_sync_product_to_branch_prices ON public.products;
CREATE TRIGGER trg_sync_product_to_branch_prices
  AFTER INSERT OR UPDATE OF branch_prices, name ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_product_to_branch_prices();

-- 5. Fungsi Sinkronisasi Balik: Jika Anda mengedit langsung tabel branch_prices di Table Editor Supabase, produk di aplikasi ikut terupdate
CREATE OR REPLACE FUNCTION public.sync_branch_prices_to_product()
RETURNS TRIGGER AS $$
DECLARE
  v_prod_id UUID;
  v_json JSONB;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_prod_id := OLD.product_id;
  ELSE
    v_prod_id := NEW.product_id;
  END IF;

  SELECT COALESCE(jsonb_object_agg(branch_name, price), '{}'::jsonb)
  INTO v_json
  FROM public.branch_prices
  WHERE product_id = v_prod_id;

  UPDATE public.products
  SET branch_prices = v_json,
      updated_at = now()
  WHERE id = v_prod_id
    AND (branch_prices IS DISTINCT FROM v_json);

  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_sync_branch_prices_to_product ON public.branch_prices;
CREATE TRIGGER trg_sync_branch_prices_to_product
  AFTER INSERT OR UPDATE OR DELETE ON public.branch_prices
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_branch_prices_to_product();

-- 6. Pindahkan data harga produk yang sudah ada ke tabel branch_prices baru
INSERT INTO public.branch_prices (product_id, product_name, branch_name, price)
SELECT 
  p.id,
  p.name,
  key AS branch_name,
  value::numeric AS price
FROM public.products p,
     jsonb_each_text(p.branch_prices)
WHERE p.branch_prices IS NOT NULL 
  AND p.branch_prices <> '{}'::jsonb
  AND value ~ '^[0-9]+(\.[0-9]+)?$'
ON CONFLICT (product_id, branch_name) DO UPDATE 
SET price = EXCLUDED.price, product_name = EXCLUDED.product_name, updated_at = now();

-- 7. Refresh PostgREST cache agar tabel baru langsung terdeteksi
NOTIFY pgrst, 'reload schema';

-- 8. Tampilkan konfirmasi bahwa tabel baru dan kolom-kolomnya sudah aktif
SELECT table_name, column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'branch_prices'
ORDER BY ordinal_position;

