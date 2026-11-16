import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { rupiah } from "@/lib/format";
import { useMemo, useState } from "react";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, Search, Store, Utensils, Droplets, Flame } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth, inferBranchFromEmail } from "@/hooks/useAuth";

export const Route = createFileRoute("/_authenticated/sold-products")({
  validateSearch: (search: Record<string, unknown>) => {
    return {
      dateFilter: (search.dateFilter as "today" | "7" | "14" | "30" | "month" | "all") || "14",
      fromDate: (search.fromDate as string) || undefined,
      toDate: (search.toDate as string) || undefined,
      branch: (search.branch as string) || undefined,
    } as {
      dateFilter?: "today" | "7" | "14" | "30" | "month" | "all";
      fromDate?: string;
      toDate?: string;
      branch?: string;
    };
  },
  ssr: false,
  component: SoldProductsDetail,
});

const CATEGORY_NAMES: Record<string, string> = {
  customer: "Customer",
  partner: "Partner",
  gudang: "Gudang",
};

const getCategoryDisplayName = (cat: string) => {
  return CATEGORY_NAMES[cat] || (cat.charAt(0).toUpperCase() + cat.slice(1));
};

function SoldProductsDetail() {
  const navigate = Route.useNavigate();
  const { role: rawRole, user, branchName } = useAuth();
  const isExplicitKasir = user?.email?.toLowerCase().trim() === "kasir@gmail.com" || user?.email?.toLowerCase().includes("kasir");
  const role: "admin" | "cashier" = isExplicitKasir
    ? "cashier"
    : rawRole || (user?.email?.toLowerCase().trim() === "jaleputra69@gmail.com" ? "admin" : "cashier");

  const searchParams = Route.useSearch();

  const [selectedBranch, setSelectedBranch] = useState<string>(() => {
    if (searchParams.branch) return searchParams.branch;
    if (typeof window !== "undefined") {
      return localStorage.getItem("app_admin_selected_branch") || "all";
    }
    return "all";
  });

  const handleBranchChange = (val: string) => {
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

  const { data: branches = [] } = useQuery({
    queryKey: ["branches"],
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      try {
        const { data, error } = await supabase.from("branches").select("id, shop_name, branch_name, shop_address, shop_phone, whatsapp_number").order("created_at", { ascending: true });
        if (error) {
          const localData = typeof window !== "undefined" ? localStorage.getItem("app_branches_data") : null;
          return localData ? JSON.parse(localData) : [];
        }
        return data ?? [];
      } catch {
        const localData = typeof window !== "undefined" ? localStorage.getItem("app_branches_data") : null;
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

  const cashierBranchMap = useMemo(() => {
    const map: Record<string, string> = {};
    userRoles.forEach((ur: any) => {
      if (ur.user_id && ur.branch_name) {
        map[ur.user_id] = ur.branch_name;
      }
    });
    return map;
  }, [userRoles]);

  const branchMatch = (b1?: string | null, b2?: string | null) => {
    if (!b1 || !b2) return false;
    return b1.trim().toLowerCase() === b2.trim().toLowerCase();
  };

  const getTxBranch = (t: any) => {
    if (t.branch_name?.trim()) return t.branch_name.trim();
    if (t.cashier_id && cashierBranchMap[t.cashier_id]) return cashierBranchMap[t.cashier_id];
    return null;
  };

  const dateFilter = searchParams.dateFilter || "14";
  const [fromDate, setFromDate] = useState(searchParams.fromDate || "");
  const [toDate, setToDate] = useState(searchParams.toDate || "");
  const customRange = !!(fromDate && toDate);
  const [search, setSearch] = useState("");

  const handleDateFilterChange = (val: "today" | "7" | "14" | "30" | "month" | "all") => {
    navigate({
      search: (prev: any) => ({
        ...prev,
        dateFilter: val,
      }),
    });
  };

  const handleFromDateChange = (val: string) => {
    setFromDate(val);
    navigate({
      search: (prev: any) => ({
        ...prev,
        fromDate: val || undefined,
      }),
    });
  };

  const handleToDateChange = (val: string) => {
    setToDate(val);
    navigate({
      search: (prev: any) => ({
        ...prev,
        toDate: val || undefined,
      }),
    });
  };

  const handleResetCustomRange = () => {
    setFromDate("");
    setToDate("");
    navigate({
      search: (prev: any) => {
        const next = { ...prev };
        delete next.fromDate;
        delete next.toDate;
        return next;
      },
    });
  };

  const { data, isLoading } = useQuery({
    queryKey: ["sold-products-detail", dateFilter, fromDate, toDate],
    staleTime: 3 * 60 * 1000,
    queryFn: async () => {
      let since: Date;
      let until: Date | null = null;
      if (customRange) {
        since = new Date(`${fromDate}T00:00:00`);
        until = new Date(`${toDate}T23:59:59.999`);
      } else {
        since = new Date();
        if (dateFilter === "today") since.setHours(0, 0, 0, 0);
        else if (dateFilter === "7") since.setDate(since.getDate() - 6);
        else if (dateFilter === "14") since.setDate(since.getDate() - 13);
        else if (dateFilter === "30") since.setDate(since.getDate() - 29);
        else if (dateFilter === "month") since.setDate(1);
        else since.setFullYear(2020, 0, 1);
        since.setHours(0, 0, 0, 0);
      }

      let txQ = supabase
        .from("transactions")
        .select("id, branch_name, buyer_name, house_block, partner_name, sale_category, payment_method, total, cash_received, change_amount, cashier_id, created_at")
        .gte("created_at", since.toISOString())
        .order("created_at", { ascending: false })
        .range(0, 9999);
      if (until) txQ = txQ.lte("created_at", until.toISOString());

      const [txRes, productsRes] = await Promise.all([
        txQ,
        supabase.from("products").select("id, name, price, stock, category"),
      ]);

      if (txRes.error) console.error("sold-products tx query error:", txRes.error);

      const txs = txRes.data ?? [];
      const txIds = txs.map((t) => t.id);

      let itemsData: any[] = [];
      if (txIds.length > 0) {
        // Chunk transaction IDs to avoid HTTP 414 Request-URI Too Long errors
        const chunkSize = 100;
        const chunks = [];
        for (let i = 0; i < txIds.length; i += chunkSize) {
          chunks.push(txIds.slice(i, i + chunkSize));
        }

        const results = await Promise.all(
          chunks.map((chunk) =>
            supabase
              .from("transaction_items")
              .select("id, transaction_id, product_id, product_name, price, cost_price, quantity, subtotal")
              .in("transaction_id", chunk)
              .range(0, 19999)
          )
        );

        for (const res of results) {
          if (res.error) {
            console.error("sold-products items query error in chunk:", res.error);
          } else {
            itemsData.push(...(res.data ?? []));
          }
        }
      }

      return {
        transactions: txs,
        items: itemsData,
        products: productsRes.data ?? [],
      };
    },
  });

  const allTransactions = data?.transactions ?? [];

  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    branches.forEach((b: any) => {
      if (b.branch_name?.trim()) set.add(b.branch_name.trim());
    });
    userRoles.forEach((ur: any) => {
      if (ur.branch_name?.trim()) set.add(ur.branch_name.trim());
    });
    (allTransactions as any[]).forEach((t: any) => {
      const b = getTxBranch(t);
      if (b?.trim()) set.add(b.trim());
    });
    return Array.from(set);
  }, [branches, userRoles, allTransactions, cashierBranchMap]);

  const cashierAssignedBranch = useMemo(() => {
    return (
      branchName ||
      (user?.id ? cashierBranchMap[user.id] : null) ||
      inferBranchFromEmail(user?.email) ||
      "Cabang 1"
    );
  }, [branchName, user?.id, user?.email, cashierBranchMap]);

  const effectiveSelectedBranch = role === "cashier" ? cashierAssignedBranch : selectedBranch;

  const transactions = useMemo(() => {
    if (effectiveSelectedBranch !== "all") {
      return allTransactions.filter((t: any) => branchMatch(getTxBranch(t), effectiveSelectedBranch));
    }
    return allTransactions;
  }, [allTransactions, effectiveSelectedBranch, cashierBranchMap]);
  const items = data?.items ?? [];
  const products = data?.products ?? [];

  console.log("DEBUG sold-products:", {
    dateFilter,
    transactionsCount: transactions.length,
    itemsCount: items.length,
    productsCount: products.length,
  });

  // Create product category lookup map
  const productCategoryMap = useMemo(() => {
    const map: Record<string, string> = {};
    products.forEach((p) => {
      let cat = p.category || "customer";
      if (cat.startsWith("deleted_")) {
        cat = cat.replace("deleted_", "");
      }
      map[p.id] = cat;
    });
    return map;
  }, [products]);

  // Aggregate product sales
  const productSalesMap = useMemo(() => {
    const txMap = new Map(transactions.map((t) => [t.id, t]));
    const map: Record<string, {
      product_id: string | null;
      product_name: string;
      category: string;
      quantity: number;
      revenue: number;
    }> = {};

    items.forEach((item) => {
      const tx = txMap.get(item.transaction_id);
      if (tx) {
        // Exclude partner transactions
        if (tx.sale_category === "partner") return;

        let cat = "customer";
        if (item.product_id && productCategoryMap[item.product_id]) {
          cat = productCategoryMap[item.product_id];
        } else if (item.product_name?.startsWith("[GUDANG]")) {
          cat = "gudang";
        }

        // Exclude partner products
        if (cat === "partner") return;

        const key = item.product_id || item.product_name;
        
        if (!map[key]) {
          map[key] = {
            product_id: item.product_id,
            product_name: item.product_name,
            category: cat,
            quantity: 0,
            revenue: 0,
          };
        }
        map[key].quantity += Number(item.quantity ?? 0);
        map[key].revenue += Number(item.subtotal ?? 0);
      }
    });

    return Object.values(map);
  }, [transactions, items, productCategoryMap]);

  // Helper pemeriksa apakah produk merupakan potongan ayam (dada, paha atas, paha bawah, sayap)
  const isChickenPart = (productName?: string | null): boolean => {
    if (!productName) return false;
    const name = productName.toLowerCase();
    return (
      name.includes("dada") ||
      name.includes("paha atas") ||
      name.includes("paha bawah") ||
      name.includes("sayap")
    );
  };

  // Calculate chicken pack information
  const packInfo = useMemo(() => {
    let dada = 0;
    let pahaAtas = 0;
    let pahaBawah = 0;
    let sayap = 0;

    const filtered = productSalesMap.filter((ps) => {
      if (!search.trim()) return true;
      return ps.product_name.toLowerCase().includes(search.trim().toLowerCase());
    });

    filtered.forEach((ps) => {
      const name = (ps.product_name || "").toLowerCase();
      const qty = ps.quantity;
      if (name.includes("dada")) {
        dada += qty;
      } else if (name.includes("paha atas")) {
        pahaAtas += qty;
      } else if (name.includes("paha bawah")) {
        pahaBawah += qty;
      } else if (name.includes("sayap")) {
        sayap += qty;
      }
    });

    const totalAyam = dada + pahaAtas + pahaBawah + sayap;
    const packs = Math.ceil(totalAyam / 10);

    return { packs, dada, pahaAtas, pahaBawah, sayap, totalAyam };
  }, [productSalesMap, search]);

  // Group and search sales by category
  const groupedSales = useMemo(() => {
    const term = search.trim().toLowerCase();
    const groups: Record<string, typeof productSalesMap> = {};

    productSalesMap.forEach((ps) => {
      if (term && !ps.product_name.toLowerCase().includes(term)) {
        return;
      }
      const cat = ps.category;
      if (!groups[cat]) {
        groups[cat] = [];
      }
      groups[cat].push(ps);
    });

    // Sort each group by quantity descending
    Object.keys(groups).forEach((cat) => {
      groups[cat].sort((a, b) => b.quantity - a.quantity);
    });

    return groups;
  }, [productSalesMap, search]);

  // Total Produk Terjual: hanya menghitung jika ada nama dada, paha atas, paha bawah, dan sayap
  const totalChickenQty = useMemo(() => {
    return productSalesMap
      .filter((ps) => {
        if (!isChickenPart(ps.product_name)) return false;
        if (!search.trim()) return true;
        return ps.product_name.toLowerCase().includes(search.trim().toLowerCase());
      })
      .reduce((sum, item) => sum + item.quantity, 0);
  }, [productSalesMap, search]);

  // Total seluruh item terjual (termasuk non-ayam seperti nasi & minuman)
  const totalAllItemsQty = useMemo(() => {
    return productSalesMap
      .filter((ps) => {
        if (!search.trim()) return true;
        return ps.product_name.toLowerCase().includes(search.trim().toLowerCase());
      })
      .reduce((sum, item) => sum + item.quantity, 0);
  }, [productSalesMap, search]);

  const totalRevenue = useMemo(() => {
    return productSalesMap
      .filter((ps) => {
        if (!search.trim()) return true;
        return ps.product_name.toLowerCase().includes(search.trim().toLowerCase());
      })
      .reduce((sum, item) => sum + item.revenue, 0);
  }, [productSalesMap, search]);

  // Perhitungan khusus produk Nasi (nama mengandung 'nasi')
  const nasiInfo = useMemo(() => {
    let quantity = 0;
    let revenue = 0;
    const itemsList: { name: string; qty: number; revenue: number }[] = [];

    productSalesMap.forEach((ps) => {
      const name = (ps.product_name || "").toLowerCase();
      if (name.includes("nasi")) {
        quantity += ps.quantity;
        revenue += ps.revenue;
        itemsList.push({ name: ps.product_name, qty: ps.quantity, revenue: ps.revenue });
      }
    });

    itemsList.sort((a, b) => b.qty - a.qty);
    return { quantity, revenue, items: itemsList };
  }, [productSalesMap]);

  // Perhitungan khusus produk Saos (nama mengandung 'saos' atau 'saus')
  const saosInfo = useMemo(() => {
    let quantity = 0;
    let revenue = 0;
    const itemsList: { name: string; qty: number; revenue: number }[] = [];

    productSalesMap.forEach((ps) => {
      const name = (ps.product_name || "").toLowerCase();
      if (name.includes("saos") || name.includes("saus")) {
        quantity += ps.quantity;
        revenue += ps.revenue;
        itemsList.push({ name: ps.product_name, qty: ps.quantity, revenue: ps.revenue });
      }
    });

    itemsList.sort((a, b) => b.qty - a.qty);
    return { quantity, revenue, items: itemsList };
  }, [productSalesMap]);

  // Perhitungan khusus produk Geprek (nama mengandung 'geprek')
  const geprekInfo = useMemo(() => {
    let quantity = 0;
    let revenue = 0;
    const itemsList: { name: string; qty: number; revenue: number }[] = [];

    productSalesMap.forEach((ps) => {
      const name = (ps.product_name || "").toLowerCase();
      if (name.includes("geprek")) {
        quantity += ps.quantity;
        revenue += ps.revenue;
        itemsList.push({ name: ps.product_name, qty: ps.quantity, revenue: ps.revenue });
      }
    });

    itemsList.sort((a, b) => b.qty - a.qty);
    return { quantity, revenue, items: itemsList };
  }, [productSalesMap]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Link to="/dashboard">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-1" /> Dashboard
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold">Detail Produk Terjual</h1>
            {role === "cashier" ? (
              <p className="text-xs text-primary font-medium mt-0.5 flex items-center gap-1">
                <Store className="h-3.5 w-3.5" />
                Cabang: <span className="font-semibold">{cashierAssignedBranch}</span>
              </p>
            ) : selectedBranch !== "all" ? (
              <p className="text-xs text-primary font-medium mt-0.5 flex items-center gap-1">
                <Store className="h-3.5 w-3.5" />
                Cabang: <span className="font-semibold">{selectedBranch}</span>
              </p>
            ) : (
              <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                <Store className="h-3.5 w-3.5 text-primary" />
                <span>Semua Cabang</span>
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Branch Filter (Only for Admin) */}
          {role === "admin" && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground whitespace-nowrap">Cabang:</span>
              <Select value={selectedBranch} onValueChange={(v) => handleBranchChange(v)}>
                <SelectTrigger className="w-[150px] h-9 text-xs">
                  <SelectValue placeholder="Pilih Cabang" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    <span className="font-medium">Semua Cabang</span>
                  </SelectItem>
                  {branchOptions.map((b) => (
                    <SelectItem key={b} value={b}>{b}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <span className="text-xs text-muted-foreground">Filter Waktu:</span>
          <Select value={dateFilter} onValueChange={handleDateFilterChange}>
            <SelectTrigger className="w-[150px] h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">Hari Ini</SelectItem>
              <SelectItem value="7">7 Hari Terakhir</SelectItem>
              <SelectItem value="14">14 Hari Terakhir</SelectItem>
              <SelectItem value="30">30 Hari Terakhir</SelectItem>
              <SelectItem value="month">Bulan Ini</SelectItem>
              <SelectItem value="all">Semua Waktu</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Custom date range filter */}
      <div className="flex items-center gap-2 flex-wrap text-xs">
        <span className="text-muted-foreground">Rentang Kustom:</span>
        <Input type="date" value={fromDate} onChange={(e) => handleFromDateChange(e.target.value)} className="h-8 w-[150px]" />
        <span className="text-muted-foreground">s/d</span>
        <Input type="date" value={toDate} onChange={(e) => handleToDateChange(e.target.value)} className="h-8 w-[150px]" />
        {(fromDate || toDate) && (
          <Button size="sm" variant="ghost" className="h-8" onClick={handleResetCustomRange}>Reset</Button>
        )}
        {customRange && (
          <span className="text-[10px] text-primary">(Rentang kustom aktif — filter waktu di atas diabaikan)</span>
        )}
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
          placeholder="Cari nama produk..."
        />
      </div>

      {isLoading ? (
        <div className="text-center py-8 text-muted-foreground text-sm">Memuat data produk terjual...</div>
      ) : (
        <>
          <Card>
            <CardContent className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-muted-foreground">Total Produk Terjual (Ayam)</div>
                <div className="text-2xl font-bold text-primary">{totalChickenQty} Pcs</div>
                <div className="text-xs text-muted-foreground mt-0.5 font-semibold text-primary">
                  ({packInfo.packs} Pack Ayam Utuh)
                </div>
                {totalAllItemsQty > totalChickenQty && (
                  <div className="text-[11px] text-muted-foreground mt-1">
                    Total seluruh item: {totalAllItemsQty} pcs (termasuk nasi/minuman)
                  </div>
                )}
              </div>
              <div className="border-t pt-3 md:border-t-0 md:pt-0 md:border-x md:px-4 space-y-1">
                <div className="text-xs text-muted-foreground">Rincian Bagian Terjual:</div>
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                  <div>Dada: <span className="font-semibold text-foreground">{packInfo.dada} pcs</span> <span className="text-[9px]">(4/pack)</span></div>
                  <div>Paha Atas: <span className="font-semibold text-foreground">{packInfo.pahaAtas} pcs</span> <span className="text-[9px]">(2/pack)</span></div>
                  <div>Paha Bawah: <span className="font-semibold text-foreground">{packInfo.pahaBawah} pcs</span> <span className="text-[9px]">(2/pack)</span></div>
                  <div>Sayap: <span className="font-semibold text-foreground">{packInfo.sayap} pcs</span> <span className="text-[9px]">(2/pack)</span></div>
                </div>
              </div>
              <div className="border-t pt-3 md:border-t-0 md:pt-0 md:text-right">
                <div className="text-xs text-muted-foreground">Total Omzet</div>
                <div className="text-2xl font-bold text-success">{rupiah(totalRevenue)}</div>
              </div>
            </CardContent>
          </Card>

          {/* Card Khusus: Nasi, Saos, dan Geprek */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Card Nasi */}
            <Card
              onClick={() => setSearch(search.toLowerCase() === "nasi" ? "" : "nasi")}
              className={`cursor-pointer transition-all hover:shadow-md active:scale-[0.99] ${
                search.toLowerCase() === "nasi"
                  ? "border-amber-500 bg-amber-500/10 dark:bg-amber-500/15"
                  : "border-border hover:border-amber-500/40 bg-card"
              }`}
            >
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <Utensils className="h-4 w-4 text-amber-500" /> Jumlah Nasi
                  </span>
                  <Badge variant="outline" className="text-[10px] border-amber-500/30 text-amber-600 dark:text-amber-400 bg-amber-500/10">
                    Produk Nasi
                  </Badge>
                </div>
                <div>
                  <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                    {nasiInfo.quantity} Porsi
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5 font-medium">
                    Omzet: <span className="font-semibold text-foreground">{rupiah(nasiInfo.revenue)}</span>
                  </div>
                </div>
                {nasiInfo.items.length > 0 ? (
                  <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground truncate">
                    {nasiInfo.items.slice(0, 2).map((it) => `${it.name} (${it.qty})`).join(", ")}
                    {nasiInfo.items.length > 2 && ` +${nasiInfo.items.length - 2} lainnya`}
                  </div>
                ) : (
                  <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground">
                    Tidak ada penjualan nasi
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Card Saos */}
            <Card
              onClick={() => setSearch(search.toLowerCase() === "saos" ? "" : "saos")}
              className={`cursor-pointer transition-all hover:shadow-md active:scale-[0.99] ${
                search.toLowerCase() === "saos"
                  ? "border-orange-500 bg-orange-500/10 dark:bg-orange-500/15"
                  : "border-border hover:border-orange-500/40 bg-card"
              }`}
            >
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <Droplets className="h-4 w-4 text-orange-500" /> Jumlah Saos
                  </span>
                  <Badge variant="outline" className="text-[10px] border-orange-500/30 text-orange-600 dark:text-orange-400 bg-orange-500/10">
                    Produk Saos
                  </Badge>
                </div>
                <div>
                  <div className="text-2xl font-bold text-orange-600 dark:text-orange-400">
                    {saosInfo.quantity} Pcs
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5 font-medium">
                    Omzet: <span className="font-semibold text-foreground">{rupiah(saosInfo.revenue)}</span>
                  </div>
                </div>
                {saosInfo.items.length > 0 ? (
                  <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground truncate">
                    {saosInfo.items.slice(0, 2).map((it) => `${it.name} (${it.qty})`).join(", ")}
                    {saosInfo.items.length > 2 && ` +${saosInfo.items.length - 2} lainnya`}
                  </div>
                ) : (
                  <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground">
                    Tidak ada penjualan saos
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Card Geprek */}
            <Card
              onClick={() => setSearch(search.toLowerCase() === "geprek" ? "" : "geprek")}
              className={`cursor-pointer transition-all hover:shadow-md active:scale-[0.99] ${
                search.toLowerCase() === "geprek"
                  ? "border-rose-500 bg-rose-500/10 dark:bg-rose-500/15"
                  : "border-border hover:border-rose-500/40 bg-card"
              }`}
            >
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <Flame className="h-4 w-4 text-rose-500" /> Jumlah Geprek
                  </span>
                  <Badge variant="outline" className="text-[10px] border-rose-500/30 text-rose-600 dark:text-rose-400 bg-rose-500/10">
                    Produk Geprek
                  </Badge>
                </div>
                <div>
                  <div className="text-2xl font-bold text-rose-600 dark:text-rose-400">
                    {geprekInfo.quantity} Pcs
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5 font-medium">
                    Omzet: <span className="font-semibold text-foreground">{rupiah(geprekInfo.revenue)}</span>
                  </div>
                </div>
                {geprekInfo.items.length > 0 ? (
                  <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground truncate">
                    {geprekInfo.items.slice(0, 2).map((it) => `${it.name} (${it.qty})`).join(", ")}
                    {geprekInfo.items.length > 2 && ` +${geprekInfo.items.length - 2} lainnya`}
                  </div>
                ) : (
                  <div className="pt-1 border-t border-border/50 text-[11px] text-muted-foreground">
                    Tidak ada penjualan geprek
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {Object.keys(groupedSales).length === 0 ? (
            <Card>
              <CardContent className="p-6 text-center text-muted-foreground text-sm">
                Tidak ada produk terjual yang cocok.
              </CardContent>
            </Card>
          ) : (
            Object.entries(groupedSales).map(([category, salesItems]) => {
              const categoryQty = salesItems.reduce((s, it) => s + it.quantity, 0);
              const categoryRevenue = salesItems.reduce((s, it) => s + it.revenue, 0);

              return (
                <Card key={category} className="mt-4">
                  <div className="px-4 pt-4 pb-2 border-b">
                    <h2 className="text-base font-bold flex justify-between items-center">
                      <span>Kategori: {getCategoryDisplayName(category)}</span>
                      <span className="text-xs font-normal text-muted-foreground">
                        {salesItems.length} Jenis Produk
                      </span>
                    </h2>
                  </div>
                  <CardContent className="p-2 md:p-4">
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-[80px]">No</TableHead>
                            <TableHead>Nama Produk</TableHead>
                            <TableHead className="text-right">Jumlah Terjual</TableHead>
                            <TableHead className="text-right">Omzet</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {salesItems.map((ps, idx) => (
                            <TableRow key={ps.product_id || ps.product_name}>
                              <TableCell className="font-medium">{idx + 1}</TableCell>
                              <TableCell className="font-semibold">{ps.product_name}</TableCell>
                              <TableCell className="text-right font-semibold text-primary">
                                {ps.quantity} Pcs
                              </TableCell>
                              <TableCell className="text-right font-bold text-success">
                                {rupiah(ps.revenue)}
                              </TableCell>
                            </TableRow>
                          ))}
                          {/* Summary Row for Category */}
                          <TableRow className="bg-muted/40 font-bold hover:bg-muted/40">
                            <TableCell colSpan={2}>
                              Total Kategori {getCategoryDisplayName(category)}
                            </TableCell>
                            <TableCell className="text-right text-primary">
                              {categoryQty} Pcs
                            </TableCell>
                            <TableCell className="text-right text-success">
                              {rupiah(categoryRevenue)}
                            </TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </>
      )}
    </div>
  );
}
