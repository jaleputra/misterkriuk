import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { rupiah } from "@/lib/format";
import { toast } from "sonner";
import {
  UserPlus,
  Save,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Trash2,
  CheckSquare,
  Users,
} from "lucide-react";

type EmployeeRow = {
  id: string;
  employee_name: string;
  employment_status: "training" | "kontrak";
  salary: number;
  daily_allowance: number;
  branch_name: string;
  created_at?: string;
};

type AttendanceRow = {
  id?: string;
  employee_id: string;
  attendance_date: string;
  is_present: boolean;
};

const LOCAL_EMPLOYEES_KEY = "app_employees_list";
const LOCAL_ATTENDANCE_KEY = "app_employee_attendance_list";

function getCurrentMonthStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(ym: string) {
  if (!ym || !ym.includes("-")) return ym;
  const [y, m] = ym.split("-");
  const names = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
  ];
  return `${names[Number(m) - 1] || m} ${y}`;
}

export function EmployeeAttendanceTab({
  branchOptions,
  selectedBranch,
}: {
  branchOptions: string[];
  selectedBranch: string;
}) {
  const qc = useQueryClient();
  const { user } = useAuth();

  // Form states
  const [employeeName, setEmployeeName] = useState("");
  const [employmentStatus, setEmploymentStatus] = useState<"training" | "kontrak">("training");
  const [salary, setSalary] = useState("");
  const [dailyAllowance, setDailyAllowance] = useState("");
  const [formBranch, setFormBranch] = useState<string>(
    selectedBranch !== "all" ? selectedBranch : "Semua Cabang"
  );
  const [dbErrorMsg, setDbErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setFormBranch(selectedBranch !== "all" ? selectedBranch : "Semua Cabang");
  }, [selectedBranch]);

  // Month & Year selector for the attendance table
  const [periodMonth, setPeriodMonth] = useState<string>(getCurrentMonthStr);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState<number>(() => new Date().getFullYear());

  // Compute all dates in selected month
  const monthDates = useMemo(() => {
    const [yStr, mStr] = periodMonth.split("-");
    const year = Number(yStr) || new Date().getFullYear();
    const month = Number(mStr) || new Date().getMonth() + 1;
    const daysInMonth = new Date(year, month, 0).getDate();
    const dates: { day: number; dateStr: string; dayName: string }[] = [];
    const shortDays = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const dt = new Date(year, month - 1, d);
      dates.push({
        day: d,
        dateStr,
        dayName: shortDays[dt.getDay()],
      });
    }
    return dates;
  }, [periodMonth]);

  // Fetch employees
  const { data: employees = [], isLoading: loadingEmployees } = useQuery({
    queryKey: ["employees_list"],
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<EmployeeRow[]> => {
      let localList: EmployeeRow[] = [];
      try {
        const raw = typeof window !== "undefined" ? localStorage.getItem(LOCAL_EMPLOYEES_KEY) : null;
        if (raw) localList = JSON.parse(raw);
      } catch {}

      try {
        const { data, error } = await supabase
          .from("employees")
          .select("*")
          .order("created_at", { ascending: true });

        if (error) {
          console.warn("employees fetch warning:", error.message);
          return localList;
        }

        const dbList: EmployeeRow[] = (data ?? []).map((e: any) => ({
          id: e.id,
          employee_name: e.employee_name,
          employment_status: (e.employment_status === "kontrak" ? "kontrak" : "training") as
            | "training"
            | "kontrak",
          salary: Number(e.salary ?? 0),
          daily_allowance: Number(e.daily_allowance ?? 0),
          branch_name: e.branch_name || "Semua Cabang",
          created_at: e.created_at,
        }));

        const localOnly = localList.filter((e) => String(e.id).startsWith("local_"));
        const merged = [...dbList, ...localOnly];

        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(LOCAL_EMPLOYEES_KEY, JSON.stringify(merged));
          } catch {}
        }
        return merged;
      } catch {
        return localList;
      }
    },
  });

  // Fetch attendance for selected month
  const { data: attendanceList = [] } = useQuery({
    queryKey: ["employee_attendance", periodMonth],
    staleTime: 60 * 1000,
    queryFn: async (): Promise<AttendanceRow[]> => {
      const startDate = `${periodMonth}-01`;
      const lastDay = monthDates[monthDates.length - 1]?.dateStr || `${periodMonth}-31`;

      let localList: AttendanceRow[] = [];
      try {
        const raw = typeof window !== "undefined" ? localStorage.getItem(LOCAL_ATTENDANCE_KEY) : null;
        if (raw) {
          const parsed: AttendanceRow[] = JSON.parse(raw);
          localList = parsed.filter(
            (a) => a.attendance_date >= startDate && a.attendance_date <= lastDay
          );
        }
      } catch {}

      try {
        const { data, error } = await supabase
          .from("employee_attendance")
          .select("id, employee_id, attendance_date, is_present")
          .gte("attendance_date", startDate)
          .lte("attendance_date", lastDay);

        if (error) {
          console.warn("employee_attendance fetch warning:", error.message);
          return localList;
        }

        const dbList: AttendanceRow[] = (data ?? []).map((a: any) => ({
          id: a.id,
          employee_id: a.employee_id,
          attendance_date: a.attendance_date,
          is_present: Boolean(a.is_present),
        }));

        return dbList;
      } catch {
        return localList;
      }
    },
  });

  // Map: `${employee_id}_${attendance_date}` => boolean
  const attendanceMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    attendanceList.forEach((a) => {
      map[`${a.employee_id}_${a.attendance_date}`] = a.is_present;
    });
    return map;
  }, [attendanceList]);

  // Filter employees by active branch filter
  const visibleEmployees = useMemo(() => {
    if (selectedBranch === "all") return employees;
    return employees.filter(
      (e) =>
        !e.branch_name ||
        e.branch_name === "Semua Cabang" ||
        e.branch_name.trim().toLowerCase() === selectedBranch.trim().toLowerCase()
    );
  }, [employees, selectedBranch]);

  // Add employee mutation
  const addEmployeeMutation = useMutation({
    mutationFn: async () => {
      const cleanName = employeeName.trim();
      if (!cleanName) throw new Error("Nama karyawan wajib diisi");

      const salaryNum = Number(salary) || 0;
      const allowanceNum = Number(dailyAllowance) || 0;

      const payload: Record<string, any> = {
        employee_name: cleanName,
        employment_status: employmentStatus,
        salary: salaryNum,
        daily_allowance: allowanceNum,
        branch_name: formBranch || "Semua Cabang",
      };
      if (user?.id) {
        payload.created_by = user.id;
      }

      let dbData: any = null;
      let dbError: any = null;

      // Pastikan sesi Supabase aktif sebelum insert
      try {
        const { data: sess } = await supabase.auth.getSession();
        if (!sess?.session) {
          await supabase.auth.refreshSession();
        }
      } catch {}

      // 1. Coba simpan ke Supabase dengan payload lengkap
      const res1 = await supabase.from("employees").insert(payload as any).select();
      if (!res1.error && res1.data && res1.data.length > 0) {
        dbData = res1.data[0];
      } else {
        dbError = res1.error;
        // 2. Retry tanpa created_by jika gagal FK/kolom
        const { created_by, ...basicPayload } = payload;
        if (payload.created_by) {
          const res2 = await supabase.from("employees").insert(basicPayload as any).select();
          if (!res2.error && res2.data && res2.data.length > 0) {
            dbData = res2.data[0];
            dbError = null;
          } else if (res2.error) {
            dbError = res2.error;
          }
        }
        // 3. Retry insert tanpa .select() jika policy SELECT berbeda
        if (!dbData) {
          const res3 = await supabase.from("employees").insert(basicPayload as any);
          if (!res3.error) {
            const { data: latestList } = await supabase
              .from("employees")
              .select("*")
              .eq("employee_name", cleanName)
              .order("created_at", { ascending: false })
              .limit(1);
            if (latestList && latestList.length > 0) {
              dbData = latestList[0];
              dbError = null;
            }
          }
        }
      }

      if (dbError) {
        setDbErrorMsg(`${dbError.code ? `[${dbError.code}] ` : ""}${dbError.message}`);
      } else {
        setDbErrorMsg(null);
      }

      let created: EmployeeRow;
      let savedToDb = false;

      if (dbData) {
        savedToDb = true;
        created = {
          id: dbData.id,
          employee_name: dbData.employee_name,
          employment_status: (dbData.employment_status === "kontrak" ? "kontrak" : "training") as
            | "training"
            | "kontrak",
          salary: Number(dbData.salary ?? 0),
          daily_allowance: Number(dbData.daily_allowance ?? 0),
          branch_name: dbData.branch_name || "Semua Cabang",
          created_at: dbData.created_at,
        };
      } else {
        console.warn("Supabase employees insert fallback:", dbError);
        created = {
          id: `local_${Date.now()}`,
          employee_name: cleanName,
          employment_status: employmentStatus,
          salary: salaryNum,
          daily_allowance: allowanceNum,
          branch_name: formBranch || "Semua Cabang",
          created_at: new Date().toISOString(),
        };
      }

      if (typeof window !== "undefined") {
        try {
          const prevRaw = localStorage.getItem(LOCAL_EMPLOYEES_KEY);
          const prev: EmployeeRow[] = prevRaw ? JSON.parse(prevRaw) : [];
          localStorage.setItem(LOCAL_EMPLOYEES_KEY, JSON.stringify([...prev, created]));
        } catch {}
      }

      return { created, savedToDb, dbError };
    },
    onSuccess: ({ created, savedToDb, dbError }) => {
      // Langsung tampilkan di tabel tanpa menunggu refetch
      qc.setQueryData<EmployeeRow[]>(["employees_list"], (old = []) => {
        if (old.some((e) => e.id === created.id)) return old;
        return [...old, created];
      });

      if (savedToDb) {
        toast.success("Data karyawan berhasil disimpan ke database!");
        qc.invalidateQueries({ queryKey: ["employees_list"] });
      } else {
        toast.warning(
          `Tersimpan di tampilan lokal, belum ke database (${dbError?.message || "pastikan SQL tabel employees sudah dijalankan di Supabase"}).`
        );
      }

      setEmployeeName("");
      setEmploymentStatus("training");
      setSalary("");
      setDailyAllowance("");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Toggle attendance mutation
  const toggleAttendanceMutation = useMutation({
    mutationFn: async ({
      employeeId,
      dateStr,
      nextPresent,
    }: {
      employeeId: string;
      dateStr: string;
      nextPresent: boolean;
    }) => {
      // Optimistically update query cache
      qc.setQueryData<AttendanceRow[]>(["employee_attendance", periodMonth], (old = []) => {
        const filtered = old.filter(
          (a) => !(a.employee_id === employeeId && a.attendance_date === dateStr)
        );
        return [
          ...filtered,
          { employee_id: employeeId, attendance_date: dateStr, is_present: nextPresent },
        ];
      });

      // Sync localStorage
      if (typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem(LOCAL_ATTENDANCE_KEY);
          const prev: AttendanceRow[] = raw ? JSON.parse(raw) : [];
          const filtered = prev.filter(
            (a) => !(a.employee_id === employeeId && a.attendance_date === dateStr)
          );
          filtered.push({ employee_id: employeeId, attendance_date: dateStr, is_present: nextPresent });
          localStorage.setItem(LOCAL_ATTENDANCE_KEY, JSON.stringify(filtered));
        } catch {}
      }

      if (!employeeId.startsWith("local_")) {
        const { error } = await supabase.from("employee_attendance").upsert(
          {
            employee_id: employeeId,
            attendance_date: dateStr,
            is_present: nextPresent,
            updated_at: new Date().toISOString(),
          } as any,
          { onConflict: "employee_id,attendance_date" }
        );

        if (error) {
          console.warn("Supabase attendance upsert warning:", error.message);
        }
      }
    },
    onError: (err: Error) => {
      toast.error(`Gagal update absen: ${err.message}`);
      qc.invalidateQueries({ queryKey: ["employee_attendance", periodMonth] });
    },
  });

  // Delete employee mutation
  const deleteEmployeeMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!id.startsWith("local_")) {
        const { error } = await supabase.from("employees").delete().eq("id", id);
        if (error) throw new Error(error.message);
      }
      if (typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem(LOCAL_EMPLOYEES_KEY);
          const prev: EmployeeRow[] = raw ? JSON.parse(raw) : [];
          localStorage.setItem(
            LOCAL_EMPLOYEES_KEY,
            JSON.stringify(prev.filter((e) => e.id !== id))
          );
        } catch {}
      }
    },
    onSuccess: () => {
      toast.success("Data karyawan dihapus");
      qc.invalidateQueries({ queryKey: ["employees_list"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-4">
      {/* Form Input Karyawan */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" /> Input Data Karyawan & Gaji
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              addEmployeeMutation.mutate();
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Nama Karyawan</Label>
                <Input
                  value={employeeName}
                  onChange={(e) => setEmployeeName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  className="h-9"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Status Karyawan</Label>
                <Select
                  value={employmentStatus}
                  onValueChange={(v) => setEmploymentStatus(v as "training" | "kontrak")}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="training">Training</SelectItem>
                    <SelectItem value="kontrak">Kontrak</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Gaji (Rp)</Label>
                <Input
                  type="number"
                  min="0"
                  value={salary}
                  onChange={(e) => setSalary(e.target.value)}
                  placeholder="0"
                  className="h-9"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Tunjangan Harian (Rp)</Label>
                <Input
                  type="number"
                  min="0"
                  value={dailyAllowance}
                  onChange={(e) => setDailyAllowance(e.target.value)}
                  placeholder="0"
                  className="h-9"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Cabang</Label>
                <Select value={formBranch} onValueChange={setFormBranch}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Semua Cabang">Semua Cabang</SelectItem>
                    {branchOptions.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <Button type="submit" disabled={addEmployeeMutation.isPending} className="gap-1.5">
                <Save className="h-4 w-4" />
                {addEmployeeMutation.isPending ? "Menyimpan..." : "Simpan Karyawan"}
              </Button>
              {dbErrorMsg && (
                <span className="text-xs text-destructive font-medium">
                  Info Database: {dbErrorMsg}
                </span>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Tabel Absensi Checklist Per Tanggal */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <CheckSquare className="h-4 w-4 text-primary" /> Tabel Absensi Karyawan ({formatMonthLabel(periodMonth)})
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Centang tanggal = <strong>Hadir</strong> (menambah tunjangan harian), Tidak dicentang ={" "}
                <strong>Tidak Hadir</strong>.
              </p>
            </div>

            {/* Pemilih Bulan & Tahun Kalender */}
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground whitespace-nowrap">Periode:</Label>
              <Popover
                open={monthPickerOpen}
                onOpenChange={(open) => {
                  setMonthPickerOpen(open);
                  if (open && periodMonth.includes("-")) {
                    const y = Number(periodMonth.split("-")[0]);
                    if (!isNaN(y)) setPickerYear(y);
                  }
                }}
              >
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 gap-2 font-medium"
                  >
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    <span>{formatMonthLabel(periodMonth)}</span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-64 p-3" align="end">
                  <div className="flex items-center justify-between mb-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => setPickerYear((y) => y - 1)}
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="text-sm font-bold">{pickerYear}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => setPickerYear((y) => y + 1)}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"].map(
                      (mLabel, idx) => {
                        const ym = `${pickerYear}-${String(idx + 1).padStart(2, "0")}`;
                        return (
                          <Button
                            key={ym}
                            type="button"
                            size="sm"
                            variant={periodMonth === ym ? "default" : "ghost"}
                            className="h-8 text-xs font-medium"
                            onClick={() => {
                              setPeriodMonth(ym);
                              setMonthPickerOpen(false);
                            }}
                          >
                            {mLabel}
                          </Button>
                        );
                      }
                    )}
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {loadingEmployees ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Memuat data karyawan...</div>
          ) : visibleEmployees.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
              <Users className="h-8 w-8 text-muted-foreground/50" />
              <span>Belum ada data karyawan. Silakan tambahkan karyawan pada formulir di atas.</span>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-muted/50 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                    <th className="px-3 py-2.5 text-left sticky left-0 bg-muted/95 backdrop-blur z-10 min-w-[150px] border-r border-border">
                      Nama Karyawan
                    </th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Status</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Gaji</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Tunjangan/Hari</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                      Hadir
                    </th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap text-primary bg-primary/5 border-r border-border">
                      Total Terima
                    </th>
                    {monthDates.map((d) => (
                      <th
                        key={d.dateStr}
                        className="px-1.5 py-2 text-center min-w-[36px] border-r border-border/40 last:border-r-0"
                      >
                        <div className="font-bold text-foreground">{d.day}</div>
                        <div className="text-[9px] font-normal text-muted-foreground">{d.dayName}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleEmployees.map((emp) => {
                    const presentCount = monthDates.reduce((cnt, d) => {
                      return cnt + (attendanceMap[`${emp.id}_${d.dateStr}`] ? 1 : 0);
                    }, 0);
                    const totalAllowance = presentCount * emp.daily_allowance;
                    const totalReceive = emp.salary + totalAllowance;

                    return (
                      <tr key={emp.id} className="hover:bg-muted/10 transition-colors">
                        <td className="px-3 py-2.5 sticky left-0 bg-card z-10 border-r border-border">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold text-foreground">{emp.employee_name}</div>
                              <div className="text-[10px] text-muted-foreground">{emp.branch_name}</div>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-muted-foreground hover:text-destructive shrink-0"
                              title="Hapus Karyawan"
                              onClick={() => deleteEmployeeMutation.mutate(emp.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <Badge
                            variant="outline"
                            className={`text-[10px] capitalize ${
                              emp.employment_status === "kontrak"
                                ? "border-blue-500/30 text-blue-600 dark:text-blue-400 bg-blue-500/10"
                                : "border-amber-500/30 text-amber-600 dark:text-amber-400 bg-amber-500/10"
                            }`}
                          >
                            {emp.employment_status}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                          {rupiah(emp.salary)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                          {rupiah(emp.daily_allowance)}
                        </td>
                        <td className="px-3 py-2.5 text-center font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {presentCount} hr
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-primary bg-primary/5 whitespace-nowrap border-r border-border">
                          <div>{rupiah(totalReceive)}</div>
                          <div className="text-[9px] font-normal text-muted-foreground">
                            Tunj: {rupiah(totalAllowance)}
                          </div>
                        </td>
                        {monthDates.map((d) => {
                          const isPresent = Boolean(attendanceMap[`${emp.id}_${d.dateStr}`]);
                          return (
                            <td
                              key={d.dateStr}
                              className={`px-1 py-2 text-center border-r border-border/40 last:border-r-0 ${
                                isPresent ? "bg-emerald-500/10" : ""
                              }`}
                            >
                              <div className="flex items-center justify-center">
                                <Checkbox
                                  checked={isPresent}
                                  aria-label={`Absen ${emp.employee_name} tanggal ${d.dateStr}`}
                                  onCheckedChange={(checked) =>
                                    toggleAttendanceMutation.mutate({
                                      employeeId: emp.id,
                                      dateStr: d.dateStr,
                                      nextPresent: Boolean(checked),
                                    })
                                  }
                                />
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
