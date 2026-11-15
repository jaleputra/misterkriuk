-- ============================================================================
-- SQL UNTUK MENYIMPAN HARGA PER CABANG DI DATABASE SUPABASE
-- Jalankan di: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

-- 1. Bersihkan transaksi gantung/idle yang mungkin mengunci tabel
SELECT pg_terminate_backend(pid) 
FROM pg_stat_activity 
WHERE pid <> pg_backend_pid() 
  AND state IN ('idle in transaction', 'idle in transaction (aborted)');

-- 2. Tambahkan kolom branch_prices ke tabel products
ALTER TABLE public.products 
  ADD COLUMN IF NOT EXISTS branch_prices JSONB DEFAULT '{}'::jsonb;

-- 3. Beri izin update/select kolom kepada pengguna terautentikasi
GRANT ALL PRIVILEGES ON public.products TO authenticated;
GRANT ALL ON public.products TO service_role;

-- 4. Paksa PostgREST me-reload cache skema agar API langsung mengenali kolom ini
NOTIFY pgrst, 'reload schema';

-- 5. Cek dan pastikan kolom sudah aktif (akan memunculkan hasil di tabel bawah)
SELECT column_name, data_type, column_default 
FROM information_schema.columns 
WHERE table_name = 'products' AND column_name = 'branch_prices';

