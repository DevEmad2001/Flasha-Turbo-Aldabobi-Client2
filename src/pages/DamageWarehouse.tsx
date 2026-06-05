import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, PackageX, Search, Calendar, Download } from "lucide-react";
import PageWrapper from "@/components/PageWrapper";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getDamageRecords, type DamageRecord } from "@/api/damageRecords";
import { useLanguage } from "@/contexts/LanguageContext";
import { format } from "date-fns";
import { toast } from "sonner";
import { API_BASE_URL } from "@/api/config";

const sourceLabel = (row: DamageRecord, ar: boolean) => {
  if (row.sourceType === "Return") {
    return ar ? `مرتجع #${row.sourceId || "—"}` : `Return #${row.sourceId || "—"}`;
  }
  return ar ? "منتج / مخزون رئيسي" : "Product / main stock";
};

export default function DamageWarehouse() {
  const { language } = useLanguage();
  const isRTL = language === "ar";
  const [search, setSearch] = useState("");
  const [filterDate, setFilterDate] = useState("");
  const [exporting, setExporting] = useState(false);

  const exportToExcel = async () => {
    setExporting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/damage-records/export`);
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `damage-records-${Date.now()}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(isRTL ? 'تم تصدير البيانات بنجاح' : 'Data exported successfully');
    } catch {
      toast.error(isRTL ? 'فشل تصدير البيانات' : 'Failed to export data');
    } finally {
      setExporting(false);
    }
  };

  const { data: records = [], isLoading, isError, error } = useQuery({
    queryKey: ["damage-records", filterDate],
    queryFn: () =>
      getDamageRecords(filterDate ? { date: filterDate } : undefined),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        String(r.productName || "").toLowerCase().includes(q) ||
        String(r.productId).includes(q) ||
        String(r.reason || "").toLowerCase().includes(q) ||
        String(r.createdBy || "").toLowerCase().includes(q)
    );
  }, [records, search]);

  const totals = useMemo(() => {
    let qty = 0;
    let value = 0;
    for (const r of filtered) {
      qty += Number(r.quantity) || 0;
      value += Number(r.total) || 0;
    }
    return { qty, value: Math.round(value * 100) / 100 };
  }, [filtered]);

  return (
    <PageWrapper>
      <div className="app-page-header">
        <div className="flex items-center gap-3">
          <div className="app-icon-badge app-icon-badge--destructive">
            <PackageX size={22} />
          </div>
          <div>
            <h1 className="app-page-title">
              {isRTL ? "مستودع الإتلاف" : "Damage Warehouse"}
            </h1>
            <p className="app-page-subtitle">
              {isRTL
                ? "سجل الأصناف المُتلفة من المخزون أو المرتجعات — لا تعود للبيع"
                : "Items written off from stock or returns — not returned to sellable inventory"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 mt-2 sm:mt-0">
          <Button
            variant="destructive"
            size="sm"
            onClick={exportToExcel}
            disabled={exporting}
            className="gap-2"
          >
            <Download size={16} />
            {exporting
              ? (isRTL ? 'جاري التصدير...' : 'Exporting...')
              : (isRTL ? 'تصدير Excel' : 'Export to Excel')}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="stat-card-modern">
          <p className="text-sm text-muted-foreground">{isRTL ? "عدد العمليات" : "Operations"}</p>
          <p className="text-2xl font-bold mt-1">{filtered.length}</p>
        </div>
        <div className="stat-card-modern">
          <p className="text-sm text-muted-foreground">{isRTL ? "إجمالي الكميات" : "Total quantity"}</p>
          <p className="text-2xl font-bold mt-1">{totals.qty}</p>
        </div>
        <div className="stat-card-modern">
          <p className="text-sm text-muted-foreground">{isRTL ? "قيمة تقديرية" : "Est. value"}</p>
          <p className="text-2xl font-bold mt-1">{totals.value} {isRTL ? "د.أ" : "JD"}</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 -translate-y-1/2 start-3 text-muted-foreground" size={18} />
          <Input
            className="ps-10"
            placeholder={isRTL ? "بحث بالمنتج أو السبب..." : "Search product or reason..."}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="relative w-full sm:w-48">
          <Calendar className="absolute top-1/2 -translate-y-1/2 start-3 text-muted-foreground" size={18} />
          <Input
            type="date"
            className="ps-10"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
          />
        </div>
      </div>

      {isError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 flex gap-2 text-destructive">
          <AlertTriangle size={20} />
          <span>{error instanceof Error ? error.message : "Error"}</span>
        </div>
      )}

      <div className="app-table-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-right">#</TableHead>
              <TableHead className="text-right">{isRTL ? "الصنف" : "Product"}</TableHead>
              <TableHead className="text-right">{isRTL ? "الكمية" : "Qty"}</TableHead>
              <TableHead className="text-right">{isRTL ? "سعر الوحدة" : "Unit"}</TableHead>
              <TableHead className="text-right">{isRTL ? "الإجمالي" : "Total"}</TableHead>
              <TableHead className="text-right">{isRTL ? "السبب" : "Reason"}</TableHead>
              <TableHead className="text-right">{isRTL ? "المصدر" : "Source"}</TableHead>
              <TableHead className="text-right">{isRTL ? "بواسطة" : "By"}</TableHead>
              <TableHead className="text-right">{isRTL ? "التاريخ" : "Date"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  {isRTL ? "جاري التحميل..." : "Loading..."}
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  {isRTL ? "لا توجد سجلات إتلاف" : "No damage records"}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.id}</TableCell>
                  <TableCell className="font-medium">{row.productName || row.productId}</TableCell>
                  <TableCell>{row.quantity}</TableCell>
                  <TableCell>{row.unitPrice}</TableCell>
                  <TableCell>{row.total}</TableCell>
                  <TableCell>{row.reason || "—"}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{sourceLabel(row, isRTL)}</Badge>
                  </TableCell>
                  <TableCell>{row.createdBy || "—"}</TableCell>
                  <TableCell>
                    {row.createdAt
                      ? format(new Date(row.createdAt), "yyyy-MM-dd HH:mm")
                      : "—"}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </PageWrapper>
  );
}
