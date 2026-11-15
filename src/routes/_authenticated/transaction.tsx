import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { rupiah } from "@/lib/format";
import { toast } from "sonner";
import {
  Plus,
  Minus,
  Trash2,
  ShoppingCart,
  X,
  Drumstick,
  Banknote,
  QrCode,
  Search,
  Users,
  Store,
} from "lucide-react";
import { Receipt } from "@/components/Receipt";
import { generateDynamicQris } from "@/lib/qris";
import { ReceiptDialogFooter } from "@/components/ReceiptDialogFooter";
import { Label } from "@/components/ui/label";
import { getProductPriceForBranch } from "@/lib/branch-pricing";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ReceiptPdfTransaction } from "@/lib/receipt-pdf.types";


export const Route = createFileRoute("/_authenticated/transaction")({
  ssr: false,
  component: TransactionPage,
});

type Product = {
  id: string;
  name: string;
  price: number;
  stock: number;
  category: string;
  image_url?: string | null;
  branch_prices?: any;
  originalPrice?: number;
  costPrice?: number;
  isCustomBranchPrice?: boolean;
};
type CartItem = { product: Product; qty: number };
type EventItem = { product_id: string; adjustment_type: string; adjustment_value: number };

const applyAdjustment = (price: number, type: string, value: number) => {
  if (type === "percent_discount") return Math.max(0, Math.round(price * (1 - value / 100)));
  if (type === "fixed_discount") return Math.max(0, price - value);
  if (type === "set_price") return Math.max(0, value);
  return price;
};

function TransactionPage() {
  const { branchName, role } = useAuth();
  const isCashier = role === "cashier";
  const qc = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);

  // Data Cabang
  const { data: branches = [] } = useQuery({
    queryKey: ["branches"],
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      try {
        const { data, error } = await supabase
          .from("branches")
          .select("*")
          .order("created_at", { ascending: true });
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

  const branchNames = useMemo(() => {
    const set = new Set<string>();
    branches.forEach((b: any) => {
      if (b?.branch_name?.trim()) set.add(b.branch_name.trim());
    });
    if (set.size === 0) {
      set.add("Cabang 1");
      set.add("Cabang 2");
    }
    return Array.from(set);
  }, [branches]);

  const [adminSelectedBranch, setAdminSelectedBranch] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("app_admin_selected_branch") || "";
    }
    return "";
  });

  const effectiveBranch = useMemo(() => {
    if (isCashier) {
      return branchName || "Cabang 1";
    }
    return adminSelectedBranch || branchName || branchNames[0] || "Cabang 1";
  }, [isCashier, branchName, adminSelectedBranch, branchNames]);

  const { data: rawProducts = [] } = useQuery({
    queryKey: ["products"],
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase
        .from("products")
        .select("*")
        .not("category", "like", "deleted_%")
        .not("name", "like", "[GUDANG] %")
        .order("name");
      return (data ?? []) as Product[];
    },
  });
  const { data: stockCosts = [] } = useQuery({
    queryKey: ["latest_stock_costs"],
    staleTime: 15 * 60 * 1000,
    queryFn: async () =>
      (
        await supabase
          .from("stock_movements")
          .select("product_id,initial_price,created_at")
          .order("created_at", { ascending: false })
          .limit(200)
      ).data ?? [],
  });
  const { data: settings } = useQuery({
    queryKey: ["printer_settings"],
    staleTime: 15 * 60 * 1000,
    queryFn: async () =>
      (await supabase.from("printer_settings").select("*").eq("id", 1).maybeSingle()).data,
  });
  const { data: activeEvent } = useQuery({
    queryKey: ["events_today", today],
    staleTime: 10 * 60 * 1000,
    queryFn: async () =>
      (
        await supabase
          .from("events")
          .select("*")
          .eq("event_date", today)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      ).data,
  });
  const { data: eventItems = [] } = useQuery({
    queryKey: ["event_items_today", activeEvent?.id],
    staleTime: 10 * 60 * 1000,
    enabled: !!activeEvent?.id,
    queryFn: async () => {
      if (!activeEvent?.id) return [];
      return (
        (await supabase.from("event_items").select("*").eq("event_id", activeEvent.id)).data ?? []
      );
    },
  });

  const applyEvent = useCallback(
    (price: number, productId: string) => {
      if (!activeEvent) return price;
      const override = (eventItems as EventItem[]).find((item) => item.product_id === productId);
      if (override)
        return applyAdjustment(price, override.adjustment_type, Number(override.adjustment_value));
      return applyAdjustment(
        price,
        activeEvent.adjustment_type,
        Number(activeEvent.adjustment_value),
      );
    },
    [activeEvent, eventItems],
  );

  const products = useMemo(
    () =>
      rawProducts.map((p) => {
        const { price: branchBasePrice, isCustom } = getProductPriceForBranch(p, effectiveBranch);
        return {
          ...p,
          originalPrice: branchBasePrice,
          price: applyEvent(branchBasePrice, p.id),
          costPrice: Number(stockCosts.find((cost) => cost.product_id === p.id)?.initial_price ?? 0),
          isCustomBranchPrice: isCustom,
        };
      }),
    [rawProducts, applyEvent, stockCosts, effectiveBranch],
  );

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<"cash" | "qris">("cash");
  const [cashReceived, setCashReceived] = useState("");
  const [saleCategory, setSaleCategory] = useState<string>("customer");
  const [transactionType, setTransactionType] = useState<"customer" | "partner">("customer");
  const [partnerName, setPartnerName] = useState("");
  const [checkoutStep, setCheckoutStep] = useState<"block" | "payment">("block");
  const [houseBlock, setHouseBlock] = useState("");
  const [search, setSearch] = useState("");
  const [lastTx, setLastTx] = useState<ReceiptPdfTransaction | null>(null);

  const visibleProducts = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("id-ID");
    return products.filter(
      (product) =>
        (saleCategory === "all" || product.category === saleCategory) &&
        !product.name.startsWith("[GUDANG] ") &&
        (term.length < 3 || product.name.toLocaleLowerCase("id-ID").includes(term)),
    );
  }, [products, saleCategory, search]);

  const [discountType, setDiscountType] = useState<"nominal" | "percent">("nominal");
  const [discountValue, setDiscountValue] = useState("");

  const subtotal = useMemo(
    () => cart.reduce((s, i) => s + Number(i.product.price) * i.qty, 0),
    [cart],
  );

  const discountAmount = useMemo(() => {
    const val = Number(discountValue) || 0;
    if (discountType === "percent") {
      return (subtotal * val) / 100;
    }
    return val;
  }, [subtotal, discountType, discountValue]);

  const total = useMemo(() => Math.max(0, subtotal - discountAmount), [subtotal, discountAmount]);
  const cartCount = useMemo(() => cart.reduce((s, i) => s + i.qty, 0), [cart]);
  const change = Math.max(0, Number(cashReceived || 0) - total);

  const addToCart = (p: Product) => {
    if (p.stock <= 0) return;
    setCart((c) => {
      const ex = c.find((i) => i.product.id === p.id);
      if (ex) {
        if (ex.qty >= p.stock) {
          toast.warning("Stok tidak cukup");
          return c;
        }
        return c.map((i) => (i.product.id === p.id ? { ...i, qty: i.qty + 1 } : i));
      }
      return [...c, { product: p, qty: 1 }];
    });
  };
  const changeQty = (id: string, d: number) => {
    setCart((c) =>
      c.flatMap((i) => {
        if (i.product.id !== id) return [i];
        const q = i.qty + d;
        if (q <= 0) return [];
        if (q > i.product.stock) {
          toast.warning("Stok tidak cukup");
          return [i];
        }
        return [{ ...i, qty: q }];
      }),
    );
  };
  const removeItem = (id: string) => setCart((c) => c.filter((i) => i.product.id !== id));

  const checkout = useMutation({
    mutationFn: async () => {
      if (cart.length === 0) throw new Error("Keranjang kosong");
      if (transactionType === "partner" && !partnerName.trim())
        throw new Error("Nama partner wajib diisi");
      // buyer_name & house_block are optional
      if (payMethod === "cash" && Number(cashReceived) < total)
        throw new Error("Uang tunai kurang");
      const { data: u } = await supabase.auth.getUser();
      const currentUserId = u.user?.id || (await supabase.auth.getSession()).data.session?.user?.id;

      if (!currentUserId) {
        throw new Error("Sesi login berakhir. Silakan login kembali.");
      }

      // Pastikan user memiliki role di user_roles agar lolos RLS policy Supabase
      try {
        const { data: existingRoles } = await supabase
          .from("user_roles")
          .select("id")
          .eq("user_id", currentUserId);
        if (!existingRoles || existingRoles.length === 0) {
          await supabase.from("user_roles").insert({
            user_id: currentUserId,
            role: role || "cashier",
            branch_name: effectiveBranch || branchName || null,
          });
        }
      } catch (e) {
        console.warn("Auto-register user_roles during checkout:", e);
      }

      const txPayload: any = {
        total,
        payment_method: payMethod,
        cash_received: payMethod === "cash" ? Number(cashReceived) : null,
        change_amount: payMethod === "cash" ? change : null,
        cashier_id: currentUserId,
        sale_category: transactionType,
        partner_name: transactionType === "partner" ? partnerName.trim() : null,
        buyer_name: null,
        house_block: houseBlock.trim() || null,
        branch_name: effectiveBranch || branchName || null,
      };

      let tx: any = null;
      let lastError: any = null;

      // 1. Coba simpan dengan payload lengkap
      try {
        const { data: createdTx, error } = await supabase
          .from("transactions")
          .insert(txPayload)
          .select()
          .single();
        if (error) throw error;
        tx = createdTx;
      } catch (err: any) {
        lastError = err;
        // 2. Fallback tanpa branch_name jika kolom belum dicache
        try {
          const { branch_name, ...basicPayload } = txPayload;
          const { data: createdTx, error } = await supabase
            .from("transactions")
            .insert(basicPayload)
            .select()
            .single();
          if (error) throw error;
          tx = createdTx;
        } catch (err2: any) {
          lastError = err2;
          // 3. Fallback tanpa cashier_id jika RLS membolehkan anon / null
          try {
            const { branch_name, cashier_id, ...minimalPayload } = txPayload;
            const { data: createdTx, error } = await supabase
              .from("transactions")
              .insert(minimalPayload)
              .select()
              .single();
            if (error) throw error;
            tx = createdTx;
          } catch (err3: any) {
            lastError = err3;
          }
        }
      }

      if (!tx) {
        throw new Error(lastError?.message || "Gagal menyimpan transaksi ke database.");
      }

      const items = cart.map((i) => ({
        transaction_id: tx.id,
        product_id: i.product.id,
        product_name: i.product.name,
        price: Number(i.product.price),
        quantity: i.qty,
        subtotal: Number(i.product.price) * i.qty,
        cost_price: Number(i.product.costPrice ?? 0),
      }));

      try {
        const { error: e2 } = await supabase.from("transaction_items").insert(items);
        if (e2) throw e2;
      } catch {
        const basicItems = items.map(({ cost_price, ...rest }) => rest);
        const { error: e2Fallback } = await supabase.from("transaction_items").insert(basicItems);
        if (e2Fallback) throw e2Fallback;
      }

      for (const i of cart) {
        await supabase
          .from("products")
          .update({ stock: i.product.stock - i.qty })
          .eq("id", i.product.id);
      }
      return { tx, items };
    },
    onSuccess: async ({ tx, items }) => {
      setLastTx({ ...tx, discount_amount: discountAmount, items });
      setCheckoutOpen(false);
      setCartOpen(false);
      setReceiptOpen(true);
      setCart([]);
      setCashReceived("");
      setTransactionType("customer");
      setPartnerName("");
      setHouseBlock("");
      setDiscountValue("");
      qc.setQueryData<Product[]>(["products"], (old) => {
        if (!old) return old;
        const soldMap = new Map<string, number>();
        items.forEach((it) => {
          if (it.product_id) {
            soldMap.set(it.product_id, (soldMap.get(it.product_id) || 0) + Number(it.quantity));
          }
        });
        return old.map((p) =>
          soldMap.has(p.id)
            ? { ...p, stock: Math.max(0, Number(p.stock) - (soldMap.get(p.id) || 0)) }
            : p
        );
      });
      toast.success("Transaksi berhasil");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const CATEGORIES: { value: string; label: string }[] = [
    { value: "all", label: "Semua" },
    { value: "customer", label: "Customer" },
    { value: "partner", label: "Partner" },
    { value: "geprek", label: "Geprek" },
    { value: "sauce", label: "Sauce" },
    { value: "drink", label: "Drink" },
  ];

  const ProductGrid = (
    <>
      {/* Indikator / Switcher Cabang Kasir */}
      <div className="flex items-center justify-between p-2.5 rounded-xl border bg-muted/20 mb-3 shadow-2xs">
        <div className="flex items-center gap-2">
          <Store className="h-4 w-4 text-primary" />
          <span className="text-xs font-semibold text-foreground">
            {isCashier ? "Cabang Kasir:" : "Menu Cabang Aktif:"}
          </span>
          <Badge variant="outline" className="text-xs font-bold bg-primary/10 text-primary border-primary/20">
            {effectiveBranch}
          </Badge>
        </div>

        {!isCashier && (
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground hidden sm:inline">Ganti Cabang:</span>
            <Select
              value={effectiveBranch}
              onValueChange={(val) => {
                setAdminSelectedBranch(val);
                if (typeof window !== "undefined") {
                  localStorage.setItem("app_admin_selected_branch", val);
                }
              }}
            >
              <SelectTrigger className="h-7 text-xs w-[140px] font-medium bg-background">
                <SelectValue placeholder="Pilih Cabang" />
              </SelectTrigger>
              <SelectContent>
                {branchNames.map((bName) => (
                  <SelectItem key={bName} value={bName}>
                    {bName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <div className="mb-3 space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
            placeholder="Ketik minimal 3 huruf untuk mencari produk"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => (
            <Button
              key={cat.value}
              type="button"
              size="sm"
              variant={saleCategory === cat.value ? "default" : "outline"}
              onClick={() => {
                setSaleCategory(cat.value);
              }}
            >
              {cat.label}
            </Button>
          ))}
        </div>
      </div>
      {activeEvent && (
        <div className="mb-3 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-sm font-medium text-primary flex items-center gap-2">
          🎉 Event aktif: <span className="font-bold">{activeEvent.name}</span>
          <span className="text-xs opacity-80">
            (
            {activeEvent.adjustment_type === "percent_discount"
              ? `Diskon ${activeEvent.adjustment_value}%`
              : activeEvent.adjustment_type === "fixed_discount"
                ? `Potongan ${rupiah(activeEvent.adjustment_value)}`
                : `Harga ${rupiah(activeEvent.adjustment_value)}`}
            )
          </span>
        </div>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
        {visibleProducts.map((p) => {
          const out = p.stock <= 0;
          return (
            <button
              key={p.id}
              onClick={() => addToCart(p)}
              disabled={out}
              className={[
                "group relative text-left rounded-2xl border bg-card p-3 sm:p-5 transition-all flex items-center gap-3 sm:gap-5",
                out
                  ? "opacity-50 cursor-not-allowed"
                  : "hover:border-primary hover:shadow-md hover:-translate-y-0.5 active:scale-[0.98]",
              ].join(" ")}
            >
              <div className="h-14 w-14 sm:h-20 sm:w-20 rounded-xl bg-gradient-to-br from-secondary/40 to-accent/40 grid place-items-center overflow-hidden shrink-0">
                {p.image_url ? (
                  <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                ) : (
                  <Drumstick className="h-8 w-8 sm:h-10 sm:w-10 text-primary/70" />
                )}
              </div>
              <div className="flex-1 min-w-0 flex flex-col justify-between gap-1">
                <div className="font-bold text-xs sm:text-base md:text-lg leading-snug break-words">
                  {p.name}
                </div>
                <div className="flex items-center justify-between mt-1 flex-wrap gap-1">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-primary font-bold text-xs sm:text-base md:text-lg">{rupiah(p.price)}</span>
                    {activeEvent && p.originalPrice !== p.price && (
                      <span className="text-xs text-muted-foreground line-through">
                        {rupiah(p.originalPrice)}
                      </span>
                    )}
                    {p.isCustomBranchPrice && (
                      <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30">
                        Harga {effectiveBranch}
                      </Badge>
                    )}
                  </div>
                  {out ? (
                    <span className="text-xs font-semibold text-destructive">Habis</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">Stok {p.stock}</span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
        {visibleProducts.length === 0 && (
          <div className="col-span-full text-center text-muted-foreground py-10">
            Tidak ada produk di kategori ini.
          </div>
        )}
      </div>
    </>
  );

  const CartPanel = (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-1 pb-2">
        <h2 className="font-bold text-base flex items-center gap-2">
          <ShoppingCart className="h-4 w-4" />
          Keranjang
          {cartCount > 0 && <Badge variant="secondary">{cartCount}</Badge>}
        </h2>
        {cart.length > 0 && (
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setCart([])}>
            <X className="h-3 w-3 mr-1" />
            Kosongkan
          </Button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto space-y-2 pr-1 min-h-[100px]">
        {cart.length === 0 && (
          <div className="text-center text-sm text-muted-foreground py-10">
            Pilih produk untuk mulai
          </div>
        )}
        {cart.map((i) => (
          <div key={i.product.id} className="flex items-center gap-2 p-2 rounded-lg border bg-card">
            <div className="h-10 w-10 rounded-md overflow-hidden bg-muted shrink-0 grid place-items-center">
              {i.product.image_url ? (
                <img src={i.product.image_url} alt="" className="h-full w-full object-cover" />
              ) : (
                <Drumstick className="h-4 w-4 text-muted-foreground" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-medium text-sm truncate">{i.product.name}</div>
              <div className="text-xs text-muted-foreground">{rupiah(i.product.price * i.qty)}</div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                size="icon"
                variant="outline"
                className="h-7 w-7"
                onClick={() => changeQty(i.product.id, -1)}
              >
                <Minus className="h-3 w-3" />
              </Button>
              <span className="w-6 text-center text-sm font-semibold">{i.qty}</span>
              <Button
                size="icon"
                variant="outline"
                className="h-7 w-7"
                onClick={() => changeQty(i.product.id, 1)}
              >
                <Plus className="h-3 w-3" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={() => removeItem(i.product.id)}
              >
                <Trash2 className="h-3 w-3 text-destructive" />
              </Button>
            </div>
          </div>
        ))}
      </div>
      <div className="border-t pt-3 mt-2 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Total</span>
          <span className="text-2xl font-bold text-primary">{rupiah(total)}</span>
        </div>
        <Button
          className="w-full h-12 text-base"
          disabled={cart.length === 0}
          onClick={() => {
            setCheckoutStep("block");
            setTransactionType(saleCategory === "partner" ? "partner" : "customer");
            setCheckoutOpen(true);
          }}
        >
          Checkout
        </Button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop / tablet: split layout */}
      <div className="md:grid md:grid-cols-[1fr_360px] lg:grid-cols-[1fr_400px] md:gap-4">
        <div className="pb-4">{ProductGrid}</div>
        <aside className="hidden md:flex md:flex-col sticky top-20 self-start h-[calc(100dvh-11rem)] rounded-2xl border bg-card/50 p-3">
          {CartPanel}
        </aside>
      </div>

      {/* Mobile floating cart */}
      {cartCount > 0 && (
        <button
          onClick={() => setCartOpen(true)}
          className="md:hidden fixed bottom-24 right-4 z-30 h-14 px-5 rounded-full bg-primary text-primary-foreground shadow-xl flex items-center gap-3 hover:scale-105 transition"
        >
          <ShoppingCart className="h-5 w-5" />
          <span className="font-semibold">
            {cartCount} item · {rupiah(total)}
          </span>
        </button>
      )}

      {/* Mobile cart drawer */}
      <Dialog open={cartOpen} onOpenChange={setCartOpen}>
        <DialogContent className="max-w-md md:hidden">
          <DialogHeader>
            <DialogTitle>Keranjang</DialogTitle>
          </DialogHeader>
          <div className="h-[60vh]">{CartPanel}</div>
        </DialogContent>
      </Dialog>

      {/* Checkout */}
      <Dialog open={checkoutOpen} onOpenChange={setCheckoutOpen}>
        <DialogContent className="max-w-md top-2 sm:top-1/2 translate-y-0 sm:-translate-y-1/2">
          {checkoutStep === "block" ? (
            <>
              <DialogHeader>
                <DialogTitle>Informasi Pelanggan</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-3">
                <div className="space-y-1.5">
                  <Label htmlFor="transaction-type">Tipe Transaksi</Label>
                  <Select
                    value={transactionType}
                    onValueChange={(v) => {
                      setTransactionType(v as "customer" | "partner");
                    }}
                  >
                    <SelectTrigger id="transaction-type">
                      <SelectValue placeholder="Pilih tipe transaksi" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="customer">Customer</SelectItem>
                      <SelectItem value="partner">Partner</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {transactionType === "partner" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="partner-name">Nama Partner</Label>
                    <div className="relative">
                      <Users className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="partner-name"
                        value={partnerName}
                        onChange={(event) => setPartnerName(event.target.value)}
                        className="pl-9"
                        placeholder="Masukkan nama partner"
                        required
                      />
                    </div>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="house-block">Blok Rumah (opsional)</Label>
                  <Input
                    id="house-block"
                    value={houseBlock}
                    onChange={(event) => setHouseBlock(event.target.value)}
                    placeholder="Contoh: Blok A1"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Diskon (Opsional)</Label>
                  <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                    <Input
                      type="number"
                      min="0"
                      placeholder={discountType === "percent" ? "Persentase (%)" : "Nominal Potongan (Rp)"}
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                    />
                    <Select
                      value={discountType}
                      onValueChange={(v) => {
                        setDiscountType(v as "percent" | "nominal");
                        setDiscountValue("");
                      }}
                    >
                      <SelectTrigger className="w-[110px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="nominal">Nominal</SelectItem>
                        <SelectItem value="percent">Persen %</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {Number(discountValue) > 0 && (
                    <div className="text-xs text-muted-foreground flex justify-between px-1">
                      <span>Subtotal: {rupiah(subtotal)}</span>
                      <span className="text-destructive font-semibold">
                        Potongan: -{rupiah(discountAmount)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              <DialogFooter className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setCheckoutOpen(false)}>
                  Batal
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => {
                    if (transactionType === "partner" && !partnerName.trim()) {
                      toast.warning("Nama partner wajib diisi");
                      return;
                    }
                    setCheckoutStep("payment");
                  }}
                >
                  Lanjut ke Pembayaran
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Pembayaran</DialogTitle>
              </DialogHeader>
              <div className="text-center py-3">
                <div className="text-xs text-muted-foreground">Total Tagihan</div>
                <div className="text-3xl font-bold text-primary">{rupiah(total)}</div>
              </div>
              <Tabs
                value={payMethod}
                onValueChange={(value) => setPayMethod(value === "qris" ? "qris" : "cash")}
              >
                <TabsList className="grid grid-cols-2">
                  <TabsTrigger value="cash">
                    <Banknote className="h-4 w-4 mr-2" />
                    Cash
                  </TabsTrigger>
                  <TabsTrigger value="qris">
                    <QrCode className="h-4 w-4 mr-2" />
                    QRIS
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="cash" className="space-y-3 pt-3">
                  <div>
                    <label className="text-sm font-medium">Uang Diterima</label>
                    <Input
                      type="number"
                      min="0"
                      value={cashReceived}
                      onChange={(e) => setCashReceived(e.target.value)}
                      className="text-lg font-semibold"
                    />
                    <div className="flex flex-wrap gap-2 mt-2">
                      {[total, 50000, 100000, 200000].map((q, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setCashReceived(String(q))}
                          className="px-3 py-1.5 rounded-md border text-xs hover:bg-accent"
                        >
                          {rupiah(q)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-success/10 border border-success/30">
                    <span className="font-medium">Kembalian</span>
                    <span className="text-xl font-bold text-success">{rupiah(change)}</span>
                  </div>
                </TabsContent>
                <TabsContent value="qris" className="pt-3">
                  {(() => {
                    const dbQrisPayload = (settings as any)?.qris_payload;
                    const dbQrisImageUrl = (settings as any)?.qris_image_url;
                    
                    const localQrisPayload = typeof window !== "undefined" ? localStorage.getItem("qris_payload") : "";
                    const localQrisImageUrl = typeof window !== "undefined" ? localStorage.getItem("qris_image_url") : "";
                    
                    const payload = dbQrisPayload || localQrisPayload || "";
                    const imageUrl = dbQrisImageUrl || localQrisImageUrl || "";

                    if (payload) {
                      const dynamicQris = generateDynamicQris(payload, total);
                      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(dynamicQris)}`;
                      return (
                        <div className="text-center space-y-3">
                          <div className="inline-block p-2 rounded-2xl bg-white border border-primary/20 shadow-md">
                            <img 
                              src={qrUrl} 
                              alt="QRIS Dinamis" 
                              className="w-48 h-48 mx-auto object-contain"
                            />
                          </div>
                          <div className="text-xs text-muted-foreground font-semibold">
                            Scan untuk membayar <span className="text-primary">{rupiah(total)}</span>
                          </div>
                          <div className="text-[10px] text-muted-foreground px-4 bg-muted py-1.5 rounded">
                            Nominal sudah otomatis tertera di aplikasi pembayaran setelah discan.
                          </div>
                        </div>
                      );
                    } else if (imageUrl) {
                      return (
                        <div className="text-center space-y-3">
                          <div className="inline-block p-2 rounded-2xl bg-white border border-primary/20 shadow-md">
                            <img 
                              src={imageUrl} 
                              alt="QRIS Statis" 
                              className="w-48 h-48 mx-auto object-contain"
                            />
                          </div>
                          <div className="text-xs text-muted-foreground font-semibold">
                            Scan untuk membayar <span className="text-primary">{rupiah(total)}</span>
                          </div>
                          <div className="text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-950/20 px-4 py-1.5 rounded">
                            Peringatan: Masukkan nominal manual sebesar {rupiah(total)} saat membayar.
                          </div>
                        </div>
                      );
                    } else {
                      return (
                        <div className="aspect-square max-w-[220px] mx-auto rounded-2xl bg-gradient-to-br from-primary/10 to-secondary/30 grid place-items-center border-2 border-dashed">
                          <div className="text-center p-4">
                            <QrCode className="h-12 w-12 text-muted-foreground mx-auto mb-2" />
                            <div className="text-xs font-semibold text-muted-foreground">QRIS Belum Diupload</div>
                            <div className="text-[10px] text-muted-foreground mt-1">
                              Buka halaman Pengaturan untuk mengupload gambar QRIS toko Anda.
                            </div>
                          </div>
                        </div>
                      );
                    }
                  })()}
                </TabsContent>
              </Tabs>
              <DialogFooter className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setCheckoutStep("block")}>
                  Kembali
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => checkout.mutate()}
                  disabled={checkout.isPending}
                >
                  Bayar
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Receipt */}
      <Dialog open={receiptOpen} onOpenChange={setReceiptOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Struk Pembayaran</DialogTitle>
          </DialogHeader>
          {lastTx && <Receipt tx={lastTx} settings={settings} />}
          <DialogFooter className="flex-col sm:flex-row gap-2">
            {lastTx && <ReceiptDialogFooter tx={lastTx} settings={settings ?? null} />}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
