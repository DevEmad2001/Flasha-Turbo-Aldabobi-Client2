import type { Sale } from "@/api/sales";
import { printApiSaleInvoice } from "@/lib/printSaleInvoice";

/** Thermal receipt after POS sale — same PNG image pipeline as all other print screens. */
export function printPosSaleReceipt(data: Sale, language: "ar" | "en"): void {
  printApiSaleInvoice(data as unknown as Record<string, unknown>, {
    language,
    employeeName: data.employeeName,
  });
}
