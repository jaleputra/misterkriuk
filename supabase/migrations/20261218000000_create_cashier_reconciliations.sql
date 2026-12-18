-- ============================================================================
-- SQL UNTUK TABEL KALKULATOR SELISIH KASIR (TERKUNCI PERMANEN SETELAH DISIMPAN)
-- Jalankan di: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

-- 1. Bersihkan transaksi gantung/idle yang mungkin mengunci tabel
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE pid <> pg_backend_pid()
  AND state IN ('idle in transaction', 'idle in transaction (aborted)');

-- 2. Buat tabel cashier_reconciliations
CREATE TABLE IF NOT EXISTS public.cashier_reconciliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date DATE NOT NULL,
  branch_name TEXT NOT NULL,
  cashier_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  system_cash NUMERIC(14,2) NOT NULL DEFAULT 0,
  real_cash NUMERIC(14,2) NOT NULL DEFAULT 0,
  diff_cash NUMERIC(14,2) NOT NULL DEFAULT 0,
  system_qris NUMERIC(14,2) NOT NULL DEFAULT 0,
  real_qris NUMERIC(14,2) NOT NULL DEFAULT 0,
  diff_qris NUMERIC(14,2) NOT NULL DEFAULT 0,
  system_ayam INTEGER NOT NULL DEFAULT 0,
  real_ayam INTEGER NOT NULL DEFAULT 0,
  diff_ayam_qty INTEGER NOT NULL DEFAULT 0,
  diff_ayam_rp NUMERIC(14,2) NOT NULL DEFAULT 0,
  system_nasi INTEGER NOT NULL DEFAULT 0,
  real_nasi INTEGER NOT NULL DEFAULT 0,
  diff_nasi_qty INTEGER NOT NULL DEFAULT 0,
  diff_nasi_rp NUMERIC(14,2) NOT NULL DEFAULT 0,
  system_saos INTEGER NOT NULL DEFAULT 0,
  real_saos INTEGER NOT NULL DEFAULT 0,
  diff_saos_qty INTEGER NOT NULL DEFAULT 0,
  diff_saos_rp NUMERIC(14,2) NOT NULL DEFAULT 0,
  system_geprek INTEGER NOT NULL DEFAULT 0,
  real_geprek INTEGER NOT NULL DEFAULT 0,
  diff_geprek_qty INTEGER NOT NULL DEFAULT 0,
  diff_geprek_rp NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_money_diff NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_product_diff NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_diff NUMERIC(14,2) NOT NULL DEFAULT 0,
  is_locked BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_cashier_reconciliations_date_branch UNIQUE (report_date, branch_name)
);

CREATE INDEX IF NOT EXISTS idx_cashier_reconciliations_branch_date
  ON public.cashier_reconciliations (branch_name, report_date DESC);

-- 3. Hak akses hanya SELECT & INSERT (tidak bisa diubah atau dihapus setelah disimpan)
REVOKE ALL ON public.cashier_reconciliations FROM anon;
REVOKE ALL ON public.cashier_reconciliations FROM authenticated;
GRANT SELECT, INSERT ON public.cashier_reconciliations TO authenticated;
GRANT ALL ON public.cashier_reconciliations TO service_role;

ALTER TABLE public.cashier_reconciliations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated select cashier_reconciliations" ON public.cashier_reconciliations;
CREATE POLICY "Allow authenticated select cashier_reconciliations"
  ON public.cashier_reconciliations FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow authenticated insert cashier_reconciliations" ON public.cashier_reconciliations;
CREATE POLICY "Allow authenticated insert cashier_reconciliations"
  ON public.cashier_reconciliations FOR INSERT TO authenticated WITH CHECK (true);

-- 4. Refresh cache schema PostgREST
NOTIFY pgrst, 'reload schema';

-- 5. Verifikasi kolom tabel
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_name = 'cashier_reconciliations'
ORDER BY ordinal_position;
