import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase-paginate";
import { useAuth, inferBranchFromEmail } from "@/hooks/useAuth";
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
import { rupiah } from "@/lib/format";
import { toast } from "sonner";
import {
  FileText,
  Save,
  Wallet,
  TrendingDown,
  TrendingUp,
  Calculator,
  CreditCard,
  Users,
  Store,
  CheckCircle2,
  Lock,
  CheckSquare,
  Utensils,
  Droplets,
  Flame,
  ShoppingBag,
} from "lucide-react";
import { EmployeeAttendanceTab } from "@/components/EmployeeAttendanceTab";

export const Route = createFileRoute("/_authenticated/reports")({
  validateSearch: (search: Record<string, unknown>) => {
    return {
      branch: (search.branch as string) || undefined,
      date: (search.date as string) || undefined,
      endDate: (search.endDate as string) || undefined,
      startTime: (search.startTime as string) || undefined,
      endTime: (search.endTime as string) || undefined,
    } as {
      branch?: string;
      date?: string;
      endDate?: string;
      startTime?: string;
      endTime?: string;
    };
  },
  ssr: false,
  component: ReportsPage,
});

function ReportsPage() {
  const { role: rawRole, branchName, loading, user } = useAuth();
  const navigate = Route.useNavigate();
  const searchParams = Route.useSearch();
  const qc = useQueryClient();

  const isExplicitKasir =
    user?.email?.toLowerCase().trim() === "kasir@gmail.com" ||
    user?.email?.toLowerCase().includes("kasir");
  const role: "admin" | "cashier" = isExplicitKasir
    ? "cashier"
    : rawRole || (user?.email?.toLowerCase().trim() === "jaleputra69@gmail.com" ? "admin" : "cashier");

  const getLocalDateStr = (d = new Date()) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const [date, setDate] = useState(() => searchParams.date || getLocalDateStr());
  const [endDate, setEndDate] = useState<string>(() => searchParams.endDate || "");
  const [startTime, setStartTime] = useState<string>(() => searchParams.startTime || "");
  const [endTime, setEndTime] = useState<string>(() => searchParams.endTime || "");
  const [initialCashInput, setInitialCashInput] = useState("");
  const [note, setNote] = useState("");
  const [tab, setTab] = useState<"harian" | "partner" | "absen">("harian");

  const handleDateChange = (val: string) => {
    setDate(val);
    navigate({
      search: (prev: any) => ({
        ...prev,
        date: val || undefined,
      }),
    });
  };

  const getEntryTime24h = (isoString?: string | null) => {
    if (!isoString) return "";
    const d = new Date(isoString);
    const h = String(d.getHours()).padStart(2, "0");
    const m = String(d.getMinutes()).padStart(2, "0");
    return `${h}:${m}`;
  };

  const isEntryTimeInRange = (isoString?: string | null, start?: string, end?: string) => {
    if (!start && !end) return true;
    if (!isoString) return true;
    const time = getEntryTime24h(isoString);
    if (start && end) {
      if (start <= end) {
        return time >= start && time <= end;
      } else {
        return time >= start || time <= end;
      }
    }
    if (start) return time >= start;
    if (end) return time <= end;
    return true;
  };

  const { data: branches = [] } = useQuery({
    queryKey: ["branches"],
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      try {
        const { data, error } = await supabase
          .from("branches")
          .select("id, shop_name, branch_name, shop_address, shop_phone, whatsapp_number")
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

  const { data: userRoles = [] } = useQuery({
    queryKey: ["user_roles_branch_map"],
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase.from("user_roles").select("user_id, role, branch_name");
      return data ?? [];
    },
  });

  const branchMatch = (b1?: string | null, b2?: string | null) => {
    if (!b1 || !b2) return false;
    return b1.trim().toLowerCase() === b2.trim().toLowerCase();
  };

  const cashierBranchMap = useMemo(() => {
    const map: Record<string, string> = {};
    userRoles.forEach((ur: any) => {
      if (ur.user_id && ur.branch_name) {
        map[ur.user_id] = ur.branch_name;
      }
    });
    return map;
  }, [userRoles]);

  const cashierAssignedBranch = useMemo(() => {
    return (
      branchName ||
      (user?.id ? cashierBranchMap[user.id] : null) ||
      inferBranchFromEmail(user?.email) ||
      "Cabang 1"
    );
  }, [branchName, user?.id, user?.email, cashierBranchMap]);

  // Pilihan cabang (Admin bisa pilih, Kasir strictly terkunci ke cabangnya)
  const [selectedBranch, setSelectedBranch] = useState<string>(() => {
    if (role === "cashier") return cashierAssignedBranch;
    if (searchParams.branch) return searchParams.branch;
    if (typeof window !== "undefined") {
      return localStorage.getItem("app_admin_selected_branch") || "all";
    }
    return "all";
  });

  const effectiveSelectedBranch = role === "cashier" ? cashierAssignedBranch : selectedBranch;

  useEffect(() => {
    if (!loading && role && role !== "admin" && role !== "cashier") {
      toast.error("Akses ditolak");
      navigate({ to: "/dashboard" });
    }
  }, [role, loading, navigate]);

  const [dayStart, dayEnd] = useMemo(() => {
    const [year, month, day] = date.split("-").map(Number);
    const start = new Date(year, month - 1, day, 0, 0, 0, 0);
    const end = new Date(year, month - 1, day, 23, 59, 59, 999);
    return [start.toISOString(), end.toISOString()];
  }, [date]);

  const { data: dailyReports = [] } = useQuery({
    queryKey: ["daily_reports", date],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const localKey = `app_daily_reports_${date}`;
      let localList: any[] = [];
      try {
        const raw = typeof window !== "undefined" ? localStorage.getItem(localKey) : null;
        if (raw) localList = JSON.parse(raw);
      } catch {}

      try {
        const { data, error } = await supabase
          .from("daily_reports")
          .select("id, report_date, branch_name, initial_cash, note, created_by, created_at")
          .eq("report_date", date);

        if (error) {
          console.warn("daily_reports fetch warning:", error);
          return localList;
        }

        const dbList = data ?? [];
        const mergedMap = new Map<string, any>();
        localList.forEach((item: any) => {
          const b = item.branch_name?.trim() || "Cabang 1";
          mergedMap.set(b.toLowerCase(), item);
        });
        dbList.forEach((item: any) => {
          const b = item.branch_name?.trim() || "Cabang 1";
          mergedMap.set(b.toLowerCase(), item);
        });

        const merged = Array.from(mergedMap.values());
        if (typeof window !== "undefined" && merged.length > 0) {
          try {
            localStorage.setItem(localKey, JSON.stringify(merged));
          } catch {}
        }
        return merged;
      } catch (err) {
        console.warn("daily_reports query exception:", err);
        return localList;
      }
    },
  });

  const { data: txs = [] } = useQuery({
    queryKey: ["reports_txs", date],
    staleTime: 3 * 60 * 1000,
    queryFn: async () => {
      try {
        return await fetchAllRows<any>((from, to) =>
          supabase
            .from("transactions")
            .select("id, branch_name, buyer_name, house_block, partner_name, sale_category, payment_method, total, discount_amount, cash_received, change_amount, cashier_id, created_at")
            .gte("created_at", dayStart)
            .lte("created_at", dayEnd)
            .order("created_at", { ascending: false })
            .range(from, to),
        );
      } catch {
        const { data } = await supabase
          .from("transactions")
          .select("id, branch_name, buyer_name, house_block, partner_name, sale_category, payment_method, total, discount_amount, cash_received, change_amount, cashier_id, created_at")
          .gte("created_at", dayStart)
          .lte("created_at", dayEnd);
        return data ?? [];
      }
    },
  });

  const isDateRange = !!(endDate && endDate !== date);
  const minDate = isDateRange ? (date < endDate ? date : endDate) : date;
  const maxDate = isDateRange ? (date < endDate ? endDate : date) : date;

  const { data: entries = [] } = useQuery({
    queryKey: ["reports_entries", minDate, maxDate, isDateRange],
    staleTime: 3 * 60 * 1000,
    queryFn: async () => {
      try {
        return await fetchAllRows<any>((from, to) => {
          let q = supabase
            .from("stock_entries")
            .select("id, branch_name, restock_date, shipping_cost, entry_type, payment_method, created_at, created_by, stock_movements(id, quantity, initial_price, products(name))")
            .order("created_at", { ascending: false })
            .range(from, to);
          if (isDateRange) {
            q = q.gte("restock_date", minDate).lte("restock_date", maxDate);
          } else {
            q = q.eq("restock_date", date);
          }
          return q;
        });
      } catch {
        let q = supabase
          .from("stock_entries")
          .select("*, stock_movements(quantity, initial_price, products(name))");
        if (isDateRange) {
          q = q.gte("restock_date", minDate).lte("restock_date", maxDate);
        } else {
          q = q.eq("restock_date", date);
        }
        const { data } = await q;
        return data ?? [];
      }
    },
  });

  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    branches.forEach((b: any) => {
      if (b.branch_name?.trim()) set.add(b.branch_name.trim());
    });
    userRoles.forEach((ur: any) => {
      if (ur.branch_name?.trim()) set.add(ur.branch_name.trim());
    });
    (txs as any[]).forEach((t: any) => {
      if (t.branch_name?.trim()) set.add(t.branch_name.trim());
    });
    (entries as any[]).forEach((e: any) => {
      if (e.branch_name?.trim()) set.add(e.branch_name.trim());
    });
    (dailyReports as any[]).forEach((r: any) => {
      if (r.branch_name?.trim()) set.add(r.branch_name.trim());
    });
    set.add("Cabang 1");
    set.add("Cabang 2");
    return Array.from(set);
  }, [branches, userRoles, txs, entries, dailyReports]);

  const getTxBranch = (t: any) => {
    if (t.branch_name?.trim()) return t.branch_name.trim();
    if (t.cashier_id && cashierBranchMap[t.cashier_id]) return cashierBranchMap[t.cashier_id];
    return null;
  };

  const getEntryBranch = (e: any) => {
    if (e.branch_name?.trim()) return e.branch_name.trim();
    if (e.created_by && cashierBranchMap[e.created_by]) return cashierBranchMap[e.created_by];
    return null;
  };

  const getReportBranch = (r: any) => {
    if (r.branch_name?.trim()) return r.branch_name.trim();
    if (r.created_by && cashierBranchMap[r.created_by]) return cashierBranchMap[r.created_by];
    return null;
  };

  // Cabang aktif untuk form/data kas awal: mengikuti filter cabang paling atas (atau cabang kasir)
  const activeFormBranch =
    role === "cashier"
      ? cashierAssignedBranch
      : selectedBranch !== "all"
      ? selectedBranch
      : null;

  const handleSelectBranchFilter = (val: string) => {
    setSelectedBranch(val);
    if (typeof window !== "undefined") {
      localStorage.setItem("app_admin_selected_branch", val);
    }
    navigate({
      search: (prev: any) => ({
        ...prev,
        branch: val !== "all" ? val : undefined,
      }),
    });
  };

  // Laporan yang relevan dengan cabang form saat ini
  const currentFormReport = useMemo(() => {
    if (!activeFormBranch) return null;
    return (dailyReports as any[]).find((r) => {
      const rb = getReportBranch(r);
      return rb && branchMatch(rb, activeFormBranch);
    });
  }, [dailyReports, activeFormBranch]);

  useEffect(() => {
    if (currentFormReport?.initial_cash != null) {
      setInitialCashInput(String(currentFormReport.initial_cash));
    } else {
      setInitialCashInput("");
    }
    setNote(currentFormReport?.note ?? "");
  }, [currentFormReport, date, activeFormBranch]);

  // Filter transaksi berdasarkan cabang yang aktif (Kasir hanya melihat cabangnya sendiri)
  const filteredTxs = useMemo(() => {
    if (role === "cashier") {
      return (txs as any[]).filter((t) => branchMatch(getTxBranch(t), cashierAssignedBranch));
    }
    if (effectiveSelectedBranch === "all") return txs as any[];
    return (txs as any[]).filter((t) => branchMatch(getTxBranch(t), effectiveSelectedBranch));
  }, [txs, role, cashierAssignedBranch, effectiveSelectedBranch, cashierBranchMap]);

  // Filter pengeluaran berdasarkan cabang yang aktif (Kasir hanya melihat cabangnya sendiri)
  const filteredEntries = useMemo(() => {
    let list = entries as any[];
    if (role === "cashier") {
      list = list.filter((e) => branchMatch(getEntryBranch(e), cashierAssignedBranch));
    } else if (effectiveSelectedBranch !== "all") {
      list = list.filter((e) => branchMatch(getEntryBranch(e), effectiveSelectedBranch));
    }

    if (startTime || endTime) {
      list = list.filter((e) => isEntryTimeInRange(e.created_at, startTime, endTime));
    }

    return list;
  }, [entries, role, cashierAssignedBranch, effectiveSelectedBranch, cashierBranchMap, startTime, endTime]);

  // Helper pemeriksa apakah suatu transaksi adalah transaksi partner
  const isPartnerTx = (t: any): boolean => {
    if (!t) return false;
    if (t.sale_category === "partner") return true;
    if (typeof t.partner_name === "string" && t.partner_name.trim().length > 0) return true;
    return false;
  };

  // Transaksi partner dipisah dari penjualan cabang (tidak masuk ke penjualan cabang)
  const partnerTxs = useMemo(
    () => filteredTxs.filter((t) => isPartnerTx(t)),
    [filteredTxs],
  );
  // Penjualan cabang murni (tidak termasuk partner)
  const salesTxs = useMemo(
    () => filteredTxs.filter((t) => !isPartnerTx(t)),
    [filteredTxs],
  );

  const salesTxIds = useMemo(() => salesTxs.map((t: any) => t.id).filter(Boolean), [salesTxs]);

  const { data: cashierSoldData, isLoading: loadingCashierSold } = useQuery({
    queryKey: ["cashier_report_sold_items", date, cashierAssignedBranch, salesTxIds],
    enabled: role === "cashier",
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      const [itemsData, productsRes] = await Promise.all([
        salesTxIds.length > 0
          ? fetchAllByIds<any>(salesTxIds, (chunk, from, to) =>
              supabase
                .from("transaction_items")
                .select("id, transaction_id, product_id, product_name, quantity, subtotal")
                .in("transaction_id", chunk)
                .range(from, to),
            )
          : Promise.resolve([]),
        supabase.from("products").select("id, name, price, category"),
      ]);
      return {
        items: itemsData ?? [],
        products: productsRes.data ?? [],
      };
    },
  });

  const cashierProductStats = useMemo(() => {
    const items = cashierSoldData?.items ?? [];
    const products = cashierSoldData?.products ?? [];

    const productCategoryMap: Record<string, string> = {};
    let fallbackNasiPrice = 0;
    let fallbackSaosPrice = 0;
    let fallbackGeprekPrice = 0;

    products.forEach((p: any) => {
      let cat = p.category || "customer";
      if (cat.startsWith("deleted_")) cat = cat.replace("deleted_", "");
      productCategoryMap[p.id] = cat;

      if (cat !== "partner" && cat !== "gudang" && Number(p.price) > 0) {
        const pName = (p.name || "").toLowerCase();
        if (pName.includes("nasi") && !fallbackNasiPrice) fallbackNasiPrice = Number(p.price);
        if ((pName.includes("saos") || pName.includes("saus")) && !fallbackSaosPrice)
          fallbackSaosPrice = Number(p.price);
        if (pName.includes("geprek") && !fallbackGeprekPrice) fallbackGeprekPrice = Number(p.price);
      }
    });

    const map: Record<string, { product_name: string; quantity: number; revenue: number }> = {};
    items.forEach((item: any) => {
      let cat = "customer";
      if (item.product_id && productCategoryMap[item.product_id]) {
        cat = productCategoryMap[item.product_id];
      } else if (item.product_name?.startsWith("[GUDANG]")) {
        cat = "gudang";
      }
      if (cat === "partner") return;

      const key = item.product_id || item.product_name;
      if (!map[key]) {
        map[key] = {
          product_name: item.product_name || "",
          quantity: 0,
          revenue: 0,
        };
      }
      map[key].quantity += Number(item.quantity ?? 0);
      map[key].revenue += Number(item.subtotal ?? 0);
    });

    const list = Object.values(map);

    let dada = 0;
    let pahaAtas = 0;
    let pahaBawah = 0;
    let sayap = 0;
    let totalChickenQty = 0;
    let totalAllItemsQty = 0;

    let nasiQty = 0;
    let nasiRev = 0;
    const nasiItems: { name: string; qty: number }[] = [];

    let saosQty = 0;
    let saosRev = 0;
    const saosItems: { name: string; qty: number }[] = [];

    let geprekQty = 0;
    let geprekRev = 0;
    const geprekItems: { name: string; qty: number }[] = [];

    list.forEach((ps) => {
      const name = (ps.product_name || "").toLowerCase();
      const qty = ps.quantity;
      totalAllItemsQty += qty;

      if (name.includes("dada")) {
        dada += qty;
        totalChickenQty += qty;
      } else if (name.includes("paha atas")) {
        pahaAtas += qty;
        totalChickenQty += qty;
      } else if (name.includes("paha bawah")) {
        pahaBawah += qty;
        totalChickenQty += qty;
      } else if (name.includes("sayap")) {
        sayap += qty;
        totalChickenQty += qty;
      }

      if (name.includes("nasi")) {
        nasiQty += qty;
        nasiRev += ps.revenue;
        nasiItems.push({ name: ps.product_name, qty });
      }
      if (name.includes("saos") || name.includes("saus")) {
        saosQty += qty;
        saosRev += ps.revenue;
        saosItems.push({ name: ps.product_name, qty });
      }
      if (name.includes("geprek")) {
        geprekQty += qty;
        geprekRev += ps.revenue;
        geprekItems.push({ name: ps.product_name, qty });
      }
    });

    nasiItems.sort((a, b) => b.qty - a.qty);
    saosItems.sort((a, b) => b.qty - a.qty);
    geprekItems.sort((a, b) => b.qty - a.qty);

    const packs = Math.ceil(totalChickenQty / 10);
    const ayamUnitPrice = 9200;
    const nasiUnitPrice = 4000;
    const saosUnitPrice = saosQty > 0 ? Math.round(saosRev / saosQty) : fallbackSaosPrice;
    const geprekUnitPrice = geprekQty > 0 ? Math.round(geprekRev / geprekQty) : fallbackGeprekPrice;

    return {
      totalChickenQty,
      totalAllItemsQty,
      packs,
      dada,
      pahaAtas,
      pahaBawah,
      sayap,
      ayamUnitPrice,
      nasi: { quantity: nasiQty, revenue: nasiRev, items: nasiItems, unitPrice: nasiUnitPrice },
      saos: { quantity: saosQty, revenue: saosRev, items: saosItems, unitPrice: saosUnitPrice },
      geprek: { quantity: geprekQty, revenue: geprekRev, items: geprekItems, unitPrice: geprekUnitPrice },
    };
  }, [cashierSoldData]);

  // ==================== KALKULATOR SELISIH KASIR ====================
  const RECON_LOCAL_KEY = "app_cashier_reconciliations";
  const [realCashInput, setRealCashInput] = useState("");
  const [realQrisInput, setRealQrisInput] = useState("");
  const [realAyamInput, setRealAyamInput] = useState("");
  const [realNasiInput, setRealNasiInput] = useState("");
  const [realSaosInput, setRealSaosInput] = useState("");
  const [realGeprekInput, setRealGeprekInput] = useState("");
  const [calculatedDiff, setCalculatedDiff] = useState<{
    system_cash: number;
    real_cash: number;
    diff_cash: number;
    system_qris: number;
    real_qris: number;
    diff_qris: number;
    system_ayam: number;
    real_ayam: number;
    diff_ayam_qty: number;
    diff_ayam_rp: number;
    system_nasi: number;
    real_nasi: number;
    diff_nasi_qty: number;
    diff_nasi_rp: number;
    system_saos: number;
    real_saos: number;
    diff_saos_qty: number;
    diff_saos_rp: number;
    system_geprek: number;
    real_geprek: number;
    diff_geprek_qty: number;
    diff_geprek_rp: number;
    total_money_diff: number;
    total_product_diff: number;
    grand_diff: number;
  } | null>(null);

  const { data: cashierReconciliations = [] } = useQuery({
    queryKey: ["cashier_reconciliations", cashierAssignedBranch],
    enabled: role === "cashier",
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      let localList: any[] = [];
      try {
        const raw = typeof window !== "undefined" ? localStorage.getItem(RECON_LOCAL_KEY) : null;
        if (raw) {
          localList = JSON.parse(raw).filter((r: any) =>
            branchMatch(r.branch_name, cashierAssignedBranch)
          );
        }
      } catch {}

      try {
        const { data, error } = await supabase
          .from("cashier_reconciliations")
          .select("*")
          .eq("branch_name", cashierAssignedBranch)
          .order("report_date", { ascending: false })
          .order("created_at", { ascending: false });

        if (error) return localList;
        const dbList = data ?? [];
        const localOnly = localList.filter((l: any) => String(l.id).startsWith("local_"));
        return [...dbList, ...localOnly];
      } catch {
        return localList;
      }
    },
  });

  const lockedReconciliationForDate = useMemo(() => {
    return (cashierReconciliations as any[]).find(
      (r) => r.report_date === date && branchMatch(r.branch_name, cashierAssignedBranch)
    );
  }, [cashierReconciliations, date, cashierAssignedBranch]);

  useEffect(() => {
    if (lockedReconciliationForDate) {
      setRealCashInput(String(lockedReconciliationForDate.real_cash ?? ""));
      setRealQrisInput(String(lockedReconciliationForDate.real_qris ?? ""));
      setRealAyamInput(String(lockedReconciliationForDate.real_ayam ?? ""));
      setRealNasiInput(String(lockedReconciliationForDate.real_nasi ?? ""));
      setRealSaosInput(String(lockedReconciliationForDate.real_saos ?? ""));
      setRealGeprekInput(String(lockedReconciliationForDate.real_geprek ?? ""));
      setCalculatedDiff(null);
    } else {
      setRealCashInput("");
      setRealQrisInput("");
      setRealAyamInput("");
      setRealNasiInput("");
      setRealSaosInput("");
      setRealGeprekInput("");
      setCalculatedDiff(null);
    }
  }, [date, lockedReconciliationForDate]);

  const handleCalculateDiff = () => {
    const rCash = realCashInput !== "" ? Number(realCashInput) : totalCashResult;
    const rQris = realQrisInput !== "" ? Number(realQrisInput) : totalQrisResult;
    const rAyam = realAyamInput !== "" ? Number(realAyamInput) : cashierProductStats.totalChickenQty;
    const rNasi = realNasiInput !== "" ? Number(realNasiInput) : cashierProductStats.nasi.quantity;
    const rSaos = realSaosInput !== "" ? Number(realSaosInput) : cashierProductStats.saos.quantity;
    const rGeprek =
      realGeprekInput !== "" ? Number(realGeprekInput) : cashierProductStats.geprek.quantity;

    const diffCash = rCash - totalCashResult;
    const diffQris = rQris - totalQrisResult;

    // Untuk produk (Ayam, Nasi, Saos, Geprek): jika input real lebih besar dari sistem berarti minus (Sistem - Real)
    const diffAyamQty = cashierProductStats.totalChickenQty - rAyam;
    const diffAyamRp = diffAyamQty * cashierProductStats.ayamUnitPrice;

    const diffNasiQty = cashierProductStats.nasi.quantity - rNasi;
    const diffNasiRp = diffNasiQty * cashierProductStats.nasi.unitPrice;

    const diffSaosQty = cashierProductStats.saos.quantity - rSaos;
    const diffSaosRp = diffSaosQty * cashierProductStats.saos.unitPrice;

    const diffGeprekQty = cashierProductStats.geprek.quantity - rGeprek;
    const diffGeprekRp = diffGeprekQty * cashierProductStats.geprek.unitPrice;

    const totalMoneyDiff = diffCash + diffQris;
    const totalProductDiff = diffAyamRp + diffNasiRp + diffSaosRp + diffGeprekRp;
    const grandDiff = totalMoneyDiff + totalProductDiff;

    setCalculatedDiff({
      system_cash: totalCashResult,
      real_cash: rCash,
      diff_cash: diffCash,
      system_qris: totalQrisResult,
      real_qris: rQris,
      diff_qris: diffQris,
      system_ayam: cashierProductStats.totalChickenQty,
      real_ayam: rAyam,
      diff_ayam_qty: diffAyamQty,
      diff_ayam_rp: diffAyamRp,
      system_nasi: cashierProductStats.nasi.quantity,
      real_nasi: rNasi,
      diff_nasi_qty: diffNasiQty,
      diff_nasi_rp: diffNasiRp,
      system_saos: cashierProductStats.saos.quantity,
      real_saos: rSaos,
      diff_saos_qty: diffSaosQty,
      diff_saos_rp: diffSaosRp,
      system_geprek: cashierProductStats.geprek.quantity,
      real_geprek: rGeprek,
      diff_geprek_qty: diffGeprekQty,
      diff_geprek_rp: diffGeprekRp,
      total_money_diff: totalMoneyDiff,
      total_product_diff: totalProductDiff,
      grand_diff: grandDiff,
    });
    toast.success("Perhitungan selisih berhasil dihitung!");
  };

  const saveReconciliationMutation = useMutation({
    mutationFn: async () => {
      if (!calculatedDiff) throw new Error("Klik tombol Hitung terlebih dahulu");
      if (lockedReconciliationForDate) {
        throw new Error("Laporan selisih tanggal ini sudah disimpan & terkunci");
      }

      const payload = {
        report_date: date,
        branch_name: cashierAssignedBranch,
        cashier_id: user?.id || null,
        ...calculatedDiff,
        is_locked: true,
      };

      const { data, error } = await supabase
        .from("cashier_reconciliations")
        .insert(payload as any)
        .select();

      let created: any;
      let savedToDb = false;

      if (!error && data && data.length > 0) {
        savedToDb = true;
        created = data[0];
      } else {
        console.warn("Supabase cashier_reconciliations insert warning:", error);
        created = {
          id: `local_${date}_${Date.now()}`,
          ...payload,
          created_at: new Date().toISOString(),
        };
      }

      if (typeof window !== "undefined") {
        try {
          const prevRaw = localStorage.getItem(RECON_LOCAL_KEY);
          const prev: any[] = prevRaw ? JSON.parse(prevRaw) : [];
          const filtered = prev.filter(
            (r) => !(r.report_date === date && branchMatch(r.branch_name, cashierAssignedBranch))
          );
          localStorage.setItem(RECON_LOCAL_KEY, JSON.stringify([created, ...filtered]));
        } catch {}
      }

      return { created, savedToDb };
    },
    onSuccess: ({ created, savedToDb }) => {
      qc.setQueryData<any[]>(["cashier_reconciliations", cashierAssignedBranch], (old = []) => {
        const filtered = old.filter(
          (r) => !(r.report_date === date && branchMatch(r.branch_name, cashierAssignedBranch))
        );
        return [created, ...filtered];
      });
      if (savedToDb) {
        toast.success("Hasil selisih berhasil disimpan & dikunci permanen!");
      } else {
        toast.warning("Tersimpan di cache lokal. Jalankan SQL tabel cashier_reconciliations di Supabase agar tersimpan permanen di database.");
      }
      qc.invalidateQueries({ queryKey: ["cashier_reconciliations", cashierAssignedBranch] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Seluruh transaksi partner hari ini (semua cabang)
  const allDatePartnerTxs = useMemo(
    () => (txs as any[]).filter((t) => isPartnerTx(t)),
    [txs],
  );
  const allDatePartnerTotal = useMemo(
    () => allDatePartnerTxs.reduce((s, t) => s + Number(t.total || 0), 0),
    [allDatePartnerTxs],
  );

  const cashIn = useMemo(
    () =>
      salesTxs
        .filter((t: any) => t.payment_method === "cash")
        .reduce((s: number, t: any) => s + Number(t.total), 0),
    [salesTxs],
  );
  const qrisIn = useMemo(
    () =>
      salesTxs
        .filter((t: any) => t.payment_method === "qris")
        .reduce((s: number, t: any) => s + Number(t.total), 0),
    [salesTxs],
  );
  const totalIn = cashIn + qrisIn;

  const entryTotal = (e: any) =>
    Number(e.shipping_cost ?? 0) +
    (e.stock_movements ?? []).reduce(
      (s: number, m: any) => s + Number(m.quantity ?? 0) * Number(m.initial_price ?? 0),
      0,
    );

  const expenseEntries = useMemo(
    () => filteredEntries.filter((e) => (e.entry_type ?? "expense") !== "restock"),
    [filteredEntries],
  );
  const restockEntries = useMemo(
    () => filteredEntries.filter((e) => (e.entry_type ?? "expense") === "restock"),
    [filteredEntries],
  );
  const restockOut = useMemo(
    () => restockEntries.reduce((s, e) => s + entryTotal(e), 0),
    [restockEntries],
  );

  const cashOut = useMemo(
    () =>
      expenseEntries
        .filter((e) => (e.payment_method ?? "cash") === "cash")
        .reduce((s, e) => s + entryTotal(e), 0),
    [expenseEntries],
  );
  const qrisOut = useMemo(
    () =>
      expenseEntries
        .filter((e) => e.payment_method === "qris")
        .reduce((s, e) => s + entryTotal(e), 0),
    [expenseEntries],
  );
  const totalOut = cashOut + qrisOut;

  // Rekap partner
  const partnerCashIn = useMemo(
    () =>
      partnerTxs
        .filter((t) => t.payment_method === "cash")
        .reduce((s, t) => s + Number(t.total), 0),
    [partnerTxs],
  );
  const partnerQrisIn = useMemo(
    () =>
      partnerTxs
        .filter((t) => t.payment_method === "qris")
        .reduce((s, t) => s + Number(t.total), 0),
    [partnerTxs],
  );
  const partnerTotal = partnerCashIn + partnerQrisIn;
  const partnerGroups = useMemo(() => {
    const map: Record<
      string,
      { name: string; count: number; cash: number; qris: number; total: number }
    > = {};
    partnerTxs.forEach((t) => {
      const name = t.partner_name?.trim() || "Tanpa Nama";
      if (!map[name]) map[name] = { name, count: 0, cash: 0, qris: 0, total: 0 };
      const amount = Number(t.total);
      map[name].count += 1;
      map[name].total += amount;
      if (t.payment_method === "qris") map[name].qris += amount;
      else map[name].cash += amount;
    });
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [partnerTxs]);

  const partnerCardSub = useMemo(() => {
    if (selectedBranch !== "all" && allDatePartnerTotal !== partnerTotal) {
      return `${partnerTxs.length} Tx di ${selectedBranch} (${rupiah(partnerTotal)}) · Semua: ${rupiah(allDatePartnerTotal)}`;
    }
    return `${partnerTxs.length} transaksi partner · Cash ${rupiah(partnerCashIn)} · QRIS ${rupiah(partnerQrisIn)}`;
  }, [selectedBranch, allDatePartnerTotal, partnerTotal, partnerTxs.length, partnerCashIn, partnerQrisIn]);

  // Kas Awal sesuai filter cabang yang dipilih
  const initialCash = useMemo(() => {
    if (role === "cashier") {
      const rep = (dailyReports as any[]).find((r) => {
        const rb = getReportBranch(r);
        return rb && branchMatch(rb, cashierAssignedBranch);
      });
      return Number(rep?.initial_cash ?? 0);
    }
    if (effectiveSelectedBranch !== "all") {
      const rep = (dailyReports as any[]).find((r) => {
        const rb = getReportBranch(r);
        return rb && branchMatch(rb, effectiveSelectedBranch);
      });
      return Number(rep?.initial_cash ?? 0);
    }
    const branchSeen = new Set<string>();
    let total = 0;
    (dailyReports as any[]).forEach((r: any) => {
      const b = getReportBranch(r) || "Cabang 1";
      if (!branchSeen.has(b.toLowerCase())) {
        branchSeen.add(b.toLowerCase());
        total += Number(r.initial_cash ?? 0);
      }
    });
    return total;
  }, [dailyReports, role, cashierAssignedBranch, effectiveSelectedBranch]);

  const branchInitialCashBreakdown = useMemo(() => {
    if (effectiveSelectedBranch !== "all") return "";
    return branchOptions
      .map((b) => {
        const rep = (dailyReports as any[]).find((r) => branchMatch(getReportBranch(r), b));
        const cash = Number(rep?.initial_cash ?? 0);
        return `${b}: ${rupiah(cash)}`;
      })
      .join(" · ");
  }, [effectiveSelectedBranch, branchOptions, dailyReports]);

  const todayResult = initialCash + totalIn - totalOut;
  const totalCashResult = initialCash + cashIn - cashOut;
  const totalQrisResult = qrisIn - qrisOut;

  const save = useMutation({
    mutationFn: async () => {
      if (role !== "admin") {
        throw new Error("Kas awal hanya dapat diinput oleh Admin!");
      }

      const { data: u } = await supabase.auth.getUser();
      const targetBranch = activeFormBranch;

      if (!targetBranch) {
        throw new Error("Pilih cabang spesifik pada filter cabang di atas untuk menyimpan kas awal!");
      }

      const existing = (dailyReports as any[]).find((r) => {
        const rb = getReportBranch(r);
        return rb && branchMatch(rb, targetBranch);
      });

      if (existing?.initial_cash != null && existing?.initial_cash !== undefined) {
        throw new Error("Kas awal sudah tersimpan dan tidak dapat diubah kembali.");
      }

      const cashVal = Number(initialCashInput !== "" ? initialCashInput : 0);
      const noteVal = note || null;

      let savedRecord: any = null;

      // 1. If existing record has UUID id, update by id
      if (existing?.id && !String(existing.id).startsWith("local_")) {
        const updatePayload = {
          initial_cash: cashVal,
          note: noteVal,
          branch_name: targetBranch,
          updated_at: new Date().toISOString(),
        };

        const { data: upRes, error: upErr } = await supabase
          .from("daily_reports")
          .update(updatePayload)
          .eq("id", existing.id)
          .select();

        if (!upErr && upRes && upRes.length > 0) {
          savedRecord = upRes[0];
        }
      }

      // 2. If not saved yet, try upsert by report_date & branch_name
      if (!savedRecord) {
        const payload = {
          report_date: date,
          branch_name: targetBranch,
          initial_cash: cashVal,
          note: noteVal,
          created_by: u.user?.id || null,
          updated_at: new Date().toISOString(),
        };

        const { data: upsertRes, error: upsertErr } = await supabase
          .from("daily_reports")
          .upsert(payload, { onConflict: "report_date,branch_name" })
          .select();

        if (!upsertErr && upsertRes && upsertRes.length > 0) {
          savedRecord = upsertRes[0];
        } else {
          // Fallback: try insert
          const { data: insRes, error: insErr } = await supabase
            .from("daily_reports")
            .insert(payload)
            .select();

          if (!insErr && insRes && insRes.length > 0) {
            savedRecord = insRes[0];
          } else {
            // Fallback: update by report_date and branch_name
            const { data: matchRes, error: matchErr } = await supabase
              .from("daily_reports")
              .update({
                initial_cash: cashVal,
                note: noteVal,
                updated_at: new Date().toISOString(),
              })
              .eq("report_date", date)
              .eq("branch_name", targetBranch)
              .select();

            if (!matchErr && matchRes && matchRes.length > 0) {
              savedRecord = matchRes[0];
            } else {
              console.warn("Supabase daily_reports save warning:", matchErr || insErr || upsertErr);
            }
          }
        }
      }

      // 3. LocalStorage sync (keep all branches for this date)
      try {
        const localKey = `app_daily_reports_${date}`;
        const prev: any[] = JSON.parse(localStorage.getItem(localKey) || "[]");
        const filtered = prev.filter((p: any) => {
          const pb = getReportBranch(p);
          if (pb && branchMatch(pb, targetBranch)) return false;
          if (savedRecord?.id && p.id === savedRecord.id) return false;
          if (existing?.id && p.id === existing.id) return false;
          return true;
        });

        filtered.push({
          id: savedRecord?.id || existing?.id || `local_${targetBranch}_${Date.now()}`,
          report_date: date,
          branch_name: targetBranch,
          initial_cash: cashVal,
          note: noteVal,
          created_by: u.user?.id || null,
          updated_at: new Date().toISOString(),
        });
        localStorage.setItem(localKey, JSON.stringify(filtered));
      } catch (err) {
        console.warn("LocalStorage save error:", err);
      }
    },
    onSuccess: () => {
      toast.success(`Kas awal & laporan (${activeFormBranch}) berhasil disimpan`);
      qc.invalidateQueries({ queryKey: ["daily_reports", date] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (loading) {
    return <div className="p-8 text-center text-muted-foreground text-sm">Memuat laporan...</div>;
  }

  // ==================== TAMPILAN KHUSUS KASIR ====================
  // Permintaan User: "tampilkan hanya total cash, total QRIS dan kas awal dihalaman laporan pada akun kasir"
  // "kas awal pada halaman laporan hanya bisa diinput admin dan tidak bisa diubah oleh admin dan kasir"
  if (role === "cashier") {
    const activeResult = lockedReconciliationForDate || calculatedDiff;
    const isLocked = Boolean(lockedReconciliationForDate);
    const formatSignedRp = (val: number) => {
      if (val > 0) return `+${rupiah(val)}`;
      if (val < 0) return `-${rupiah(Math.abs(val))}`;
      return rupiah(0);
    };
    const signedColor = (val: number) =>
      val > 0
        ? "text-emerald-600 dark:text-emerald-400"
        : val < 0
        ? "text-destructive"
        : "text-foreground";

    return (
      <div className="space-y-4">
        {/* Header Kasir */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" /> Laporan Harian
            </h1>
            <p className="text-xs text-muted-foreground font-medium mt-0.5 flex items-center gap-1">
              <Store className="h-3.5 w-3.5 text-primary" />
              Cabang: <span className="font-semibold text-foreground">{cashierAssignedBranch}</span>
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <Label className="text-xs text-muted-foreground whitespace-nowrap">Tanggal:</Label>
            <Input
              type="date"
              value={date}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-[150px] h-9"
            />
          </div>
        </div>

        {/* Ringkasan: Kas Awal, Total Cash & Total QRIS (+ Input Real) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <StatCard
            icon={Wallet}
            label="Kas Awal"
            value={rupiah(initialCash)}
            sub={
              currentFormReport?.initial_cash != null
                ? "Kas awal diinput oleh Admin"
                : "Belum diinput oleh Admin"
            }
            tone="muted"
          />

          <Card>
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Total Cash</span>
                <Wallet className="h-4 w-4 text-primary" />
              </div>
              <div className="text-lg font-bold text-primary">{rupiah(totalCashResult)}</div>
              <div className="text-[11px] text-muted-foreground">Kas Awal + Cash Masuk − Cash Keluar</div>
              <div className="pt-2 border-t border-border/60 space-y-1">
                <Label className="text-[11px] text-muted-foreground">Input Cash Real (Rp)</Label>
                <Input
                  type="number"
                  min="0"
                  placeholder={String(totalCashResult)}
                  value={realCashInput}
                  onChange={(e) => setRealCashInput(e.target.value)}
                  disabled={isLocked}
                  className="h-8 text-xs"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Total QRIS</span>
                <CreditCard className="h-4 w-4 text-primary" />
              </div>
              <div className="text-lg font-bold text-primary">{rupiah(totalQrisResult)}</div>
              <div className="text-[11px] text-muted-foreground">QRIS Masuk − QRIS Keluar</div>
              <div className="pt-2 border-t border-border/60 space-y-1">
                <Label className="text-[11px] text-muted-foreground">Input QRIS Real (Rp)</Label>
                <Input
                  type="number"
                  min="0"
                  placeholder={String(totalQrisResult)}
                  value={realQrisInput}
                  onChange={(e) => setRealQrisInput(e.target.value)}
                  disabled={isLocked}
                  className="h-8 text-xs"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Ringkasan Produk Terjual (Ayam) sesuai cabang & tanggal (+ Input Real) */}
        <Card>
          <CardContent className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            <div>
              <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                <ShoppingBag className="h-3.5 w-3.5 text-primary" /> Total Produk Terjual (Ayam)
              </div>
              {loadingCashierSold ? (
                <div className="text-sm text-muted-foreground mt-1">Memuat...</div>
              ) : (
                <>
                  <div className="text-2xl font-bold text-primary mt-0.5">
                    {cashierProductStats.totalChickenQty} Pcs
                  </div>
                  <div className="text-xs mt-0.5 font-semibold text-primary">
                    ({cashierProductStats.packs} Pack Ayam Utuh)
                  </div>
                  {cashierProductStats.totalAllItemsQty > cashierProductStats.totalChickenQty && (
                    <div className="text-[11px] text-muted-foreground mt-1">
                      Total seluruh item: {cashierProductStats.totalAllItemsQty} pcs (termasuk nasi/minuman)
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="border-t pt-3 md:border-t-0 md:pt-0 md:border-x md:px-4 space-y-1">
              <div className="text-xs text-muted-foreground">Rincian Bagian Terjual:</div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                <div>
                  Dada: <span className="font-semibold text-foreground">{cashierProductStats.dada} pcs</span>{" "}
                  <span className="text-[9px]">(4/pack)</span>
                </div>
                <div>
                  Paha Atas:{" "}
                  <span className="font-semibold text-foreground">{cashierProductStats.pahaAtas} pcs</span>{" "}
                  <span className="text-[9px]">(2/pack)</span>
                </div>
                <div>
                  Paha Bawah:{" "}
                  <span className="font-semibold text-foreground">{cashierProductStats.pahaBawah} pcs</span>{" "}
                  <span className="text-[9px]">(2/pack)</span>
                </div>
                <div>
                  Sayap: <span className="font-semibold text-foreground">{cashierProductStats.sayap} pcs</span>{" "}
                  <span className="text-[9px]">(2/pack)</span>
                </div>
              </div>
            </div>
            <div className="border-t pt-3 md:border-t-0 md:pt-0 space-y-1">
              <Label className="text-[11px] text-muted-foreground">
                Input Ayam Real (Pcs) · Selisih × Rp 9.200
              </Label>
              <Input
                type="number"
                min="0"
                placeholder={String(cashierProductStats.totalChickenQty)}
                value={realAyamInput}
                onChange={(e) => setRealAyamInput(e.target.value)}
                disabled={isLocked}
                className="h-8 text-xs"
              />
            </div>
          </CardContent>
        </Card>

        {/* Card Khusus: Jumlah Nasi, Jumlah Saos, Jumlah Geprek (+ Input Real) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Card>
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <Utensils className="h-4 w-4 text-amber-500" /> Jumlah Nasi
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-amber-500/30 text-amber-600 dark:text-amber-400 bg-amber-500/10"
                >
                  Produk Nasi
                </Badge>
              </div>
              <div>
                <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                  {cashierProductStats.nasi.quantity} Porsi
                </div>
                <div className="text-xs text-muted-foreground mt-0.5 font-medium">
                  Omzet: <span className="font-semibold text-foreground">{rupiah(cashierProductStats.nasi.revenue)}</span>
                </div>
              </div>
              {cashierProductStats.nasi.items.length > 0 ? (
                <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground truncate">
                  {cashierProductStats.nasi.items
                    .slice(0, 2)
                    .map((it) => `${it.name} (${it.qty})`)
                    .join(", ")}
                  {cashierProductStats.nasi.items.length > 2 &&
                    ` +${cashierProductStats.nasi.items.length - 2} lainnya`}
                </div>
              ) : (
                <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground">
                  Tidak ada penjualan nasi
                </div>
              )}
              <div className="pt-2 border-t border-border/60 space-y-1">
                <Label className="text-[11px] text-muted-foreground">
                  Input Nasi Real (Porsi)
                  {cashierProductStats.nasi.unitPrice > 0
                    ? ` · × ${rupiah(cashierProductStats.nasi.unitPrice)}`
                    : ""}
                </Label>
                <Input
                  type="number"
                  min="0"
                  placeholder={String(cashierProductStats.nasi.quantity)}
                  value={realNasiInput}
                  onChange={(e) => setRealNasiInput(e.target.value)}
                  disabled={isLocked}
                  className="h-8 text-xs"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <Droplets className="h-4 w-4 text-orange-500" /> Jumlah Saos
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-orange-500/30 text-orange-600 dark:text-orange-400 bg-orange-500/10"
                >
                  Produk Saos
                </Badge>
              </div>
              <div>
                <div className="text-2xl font-bold text-orange-600 dark:text-orange-400">
                  {cashierProductStats.saos.quantity} Pcs
                </div>
                <div className="text-xs text-muted-foreground mt-0.5 font-medium">
                  Omzet: <span className="font-semibold text-foreground">{rupiah(cashierProductStats.saos.revenue)}</span>
                </div>
              </div>
              {cashierProductStats.saos.items.length > 0 ? (
                <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground truncate">
                  {cashierProductStats.saos.items
                    .slice(0, 2)
                    .map((it) => `${it.name} (${it.qty})`)
                    .join(", ")}
                  {cashierProductStats.saos.items.length > 2 &&
                    ` +${cashierProductStats.saos.items.length - 2} lainnya`}
                </div>
              ) : (
                <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground">
                  Tidak ada penjualan saos
                </div>
              )}
              <div className="pt-2 border-t border-border/60 space-y-1">
                <Label className="text-[11px] text-muted-foreground">
                  Input Saos Real (Pcs)
                  {cashierProductStats.saos.unitPrice > 0
                    ? ` · × ${rupiah(cashierProductStats.saos.unitPrice)}`
                    : ""}
                </Label>
                <Input
                  type="number"
                  min="0"
                  placeholder={String(cashierProductStats.saos.quantity)}
                  value={realSaosInput}
                  onChange={(e) => setRealSaosInput(e.target.value)}
                  disabled={isLocked}
                  className="h-8 text-xs"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <Flame className="h-4 w-4 text-rose-500" /> Jumlah Geprek
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-rose-500/30 text-rose-600 dark:text-rose-400 bg-rose-500/10"
                >
                  Produk Geprek
                </Badge>
              </div>
              <div>
                <div className="text-2xl font-bold text-rose-600 dark:text-rose-400">
                  {cashierProductStats.geprek.quantity} Pcs
                </div>
                <div className="text-xs text-muted-foreground mt-0.5 font-medium">
                  Omzet: <span className="font-semibold text-foreground">{rupiah(cashierProductStats.geprek.revenue)}</span>
                </div>
              </div>
              {cashierProductStats.geprek.items.length > 0 ? (
                <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground truncate">
                  {cashierProductStats.geprek.items
                    .slice(0, 2)
                    .map((it) => `${it.name} (${it.qty})`)
                    .join(", ")}
                  {cashierProductStats.geprek.items.length > 2 &&
                    ` +${cashierProductStats.geprek.items.length - 2} lainnya`}
                </div>
              ) : (
                <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground">
                  Tidak ada penjualan geprek
                </div>
              )}
              <div className="pt-2 border-t border-border/60 space-y-1">
                <Label className="text-[11px] text-muted-foreground">
                  Input Geprek Real (Pcs)
                  {cashierProductStats.geprek.unitPrice > 0
                    ? ` · × ${rupiah(cashierProductStats.geprek.unitPrice)}`
                    : ""}
                </Label>
                <Input
                  type="number"
                  min="0"
                  placeholder={String(cashierProductStats.geprek.quantity)}
                  value={realGeprekInput}
                  onChange={(e) => setRealGeprekInput(e.target.value)}
                  disabled={isLocked}
                  className="h-8 text-xs"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Tombol Hitung Selisih */}
        {!isLocked && (
          <div className="flex justify-end">
            <Button type="button" size="lg" onClick={handleCalculateDiff} className="gap-2 w-full sm:w-auto">
              <Calculator className="h-4 w-4" />
              Hitung Selisih Penjualan
            </Button>
          </div>
        )}

        {/* Card Baru: Hasil Perhitungan Selisih (Plus / Minus) + Tombol Simpan */}
        {activeResult && (
          <Card className="border-primary/40 bg-primary/5">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-primary" />
                  Hasil Perhitungan Selisih ({date} · {cashierAssignedBranch})
                </CardTitle>
                {isLocked ? (
                  <Badge
                    variant="outline"
                    className="gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 text-xs"
                  >
                    <Lock className="h-3 w-3" /> Tersimpan & Terkunci
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-xs border-primary/40 text-primary">
                    Belum Disimpan
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                  <div className="text-muted-foreground">Selisih Cash (Real − Sistem)</div>
                  <div className={`text-base font-bold ${signedColor(Number(activeResult.diff_cash))}`}>
                    {formatSignedRp(Number(activeResult.diff_cash))}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Real {rupiah(Number(activeResult.real_cash))} − Sistem {rupiah(Number(activeResult.system_cash))}
                  </div>
                </div>

                <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                  <div className="text-muted-foreground">Selisih QRIS (Real − Sistem)</div>
                  <div className={`text-base font-bold ${signedColor(Number(activeResult.diff_qris))}`}>
                    {formatSignedRp(Number(activeResult.diff_qris))}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Real {rupiah(Number(activeResult.real_qris))} − Sistem {rupiah(Number(activeResult.system_qris))}
                  </div>
                </div>

                <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                  <div className="text-muted-foreground">Selisih Ayam ({activeResult.diff_ayam_qty >= 0 ? `+${activeResult.diff_ayam_qty}` : activeResult.diff_ayam_qty} pcs × Rp 9.200)</div>
                  <div className={`text-base font-bold ${signedColor(Number(activeResult.diff_ayam_rp))}`}>
                    {formatSignedRp(Number(activeResult.diff_ayam_rp))}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Sistem {activeResult.system_ayam} pcs − Real {activeResult.real_ayam} pcs
                  </div>
                </div>

                <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                  <div className="text-muted-foreground">
                    Selisih Nasi ({activeResult.diff_nasi_qty >= 0 ? `+${activeResult.diff_nasi_qty}` : activeResult.diff_nasi_qty} porsi)
                  </div>
                  <div className={`text-base font-bold ${signedColor(Number(activeResult.diff_nasi_rp))}`}>
                    {formatSignedRp(Number(activeResult.diff_nasi_rp))}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Sistem {activeResult.system_nasi} − Real {activeResult.real_nasi}
                  </div>
                </div>

                <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                  <div className="text-muted-foreground">
                    Selisih Saos ({activeResult.diff_saos_qty >= 0 ? `+${activeResult.diff_saos_qty}` : activeResult.diff_saos_qty} pcs)
                  </div>
                  <div className={`text-base font-bold ${signedColor(Number(activeResult.diff_saos_rp))}`}>
                    {formatSignedRp(Number(activeResult.diff_saos_rp))}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Sistem {activeResult.system_saos} − Real {activeResult.real_saos}
                  </div>
                </div>

                <div className="p-3 rounded-lg border border-border bg-card space-y-1">
                  <div className="text-muted-foreground">
                    Selisih Geprek ({activeResult.diff_geprek_qty >= 0 ? `+${activeResult.diff_geprek_qty}` : activeResult.diff_geprek_qty} pcs)
                  </div>
                  <div className={`text-base font-bold ${signedColor(Number(activeResult.diff_geprek_rp))}`}>
                    {formatSignedRp(Number(activeResult.diff_geprek_rp))}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Sistem {activeResult.system_geprek} − Real {activeResult.real_geprek}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-border bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">
                    Selisih Uang: <span className={`font-semibold ${signedColor(Number(activeResult.total_money_diff))}`}>{formatSignedRp(Number(activeResult.total_money_diff))}</span>
                    {" · "}
                    Selisih Produk: <span className={`font-semibold ${signedColor(Number(activeResult.total_product_diff))}`}>{formatSignedRp(Number(activeResult.total_product_diff))}</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold">Total Selisih Keseluruhan:</span>
                    <span className={`text-2xl font-bold ${signedColor(Number(activeResult.grand_diff))}`}>
                      {formatSignedRp(Number(activeResult.grand_diff))}
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-[11px] ${
                        Number(activeResult.grand_diff) > 0
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : Number(activeResult.grand_diff) < 0
                          ? "border-destructive/40 bg-destructive/10 text-destructive"
                          : ""
                      }`}
                    >
                      {Number(activeResult.grand_diff) > 0
                        ? "LEBIH (+)"
                        : Number(activeResult.grand_diff) < 0
                        ? "KURANG (−)"
                        : "PAS"}
                    </Badge>
                  </div>
                </div>

                {!isLocked && (
                  <Button
                    type="button"
                    size="lg"
                    onClick={() => saveReconciliationMutation.mutate()}
                    disabled={saveReconciliationMutation.isPending}
                    className="gap-2 shrink-0"
                  >
                    <Save className="h-4 w-4" />
                    {saveReconciliationMutation.isPending ? "Menyimpan..." : "Simpan & Kunci"}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Tabel Data Selisih Tersimpan (Terkunci Permanen) */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Lock className="h-4 w-4 text-amber-500" /> Data Selisih Tersimpan ({cashierAssignedBranch})
              </CardTitle>
              <Badge
                variant="outline"
                className="text-xs gap-1 border-amber-500/30 text-amber-600 dark:text-amber-400 bg-amber-500/10"
              >
                <Lock className="h-3 w-3" /> Read-Only (Tidak Bisa Diubah)
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {(cashierReconciliations as any[]).length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                Belum ada data perhitungan selisih yang disimpan.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full text-xs border-collapse min-w-[780px]">
                  <thead>
                    <tr className="bg-muted/50 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                      <th className="px-3 py-2.5 text-left">Tanggal</th>
                      <th className="px-3 py-2.5 text-right">Selisih Cash</th>
                      <th className="px-3 py-2.5 text-right">Selisih QRIS</th>
                      <th className="px-3 py-2.5 text-right">Ayam (×9.200)</th>
                      <th className="px-3 py-2.5 text-right">Nasi</th>
                      <th className="px-3 py-2.5 text-right">Saos</th>
                      <th className="px-3 py-2.5 text-right">Geprek</th>
                      <th className="px-3 py-2.5 text-right text-primary bg-primary/5">Total Plus/Minus</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-medium">
                    {(cashierReconciliations as any[]).map((r) => (
                      <tr key={r.id} className="hover:bg-muted/10 transition-colors">
                        <td className="px-3 py-2.5 whitespace-nowrap font-semibold">{r.report_date}</td>
                        <td className={`px-3 py-2.5 text-right whitespace-nowrap ${signedColor(Number(r.diff_cash))}`}>
                          {formatSignedRp(Number(r.diff_cash))}
                        </td>
                        <td className={`px-3 py-2.5 text-right whitespace-nowrap ${signedColor(Number(r.diff_qris))}`}>
                          {formatSignedRp(Number(r.diff_qris))}
                        </td>
                        <td className={`px-3 py-2.5 text-right whitespace-nowrap ${signedColor(Number(r.diff_ayam_rp))}`}>
                          <div>{formatSignedRp(Number(r.diff_ayam_rp))}</div>
                          <div className="text-[10px] text-muted-foreground">({r.diff_ayam_qty >= 0 ? `+${r.diff_ayam_qty}` : r.diff_ayam_qty} pcs)</div>
                        </td>
                        <td className={`px-3 py-2.5 text-right whitespace-nowrap ${signedColor(Number(r.diff_nasi_rp))}`}>
                          <div>{formatSignedRp(Number(r.diff_nasi_rp))}</div>
                          <div className="text-[10px] text-muted-foreground">({r.diff_nasi_qty >= 0 ? `+${r.diff_nasi_qty}` : r.diff_nasi_qty})</div>
                        </td>
                        <td className={`px-3 py-2.5 text-right whitespace-nowrap ${signedColor(Number(r.diff_saos_rp))}`}>
                          <div>{formatSignedRp(Number(r.diff_saos_rp))}</div>
                          <div className="text-[10px] text-muted-foreground">({r.diff_saos_qty >= 0 ? `+${r.diff_saos_qty}` : r.diff_saos_qty})</div>
                        </td>
                        <td className={`px-3 py-2.5 text-right whitespace-nowrap ${signedColor(Number(r.diff_geprek_rp))}`}>
                          <div>{formatSignedRp(Number(r.diff_geprek_rp))}</div>
                          <div className="text-[10px] text-muted-foreground">({r.diff_geprek_qty >= 0 ? `+${r.diff_geprek_qty}` : r.diff_geprek_qty})</div>
                        </td>
                        <td className={`px-3 py-2.5 text-right font-bold bg-primary/5 whitespace-nowrap ${signedColor(Number(r.grand_diff))}`}>
                          {formatSignedRp(Number(r.grand_diff))}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <Badge
                            variant="outline"
                            className="gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 text-[10px]"
                          >
                            <Lock className="h-2.5 w-2.5" /> Terkunci
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // ==================== TAMPILAN LENGKAP ADMIN ====================
  return (
    <div className="space-y-4">
      {/* Header & Filter Bar Admin */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" /> Laporan Harian
          </h1>
          {selectedBranch !== "all" ? (
            <p className="text-xs text-primary font-medium mt-0.5 flex items-center gap-1">
              <Store className="h-3.5 w-3.5" />
              Menampilkan cabang: <span className="font-semibold">{selectedBranch}</span>
            </p>
          ) : (
            <p className="text-xs text-muted-foreground font-medium mt-0.5 flex items-center gap-1">
              <Store className="h-3.5 w-3.5 text-primary" />
              Menampilkan gabungan: <span className="font-semibold text-foreground">Semua Cabang</span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Pilihan Cabang untuk Admin */}
          <div className="flex items-center gap-1.5">
            <Label className="text-xs text-muted-foreground whitespace-nowrap">Cabang:</Label>
            <Select value={selectedBranch} onValueChange={handleSelectBranchFilter}>
              <SelectTrigger className="w-[170px] h-9">
                <SelectValue placeholder="Pilih Cabang" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  <span className="font-medium">Semua Cabang</span>
                </SelectItem>
                {branchOptions.map((b) => (
                  <SelectItem key={b} value={b}>
                    {b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Tanggal Laporan */}
          <div className="flex items-center gap-1.5">
            <Label className="text-xs text-muted-foreground whitespace-nowrap">Tanggal:</Label>
            <Input
              type="date"
              value={date}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-[150px] h-9"
            />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 items-center">
        <Button
          size="sm"
          variant={tab === "harian" ? "default" : "outline"}
          onClick={() => setTab("harian")}
        >
          Harian (Cabang)
        </Button>
        <Button
          size="sm"
          variant={tab === "partner" ? "default" : "outline"}
          onClick={() => setTab("partner")}
          className="gap-1.5"
        >
          <Users className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
          Khusus Partner
          {partnerTxs.length > 0 && (
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px] h-4 ml-0.5 font-bold">
              {partnerTxs.length}
            </Badge>
          )}
        </Button>
        <Button
          size="sm"
          variant={tab === "absen" ? "default" : "outline"}
          onClick={() => setTab("absen")}
          className="gap-1.5"
        >
          <CheckSquare className="h-3.5 w-3.5" />
          Absen
        </Button>
      </div>

      {/* Tab Absen Karyawan */}
      {tab === "absen" && (
        <EmployeeAttendanceTab
          branchOptions={branchOptions}
          selectedBranch={selectedBranch}
        />
      )}

      {/* Tab Partner */}
      {tab === "partner" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              icon={Users}
              label="Transaksi Partner"
              value={`${partnerTxs.length} Tx`}
              tone="muted"
            />
            <StatCard
              icon={Wallet}
              label="Partner Cash"
              value={rupiah(partnerCashIn)}
              tone="success"
            />
            <StatCard
              icon={CreditCard}
              label="Partner QRIS"
              value={rupiah(partnerQrisIn)}
              tone="success"
            />
            <StatCard
              icon={Calculator}
              label="Total Penjualan Partner"
              value={rupiah(partnerTotal)}
              sub="Tidak dihitung di penjualan cabang (khusus partner)"
              tone="partner"
              badge="Khusus Partner"
            />
          </div>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Users className="h-4 w-4 text-violet-600 dark:text-violet-400" /> Rekap Penjualan Khusus Partner
              </CardTitle>
            </CardHeader>
            <CardContent>
              {partnerGroups.length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  Belum ada transaksi partner pada tanggal ini.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                  <table className="w-full text-sm border-collapse min-w-[420px]">
                    <thead>
                      <tr className="bg-muted/50 border-b border-border text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                        <th className="px-4 py-3 text-left font-semibold">Partner</th>
                        <th className="px-4 py-3 text-center font-semibold">Tx</th>
                        <th className="px-4 py-3 text-center font-semibold">Cash</th>
                        <th className="px-4 py-3 text-center font-semibold">QRIS</th>
                        <th className="px-4 py-3 text-center font-semibold text-primary bg-primary/5">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-medium">
                      {partnerGroups.map((g) => (
                        <tr key={g.name} className="hover:bg-muted/10 transition-colors">
                          <td className="px-4 py-3">{g.name}</td>
                          <td className="px-4 py-3 text-center">{g.count}</td>
                          <td className="px-4 py-3 text-center">{rupiah(g.cash)}</td>
                          <td className="px-4 py-3 text-center">{rupiah(g.qris)}</td>
                          <td className="px-4 py-3 text-center text-primary bg-primary/5 font-bold">
                            {rupiah(g.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* Tab Harian */}
      {tab === "harian" && (
        <>
          {/* 5 Stat Cards Utama */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <StatCard
              icon={Wallet}
              label={selectedBranch !== "all" ? `Kas Awal (${selectedBranch})` : "Kas Awal"}
              value={rupiah(initialCash)}
              sub={selectedBranch === "all" && branchInitialCashBreakdown ? branchInitialCashBreakdown : undefined}
              tone="muted"
            />
            <StatCard
              icon={TrendingUp}
              label={selectedBranch !== "all" ? `Penjualan ${selectedBranch}` : "Penjualan Cabang"}
              value={rupiah(totalIn)}
              sub={`Cash ${rupiah(cashIn)} · QRIS ${rupiah(qrisIn)} (${salesTxs.length} Tx)`}
              tone="success"
            />
            <StatCard
              icon={Users}
              label="Penjualan Khusus Partner"
              value={rupiah(partnerTotal)}
              sub={partnerCardSub}
              tone="partner"
              badge="Khusus Partner"
              onClick={() => setTab("partner")}
            />
            <StatCard
              icon={TrendingDown}
              label={selectedBranch !== "all" ? `Pengeluaran (${selectedBranch})` : "Pengeluaran"}
              value={rupiah(totalOut)}
              sub={`Cash ${rupiah(cashOut)} · QRIS ${rupiah(qrisOut)}`}
              tone="destructive"
            />
            <StatCard
              icon={Calculator}
              label="Hasil Kas Cabang"
              value={rupiah(todayResult)}
              sub="Kas Awal + Penjualan Cabang − Pengeluaran"
              tone="primary"
            />
          </div>

          {/* Input & Kelola Kas Awal Admin (Mengikuti Filter Cabang Paling Atas) */}
          {selectedBranch === "all" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-primary" /> Status Kas Awal Cabang
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Menampilkan status kas awal seluruh cabang. Untuk menginput atau mengelola kas awal cabang, silakan pilih cabang spesifik pada filter di bagian atas halaman.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {branchOptions.map((b) => {
                    const rep = (dailyReports as any[]).find((r) => branchMatch(getReportBranch(r), b));
                    const isSet = rep?.initial_cash != null;
                    return (
                      <div
                        key={b}
                        className="p-3.5 rounded-xl border border-border bg-muted/20 flex flex-col justify-between gap-2 transition-colors hover:bg-muted/30"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">{b}</span>
                          {isSet ? (
                            <Badge variant="outline" className="gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 text-[10px]">
                              <Lock className="h-2.5 w-2.5" /> Terkunci
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] text-muted-foreground border-border">
                              Belum Diinput
                            </Badge>
                          )}
                        </div>
                        <div className="text-sm font-bold">
                          {isSet ? rupiah(Number(rep.initial_cash)) : "Rp 0"}
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs justify-start px-0 text-primary hover:underline hover:bg-transparent"
                          onClick={() => handleSelectBranchFilter(b)}
                        >
                          Pilih {b} di filter atas &rarr;
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Wallet className="h-4 w-4 text-primary" /> Input & Kelola Kas Awal ({selectedBranch})
                  </CardTitle>
                  {currentFormReport?.initial_cash != null ? (
                    <Badge variant="outline" className="gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 text-xs font-medium">
                      <Lock className="h-3 w-3" /> Kas Awal {selectedBranch} Terkunci: {rupiah(currentFormReport.initial_cash)} (Tidak dapat diubah)
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="gap-1 bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30 text-xs">
                      Belum Diinput
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    save.mutate();
                  }}
                >
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Kas Awal {selectedBranch} (Rp)</Label>
                      <Input
                        type="number"
                        min="0"
                        value={initialCashInput}
                        onChange={(e) => setInitialCashInput(e.target.value)}
                        placeholder="0"
                        disabled={save.isPending || currentFormReport?.initial_cash != null}
                      />
                      {currentFormReport?.initial_cash != null && (
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-1">
                          <Lock className="h-3 w-3 text-amber-500" />
                          Kas awal sudah tersimpan permanen dan tidak dapat diedit.
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <Label>Catatan (opsional)</Label>
                      <Input
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Catatan hari ini"
                        disabled={save.isPending || currentFormReport?.initial_cash != null}
                      />
                    </div>
                  </div>
                  {currentFormReport?.initial_cash == null ? (
                    <Button type="submit" disabled={save.isPending}>
                      <Save className="h-4 w-4 mr-1" />
                      Simpan Kas Awal ({selectedBranch})
                    </Button>
                  ) : (
                    <Button type="button" disabled variant="secondary" className="gap-1.5 cursor-not-allowed opacity-70">
                      <Lock className="h-4 w-4" />
                      Kas Awal Sudah Disimpan & Terkunci
                    </Button>
                  )}
                </form>
              </CardContent>
            </Card>
          )}

          {/* Ringkasan Aliran Kas & QRIS */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* Tabel Cash (Tunai) */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-primary" />
                  Aliran Kas (Tunai)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                  <table className="w-full text-sm text-left border-collapse min-w-[360px]">
                    <thead>
                      <tr className="bg-muted/50 border-b border-border text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                        <th className="px-4 py-3 font-semibold text-center">Kas Awal</th>
                        <th className="px-4 py-3 font-semibold text-center text-emerald-600 dark:text-emerald-400">
                          Pemasukan Cash
                        </th>
                        <th className="px-4 py-3 font-semibold text-center text-destructive">
                          Pengeluaran Cash
                        </th>
                        <th className="px-4 py-3 font-semibold text-center text-primary bg-primary/5">
                          Total Cash
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-medium">
                      <tr className="hover:bg-muted/10 transition-colors">
                        <td className="px-4 py-4 text-center">{rupiah(initialCash)}</td>
                        <td className="px-4 py-4 text-center text-emerald-600 dark:text-emerald-400">
                          {rupiah(cashIn)}
                        </td>
                        <td className="px-4 py-4 text-center text-destructive">
                          {rupiah(cashOut)}
                        </td>
                        <td className="px-4 py-4 text-center text-primary bg-primary/5 font-bold">
                          {rupiah(totalCashResult)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            {/* Tabel QRIS (Non-Tunai) */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-primary" />
                  Aliran QRIS (Non-Tunai)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                  <table className="w-full text-sm text-left border-collapse min-w-[300px]">
                    <thead>
                      <tr className="bg-muted/50 border-b border-border text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                        <th className="px-4 py-3 font-semibold text-center text-emerald-600 dark:text-emerald-400">
                          Pemasukan QRIS
                        </th>
                        <th className="px-4 py-3 font-semibold text-center text-destructive">
                          Pengeluaran QRIS
                        </th>
                        <th className="px-4 py-3 font-semibold text-center text-primary bg-primary/5">
                          Total QRIS
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-medium">
                      <tr className="hover:bg-muted/10 transition-colors">
                        <td className="px-4 py-4 text-center text-emerald-600 dark:text-emerald-400">
                          {rupiah(qrisIn)}
                        </td>
                        <td className="px-4 py-4 text-center text-destructive">
                          {rupiah(qrisOut)}
                        </td>
                        <td className="px-4 py-4 text-center text-primary bg-primary/5 font-bold">
                          {rupiah(totalQrisResult)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Rincian Pemasukan & Pengeluaran */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center justify-between">
                  <span>Rincian Penjualan Cabang</span>
                  {selectedBranch !== "all" && (
                    <Badge variant="outline" className="text-[10px] font-normal">
                      {selectedBranch}
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row label="Cash (Penjualan Cabang)" value={rupiah(cashIn)} />
                <Row label="QRIS (Penjualan Cabang)" value={rupiah(qrisIn)} />
                <Row label={<b>Total Penjualan Cabang</b>} value={<b>{rupiah(totalIn)}</b>} />
                <div className="text-xs text-muted-foreground pt-1 flex items-center justify-between">
                  <span>{salesTxs.length} transaksi penjualan cabang</span>
                  <span className="text-[11px] text-muted-foreground italic">Penjualan partner dicatat terpisah</span>
                </div>

                {/* Seksi Khusus Partner pada Rincian */}
                <div className="mt-3 pt-3 border-t border-dashed border-border space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-violet-600 dark:text-violet-400">
                    <span className="flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" /> Penjualan Khusus Partner:
                    </span>
                    <span>{rupiah(partnerTotal)}</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground flex items-center justify-between">
                    <span>
                      {partnerTxs.length} transaksi partner (Cash: {rupiah(partnerCashIn)} · QRIS: {rupiah(partnerQrisIn)})
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab("partner")}
                      className="text-violet-600 dark:text-violet-400 hover:underline text-[11px] font-medium"
                    >
                      Buka Tab Partner &rarr;
                    </button>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Rincian Pengeluaran</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row label="Cash" value={rupiah(cashOut)} />
                <Row label="QRIS" value={rupiah(qrisOut)} />
                <Row label={<b>Total</b>} value={<b>{rupiah(totalOut)}</b>} />
                <div className="text-xs text-muted-foreground pt-1">
                  {expenseEntries.length} entri pengeluaran
                  {restockEntries.length > 0 &&
                    ` · ${restockEntries.length} restok (${rupiah(restockOut)}) tidak dihitung`}
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function Row({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  tone = "muted",
  badge,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  sub?: string;
  tone?: "muted" | "success" | "destructive" | "primary" | "partner";
  badge?: string;
  onClick?: () => void;
}) {
  const toneClass =
    tone === "success"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "destructive"
        ? "text-destructive"
        : tone === "primary"
          ? "text-primary"
          : tone === "partner"
            ? "text-violet-600 dark:text-violet-400"
            : "text-foreground";

  const cardBorderClass =
    tone === "partner"
      ? "border-violet-500/30 bg-violet-500/5 hover:border-violet-500/50"
      : "";

  return (
    <Card
      onClick={onClick}
      className={`${cardBorderClass} ${
        onClick
          ? "cursor-pointer hover:shadow-md transition-all active:scale-[0.99]"
          : ""
      }`}
    >
      <CardContent className="p-4 space-y-1">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs text-muted-foreground truncate">{label}</span>
            {badge && (
              <Badge
                variant="outline"
                className="text-[9px] px-1.5 py-0 h-4 border-violet-500/30 text-violet-600 dark:text-violet-400 bg-violet-500/10 shrink-0 font-medium"
              >
                {badge}
              </Badge>
            )}
          </div>
          <Icon className={`h-4 w-4 shrink-0 ${toneClass}`} />
        </div>
        <div className={`text-lg font-bold ${toneClass}`}>{value}</div>
        {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}
