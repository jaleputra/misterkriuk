-- ============================================================================
-- SQL UNTUK TABEL KARYAWAN & ABSENSI KARYAWAN (TAB ABSEN HALAMAN LAPORAN)
-- Jalankan di: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

-- 1. Bersihkan transaksi gantung/idle yang mungkin mengunci tabel
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE pid <> pg_backend_pid()
  AND state IN ('idle in transaction', 'idle in transaction (aborted)');

-- 2. Buat tabel employees (data karyawan, status training/kontrak, gaji, tunjangan harian)
CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_name TEXT NOT NULL,
  employment_status TEXT NOT NULL DEFAULT 'training' CHECK (employment_status IN ('training', 'kontrak')),
  salary NUMERIC(14,2) NOT NULL DEFAULT 0,
  daily_allowance NUMERIC(14,2) NOT NULL DEFAULT 0,
  branch_name TEXT DEFAULT 'Semua Cabang',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL PRIVILEGES ON public.employees TO authenticated;
GRANT ALL ON public.employees TO service_role;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all authenticated on employees" ON public.employees;
CREATE POLICY "Allow all authenticated on employees"
  ON public.employees FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 3. Buat tabel employee_attendance (checklist kehadiran per tanggal)
CREATE TABLE IF NOT EXISTS public.employee_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  is_present BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_employee_attendance_date UNIQUE (employee_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_employee_attendance_date
  ON public.employee_attendance (attendance_date, employee_id);

GRANT ALL PRIVILEGES ON public.employee_attendance TO authenticated;
GRANT ALL ON public.employee_attendance TO service_role;
ALTER TABLE public.employee_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all authenticated on employee_attendance" ON public.employee_attendance;
CREATE POLICY "Allow all authenticated on employee_attendance"
  ON public.employee_attendance FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 4. Refresh cache schema PostgREST agar API langsung mengenali tabel baru
NOTIFY pgrst, 'reload schema';

-- 5. Verifikasi tabel baru
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_name IN ('employees', 'employee_attendance')
ORDER BY table_name, ordinal_position;
