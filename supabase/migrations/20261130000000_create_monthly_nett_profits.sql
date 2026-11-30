-- ============================================================================
-- SQL UNTUK TABEL NETT PROFIT BULANAN (TERKUNCI PERMANEN SETELAH DISIMPAN)
-- Jalankan di: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

-- 1. Bersihkan transaksi gantung/idle yang mungkin mengunci tabel
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE pid <> pg_backend_pid()
  AND state IN ('idle in transaction', 'idle in transaction (aborted)');

-- 2. Buat tabel monthly_nett_profits
CREATE TABLE IF NOT EXISTS public.monthly_nett_profits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month TEXT NOT NULL, -- Format YYYY-MM, contoh: 2026-11
  branch_name TEXT NOT NULL DEFAULT 'Semua Cabang',
  profit_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  expense_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_profit NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_expense NUMERIC(14,2) NOT NULL DEFAULT 0,
  nett_profit NUMERIC(14,2) NOT NULL DEFAULT 0,
  note TEXT,
  is_locked BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Index untuk mempercepat query berdasarkan bulan
CREATE INDEX IF NOT EXISTS idx_monthly_nett_profits_period
  ON public.monthly_nett_profits (period_month DESC, created_at DESC);

-- 4. Beri hak akses hanya SELECT dan INSERT untuk authenticated (agar tidak bisa diubah/dihapus)
REVOKE ALL ON public.monthly_nett_profits FROM anon;
REVOKE ALL ON public.monthly_nett_profits FROM authenticated;
GRANT SELECT, INSERT ON public.monthly_nett_profits TO authenticated;
GRANT ALL ON public.monthly_nett_profits TO service_role;

-- 5. Aktifkan Row Level Security (RLS) - hanya izinkan SELECT & INSERT (tidak ada UPDATE/DELETE)
ALTER TABLE public.monthly_nett_profits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated select monthly_nett_profits" ON public.monthly_nett_profits;
CREATE POLICY "Allow authenticated select monthly_nett_profits"
  ON public.monthly_nett_profits FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow authenticated insert monthly_nett_profits" ON public.monthly_nett_profits;
CREATE POLICY "Allow authenticated insert monthly_nett_profits"
  ON public.monthly_nett_profits FOR INSERT TO authenticated WITH CHECK (true);

-- 6. Refresh cache schema PostgREST agar API langsung mengenali tabel baru
NOTIFY pgrst, 'reload schema';

-- 7. Verifikasi kolom tabel
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_name = 'monthly_nett_profits'
ORDER BY ordinal_position;
