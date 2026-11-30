import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { rupiah } from "@/lib/format";
import { toast } from "sonner";
import {
  ArrowLeft,
  Calculator,
  TrendingUp,
  TrendingDown,
  Wallet,
  Plus,
  Trash2,
  Lock,
  Save,
  BarChart3,
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

export const Route = createFileRoute("/_authenticated/nett-profit")({
  ssr: false,
  component: NettProfitPage,
});

type LineItemInput = {
  id: string;
  label: string;
  amount: string;
};

type SavedLineItem = {
  label: string;
  amount: number;
};

type MonthlyNettProfitRow = {
  id: string;
  period_month: string;
  branch_name: string;
  profit_items: SavedLineItem[];
  expense_items: SavedLineItem[];
  total_profit: number;
  total_expense: number;
  nett_profit: number;
  note: string | null;
  is_locked: boolean;
  created_by: string | null;
  created_at: string;
};

const LOCAL_STORAGE_KEY = "app_monthly_nett_profits";

function getCurrentMonthStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function formatMonthLabel(ym: string) {
  if (!ym || !ym.includes("-")) return ym;
  const [y, m] = ym.split("-");
  const monthNames = [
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
  const idx = Number(m) - 1;
  return `${monthNames[idx] || m} ${y}`;
}

function formatShortMonthLabel(ym: string) {
  if (!ym || !ym.includes("-")) return ym;
  const [y, m] = ym.split("-");
  const shortNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Mei",
    "Jun",
    "Jul",
    "Agu",
    "Sep",
    "Okt",
    "Nov",
    "Des",
  ];
  const idx = Number(m) - 1;
  return `${shortNames[idx] || m} '${y.slice(-2)}`;
}

function parseLineItems(raw: any): SavedLineItem[] {
  if (!raw) return [];
  let arr = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  return arr.map((it: any) => ({
    label: String(it?.label ?? "").trim() || "Item",
    amount: Number(it?.amount ?? 0) || 0,
  }));
}

function makeEmptyRow(): LineItemInput {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    label: "",
    amount: "",
  };
}

function NettProfitPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { role, user, loading } = useAuth();

  // Only admin can access this page
  useEffect(() => {
    if (!loading && role && role !== "admin") {
      toast.error("Akses ditolak. Halaman ini khusus Admin.");
      navigate({ to: "/dashboard" });
    }
  }, [role, loading, navigate]);

  const [periodMonth, setPeriodMonth] = useState<string>(getCurrentMonthStr);
  const [monthPickerOpen, setMonthPickerOpen] = useState<boolean>(false);
  const [pickerYear, setPickerYear] = useState<number>(() => {
    const y = Number(getCurrentMonthStr().split("-")[0]);
    return isNaN(y) ? new Date().getFullYear() : y;
  });
  const [selectedBranch, setSelectedBranch] = useState<string>("Semua Cabang");
  const [profitRows, setProfitRows] = useState<LineItemInput[]>([makeEmptyRow()]);
  const [expenseRows, setExpenseRows] = useState<LineItemInput[]>([makeEmptyRow()]);
  const [note, setNote] = useState<string>("");
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [chartFilter, setChartFilter] = useState<"all" | "profit" | "expense" | "nett">("all");

  // Fetch branches
  const { data: branches = [] } = useQuery({
    queryKey: ["branches"],
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      try {
        const { data, error } = await supabase
          .from("branches")
          .select("id, branch_name")
          .order("created_at", { ascending: true });
        if (error) {
          const localData =
            typeof window !== "undefined" ? localStorage.getItem("app_branches_data") : null;
          return localData ? JSON.parse(localData) : [];
        }
        return data ?? [];
      } catch {
        const localData =
          typeof window !== "undefined" ? localStorage.getItem("app_branches_data") : null;
        return localData ? JSON.parse(localData) : [];
      }
    },
  });

  const branchOptions = useMemo(() => {
    const set = new Set<string>(["Semua Cabang"]);
    branches.forEach((b: any) => {
      if (b?.branch_name?.trim()) set.add(b.branch_name.trim());
    });
    return Array.from(set);
  }, [branches]);

  // Fetch saved monthly nett profits (with localStorage fallback)
  const { data: savedRecords = [], isLoading } = useQuery({
    queryKey: ["monthly_nett_profits"],
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<MonthlyNettProfitRow[]> => {
      let localList: MonthlyNettProfitRow[] = [];
      try {
        const raw = typeof window !== "undefined" ? localStorage.getItem(LOCAL_STORAGE_KEY) : null;
        if (raw) localList = JSON.parse(raw);
      } catch {
        localList = [];
      }

      try {
        const { data, error } = await supabase
          .from("monthly_nett_profits")
          .select("*")
          .order("period_month", { ascending: false })
          .order("created_at", { ascending: false });

        if (error) {
          console.warn("monthly_nett_profits fetch warning:", error.message);
          return localList;
        }

        const dbList: MonthlyNettProfitRow[] = (data ?? []).map((r: any) => ({
          id: r.id,
          period_month: r.period_month,
          branch_name: r.branch_name || "Semua Cabang",
          profit_items: parseLineItems(r.profit_items),
          expense_items: parseLineItems(r.expense_items),
          total_profit: Number(r.total_profit ?? 0),
          total_expense: Number(r.total_expense ?? 0),
          nett_profit: Number(r.nett_profit ?? 0),
          note: r.note ?? null,
          is_locked: r.is_locked ?? true,
          created_by: r.created_by ?? null,
          created_at: r.created_at,
        }));

        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(dbList));
          } catch {}
        }

        return dbList;
      } catch (err) {
        console.warn("monthly_nett_profits query exception:", err);
        return localList;
      }
    },
  });

  // Live calculations for form
  const totalProfitInput = useMemo(
    () =>
      profitRows.reduce((sum, r) => {
        const val = Number(r.amount);
        return sum + (!isNaN(val) && val > 0 ? val : 0);
      }, 0),
    [profitRows]
  );

  const totalExpenseInput = useMemo(
    () =>
      expenseRows.reduce((sum, r) => {
        const val = Number(r.amount);
        return sum + (!isNaN(val) && val > 0 ? val : 0);
      }, 0),
    [expenseRows]
  );

  const nettProfitInput = totalProfitInput - totalExpenseInput;

  const validProfitItems = useMemo(
    () =>
      profitRows
        .filter((r) => r.label.trim() && Number(r.amount) > 0)
        .map((r) => ({ label: r.label.trim(), amount: Number(r.amount) })),
    [profitRows]
  );

  const validExpenseItems = useMemo(
    () =>
      expenseRows
        .filter((r) => r.label.trim() && Number(r.amount) > 0)
        .map((r) => ({ label: r.label.trim(), amount: Number(r.amount) })),
    [expenseRows]
  );

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!periodMonth) {
      toast.error("Periode bulan wajib dipilih");
      return;
    }
    if (validProfitItems.length === 0 && validExpenseItems.length === 0) {
      toast.error("Minimal isi 1 baris profit atau pengeluaran yang valid (nama & nominal > 0)");
      return;
    }
    setConfirmOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        period_month: periodMonth,
        branch_name: selectedBranch || "Semua Cabang",
        profit_items: validProfitItems,
        expense_items: validExpenseItems,
        total_profit: totalProfitInput,
        total_expense: totalExpenseInput,
        nett_profit: nettProfitInput,
        note: note.trim() || null,
        is_locked: true,
        created_by: user?.id || null,
      };

      let savedToDb = false;
      let dbRow: MonthlyNettProfitRow | null = null;

      const { data, error } = await supabase
        .from("monthly_nett_profits")
        .insert(payload as any)
        .select()
        .single();

      if (!error && data) {
        savedToDb = true;
        dbRow = {
          id: data.id,
          period_month: data.period_month,
          branch_name: data.branch_name,
          profit_items: parseLineItems(data.profit_items),
          expense_items: parseLineItems(data.expense_items),
          total_profit: Number(data.total_profit ?? 0),
          total_expense: Number(data.total_expense ?? 0),
          nett_profit: Number(data.nett_profit ?? 0),
          note: data.note ?? null,
          is_locked: data.is_locked ?? true,
          created_by: data.created_by ?? null,
          created_at: data.created_at,
        };
      } else {
        console.warn("Supabase monthly_nett_profits insert error:", error);
        if (error?.code === "42P01" || error?.message?.includes("monthly_nett_profits")) {
          toast.warning(
            "Tabel 'monthly_nett_profits' belum dibuat di Supabase. Data disimpan sementara di cache lokal; jalankan SQL migrasi agar tersimpan di database."
          );
        } else if (error) {
          throw new Error(error.message);
        }
      }

      // Update localStorage cache as well
      if (typeof window !== "undefined") {
        try {
          const prevRaw = localStorage.getItem(LOCAL_STORAGE_KEY);
          const prevList: MonthlyNettProfitRow[] = prevRaw ? JSON.parse(prevRaw) : [];
          const newEntry: MonthlyNettProfitRow = dbRow ?? {
            id: `local_${Date.now()}`,
            ...payload,
            created_at: new Date().toISOString(),
          };
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify([newEntry, ...prevList]));
        } catch {}
      }

      return { savedToDb };
    },
    onSuccess: ({ savedToDb }) => {
      setConfirmOpen(false);
      if (savedToDb) {
        toast.success("Data Nett Profit berhasil disimpan permanen & dikunci!");
      }
      setProfitRows([makeEmptyRow()]);
      setExpenseRows([makeEmptyRow()]);
      setNote("");
      qc.invalidateQueries({ queryKey: ["monthly_nett_profits"] });
    },
    onError: (err: Error) => {
      setConfirmOpen(false);
      toast.error(`Gagal menyimpan: ${err.message}`);
    },
  });

  // Aggregate summary stats from saved records
  const summaryStats = useMemo(() => {
    const totalProfit = savedRecords.reduce((s, r) => s + Number(r.total_profit || 0), 0);
    const totalExpense = savedRecords.reduce((s, r) => s + Number(r.total_expense || 0), 0);
    const totalNett = savedRecords.reduce((s, r) => s + Number(r.nett_profit || 0), 0);
    return {
      totalProfit,
      totalExpense,
      totalNett,
      count: savedRecords.length,
    };
  }, [savedRecords]);

  // Chart data grouped by period_month ascending
  const chartData = useMemo(() => {
    const map: Record<
      string,
      { period: string; label: string; profit: number; expense: number; nett: number }
    > = {};

    savedRecords.forEach((r) => {
      const p = r.period_month;
      if (!map[p]) {
        map[p] = {
          period: p,
          label: formatShortMonthLabel(p),
          profit: 0,
          expense: 0,
          nett: 0,
        };
      }
      map[p].profit += Number(r.total_profit || 0);
      map[p].expense += Number(r.total_expense || 0);
      map[p].nett += Number(r.nett_profit || 0);
    });

    return Object.values(map).sort((a, b) => a.period.localeCompare(b.period));
  }, [savedRecords]);

  if (loading) {
    return (
      <div className="p-8 text-center text-muted-foreground text-sm">Memuat halaman Nett Profit...</div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Link to="/dashboard">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-1" /> Dashboard
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <Calculator className="h-5 w-5 text-primary" /> Nett Profit Bulanan
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
              <Lock className="h-3 w-3 text-amber-500" />
              Data yang telah disimpan bersifat permanen (terkunci) dan tidak dapat diubah kembali.
            </p>
          </div>
        </div>
      </div>

      {/* Ringkasan Statistik Tersimpan */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Akumulasi Profit Bulanan</span>
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
              {rupiah(summaryStats.totalProfit)}
            </div>
            <div className="text-[11px] text-muted-foreground">Dari {summaryStats.count} laporan tersimpan</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Akumulasi Pengeluaran Bulanan</span>
              <TrendingDown className="h-4 w-4 text-destructive" />
            </div>
            <div className="text-lg font-bold text-destructive">
              {rupiah(summaryStats.totalExpense)}
            </div>
            <div className="text-[11px] text-muted-foreground">Total biaya & pengeluaran bulanan</div>
          </CardContent>
        </Card>
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Akumulasi Nett Profit</span>
              <Wallet className="h-4 w-4 text-primary" />
            </div>
            <div
              className={`text-lg font-bold ${
                summaryStats.totalNett >= 0 ? "text-primary" : "text-destructive"
              }`}
            >
              {rupiah(summaryStats.totalNett)}
            </div>
            <div className="text-[11px] text-muted-foreground">Profit − Pengeluaran Bulanan</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Status Penyimpanan</span>
              <Lock className="h-4 w-4 text-amber-500" />
            </div>
            <div className="text-lg font-bold text-foreground">{summaryStats.count} Periode</div>
            <div className="text-[11px] text-muted-foreground">Semua laporan terkunci permanen</div>
          </CardContent>
        </Card>
      </div>

      {/* Form Multiple Input Sekali Simpan */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" /> Input Profit & Pengeluaran Bulanan (Multiple Input)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleOpenConfirm} className="space-y-5">
            {/* Periode & Cabang */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-primary" /> Periode Bulan & Tahun
                </Label>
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
                      className="h-9 w-full justify-between font-normal text-left px-3"
                    >
                      <span>{periodMonth ? formatMonthLabel(periodMonth) : "Pilih Bulan & Tahun"}</span>
                      <Calendar className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-64 p-3" align="start">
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
                      {[
                        "Jan",
                        "Feb",
                        "Mar",
                        "Apr",
                        "Mei",
                        "Jun",
                        "Jul",
                        "Agu",
                        "Sep",
                        "Okt",
                        "Nov",
                        "Des",
                      ].map((mLabel, idx) => {
                        const ym = `${pickerYear}-${String(idx + 1).padStart(2, "0")}`;
                        const isSelected = periodMonth === ym;
                        return (
                          <Button
                            key={ym}
                            type="button"
                            size="sm"
                            variant={isSelected ? "default" : "ghost"}
                            className="h-8 text-xs font-medium"
                            onClick={() => {
                              setPeriodMonth(ym);
                              setMonthPickerOpen(false);
                            }}
                          >
                            {mLabel}
                          </Button>
                        );
                      })}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Cabang</Label>
                <Select value={selectedBranch} onValueChange={setSelectedBranch}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {branchOptions.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Catatan (Opsional)</Label>
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Contoh: Tutup buku bulan November"
                  className="h-9"
                />
              </div>
            </div>

            {/* Dual Column: Multiple Input Profit & Multiple Input Pengeluaran */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Multiple Input Profit Bulanan */}
              <div className="p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                    <TrendingUp className="h-4 w-4" /> Input Profit Bulanan
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1 border-emerald-500/30 hover:bg-emerald-500/10"
                    onClick={() => setProfitRows((prev) => [...prev, makeEmptyRow()])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Tambah Profit
                  </Button>
                </div>

                <div className="space-y-2">
                  {profitRows.map((row, idx) => (
                    <div key={row.id} className="flex items-center gap-2">
                      <Input
                        placeholder={`Sumber profit #${idx + 1} (cth: Omzet Cabang 1)`}
                        value={row.label}
                        onChange={(e) =>
                          setProfitRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, label: e.target.value } : r))
                          )
                        }
                        className="h-9 text-xs bg-background flex-1"
                      />
                      <Input
                        type="number"
                        min="0"
                        placeholder="Nominal (Rp)"
                        value={row.amount}
                        onChange={(e) =>
                          setProfitRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, amount: e.target.value } : r))
                          )
                        }
                        className="h-9 text-xs bg-background w-[140px]"
                      />
                      {profitRows.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 text-destructive hover:bg-destructive/10 shrink-0"
                          onClick={() =>
                            setProfitRows((prev) => prev.filter((r) => r.id !== row.id))
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-emerald-500/20 flex items-center justify-between text-xs font-semibold">
                  <span className="text-muted-foreground">Subtotal Profit Bulanan:</span>
                  <span className="text-emerald-600 dark:text-emerald-400 text-sm">
                    {rupiah(totalProfitInput)}
                  </span>
                </div>
              </div>

              {/* Multiple Input Pengeluaran Bulanan */}
              <div className="p-4 rounded-xl border border-destructive/20 bg-destructive/5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-destructive">
                    <TrendingDown className="h-4 w-4" /> Input Pengeluaran Bulanan
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1 border-destructive/30 hover:bg-destructive/10"
                    onClick={() => setExpenseRows((prev) => [...prev, makeEmptyRow()])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Tambah Pengeluaran
                  </Button>
                </div>

                <div className="space-y-2">
                  {expenseRows.map((row, idx) => (
                    <div key={row.id} className="flex items-center gap-2">
                      <Input
                        placeholder={`Pengeluaran #${idx + 1} (cth: Gaji / Sewa)`}
                        value={row.label}
                        onChange={(e) =>
                          setExpenseRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, label: e.target.value } : r))
                          )
                        }
                        className="h-9 text-xs bg-background flex-1"
                      />
                      <Input
                        type="number"
                        min="0"
                        placeholder="Nominal (Rp)"
                        value={row.amount}
                        onChange={(e) =>
                          setExpenseRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, amount: e.target.value } : r))
                          )
                        }
                        className="h-9 text-xs bg-background w-[140px]"
                      />
                      {expenseRows.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 text-destructive hover:bg-destructive/10 shrink-0"
                          onClick={() =>
                            setExpenseRows((prev) => prev.filter((r) => r.id !== row.id))
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-destructive/20 flex items-center justify-between text-xs font-semibold">
                  <span className="text-muted-foreground">Subtotal Pengeluaran Bulanan:</span>
                  <span className="text-destructive text-sm">{rupiah(totalExpenseInput)}</span>
                </div>
              </div>
            </div>

            {/* Kalkulasi Otomatis Nett Profit & Tombol Simpan */}
            <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <Calculator className="h-3.5 w-3.5 text-primary" />
                  Kalkulasi Otomatis Nett Profit ({formatMonthLabel(periodMonth)} · {selectedBranch})
                </div>
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span
                    className={`text-2xl font-bold ${
                      nettProfitInput >= 0 ? "text-primary" : "text-destructive"
                    }`}
                  >
                    {rupiah(nettProfitInput)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    ({rupiah(totalProfitInput)} Profit − {rupiah(totalExpenseInput)} Pengeluaran)
                  </span>
                </div>
                <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1 font-medium">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  Setelah disimpan, data ini langsung terkunci dan tidak dapat diedit atau dihapus.
                </p>
              </div>

              <Button
                type="submit"
                size="lg"
                className="gap-2 shrink-0 w-full md:w-auto"
                disabled={saveMutation.isPending}
              >
                <Save className="h-4 w-4" />
                Simpan & Kunci Nett Profit
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Grafik Nett Profit Bulanan */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" /> Grafik Profit, Pengeluaran & Nett Profit Bulanan
            </CardTitle>
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { key: "all", label: "Semua" },
                  { key: "profit", label: "Profit" },
                  { key: "expense", label: "Pengeluaran Bulanan" },
                  { key: "nett", label: "Nett Profit" },
                ] as const
              ).map((opt) => (
                <Button
                  key={opt.key}
                  type="button"
                  size="sm"
                  variant={chartFilter === opt.key ? "default" : "outline"}
                  className="h-7 text-xs px-2.5"
                  onClick={() => setChartFilter(opt.key)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {chartData.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Grafik akan tampil otomatis setelah Anda menyimpan data Nett Profit bulanan.
            </div>
          ) : (
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 16, left: 8, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) =>
                      v >= 1000000
                        ? `${(v / 1000000).toFixed(1)}jt`
                        : v >= 1000
                        ? `${Math.round(v / 1000)}rb`
                        : String(v)
                    }
                  />
                  <Tooltip
                    formatter={(value: number) => rupiah(value)}
                    contentStyle={{
                      background: "var(--color-card)",
                      border: "1px solid var(--color-border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {(chartFilter === "all" || chartFilter === "profit") && (
                    <Bar
                      dataKey="profit"
                      name="Profit Bulanan"
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                    />
                  )}
                  {(chartFilter === "all" || chartFilter === "expense") && (
                    <Bar
                      dataKey="expense"
                      name="Pengeluaran Bulanan"
                      fill="#ef4444"
                      radius={[4, 4, 0, 0]}
                    />
                  )}
                  {(chartFilter === "all" || chartFilter === "nett") && (
                    <Bar
                      dataKey="nett"
                      name="Nett Profit"
                      fill="var(--color-primary)"
                      radius={[4, 4, 0, 0]}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Tabel Riwayat Nett Profit (Terkunci Permanen) */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Lock className="h-4 w-4 text-amber-500" /> Tabel Data Nett Profit Tersimpan
            </CardTitle>
            <Badge variant="outline" className="text-xs gap-1 border-amber-500/30 text-amber-600 dark:text-amber-400 bg-amber-500/10">
              <Lock className="h-3 w-3" /> Read-Only (Tidak Bisa Diubah)
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Memuat data...</div>
          ) : savedRecords.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Belum ada data Nett Profit bulanan yang disimpan.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead>Periode</TableHead>
                    <TableHead>Cabang</TableHead>
                    <TableHead>Rincian Profit</TableHead>
                    <TableHead>Rincian Pengeluaran</TableHead>
                    <TableHead className="text-right">Total Profit</TableHead>
                    <TableHead className="text-right">Total Pengeluaran</TableHead>
                    <TableHead className="text-right text-primary bg-primary/5">Nett Profit</TableHead>
                    <TableHead className="text-center">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {savedRecords.map((rec) => (
                    <TableRow key={rec.id} className="align-top">
                      <TableCell className="font-semibold whitespace-nowrap">
                        <div>{formatMonthLabel(rec.period_month)}</div>
                        <div className="text-[10px] text-muted-foreground font-normal">
                          {new Date(rec.created_at).toLocaleDateString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        <Badge variant="secondary" className="text-[11px]">
                          {rec.branch_name}
                        </Badge>
                        {rec.note && (
                          <div className="text-[11px] text-muted-foreground mt-1 max-w-[160px] break-words">
                            {rec.note}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs min-w-[180px]">
                        {rec.profit_items.length === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <ul className="space-y-0.5">
                            {rec.profit_items.map((it, i) => (
                              <li key={i} className="flex justify-between gap-2">
                                <span className="text-muted-foreground truncate max-w-[130px]">
                                  • {it.label}
                                </span>
                                <span className="font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                                  {rupiah(it.amount)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </TableCell>
                      <TableCell className="text-xs min-w-[180px]">
                        {rec.expense_items.length === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <ul className="space-y-0.5">
                            {rec.expense_items.map((it, i) => (
                              <li key={i} className="flex justify-between gap-2">
                                <span className="text-muted-foreground truncate max-w-[130px]">
                                  • {it.label}
                                </span>
                                <span className="font-medium text-destructive shrink-0">
                                  {rupiah(it.amount)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {rupiah(rec.total_profit)}
                      </TableCell>
                      <TableCell className="text-right font-semibold text-destructive whitespace-nowrap">
                        {rupiah(rec.total_expense)}
                      </TableCell>
                      <TableCell
                        className={`text-right font-bold bg-primary/5 whitespace-nowrap ${
                          rec.nett_profit >= 0 ? "text-primary" : "text-destructive"
                        }`}
                      >
                        {rupiah(rec.nett_profit)}
                      </TableCell>
                      <TableCell className="text-center whitespace-nowrap">
                        <Badge
                          variant="outline"
                          className="gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 text-[10px]"
                        >
                          <Lock className="h-2.5 w-2.5" /> Terkunci
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dialog Konfirmasi Simpan Permanen */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-amber-500" /> Konfirmasi Simpan & Kunci Permanen
            </DialogTitle>
            <DialogDescription>
              Pastikan seluruh nominal profit dan pengeluaran bulanan sudah benar. Data yang sudah disimpan{" "}
              <strong>tidak dapat diubah atau dihapus kembali</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Periode:</span>
              <span className="font-semibold">{formatMonthLabel(periodMonth)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Cabang:</span>
              <span className="font-semibold">{selectedBranch}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total Profit ({validProfitItems.length} item):</span>
              <span className="font-semibold text-emerald-600">{rupiah(totalProfitInput)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total Pengeluaran ({validExpenseItems.length} item):</span>
              <span className="font-semibold text-destructive">{rupiah(totalExpenseInput)}</span>
            </div>
            <div className="pt-2 border-t border-border flex justify-between text-base font-bold">
              <span>Nett Profit:</span>
              <span className={nettProfitInput >= 0 ? "text-primary" : "text-destructive"}>
                {rupiah(nettProfitInput)}
              </span>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={saveMutation.isPending}
            >
              Periksa Lagi
            </Button>
            <Button
              type="button"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              className="gap-1.5"
            >
              <Lock className="h-4 w-4" />
              {saveMutation.isPending ? "Menyimpan..." : "Ya, Simpan Permanen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
