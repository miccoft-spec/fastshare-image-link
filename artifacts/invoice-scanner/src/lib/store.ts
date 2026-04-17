import { AnalyzedInvoice } from "@workspace/api-client-react";

class InvoiceStore {
  private _analyzedInvoice: AnalyzedInvoice | null = null;
  private _listeners: Set<() => void> = new Set();

  setAnalyzedInvoice(invoice: AnalyzedInvoice | null) {
    this._analyzedInvoice = invoice;
    this.notify();
  }

  getAnalyzedInvoice() {
    return this._analyzedInvoice;
  }

  subscribe(listener: () => void) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  private notify() {
    this._listeners.forEach((listener) => listener());
  }
}

export const invoiceStore = new InvoiceStore();
