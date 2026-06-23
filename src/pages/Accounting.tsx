import React, { useMemo, useState } from "react";
import {
  Calculator, TrendingUp, Receipt, CreditCard, ShoppingCart, Warehouse, Package,
  Calendar, Users, User, ChevronDown, ChevronUp, Loader2, AlertCircle,
  Download, RotateCcw, Hash, Shield, TrendingDown,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  format,
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
} from "date-fns";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { exportExcelFile } from "@/lib/exportExcel";
import {
  getAccountingDashboard,
  type AdminFinancialWithLedger,
  type EmployeeFinancialWithLedger,
  type DashboardInventoryItem,
  type AccountingOverview,
  type AccountLedger,
  type LedgerSaleLine,
  type LedgerExpenseLine,
  type LedgerReturnLine,
} from "@/api/accounting";

// ─── Helpers ───
const fmt = (n: number) => Number(n).toLocaleString("en-US");
const roundMoney = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const excelDate = (d: string) => (d ? String(d).slice(0, 10) : "—");

type SaleTypeUi = "normal" | "external" | "transfer";

interface UiSale {
  id: string;
  invoiceNumber: string;
  amount: number;
  grossTotal: number;
  type: SaleTypeUi;
  date: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerShopName?: string;
  paymentMethod?: string;
  items: Array<{ productName: string; quantity: number; price: number; lineTotal: number }>;
}

interface UiExpense {
  id: string;
  description: string;
  category: string;
  amount: number;
  type: "expense" | "external_purchase";
  date: string;
  employeeName?: string;
  notes?: string;
}

interface UiReturn {
  id: string;
  returnNumber: string;
  amount: number;
  reason: string;
  date: string;
  invoiceId?: string;
  customerName?: string;
  items: Array<{ productName: string; quantity: number; invoiceId?: string }>;
}

interface UiAccount {
  id: string;
  name: string;
  role: string;
  sales: UiSale[];
  expenses: UiExpense[];
  returns: UiReturn[];
  customerDebts: number;
  warehouseValue: number;
  lostItemsValue?: number;
  damageValue?: number;
  lossesValue?: number;
  /** صافي الربح للفترة (بعد المرتجعات والتكلفة والمصروفات والمخاسر) */
  netProfit?: number;
}

function mapSales(lines: LedgerSaleLine[] | undefined): UiSale[] {
  return (lines ?? []).map((r) => ({
    id: r.id,
    invoiceNumber: `#${r.id}`,
    amount: r.total,
    grossTotal: r.grossTotal ?? r.total,
    type: r.type === "external" || r.type === "transfer" ? r.type : "normal",
    date: r.date ?? "",
    customerId: r.customerId,
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    customerShopName: r.customerShopName,
    paymentMethod: r.paymentMethod,
    items: (r.items ?? []).map((it) => ({
      productName: it.productName,
      quantity: it.quantity,
      price: it.price,
      lineTotal: Math.round((it.quantity * it.price) * 100) / 100,
    })),
  }));
}

function mapExpenses(lines: LedgerExpenseLine[] | undefined): UiExpense[] {
  return (lines ?? []).map((e) => {
    const join = [e.category, e.description].filter(Boolean).join(" — ");
    const ext =
      /شراء خارجي|external|مشتريات خارجية/i.test(join) ? "external_purchase" : "expense";
    return {
      id: e.id,
      description: e.description || join || "—",
      category: e.category || "",
      amount: e.amount,
      type: ext,
      date: e.date ?? "",
      employeeName: e.employeeName,
      notes: e.notes,
    };
  });
}

function mapReturns(lines: LedgerReturnLine[] | undefined): UiReturn[] {
  return (lines ?? []).map((r) => ({
    id: r.id,
    returnNumber: `RET-${r.id}`,
    amount: r.amount,
    reason: r.returnType || "—",
    date: r.date ?? "",
    invoiceId: r.invoiceId,
    customerName: r.customerName,
    items: (r.items ?? []).map((it) => ({
      productName: it.productName,
      quantity: it.quantity,
      invoiceId: it.invoiceId,
    })),
  }));
}

function ledgerToUi(ledger: AccountLedger | undefined): Pick<UiAccount, "sales" | "expenses" | "returns"> {
  return {
    sales: mapSales(ledger?.sales),
    expenses: mapExpenses(ledger?.expenses),
    returns: mapReturns(ledger?.returns),
  };
}

function expenseTypeLabel(type: UiExpense["type"], t: (a: string, b: string) => string) {
  return type === "external_purchase"
    ? t("شراء خارجي", "External purchase")
    : t("مصروف", "Expense");
}

function buildAccountingExportSheets(options: {
  isAr: boolean;
  dateLabel: string;
  overview: AccountingOverview;
  accounts: UiAccount[];
  inventoryItems: DashboardInventoryItem[];
  currency: string;
  scopeAccount?: UiAccount | null;
}) {
  const { isAr, dateLabel, overview, accounts, inventoryItems, currency, scopeAccount } = options;
  const scopedAccounts = scopeAccount ? [scopeAccount] : accounts;

  const label = (ar: string, en: string) => (isAr ? ar : en);
  const money = (n: number) => roundMoney(n);

  const allSales = scopedAccounts.flatMap((a) =>
    a.sales.map((s) => ({ account: a.name, ...s }))
  );
  const allExpenses = scopedAccounts.flatMap((a) =>
    a.expenses.map((e) => ({ account: a.name, ...e }))
  );
  const allReturns = scopedAccounts.flatMap((a) =>
    a.returns.map((r) => ({ account: a.name, ...r }))
  );

  const summaryRows: (string | number)[][] = [
    [label("تقرير المحاسبة والجرد", "Accounting & Inventory Report")],
    [label("الفترة", "Period"), dateLabel],
  ];

  if (scopeAccount) {
    summaryRows.push(
      [],
      [label("الحساب", "Account"), scopeAccount.name],
      [label("الدور", "Role"), scopeAccount.role],
      [],
      [label("المؤشر", "Metric"), label(`القيمة (${currency})`, `Value (${currency})`)],
      [label("المبيعات", "Sales"), money(scopeAccount.sales.reduce((s, x) => s + x.amount, 0))],
      [label("المصروفات", "Expenses"), money(scopeAccount.expenses.reduce((s, x) => s + x.amount, 0))],
      [label("المرتجعات", "Returns"), money(scopeAccount.returns.reduce((s, x) => s + x.amount, 0))],
      [label("ذمم العملاء", "Customer debts"), money(scopeAccount.customerDebts)],
      [label("قيمة المستودع", "Warehouse value"), money(scopeAccount.warehouseValue)],
      [label("المفقودات", "Lost items"), money(scopeAccount.lostItemsValue ?? 0)],
      [label("الإتلاف", "Damage"), money(scopeAccount.damageValue ?? 0)],
      [label("إجمالي المخاسر", "Total losses"), money(scopeAccount.lossesValue ?? 0)]
    );
    if (scopeAccount.netProfit != null) {
      summaryRows.push([label("صافي الربح", "Net profit"), money(scopeAccount.netProfit)]);
    }
  } else {
    summaryRows.push(
      [],
      [label("المؤشر", "Metric"), label(`القيمة (${currency})`, `Value (${currency})`)],
      [label("إجمالي المبيعات", "Total sales"), money(overview.totalSales)],
      [label("ذمم العملاء", "Customer debts"), money(overview.totalCustomerDebts)],
      [label("مشتريات المنتجات (تراكمي)", "Product purchases (cumulative)"), money(overview.totalProductCosts)],
      [label("قيمة المخزون (تكلفة)", "Inventory value (cost)"), money(overview.totalInventoryCost)],
      [label("المفقودات", "Lost items"), money(overview.lostItemsValue ?? 0)],
      [label("الإتلاف", "Damage"), money(overview.damageValue ?? 0)],
      [label("إجمالي المخاسر", "Total losses"), money(overview.lossesValue ?? 0)],
      [label("إجمالي المصروفات", "Total expenses"), money(overview.totalExpenses)],
      [label("إجمالي المرتجعات", "Total returns"), money(overview.totalReturns)]
    );
    if (overview.totalNetProfit != null) {
      summaryRows.push([label("صافي الربح", "Net profit"), money(overview.totalNetProfit)]);
    }
  }

  const accountsRows: (string | number)[][] = scopeAccount
    ? []
    : [
    [],
    [label("ملخص الحسابات", "Accounts summary")],
    [],
    [
      label("الحساب", "Account"),
      label("المبيعات", "Sales"),
      label("المصروفات", "Expenses"),
      label("المرتجعات", "Returns"),
      label("ذمم العملاء", "Debts"),
      label("المستودع", "Warehouse"),
      label("المخاسر", "Losses"),
      label("صافي الربح", "Net profit"),
    ],
    ...scopedAccounts.map((a) => [
      a.name,
      money(a.sales.reduce((s, x) => s + x.amount, 0)),
      money(a.expenses.reduce((s, x) => s + x.amount, 0)),
      money(a.returns.reduce((s, x) => s + x.amount, 0)),
      money(a.customerDebts),
      money(a.warehouseValue),
      money(a.lossesValue ?? 0),
      a.netProfit != null ? money(a.netProfit) : "—",
    ]),
      ];

  const salesHeaders = [
    label("الحساب", "Account"),
    label("رقم الفاتورة", "Invoice #"),
    label("التاريخ", "Date"),
    label("اسم العميل", "Customer"),
    label("هاتف العميل", "Phone"),
    label("المحل", "Shop"),
    label("طريقة الدفع", "Payment"),
    label("النوع", "Type"),
    label(`إجمالي الفاتورة (${currency})`, `Invoice total (${currency})`),
    label(`صافي بعد المرتجع (${currency})`, `Net after returns (${currency})`),
  ];
  const salesRows: (string | number)[][] = [
    [],
    [label("المبيعات", "Sales")],
    [],
    salesHeaders,
    ...allSales.map((s) => [
      s.account,
      s.invoiceNumber,
      excelDate(s.date),
      s.customerName || "—",
      s.customerPhone || "—",
      s.customerShopName || "—",
      s.paymentMethod || "—",
      saleTypeLabel(s.type, (ar, en) => (isAr ? ar : en)),
      money(s.grossTotal),
      money(s.amount),
    ]),
    [],
    [label("الإجمالي (صافي)", "Total (net)"), "", "", "", "", "", "", "", "", money(allSales.reduce((s, x) => s + x.amount, 0))],
  ];

  const saleItemRows: (string | number)[][] = [
    [],
    [label("تفاصيل أصناف المبيعات", "Sale line items")],
    [],
    [
      label("الحساب", "Account"),
      label("رقم الفاتورة", "Invoice #"),
      label("التاريخ", "Date"),
      label("العميل", "Customer"),
      label("المنتج", "Product"),
      label("الكمية", "Qty"),
      label(`سعر الوحدة (${currency})`, `Unit price (${currency})`),
      label(`إجمالي السطر (${currency})`, `Line total (${currency})`),
    ],
    ...allSales.flatMap((s) =>
      (s.items?.length ? s.items : [{ productName: "—", quantity: 0, price: 0, lineTotal: 0 }]).map((it) => [
        s.account,
        s.invoiceNumber,
        excelDate(s.date),
        s.customerName || "—",
        it.productName,
        it.quantity,
        money(it.price),
        money(it.lineTotal),
      ])
    ),
  ];

  const expenseHeaders = [
    label("الحساب", "Account"),
    label("التاريخ", "Date"),
    label("الفئة", "Category"),
    label("الوصف", "Description"),
    label("الملاحظات", "Notes"),
    label("الموظف", "Employee"),
    label("النوع", "Type"),
    label(`المبلغ (${currency})`, `Amount (${currency})`),
  ];
  const expenseRows: (string | number)[][] = [
    [],
    [label("المصروفات", "Expenses")],
    [],
    expenseHeaders,
    ...allExpenses.map((e) => [
      e.account,
      excelDate(e.date),
      e.category || "—",
      e.description,
      e.notes || "—",
      e.employeeName || "—",
      expenseTypeLabel(e.type, (ar, en) => (isAr ? ar : en)),
      money(e.amount),
    ]),
    [],
    [label("الإجمالي", "Total"), "", "", "", "", "", "", money(allExpenses.reduce((s, x) => s + x.amount, 0))],
  ];

  const returnHeaders = [
    label("الحساب", "Account"),
    label("رقم المرتجع", "Return #"),
    label("التاريخ", "Date"),
    label("فاتورة مرتبطة", "Linked invoice"),
    label("العميل", "Customer"),
    label("السبب / النوع", "Reason / type"),
    label(`المبلغ (${currency})`, `Amount (${currency})`),
  ];
  const returnRows: (string | number)[][] = [
    [],
    [label("المرتجعات", "Returns")],
    [],
    returnHeaders,
    ...allReturns.map((r) => [
      r.account,
      r.returnNumber,
      excelDate(r.date),
      r.invoiceId ? `#${r.invoiceId}` : "—",
      r.customerName || "—",
      r.reason,
      money(r.amount),
    ]),
    [],
    [label("الإجمالي", "Total"), "", "", "", "", "", money(allReturns.reduce((s, x) => s + x.amount, 0))],
  ];

  const returnItemRows: (string | number)[][] = [
    [],
    [label("تفاصيل أصناف المرتجعات", "Return line items")],
    [],
    [
      label("الحساب", "Account"),
      label("رقم المرتجع", "Return #"),
      label("فاتورة مرتبطة", "Linked invoice"),
      label("التاريخ", "Date"),
      label("العميل", "Customer"),
      label("المنتج", "Product"),
      label("الكمية", "Qty"),
    ],
    ...allReturns.flatMap((r) =>
      (r.items?.length ? r.items : [{ productName: "—", quantity: 0, invoiceId: r.invoiceId }]).map((it) => [
        r.account,
        r.returnNumber,
        it.invoiceId ? `#${it.invoiceId}` : r.invoiceId ? `#${r.invoiceId}` : "—",
        excelDate(r.date),
        r.customerName || "—",
        it.productName,
        it.quantity,
      ])
    ),
  ];

  const inventoryRows: (string | number)[][] = [
    [],
    [label("الجرد — المنتجات", "Inventory — products")],
    [],
    [
      label("المنتج", "Product"),
      label("الكمية", "Qty"),
      label(`تكلفة الوحدة (${currency})`, `Unit cost (${currency})`),
      label(`القيمة (${currency})`, `Value (${currency})`),
    ],
    ...inventoryItems
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "ar"))
      .map((item) => {
        const unit = inventoryValuationUnit(item);
        return [item.name, item.stock, money(item.costPrice), money(unit * item.stock)];
      }),
    [],
    [
      label("الإجمالي", "Total"),
      inventoryItems.reduce((s, i) => s + i.stock, 0),
      "",
      money(inventoryItems.reduce((s, i) => s + inventoryValuationUnit(i) * i.stock, 0)),
    ],
  ];

  const sheets = [
    {
      name: label("ملخص", "Summary"),
      rows: [...summaryRows, ...accountsRows],
      columnWidth: 24,
    },
    {
      name: label("المبيعات", "Sales"),
      rows: salesRows,
      columnWidth: 18,
    },
    {
      name: label("أصناف المبيعات", "Sale items"),
      rows: saleItemRows,
      columnWidth: 20,
    },
    {
      name: label("المصروفات", "Expenses"),
      rows: expenseRows,
      columnWidth: 22,
    },
    {
      name: label("المرتجعات", "Returns"),
      rows: returnRows,
      columnWidth: 20,
    },
    {
      name: label("أصناف المرتجعات", "Return items"),
      rows: returnItemRows,
      columnWidth: 20,
    },
  ];

  if (!scopeAccount) {
    sheets.push({
      name: label("الجرد", "Inventory"),
      rows: inventoryRows,
      columnWidth: 22,
    });
  }

  return sheets;
}

function saleTypeLabel(type: SaleTypeUi, t: (a: string, b: string) => string) {
  switch (type) {
    case "normal":
      return t("مبيعات عادية", "Normal sale");
    case "external":
      return t("مبيعات من شراء خارجي", "External purchase sale");
    case "transfer":
      return t("مبيعات من تحويل", "Transfer sale");
  }
}

function saleTypeBadgeColor(type: SaleTypeUi) {
  switch (type) {
    case "normal":
      return "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20";
    case "external":
      return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20";
    case "transfer":
      return "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20";
  }
}

function inventoryValuationUnit(i: DashboardInventoryItem) {
  return i.costPrice ?? 0;
}

function EmployeeDetailCard({
  account,
  isAggregate = false,
  currency,
  t,
  expandedEmployee,
  expandedSection,
  setExpandedEmployee,
  toggleSection,
  onExportExcel,
}: {
  account: UiAccount;
  isAggregate?: boolean;
  currency: string;
  t: (ar: string, en: string) => string;
  expandedEmployee: string | null;
  expandedSection: Record<string, string | null>;
  setExpandedEmployee: React.Dispatch<React.SetStateAction<string | null>>;
  toggleSection: (empId: string, section: string) => void;
  onExportExcel: (account: UiAccount) => void;
}) {
  const isExpanded = expandedEmployee === account.id;
  const activeSection = expandedSection[account.id] || null;
  const empTotalSales = account.sales.reduce((a, b) => a + b.amount, 0);
  const empTotalExpenses = account.expenses.reduce((a, b) => a + b.amount, 0);
  const empTotalReturns = account.returns.reduce((a, b) => a + b.amount, 0);
  const isAdminLedger = account.id === "__admin_account__";
  const normalSales = account.sales.filter((s) => s.type === "normal");
  const externalSales = account.sales.filter((s) => s.type === "external");
  const transferSales = account.sales.filter((s) => s.type === "transfer");
  const regularExpenses = account.expenses.filter((e) => e.type === "expense");
  const extPurchaseExpenses = account.expenses.filter((e) => e.type === "external_purchase");

  return (
    <Card
      className={cn(
        "border-border/60 overflow-hidden transition-all duration-300",
        isExpanded && "ring-2 ring-primary/20",
        isAggregate && "border-primary/40 bg-primary/5",
        isAdminLedger && "border-violet-500/35 bg-violet-500/[0.06]",
      )}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => setExpandedEmployee(isExpanded ? null : account.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setExpandedEmployee(isExpanded ? null : account.id);
          }
        }}
        className="w-full text-start"
      >
        <CardHeader className="pb-3 hover:bg-muted/30 transition-colors">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={cn(
                  "p-2.5 rounded-xl shrink-0",
                  isAggregate ? "bg-primary/15" : isAdminLedger ? "bg-violet-500/15" : "bg-muted",
                )}
              >
                {isAggregate ? (
                  <Users size={20} className="text-primary" />
                ) : isAdminLedger ? (
                  <Shield size={20} className="text-violet-600 dark:text-violet-400" />
                ) : (
                  <User size={20} className="text-muted-foreground" />
                )}
              </div>
              <div className="min-w-0">
                <CardTitle className="text-base truncate">{account.name}</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">{account.role}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 sm:gap-4 shrink-0">
              <div className="hidden sm:flex items-center gap-3 text-sm">
                <div className="text-center">
                  <p className="text-[10px] text-muted-foreground">{t("المبيعات", "Sales")}</p>
                  <p className="font-bold text-green-600 dark:text-green-400">{fmt(empTotalSales)}</p>
                </div>
                <div className="text-center">
                  <p className="text-[10px] text-muted-foreground">{t("المصروفات", "Expenses")}</p>
                  <p className="font-bold text-destructive">{fmt(empTotalExpenses)}</p>
                </div>
                <div className="text-center">
                  <p className="text-[10px] text-muted-foreground">{t("المرتجعات", "Returns")}</p>
                  <p className="font-bold text-amber-600 dark:text-amber-400">{fmt(empTotalReturns)}</p>
                </div>
                {account.netProfit != null && (
                  <div className="text-center">
                    <p className="text-[10px] text-muted-foreground">{t("صافي الربح", "Net profit")}</p>
                    <p className="font-bold text-emerald-600 dark:text-emerald-400">{fmt(account.netProfit)}</p>
                  </div>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={(e) => {
                  e.stopPropagation();
                  onExportExcel(account);
                }}
                title={t("تصدير Excel تفصيلي لهذا الحساب", "Detailed Excel export for this account")}
              >
                <Download size={16} />
              </Button>
              {isExpanded ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
            </div>
          </div>
          <div className="sm:hidden grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-border/40">
            <div className="rounded-lg bg-green-500/5 px-2 py-1.5 text-center">
              <p className="text-[9px] text-muted-foreground">{t("المبيعات", "Sales")}</p>
              <p className="font-bold text-xs text-green-600 dark:text-green-400">{fmt(empTotalSales)}</p>
            </div>
            <div className="rounded-lg bg-destructive/5 px-2 py-1.5 text-center">
              <p className="text-[9px] text-muted-foreground">{t("المصروفات", "Expenses")}</p>
              <p className="font-bold text-xs text-destructive">{fmt(empTotalExpenses)}</p>
            </div>
            <div className="rounded-lg bg-amber-500/5 px-2 py-1.5 text-center">
              <p className="text-[9px] text-muted-foreground">{t("المرتجعات", "Returns")}</p>
              <p className="font-bold text-xs text-amber-600 dark:text-amber-400">{fmt(empTotalReturns)}</p>
            </div>
            {account.netProfit != null ? (
              <div className="rounded-lg bg-emerald-500/5 px-2 py-1.5 text-center">
                <p className="text-[9px] text-muted-foreground">{t("صافي الربح", "Net profit")}</p>
                <p className="font-bold text-xs text-emerald-600 dark:text-emerald-400">{fmt(account.netProfit)}</p>
              </div>
            ) : (
              <div className="rounded-lg bg-muted/40 px-2 py-1.5 text-center">
                <p className="text-[9px] text-muted-foreground">{t("ذمم", "Debts")}</p>
                <p className="font-bold text-xs text-primary">{fmt(account.customerDebts)}</p>
              </div>
            )}
          </div>
        </CardHeader>
      </div>

      {isExpanded && (
        <CardContent className="pt-0 space-y-3">
          <Separator />
          <CollapsibleLedgerSection
            accountId={account.id}
            title={t("المبيعات", "Sales")}
            color="green"
            activeSection={activeSection}
            sectionKey="sales"
            onToggle={() => toggleSection(account.id, "sales")}
            badge={`${account.sales.length} ${t("فاتورة", "invoices")}`}
            total={empTotalSales}
            currency={currency}
          >
            <div className="grid grid-cols-3 gap-2">
              <TypeMini label={t("عادية", "Normal")} value={normalSales.reduce((a, b) => a + b.amount, 0)} count={normalSales.length} tone="green" currency={currency} />
              <TypeMini label={t("خارجي", "External")} value={externalSales.reduce((a, b) => a + b.amount, 0)} count={externalSales.length} tone="amber" currency={currency} />
              <TypeMini label={t("تحويل", "Transfer")} value={transferSales.reduce((a, b) => a + b.amount, 0)} count={transferSales.length} tone="blue" currency={currency} />
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5 rounded-lg">
              {account.sales.map((sale) => (
                <div key={sale.id} className="flex items-center justify-between p-2.5 rounded-lg bg-muted/30 border border-border/30 text-sm gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Hash size={12} className="text-muted-foreground shrink-0" />
                    <span className="font-mono text-xs text-muted-foreground">{sale.invoiceNumber}</span>
                    <Badge variant="outline" className={cn("text-[9px] shrink-0", saleTypeBadgeColor(sale.type))}>
                      {saleTypeLabel(sale.type, t)}
                    </Badge>
                  </div>
                  <span className="font-semibold shrink-0">{fmt(sale.amount)} {currency}</span>
                </div>
              ))}
            </div>
          </CollapsibleLedgerSection>

          <CollapsibleLedgerSection
            accountId={account.id}
            title={t("المصروفات", "Expenses")}
            color="destructive"
            activeSection={activeSection}
            sectionKey="expenses"
            onToggle={() => toggleSection(account.id, "expenses")}
            badge={`${account.expenses.length} ${t("بند", "items")}`}
            total={empTotalExpenses}
            currency={currency}
          >
            <div className="grid grid-cols-2 gap-2">
              <TypeMini
                label={t("عادية", "Regular")}
                value={regularExpenses.reduce((a, b) => a + b.amount, 0)}
                count={regularExpenses.length}
                tone="red"
                currency={currency}
              />
              <TypeMini
                label={t("شراء خارجي", "Ext.")}
                value={extPurchaseExpenses.reduce((a, b) => a + b.amount, 0)}
                count={extPurchaseExpenses.length}
                tone="amber"
                currency={currency}
              />
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5 rounded-lg">
              {account.expenses.map((exp) => (
                <div key={exp.id} className="flex items-center justify-between p-2.5 rounded-lg bg-muted/30 border border-border/30 text-sm gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Receipt size={12} className="text-muted-foreground shrink-0" />
                    <span className="text-foreground truncate">{exp.description}</span>
                    {exp.type === "external_purchase" && (
                      <Badge variant="outline" className="text-[9px] bg-amber-500/10 text-amber-600 border-amber-500/20 shrink-0">
                        {t("شراء خارجي", "Ext.")}
                      </Badge>
                    )}
                  </div>
                  <span className="font-semibold text-destructive shrink-0">{fmt(exp.amount)} {currency}</span>
                </div>
              ))}
            </div>
          </CollapsibleLedgerSection>

          <CollapsibleLedgerSection
            accountId={account.id}
            title={t("المرتجعات", "Returns")}
            color="amber"
            activeSection={activeSection}
            sectionKey="returns"
            onToggle={() => toggleSection(account.id, "returns")}
            badge={`${account.returns.length} ${t("مرتجع", "ret.")}`}
            total={empTotalReturns}
            currency={currency}
          >
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {account.returns.map((ret) => (
                <div key={ret.id} className="flex items-center justify-between p-2.5 rounded-lg bg-muted/30 border border-border/30 text-sm gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Hash size={12} className="text-muted-foreground shrink-0" />
                    <span className="font-mono text-xs text-muted-foreground">{ret.returnNumber}</span>
                    <span className="text-xs text-muted-foreground truncate">— {ret.reason}</span>
                  </div>
                  <span className="font-semibold text-amber-600 shrink-0">{fmt(ret.amount)} {currency}</span>
                </div>
              ))}
            </div>
          </CollapsibleLedgerSection>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2">
            <SummaryTile label={t("إجمالي المبيعات", "Total sales")} value={empTotalSales} tone="green" currency={currency} />
            <SummaryTile label={t("إجمالي المصروفات", "Total expenses")} value={empTotalExpenses} tone="red" currency={currency} />
            <SummaryTile label={t("إجمالي المرتجعات", "Total returns")} value={empTotalReturns} tone="amber" currency={currency} />
            <SummaryTile label={t("ذمم العملاء", "Debts")} value={account.customerDebts} tone="primary" currency={currency} />
            <SummaryTile
              label={t("المخاسر", "Losses")}
              value={account.lossesValue ?? 0}
              tone="red"
              currency={currency}
            />
            {account.netProfit != null && (
              <SummaryTile label={t("صافي الربح", "Net profit")} value={account.netProfit} tone="green" currency={currency} />
            )}
          </div>
        </CardContent>
      )}
    </Card>
  );
}

export default function Accounting() {
  const { t, language } = useLanguage();
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === "admin" || user?.role === "مدير النظام";
  const canManageAccounting = isAdmin || hasPermission("manage_accounting");

  const [expandedEmployee, setExpandedEmployee] = useState<string | null>(null);
  const [expandedSection, setExpandedSection] = useState<Record<string, string | null>>({});
  const [period, setPeriod] = useState("thisMonth");
  const [dateFrom, setDateFrom] = useState<Date | undefined>(undefined);
  const [dateTo, setDateTo] = useState<Date | undefined>(undefined);
  const [quickFilter, setQuickFilter] = useState<string>("month");

  /** بداية/نهاية اليوم المحلي — بدون endOfDay كانت s.createdAt <= to تستبعد كل مبيعات آخر يوم نطاق التاريخ */
  const dateFromStr = useMemo(
    () => (dateFrom != null ? startOfDay(dateFrom).toISOString() : undefined),
    [dateFrom]
  );
  const dateToStr = useMemo(
    () => (dateTo != null ? endOfDay(dateTo).toISOString() : undefined),
    [dateTo]
  );

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["accountingDashboard", period, dateFromStr, dateToStr],
    queryFn: () => getAccountingDashboard(period, dateFromStr, dateToStr),
  });

  const adminData: AdminFinancialWithLedger = useMemo(
    () =>
      data?.admin ?? {
        purchaseCosts: 0,
        expensesCosts: 0,
        adminWarehouseValue: 0,
        adminSales: 0,
        adminProfit: 0,
        adminReturns: 0,
        adminExternalPurchases: 0,
        adminExternalPurchasePayable: 0,
        adminExternalSales: 0,
        adminCustomerDebts: 0,
      },
    [data?.admin]
  );

  const employeesRaw: EmployeeFinancialWithLedger[] = useMemo(
    () => data?.employees ?? [],
    [data?.employees]
  );
  const employeesData = useMemo(() => {
    if (!canManageAccounting && user?.id) {
      return employeesRaw.filter((e) => String(e.id) === String(user.id));
    }
    return employeesRaw;
  }, [employeesRaw, canManageAccounting, user?.id]);

  const inventoryItems: DashboardInventoryItem[] = useMemo(
    () =>
      (data?.inventory ?? []).map((i) => ({
        ...i,
        minStock: typeof i.minStock === "number" ? i.minStock : 0,
        minSellPrice: typeof i.minSellPrice === "number" ? i.minSellPrice : 0,
      })),
    [data?.inventory]
  );

  /**
   * للمدير: نجمع البطاقات العليا من admin + الموظفين مباشرة (نفس منطق السيرفر).
   * الاعتماد على data.overview وحده أعطى 0 على الإنتاج بينما «مبيعات الإدارة» تعرض أرقاماً صحيحة.
   */
  const overview: AccountingOverview = useMemo(() => {
    if (!canManageAccounting && employeesData.length >= 1) {
      const e = employeesData[0];
      return {
        totalSales: Number(e.totalSales) || 0,
        totalCustomerDebts: Number(e.customerDebts) || 0,
        totalProductCosts: Number(e.totalCosts) || 0,
        totalInventoryCost: Number(e.warehouseValue) || 0,
        lostItemsValue: Number(e.lostItemsValue) || 0,
        damageValue: Number(e.damageValue) || 0,
        lossesValue: Number(e.lossesValue) || 0,
        totalExpenses: Number(e.expenses) || 0,
        totalReturns: Number(e.returnsValue) || 0,
        totalNetProfit: e.profit != null ? Number(e.profit) || 0 : undefined,
      };
    }

    const staffSalesNet = employeesData.reduce((s, e) => s + (Number(e.totalSales) || 0), 0);
    const staffProfitSum = employeesData.reduce((s, e) => s + (Number(e.profit) || 0), 0);
    const staffExpenses = employeesData.reduce((s, e) => s + (Number(e.expenses) || 0), 0);
    const staffReturns = employeesData.reduce((s, e) => s + (Number(e.returnsValue) || 0), 0);
    const staffDebts = employeesData.reduce((s, e) => s + (Number(e.customerDebts) || 0), 0);

    const adminSales = Number(adminData.adminSales) || 0;
    const adminProfit = Number(adminData.adminProfit) || 0;
    const adminExp = Number(adminData.expensesCosts) || 0;
    const adminRet = Number(adminData.adminReturns) || 0;
    const adminDebts = Number(adminData.adminCustomerDebts) || 0;
    const purchaseCosts = Number(adminData.purchaseCosts) || 0;
    const invCost = inventoryItems.reduce(
      (s, i) => s + (Number(i.costPrice) || 0) * (Number(i.stock) || 0),
      0
    );

    if (canManageAccounting) {
      return {
        totalSales: adminSales + staffSalesNet,
        totalCustomerDebts: adminDebts + staffDebts,
        totalProductCosts: purchaseCosts,
        totalInventoryCost: invCost,
        lostItemsValue: Number(data?.overview?.lostItemsValue) || 0,
        damageValue: Number(data?.overview?.damageValue) || 0,
        lossesValue: Number(data?.overview?.lossesValue) || 0,
        totalExpenses: adminExp + staffExpenses,
        totalReturns: adminRet + staffReturns,
        totalNetProfit: adminProfit + staffProfitSum,
      };
    }

    const emps = employeesData;
    return {
      totalSales: emps.reduce((s, e) => s + (Number(e.totalSales) || 0), 0),
      totalCustomerDebts: emps.reduce((s, e) => s + (Number(e.customerDebts) || 0), 0),
      totalProductCosts: purchaseCosts,
      totalInventoryCost: invCost,
      lostItemsValue: Number(data?.overview?.lostItemsValue) || 0,
      damageValue: Number(data?.overview?.damageValue) || 0,
      lossesValue: Number(data?.overview?.lossesValue) || 0,
      totalExpenses: emps.reduce((s, e) => s + (Number(e.expenses) || 0), 0),
      totalReturns: emps.reduce((s, e) => s + (Number(e.returnsValue) || 0), 0),
      totalNetProfit: emps.reduce((s, e) => s + (Number(e.profit) || 0), 0),
    };
  }, [canManageAccounting, employeesData, adminData, inventoryItems, data?.overview?.lostItemsValue, data?.overview?.damageValue, data?.overview?.lossesValue]);

  const staffUi: UiAccount[] = useMemo(
    () =>
      employeesData.map((e) => ({
        id: e.id,
        name: e.name,
        role: t("موظف", "Employee"),
        customerDebts: e.customerDebts,
        warehouseValue: e.warehouseValue,
        lostItemsValue: e.lostItemsValue,
        damageValue: e.damageValue,
        lossesValue: e.lossesValue,
        netProfit: e.profit,
        ...ledgerToUi(e.ledger),
      })),
    [employeesData, t]
  );

  const allAccounts: UiAccount[] = useMemo(() => staffUi, [staffUi]);

  /** بطاقة إدارة النظام — نفس تفاصيل الموظفين (دفتر مبيعات/مصروفات/مرتجعات) */
  const adminUi: UiAccount | null = useMemo(() => {
    if (!canManageAccounting) return null;
    const adm = data?.admin;
    if (!adm?.ledger) return null;
    return {
      id: "__admin_account__",
      name: t("مبيعات الإدارة", "Admin sales"),
      role: t("مدير النظام — المخزون العام", "Administrator — main warehouse"),
      customerDebts: adm.adminCustomerDebts ?? 0,
      warehouseValue: adm.adminWarehouseValue ?? 0,
      lostItemsValue: adm.lostItemsValue,
      damageValue: adm.damageValue,
      lossesValue: adm.lossesValue,
      netProfit: adm.adminProfit,
      ...ledgerToUi(adm.ledger),
    };
  }, [canManageAccounting, data?.admin, t]);

  // بطاقة "جميع الموظفين": تجمع المبيعات والمصروفات والمرتجعات لكل الموظفين
  // في قيد واحد بصيغة مطابقة لبطاقة الموظف الفردية (نفس الأقسام القابلة للطي).
  const combinedStaffUi: UiAccount | null = useMemo(() => {
    if (!canManageAccounting) return null;
    if (staffUi.length === 0) return null;
    const mergedSales = staffUi.flatMap((a) =>
      a.sales.map((s) => ({ ...s, id: `${a.id}:${s.id}` }))
    );
    const mergedExpenses = staffUi.flatMap((a) =>
      a.expenses.map((e) => ({ ...e, id: `${a.id}:${e.id}` }))
    );
    const mergedReturns = staffUi.flatMap((a) =>
      a.returns.map((r) => ({ ...r, id: `${a.id}:${r.id}` }))
    );
    return {
      id: "__all_staff__",
      name: t("جميع الموظفين", "All staff"),
      role: t("ملخّص مجمّع", "Combined summary"),
      sales: mergedSales,
      expenses: mergedExpenses,
      returns: mergedReturns,
      customerDebts: staffUi.reduce((s, a) => s + (a.customerDebts || 0), 0),
      warehouseValue: staffUi.reduce((s, a) => s + (a.warehouseValue || 0), 0),
      lostItemsValue: staffUi.reduce((s, a) => s + (a.lostItemsValue || 0), 0),
      damageValue: staffUi.reduce((s, a) => s + (a.damageValue || 0), 0),
      lossesValue: staffUi.reduce((s, a) => s + (a.lossesValue || 0), 0),
      netProfit:
        staffUi.every((a) => a.netProfit != null)
          ? staffUi.reduce((s, a) => s + (a.netProfit || 0), 0)
          : undefined,
    };
  }, [staffUi, canManageAccounting, t]);

  const inventoryTotalValue = inventoryItems.reduce(
    (s, i) => s + inventoryValuationUnit(i) * i.stock,
    0
  );
  const inventoryTotalStock = inventoryItems.reduce((s, i) => s + i.stock, 0);

  const currency = t("د.أ", "JD");

  const dateRangeLabel = useMemo(() => {
    if (dateFrom && dateTo) return `${format(dateFrom, "yyyy/MM/dd")} - ${format(dateTo, "yyyy/MM/dd")}`;
    if (dateFrom) return `${t("من", "From")} ${format(dateFrom, "yyyy/MM/dd")}`;
    if (dateTo) return `${t("حتى", "To")} ${format(dateTo, "yyyy/MM/dd")}`;
    const labels: Record<string, string> = {
      today: t("اليوم", "Today"),
      thisWeek: t("هذا الأسبوع", "This week"),
      thisMonth: t("هذا الشهر", "This month"),
      thisYear: t("هذا العام", "This year"),
    };
    return labels[period] ?? t("الفترة", "Period");
  }, [dateFrom, dateTo, period, t]);

  const applyQuickFilter = (filter: string) => {
    setQuickFilter(filter);
    const now = new Date();
    switch (filter) {
      case "today":
        setPeriod("today");
        setDateFrom(startOfDay(now));
        setDateTo(endOfDay(now));
        break;
      case "week":
        setPeriod("thisWeek");
        setDateFrom(startOfWeek(now, { weekStartsOn: 6 }));
        setDateTo(endOfWeek(now, { weekStartsOn: 6 }));
        break;
      case "month":
        setPeriod("thisMonth");
        setDateFrom(startOfMonth(now));
        setDateTo(endOfMonth(now));
        break;
      case "all":
        setPeriod("thisYear");
        setDateFrom(undefined);
        setDateTo(undefined);
        break;
      default:
        break;
    }
  };

  const exportAccountsList = useMemo(() => {
    const list: UiAccount[] = [];
    if (adminUi) list.push(adminUi);
    list.push(...allAccounts);
    return list;
  }, [adminUi, allAccounts]);

  const exportEmployeeExcel = async (account: UiAccount) => {
    const isAr = language === "ar";
    const sheets = buildAccountingExportSheets({
      isAr,
      dateLabel: dateRangeLabel,
      overview,
      accounts: exportAccountsList,
      inventoryItems,
      currency,
      scopeAccount: account,
    });
    await exportExcelFile(
      sheets,
      `accounting-${account.id}-${isAr ? "محاسبة" : "accounting"}.xlsx`
    );
  };

  const exportFullAccountingExcel = async () => {
    const isAr = language === "ar";
    const sheets = buildAccountingExportSheets({
      isAr,
      dateLabel: dateRangeLabel,
      overview,
      accounts: exportAccountsList,
      inventoryItems,
      currency,
    });
    await exportExcelFile(
      sheets,
      `FLASHA-accounting-${format(new Date(), "yyyy-MM-dd")}.xlsx`
    );
  };

  const toggleSection = (empId: string, section: string) => {
    setExpandedSection((prev) => ({
      ...prev,
      [empId]: prev[empId] === section ? null : section,
    }));
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
        <p className="text-muted-foreground">{t("جاري التحميل...", "Loading...")}</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 p-6">
        <AlertCircle className="h-12 w-12 text-destructive" />
        <p className="text-destructive font-medium">{t("فشل التحميل", "Failed to load")}</p>
        <p className="text-sm text-muted-foreground text-center">{error instanceof Error ? error.message : ""}</p>
        <Button variant="outline" onClick={() => refetch()}>{t("إعادة المحاولة", "Retry")}</Button>
      </div>
    );
  }

  return (
    <div className="app-page-root space-y-4 sm:space-y-6 animate-fade-in max-w-6xl mx-auto px-2 sm:px-4">
      <div className="flex flex-col gap-3 sm:gap-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-3">
          <div className="p-2 sm:p-3 rounded-xl bg-primary/10 shrink-0">
            <Calculator className="h-5 w-5 sm:h-7 sm:w-7 text-primary" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl md:text-xl font-bold text-foreground">{t("المحاسبة والجرد", "Accounting & Inventory")}</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">{t("لوحة مالية شاملة", "Financial dashboard")}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 p-2 sm:p-3 rounded-xl bg-card border border-border/60">
          <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-muted-foreground">
            <Calendar size={14} />
            <span className="hidden sm:inline">{t("الفترة", "Period")}:</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {[
              { key: "all", label: t("الكل", "All") },
              { key: "today", label: t("اليوم", "Today") },
              { key: "week", label: t("أسبوع", "Week") },
              { key: "month", label: t("شهر", "Month") },
            ].map((f) => (
              <Button
                key={f.key}
                variant={quickFilter === f.key ? "default" : "outline"}
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => applyQuickFilter(f.key)}
              >
                {f.label}
              </Button>
            ))}
          </div>
          <Separator orientation="vertical" className="h-6 hidden sm:block" />
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className={cn("h-8 px-3 text-xs gap-1.5", !dateFrom && "text-muted-foreground")}>
                <Calendar size={14} />
                {dateFrom ? format(dateFrom, "yyyy/MM/dd") : t("من", "From")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <CalendarComponent mode="single" selected={dateFrom} onSelect={(d) => { setDateFrom(d); setQuickFilter("custom"); }} className="p-3" />
            </PopoverContent>
          </Popover>
          <span className="text-muted-foreground text-xs">→</span>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className={cn("h-8 px-3 text-xs gap-1.5", !dateTo && "text-muted-foreground")}>
                <Calendar size={14} />
                {dateTo ? format(dateTo, "yyyy/MM/dd") : t("إلى", "To")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <CalendarComponent mode="single" selected={dateTo} onSelect={(d) => { setDateTo(d); setQuickFilter("custom"); }} className="p-3" />
            </PopoverContent>
          </Popover>
          <Badge variant="outline" className="text-[10px] mr-auto">{dateRangeLabel}</Badge>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs shrink-0"
            onClick={() => void exportFullAccountingExcel()}
            title={t("تصدير تفصيلي لجميع الحسابات", "Detailed export for all accounts")}
          >
            <Download size={14} />
            {t("تصدير الكل", "Export all")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 md:gap-5">
        <SummaryCard icon={TrendingUp} iconBg="bg-green-500/10" iconClass="text-green-600 dark:text-green-400" title={t("إجمالي المبيعات", "Total sales")} value={overview.totalSales} hint={t("الموظفون + مبيعات الإدارة (صافٍ بعد المرتجعات)", "Staff + admin sales (net of returns)")} currency={currency} />
        <SummaryCard icon={CreditCard} iconBg="bg-destructive/10" iconClass="text-destructive" title={t("ذمم العملاء", "Customer debts")} value={overview.totalCustomerDebts} hint={t("تجميع الذمم", "Receivables total")} currency={currency} />
        <SummaryCard icon={ShoppingCart} iconBg="bg-amber-500/10" iconClass="text-amber-600 dark:text-amber-400" title={t("مشتريات المنتجات (تراكمي)", "Product purchases (cumulative)")} value={overview.totalProductCosts} hint={t("تكلفة إدخال المخزون", "Stock-in cost")} currency={currency} />
        <SummaryCard icon={Warehouse} iconBg="bg-blue-500/10" iconClass="text-blue-600 dark:text-blue-400" title={t("قيمة المخزون (تكلفة)", "Inventory value (cost)")} value={overview.totalInventoryCost} hint={t("تكلفة × كمية حالية", "Cost × qty on hand")} currency={currency} />
        <SummaryCard
          icon={TrendingDown}
          iconBg="bg-rose-500/10"
          iconClass="text-rose-600 dark:text-rose-400"
          title={t("المخاسر", "Losses")}
          value={overview.lossesValue ?? 0}
          hint={
            (overview.lossesValue ?? 0) > 0
              ? t(
                  `مفقودات ${fmt(overview.lostItemsValue ?? 0)} + إتلاف ${fmt(overview.damageValue ?? 0)} — تُخصم من الربح`,
                  `Lost ${fmt(overview.lostItemsValue ?? 0)} + damage ${fmt(overview.damageValue ?? 0)} — deducted from profit`
                )
              : t("مفقودات وإتلاف بسعر التكلفة", "Lost items & damage at cost price")
          }
          currency={currency}
        />
        <SummaryCard icon={Receipt} iconBg="bg-destructive/10" iconClass="text-destructive" title={t("إجمالي المصروفات", "Total expenses")} value={overview.totalExpenses} hint={t("مصروفات الموظفين", "Staff expenses")} currency={currency} />
        <SummaryCard icon={RotateCcw} iconBg="bg-amber-500/10" iconClass="text-amber-600 dark:text-amber-400" title={t("إجمالي المرتجعات", "Total returns")} value={overview.totalReturns} hint={t("بسعر البيع الفعلي", "At actual sale price")} currency={currency} />
        {overview.totalNetProfit != null && (
          <SummaryCard icon={Calculator} iconBg="bg-emerald-500/10" iconClass="text-emerald-600 dark:text-emerald-400" title={t("صافي الربح", "Net profit")} value={Number(overview.totalNetProfit) || 0} hint={t("بعد المرتجعات والمصروفات والمخاسر", "After returns, expenses & losses")} currency={currency} />
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="border-border/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-3 rounded-xl bg-primary/10">
              <Package size={22} className="text-primary" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t("قطع في المخزون", "Stock units")}</p>
              <p className="text-xl font-bold text-foreground">{fmt(inventoryTotalStock)}</p>
              <p className="text-[10px] text-muted-foreground">{t("\u0642\u064a\u0645\u0629 \u062a\u0642\u062f\u064a\u0631\u064a\u0629 (\u062a\u0643\u0644\u0641\u0629)", "Valuation at cost")}: {fmt(inventoryTotalValue)} {currency}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="border-border/60">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-3 rounded-xl bg-rose-500/10">
              <TrendingDown size={22} className="text-rose-600 dark:text-rose-400" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t("المخاسر (تكلفة)", "Losses (at cost)")}</p>
              <p className="text-xl font-bold text-rose-600 dark:text-rose-400">{fmt(overview.lossesValue ?? 0)} {currency}</p>
              <p className="text-[10px] text-muted-foreground">
                {t("مفقودات", "Lost")}: {fmt(overview.lostItemsValue ?? 0)} · {t("إتلاف", "Damage")}: {fmt(overview.damageValue ?? 0)} · {t("تُخصم من الربح", "Deducted from profit")}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div>
        {adminUi && (
          <div className="mb-6 space-y-3">
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
              <Shield size={20} className="text-violet-600 dark:text-violet-400" />
              {t("حساب الإدارة", "Admin account")}
            </h2>
            <EmployeeDetailCard
              key={adminUi.id}
              account={adminUi}
              currency={currency}
              t={t}
              expandedEmployee={expandedEmployee}
              expandedSection={expandedSection}
              setExpandedEmployee={setExpandedEmployee}
              toggleSection={toggleSection}
              onExportExcel={exportEmployeeExcel}
            />
          </div>
        )}
        <h2 className="text-lg font-bold text-foreground mb-3 flex items-center gap-2">
          <Users size={20} className="text-primary" />
          {t("حسابات الموظفين", "Staff accounts")}
          <Badge variant="outline" className="text-xs">{allAccounts.length}</Badge>
        </h2>
        <div className="space-y-3">
          {combinedStaffUi && (
            <EmployeeDetailCard
              key={combinedStaffUi.id}
              account={combinedStaffUi}
              isAggregate
              currency={currency}
              t={t}
              expandedEmployee={expandedEmployee}
              expandedSection={expandedSection}
              setExpandedEmployee={setExpandedEmployee}
              toggleSection={toggleSection}
              onExportExcel={exportEmployeeExcel}
            />
          )}
          {allAccounts.map((account) => (
            <EmployeeDetailCard
              key={account.id}
              account={account}
              currency={currency}
              t={t}
              expandedEmployee={expandedEmployee}
              expandedSection={expandedSection}
              setExpandedEmployee={setExpandedEmployee}
              toggleSection={toggleSection}
              onExportExcel={exportEmployeeExcel}
            />
          ))}
        </div>
      </div>

      <Card className="border-border/60">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Package size={18} className="text-primary" />
            {t("الجرد — المنتجات", "Inventory — products")}
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto -mx-4 md:mx-0 hidden md:block">
          <table className="w-full text-xs sm:text-sm">
            <thead>
              <tr className="bg-muted/40">
                <th className="text-right py-2 px-3">{t("المنتج", "Product")}</th>
                <th className="text-center py-2 px-3">{t("الكمية", "Qty")}</th>
                <th className="text-center py-2 px-3">{t("التكلفة", "Cost")}</th>
                <th className="text-center py-2 px-3">{t("\u0642\u064a\u0645\u0629 (\u062a\u0643\u0644\u0641\u0629)", "Cost value")}</th>
              </tr>
            </thead>
            <tbody>
              {inventoryItems.length === 0 ? (
                <tr>
                  <td colSpan={4} className="text-center py-8 text-muted-foreground">{t("لا بيانات", "No data")}</td>
                </tr>
              ) : (
                inventoryItems
                  .slice()
                  .sort((a, b) => a.name.localeCompare(b.name, "ar"))
                  .map((item) => {
                    const vu = inventoryValuationUnit(item);
                    return (
                      <tr key={item.id ?? item.name} className="border-t border-border/30">
                        <td className="py-2 px-3 font-medium">{item.name}</td>
                        <td className="py-2 px-3 text-center">{item.stock}</td>
                        <td className="py-2 px-3 text-center text-amber-600">{fmt(item.costPrice * item.stock)} {currency}</td>
                        <td className="py-2 px-3 text-center text-green-600">{fmt(vu * item.stock)} {currency}</td>
                      </tr>
                    );
                  })
              )}
            </tbody>
          </table>
        </CardContent>
        <CardContent className="md:hidden space-y-2 px-4 pb-4">
          {inventoryItems.length === 0 ? (
            <p className="text-center py-6 text-muted-foreground text-sm">{t("لا بيانات", "No data")}</p>
          ) : (
            inventoryItems
              .slice()
              .sort((a, b) => a.name.localeCompare(b.name, "ar"))
              .map((item) => {
                const vu = inventoryValuationUnit(item);
                return (
                  <div key={item.id ?? item.name} className="rounded-lg border border-border/50 p-3 space-y-2">
                    <p className="font-medium text-sm">{item.name}</p>
                    <div className="grid grid-cols-3 gap-2 text-xs text-center">
                      <div>
                        <p className="text-[10px] text-muted-foreground">{t("الكمية", "Qty")}</p>
                        <p className="font-semibold">{item.stock}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">{t("التكلفة", "Cost")}</p>
                        <p className="font-semibold text-amber-600">{fmt(item.costPrice)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">{t("القيمة", "Value")}</p>
                        <p className="font-semibold text-green-600">{fmt(vu * item.stock)}</p>
                      </div>
                    </div>
                  </div>
                );
              })
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SummaryCard({
  icon: Icon,
  iconBg,
  iconClass,
  title,
  value,
  hint,
  currency,
}: {
  icon: LucideIcon;
  iconBg: string;
  iconClass: string;
  title: string;
  value: number;
  hint: string;
  currency: string;
}) {
  return (
    <Card className="border-border/60 hover:shadow-md transition-shadow">
      <CardContent className="p-4 flex items-center gap-3">
        <div className={cn("p-3 rounded-xl shrink-0", iconBg)}>
          <Icon size={22} className={iconClass} />
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{title}</p>
          <p className="text-xl font-bold text-foreground truncate">
            {fmt(value)} <span className="text-sm font-normal text-muted-foreground">{currency}</span>
          </p>
          <p className="text-[10px] text-muted-foreground leading-tight">{hint}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function TypeMini({
  label,
  value,
  count,
  tone,
  currency,
}: {
  label: string;
  value: number;
  count: number;
  tone: "green" | "amber" | "blue" | "red";
  currency: string;
}) {
  const box =
    tone === "green"
      ? "bg-green-500/5 border-green-500/10"
      : tone === "amber"
        ? "bg-amber-500/5 border-amber-500/10"
        : tone === "blue"
          ? "bg-blue-500/5 border-blue-500/10"
          : "bg-destructive/5 border-destructive/10";
  const val =
    tone === "green"
      ? "text-green-600 dark:text-green-400"
      : tone === "amber"
        ? "text-amber-600 dark:text-amber-400"
        : tone === "blue"
          ? "text-blue-600 dark:text-blue-400"
          : "text-destructive";
  return (
    <div className={cn("p-2.5 rounded-lg border text-center", box)}>
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className={cn("font-bold text-sm", val)}>{fmt(value)} {currency}</p>
      <p className="text-[10px] text-muted-foreground">{count}</p>
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone,
  currency,
}: {
  label: string;
  value: number;
  tone: "green" | "red" | "amber" | "primary";
  currency: string;
}) {
  const box =
    tone === "green"
      ? "bg-green-500/5 border-green-500/10 text-green-600 dark:text-green-400"
      : tone === "red"
        ? "bg-destructive/5 border-destructive/10 text-destructive"
        : tone === "amber"
          ? "bg-amber-500/5 border-amber-500/10 text-amber-600 dark:text-amber-400"
          : "bg-primary/5 border-primary/10 text-primary";
  return (
    <div className={cn("p-2.5 rounded-lg border text-center", box)}>
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className="font-bold">{fmt(value)} {currency}</p>
    </div>
  );
}

function CollapsibleLedgerSection({
  children,
  accountId: _accountId,
  title,
  color,
  activeSection,
  sectionKey,
  onToggle,
  badge,
  total,
  currency,
}: {
  children: React.ReactNode;
  accountId: string;
  title: string;
  color: "green" | "destructive" | "amber";
  activeSection: string | null;
  sectionKey: string;
  onToggle: () => void;
  badge: string;
  total: number;
  currency: string;
}) {
  const open = activeSection === sectionKey;
  const bar =
    color === "green"
      ? "bg-green-500/5 hover:bg-green-500/10"
      : color === "destructive"
        ? "bg-destructive/5 hover:bg-destructive/10"
        : "bg-amber-500/5 hover:bg-amber-500/10";
  const totalCls =
    color === "green"
      ? "text-green-600 dark:text-green-400"
      : color === "destructive"
        ? "text-destructive"
        : "text-amber-600 dark:text-amber-400";
  return (
    <div className="rounded-xl border border-border/50 overflow-hidden">
      <button type="button" onClick={onToggle} className={cn("w-full flex items-center justify-between p-3 transition-colors gap-2", bar)}>
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          {color === "green" && <TrendingUp size={16} className="text-green-600 shrink-0" />}
          {color === "destructive" && <Receipt size={16} className="text-destructive shrink-0" />}
          {color === "amber" && <RotateCcw size={16} className="text-amber-600 shrink-0" />}
          <span className="font-semibold text-sm">{title}</span>
          <Badge variant="outline" className="text-[10px] shrink-0">{badge}</Badge>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={cn("font-bold", totalCls)}>{fmt(total)} {currency}</span>
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </div>
      </button>
      {open && <div className="p-3 space-y-3 bg-card">{children}</div>}
    </div>
  );
}
