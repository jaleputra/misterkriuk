import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { rupiah } from "@/lib/format";
import {
  Pencil,
  Trash2,
  Plus,
  ImagePlus,
  Drumstick,
  X,
  Copy,
  Store,
  Check,
  Settings2,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import {
  getProductBranchPrices,
  getProductPriceForBranch,
  saveProductBranchPrices,
  setLocalBranchPrices,
  type BranchPrices,
} from "@/lib/branch-pricing";

export const Route = createFileRoute("/_authenticated/menu")({
  ssr: false,
  component: MenuPage,
});

function MenuPage() {
  const qc = useQueryClient();

  // 1. Data Produk
  const { data: products = [] } = useQuery({
    queryKey: ["products"],
    staleTime: 10 * 60 * 1000,
    queryFn: async () =>
      (
        await supabase
          .from("products")
          .select("*")
          .not("category", "like", "deleted_%")
          .not("name", "like", "[GUDANG] %")
          .order("name")
      ).data ?? [],
  });

  // 2. Data Cabang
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
        if (typeof window !== "undefined" && data && data.length > 0) {
          localStorage.setItem("app_branches_data", JSON.stringify(data));
        }
        return data ?? [];
      } catch {
        const localData = typeof window !== "undefined" ? localStorage.getItem("app_branches_data") : null;
        return localData ? JSON.parse(localData) : [];
      }
    },
  });

  // Daftar nama cabang (default Cabang 1 & Cabang 2 jika belum ada di database)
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

  const visibleProducts = products.filter(
    (p: any) => !p.category?.startsWith("deleted_") && !p.name?.startsWith("[GUDANG] ")
  );

  // State Formulir Tambah/Edit Produk
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<{
    name: string;
    price: string;
    stock: string;
    image_url: string;
    category: string;
    branch_prices: Record<string, string>;
  }>({
    name: "",
    price: "",
    stock: "",
    image_url: "",
    category: "customer",
    branch_prices: {},
  });
  const fileRef = useRef<HTMLInputElement>(null);

  // State Filter Preview Harga Cabang di Daftar Menu
  const [previewBranch, setPreviewBranch] = useState<string>("all");

  // State Dialog Cepat Atur Harga Cabang
  const [quickProduct, setQuickProduct] = useState<any | null>(null);
  const [quickPrices, setQuickPrices] = useState<Record<string, string>>({});
  const [isSavingQuick, setIsSavingQuick] = useState(false);

  const reset = () => {
    setEditing(null);
    setForm({
      name: "",
      price: "",
      stock: "",
      image_url: "",
      category: "customer",
      branch_prices: {},
    });
  };

  const handleFile = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Ukuran maks 2MB");
      return;
    }
    // resize via canvas to keep base64 small
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      const reader = new FileReader();
      reader.onload = () => {
        img.src = reader.result as string;
      };
      reader.onerror = reject;
      img.onload = () => {
        const max = 240;
        const ratio = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.round(img.width * ratio);
        const h = Math.round(img.height * ratio);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.onerror = reject;
      reader.readAsDataURL(file);
    });
    setForm((f) => ({ ...f, image_url: dataUrl }));
  };

  const save = useMutation({
    mutationFn: async () => {
      const basePrice = Number(form.price);
      if (isNaN(basePrice) || basePrice < 0) {
        throw new Error("Harga jual dasar harus diisi nominal yang valid");
      }
      if (!form.name.trim()) throw new Error("Nama produk wajib diisi");

      // Bersihkan harga khusus cabang
      const cleanedBranchPrices: BranchPrices = {};
      Object.entries(form.branch_prices).forEach(([bName, val]) => {
        const numVal = Number(val);
        if (!isNaN(numVal) && numVal > 0) {
          cleanedBranchPrices[bName.trim()] = numVal;
        }
      });

      const payload: any = {
        name: form.name.trim(),
        price: basePrice,
        stock: Number(form.stock) || 0,
        image_url: form.image_url || null,
        category: form.category,
        branch_prices: cleanedBranchPrices,
      };

      let targetId = editing;

      if (editing) {
        try {
          const { error } = await supabase.from("products").update(payload).eq("id", editing);
          if (error) throw error;
        } catch (err: any) {
          // Fallback jika kolom branch_prices belum ada di cache PostgREST remote DB
          if (err?.message?.includes("branch_prices") || (err as any)?.code === "PGRST204") {
            const { branch_prices, ...fallbackPayload } = payload;
            const { error: fallbackErr } = await supabase
              .from("products")
              .update(fallbackPayload)
              .eq("id", editing);
            if (fallbackErr) throw fallbackErr;
          } else {
            throw err;
          }
        }
      } else {
        try {
          const { data: inserted, error } = await supabase
            .from("products")
            .insert(payload)
            .select()
            .single();
          if (error) throw error;
          targetId = inserted?.id;
        } catch (err: any) {
          // Fallback jika kolom branch_prices belum ada di cache PostgREST remote DB
          if (err?.message?.includes("branch_prices") || (err as any)?.code === "PGRST204") {
            const { branch_prices, ...fallbackPayload } = payload;
            const { data: inserted, error: fallbackErr } = await supabase
              .from("products")
              .insert(fallbackPayload)
              .select()
              .single();
            if (fallbackErr) throw fallbackErr;
            targetId = inserted?.id;
          } else {
            throw err;
          }
        }
      }

      // Selalu simpan juga ke local cache agar langsung aktif di sisi client
      if (targetId) {
        setLocalBranchPrices(targetId, cleanedBranchPrices);
      }
    },
    onSuccess: () => {
      toast.success(editing ? "Produk & harga cabang berhasil diperbarui" : "Produk baru berhasil ditambahkan");
      reset();
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: async (id: string) => {
      // 1. Coba hapus secara permanen (hard delete)
      const { error: hardDeleteErr } = await supabase.from("products").delete().eq("id", id);

      // 2. Jika gagal karena relasi foreign key, lakukan soft delete (ubah kategori)
      if (hardDeleteErr) {
        console.warn("Hard delete gagal, dialihkan ke soft delete:", hardDeleteErr);

        const { data: prod } = await supabase.from("products").select("category").eq("id", id).single();
        if (prod && !prod.category.startsWith("deleted_")) {
          const { error: softDeleteErr } = await supabase
            .from("products")
            .update({ category: `deleted_${prod.category}` })
            .eq("id", id);
          if (softDeleteErr) throw softDeleteErr;
        } else {
          throw hardDeleteErr;
        }
      }
    },
    onSuccess: () => {
      toast.success("Produk berhasil dihapus");
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Buka Dialog Cepat Atur Harga Cabang
  const openQuickBranchPricing = (product: any) => {
    setQuickProduct(product);
    const existing = getProductBranchPrices(product);
    const initialMap: Record<string, string> = {};
    branchNames.forEach((bName) => {
      if (existing[bName]) {
        initialMap[bName] = String(existing[bName]);
      }
    });
    setQuickPrices(initialMap);
  };

  // Simpan Dialog Cepat Atur Harga Cabang
  const handleSaveQuickPrices = async () => {
    if (!quickProduct) return;
    setIsSavingQuick(true);
    try {
      const cleaned: BranchPrices = {};
      Object.entries(quickPrices).forEach(([bName, val]) => {
        const num = Number(val);
        if (!isNaN(num) && num > 0) {
          cleaned[bName.trim()] = num;
        }
      });

      await saveProductBranchPrices(quickProduct.id, cleaned);
      toast.success(`Harga cabang untuk "${quickProduct.name}" berhasil disimpan!`);
      setQuickProduct(null);
      qc.invalidateQueries({ queryKey: ["products"] });
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyimpan harga cabang");
    } finally {
      setIsSavingQuick(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-5 gap-4">
      {/* Kolom Kiri: Form Input / Edit Produk */}
      <Card className="lg:col-span-2 lg:sticky lg:top-20 self-start shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-primary" />
              {editing ? "Edit Produk & Harga" : "Tambah Produk Baru"}
            </span>
            {editing && (
              <Badge variant="outline" className="text-[11px] bg-primary/10 text-primary border-primary/20">
                Mode Edit
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            {/* Foto Produk */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Foto Produk</Label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="relative h-20 w-20 rounded-xl border-2 border-dashed grid place-items-center bg-muted/30 hover:bg-muted/50 overflow-hidden shrink-0 transition"
                >
                  {form.image_url ? (
                    <img
                      src={form.image_url}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  ) : (
                    <ImagePlus className="h-6 w-6 text-muted-foreground" />
                  )}
                </button>
                <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                  <span>JPG/PNG, otomatis dikompres</span>
                  {form.image_url && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 justify-start text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => setForm({ ...form, image_url: "" })}
                    >
                      <X className="h-3 w-3 mr-1" />
                      Hapus foto
                    </Button>
                  )}
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>

            {/* Nama Produk */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Nama Produk</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Contoh: Ayam Krispi Original"
                required
              />
            </div>

            {/* Harga Jual Dasar (Semua Cabang) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">
                  Harga Jual Dasar (Semua Cabang) <span className="text-destructive">*</span>
                </Label>
                <span className="text-[11px] text-muted-foreground">Berlaku default</span>
              </div>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                  Rp
                </span>
                <Input
                  type="number"
                  min="0"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="pl-9 font-semibold"
                  placeholder="15000"
                  required
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Harga ini otomatis berlaku untuk seluruh cabang jika tidak ada harga khusus.
              </p>
            </div>

            {/* Pengaturan Harga Khusus Per Cabang */}
            <div className="rounded-xl border border-border/80 bg-muted/20 p-3 space-y-2.5">
              <div className="flex items-center justify-between border-b pb-1.5 border-border/60">
                <span className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                  <Store className="h-3.5 w-3.5 text-primary" />
                  Harga Khusus Per Cabang (Opsional)
                </span>
                <span className="text-[10px] text-muted-foreground">Beda cabang beda harga</span>
              </div>

              <div className="space-y-2 pt-0.5">
                {branchNames.map((bName) => {
                  const currentCustomPrice = form.branch_prices[bName] ?? "";
                  const isSet = Boolean(currentCustomPrice && Number(currentCustomPrice) > 0);

                  return (
                    <div key={bName} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-foreground/90 flex items-center gap-1">
                          <span>{bName}</span>
                          {isSet && (
                            <Badge variant="outline" className="text-[9px] h-4 px-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20">
                              Khusus
                            </Badge>
                          )}
                        </span>
                        {isSet && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((f) => {
                                const next = { ...f.branch_prices };
                                delete next[bName];
                                return { ...f, branch_prices: next };
                              })
                            }
                            className="text-[10px] text-muted-foreground hover:text-destructive transition"
                          >
                            Pakai dasar ({rupiah(Number(form.price) || 0)})
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-medium">
                          Rp
                        </span>
                        <Input
                          type="number"
                          min="0"
                          value={currentCustomPrice}
                          placeholder={form.price ? `Ikuti dasar (${rupiah(Number(form.price))})` : "Sama dgn dasar"}
                          className="h-8 text-xs pl-8 pr-2"
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              branch_prices: {
                                ...f.branch_prices,
                                [bName]: e.target.value,
                              },
                            }))
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Kategori Produk */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Kategori Menu</Label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { value: "customer", label: "Customer" },
                  { value: "partner", label: "Partner" },
                  { value: "geprek", label: "Geprek" },
                  { value: "sauce", label: "Sauce" },
                  { value: "drink", label: "Drink" },
                ].map((c) => (
                  <Button
                    key={c.value}
                    type="button"
                    size="sm"
                    className="h-7 text-xs px-2.5"
                    variant={form.category === c.value ? "default" : "outline"}
                    onClick={() => setForm({ ...form, category: c.value })}
                  >
                    {c.label}
                  </Button>
                ))}
              </div>
            </div>

            {/* Stok Produk */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Jumlah Stok</Label>
              <Input
                type="number"
                min="0"
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: e.target.value })}
                placeholder="Contoh: 50"
                required
              />
            </div>

            {/* Tombol Simpan & Batal */}
            <div className="flex gap-2 pt-2">
              <Button type="submit" className="flex-1 h-9 font-semibold" disabled={save.isPending}>
                {save.isPending ? "Menyimpan..." : editing ? "Simpan Perubahan" : "Simpan Produk"}
              </Button>
              {editing && (
                <Button type="button" variant="outline" className="h-9" onClick={reset}>
                  Batal
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Kolom Kanan: Daftar Menu & Manajemen Harga Cabang */}
      <Card className="lg:col-span-3 shadow-xs">
        <CardHeader className="pb-3 border-b">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Daftar Menu ({visibleProducts.length})</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Atur harga dasar dan sesuaikan harga khusus untuk setiap cabang outlet
              </p>
            </div>

            {/* Dropdown Filter Preview Harga Cabang */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap flex items-center gap-1">
                <Store className="h-3.5 w-3.5 text-primary" />
                Lihat Harga:
              </span>
              <Select value={previewBranch} onValueChange={setPreviewBranch}>
                <SelectTrigger className="h-8 text-xs w-[180px]">
                  <SelectValue placeholder="Pilih Cabang" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Cabang (Ringkasan)</SelectItem>
                  {branchNames.map((bName) => (
                    <SelectItem key={bName} value={bName}>
                      {bName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-2 pt-4">
          {visibleProducts.length === 0 && (
            <div className="text-center py-10 border rounded-xl bg-muted/10">
              <Drumstick className="h-10 w-10 text-muted-foreground/50 mx-auto mb-2" />
              <p className="text-sm font-semibold text-foreground">Belum ada produk menu</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Gunakan formulir di sebelah kiri untuk menambahkan menu pertama.
              </p>
            </div>
          )}

          {visibleProducts.map((p: any) => {
            const branchPrices = getProductBranchPrices(p);
            const hasBranchOverrides = Object.keys(branchPrices).length > 0;
            const previewPriceObj = getProductPriceForBranch(p, previewBranch);

            return (
              <div
                key={p.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border bg-card hover:bg-accent/15 transition shadow-2xs"
              >
                {/* Info Produk */}
                <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                  <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-xl overflow-hidden bg-muted shrink-0 grid place-items-center border">
                    {p.image_url ? (
                      <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                    ) : (
                      <Drumstick className="h-6 w-6 text-muted-foreground/70" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-foreground break-words">{p.name}</span>
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 uppercase">
                        {p.category}
                      </Badge>
                      <span className="text-xs text-muted-foreground">· Stok {p.stock}</span>
                    </div>

                    {/* Tampilan Harga Tergantung Filter Preview */}
                    {previewBranch === "all" ? (
                      <div className="mt-1 space-y-1">
                        <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <span>Dasar:</span>
                          <span className="text-primary font-bold text-sm">{rupiah(p.price)}</span>
                        </div>

                        {/* Rincian Harga Cabang (Badge Chips) */}
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          {branchNames.map((bName) => {
                            const { price: bPrice, isCustom } = getProductPriceForBranch(p, bName);
                            return (
                              <span
                                key={bName}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                                  isCustom
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                    : "bg-muted/40 text-muted-foreground border-border/60"
                                }`}
                              >
                                <span className="font-semibold">{bName}:</span>
                                <span>{rupiah(bPrice)}</span>
                                {isCustom && <Check className="h-2.5 w-2.5 text-emerald-600" />}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1 flex items-center gap-2 flex-wrap">
                        <span className="text-xs text-muted-foreground">
                          Harga di {previewBranch}:
                        </span>
                        <span className="text-primary font-bold text-sm">
                          {rupiah(previewPriceObj.price)}
                        </span>
                        {previewPriceObj.isCustom ? (
                          <Badge variant="outline" className="text-[10px] h-4 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30">
                            Harga Khusus {previewBranch}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] h-4 text-muted-foreground border-dashed">
                            Sama dgn Harga Dasar ({rupiah(p.price)})
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Tombol Aksi */}
                <div className="flex items-center gap-1 shrink-0 self-end sm:self-center border-t sm:border-t-0 pt-2 sm:pt-0 w-full sm:w-auto justify-end">
                  {/* Tombol Cepat Atur Harga Cabang */}
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs px-2.5 gap-1.5 hover:border-primary hover:text-primary transition"
                    title="Atur harga per cabang"
                    onClick={() => openQuickBranchPricing(p)}
                  >
                    <Store className="h-3.5 w-3.5" />
                    <span>Harga Cabang</span>
                  </Button>

                  {/* Tombol Gandakan */}
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Gandakan Menu"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      const bp = getProductBranchPrices(p);
                      const strBp: Record<string, string> = {};
                      Object.entries(bp).forEach(([k, v]) => {
                        strBp[k] = String(v);
                      });
                      setEditing(null);
                      setForm({
                        name: `${p.name} - Salinan`,
                        price: String(p.price),
                        stock: String(p.stock),
                        image_url: p.image_url ?? "",
                        category: p.category ?? "customer",
                        branch_prices: strBp,
                      });
                      toast.info(`Menu "${p.name}" disalin ke formulir. Silakan edit dan simpan.`);
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>

                  {/* Tombol Edit */}
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Edit Menu"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      const bp = getProductBranchPrices(p);
                      const strBp: Record<string, string> = {};
                      Object.entries(bp).forEach(([k, v]) => {
                        strBp[k] = String(v);
                      });
                      setEditing(p.id);
                      setForm({
                        name: p.name,
                        price: String(p.price),
                        stock: String(p.stock),
                        image_url: p.image_url ?? "",
                        category: p.category ?? "customer",
                        branch_prices: strBp,
                      });
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>

                  {/* Tombol Hapus */}
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Hapus Menu"
                    className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => {
                      if (confirm(`Hapus produk "${p.name}"?`)) del.mutate(p.id);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Dialog Cepat Atur Harga Cabang */}
      <Dialog open={Boolean(quickProduct)} onOpenChange={(open) => !open && setQuickProduct(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Store className="h-4 w-4 text-primary" />
              <span>Atur Harga Cabang: {quickProduct?.name}</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Harga dasar untuk semua cabang adalah{" "}
              <strong className="text-foreground">{rupiah(quickProduct?.price || 0)}</strong>.
              Masukkan nominal khusus jika cabang tertentu memiliki harga berbeda.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            {branchNames.map((bName) => {
              const currentVal = quickPrices[bName] ?? "";
              const isSet = Boolean(currentVal && Number(currentVal) > 0);

              return (
                <div key={bName} className="p-2.5 rounded-xl border bg-muted/20 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold flex items-center gap-1.5">
                      <Store className="h-3.5 w-3.5 text-muted-foreground" />
                      <span>{bName}</span>
                      {isSet ? (
                        <Badge variant="outline" className="text-[10px] h-4 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20">
                          Harga Khusus
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] h-4 text-muted-foreground">
                          Harga Dasar
                        </Badge>
                      )}
                    </span>
                    {isSet && (
                      <button
                        type="button"
                        onClick={() =>
                          setQuickPrices((prev) => {
                            const next = { ...prev };
                            delete next[bName];
                            return next;
                          })
                        }
                        className="text-[11px] text-muted-foreground hover:text-destructive transition"
                      >
                        Reset ke Dasar ({rupiah(quickProduct?.price || 0)})
                      </button>
                    )}
                  </div>

                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                      Rp
                    </span>
                    <Input
                      type="number"
                      min="0"
                      value={currentVal}
                      placeholder={`Ikuti harga dasar (${rupiah(quickProduct?.price || 0)})`}
                      className="pl-9 font-semibold text-xs h-9"
                      onChange={(e) =>
                        setQuickPrices((prev) => ({
                          ...prev,
                          [bName]: e.target.value,
                        }))
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setQuickProduct(null)}
              disabled={isSavingQuick}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleSaveQuickPrices}
              disabled={isSavingQuick}
              className="font-semibold"
            >
              {isSavingQuick ? "Menyimpan..." : "Simpan Harga Cabang"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
