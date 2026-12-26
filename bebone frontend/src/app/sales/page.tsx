"use client";
import { useState, useMemo, useEffect } from "react";
import AppShell from "@/components/AppShell";
import { StatusBadge, Modal } from "@/components/Ui";
import { useDB, addAudit, notify, queueSync, can, fmtUGX, newId } from "@/lib/store";
import { todayISO } from "@/lib/production";
import type { Order, OrderLine, ChaseEntry } from "@/lib/types";
import type { Dispatch, Customer, ProductCatalogue, VehicleRecord } from "@/lib/schema";

type Tab = "orders" | "dispatch" | "receivables" | "returns" | "catalogue";
const BRANCHES = ["Lira HQ","Kampala","Gulu","Arua","Mbale","Soroti","Export-KE","Export-SS"];
const PAGE = 15;

function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}
function ageDays(date: string) {
  return Math.max(0, Math.floor((Date.now() - new Date(`${date}T00:00:00`).getTime()) / 86400000));
}
function lineTotal(lines: OrderLine[]) {
  return lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
}
function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs text-slate-500">
      <span>{total} records · page {page} of {pages}</span>
      <div className="flex gap-1">
        <button disabled={page === 1} onClick={() => onPage(page - 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">‹</button>
        <button disabled={page === pages} onClick={() => onPage(page + 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">›</button>
      </div>
    </div>
  );
}

type OrderForm = {
  customer: string; customerPhone: string; branch: string;
  paymentType: Order["paymentType"]; creditDays: string;
  lines: OrderLine[]; notes: string;
};
type DispatchForm = { vehicle: string; driver: string; driverPhone: string; route: string; estimatedArrival: string; };
type PodForm = { podName: string; podPhone: string; podNote: string; gps: string; signature: string; partial: boolean; deliveredLines: OrderLine[]; };
type CustForm = { name: string; phone: string; branch: string; creditLimit: string; };
type ProdForm = { sku: string; product: string; unitPrice: string; };

export default function SalesPage() {
  const { db, update } = useDB();
  const role = db.session?.role || "";
  const r = role.toLowerCase();
  const canSell = can(role, "sales") || r.includes("finance") || r.includes("gm") || r.includes("executive");
  const canApprove = r.includes("finance") || r.includes("gm") || r.includes("executive") || r.includes("admin");
  // Pain point 1: branch manager can self-approve cash/mobile-money orders same-day
  const canSelfApprove = canSell && !canApprove;
  const today = todayISO();

  const products: ProductCatalogue[] = db.productCatalogue ?? [];
  const vehicles: VehicleRecord[] = db.vehicles ?? [];
  const customers: Customer[] = db.customers ?? [];
  const activeProducts = products.filter(p => p.active);
  const activeVehicles = vehicles.filter(v => v.active);

  const emptyLine = (): OrderLine => {
    const p = activeProducts[0] ?? { sku: "", product: "", unitPrice: 0 };
    return { sku: p.sku, product: p.product, qty: 1, unitPrice: p.unitPrice };
  };
  const emptyOrderForm = (): OrderForm => ({
    customer: "", customerPhone: "", branch: "Lira HQ",
    paymentType: "Cash", creditDays: "30", lines: [emptyLine()], notes: "",
  });
  const emptyDispatchForm = (): DispatchForm => ({
    vehicle: activeVehicles[0]?.label ?? "", driver: "", driverPhone: "", route: "", estimatedArrival: "",
  });

  // Pain point 2: chase log state
  const [tab, setTab] = useState<Tab>("orders");
  const [chaseOpen, setChaseOpen] = useState<string | null>(null);
  const [chaseNote, setChaseNote] = useState("");
  const [orderOpen, setOrderOpen] = useState(false);
  const [editOrder, setEditOrder] = useState<Order | null>(null);
  const [dispatchOpen, setDispatchOpen] = useState<string | null>(null);
  const [podOpen, setPodOpen] = useState<string | null>(null);
  const [returnOpen, setReturnOpen] = useState<string | null>(null);
  const [viewOrder, setViewOrder] = useState<Order | null>(null);
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [orderForm, setOrderForm] = useState<OrderForm>(emptyOrderForm());
  const [dispatchForm, setDispatchForm] = useState<DispatchForm>(emptyDispatchForm());
  const [podForm, setPodForm] = useState<PodForm>({ podName: "", podPhone: "", podNote: "", gps: "2.2499,32.9000", signature: "", partial: false, deliveredLines: [] });
  const [returnReason, setReturnReason] = useState("");
  const [search, setSearch] = useState("");
  const [dSearch, setDSearch] = useState("");
  const [rSearch, setRSearch] = useState("");
  const [retSearch, setRetSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [custOpen, setCustOpen] = useState(false);
  const [custForm, setCustForm] = useState<CustForm>({ name: "", phone: "", branch: "Lira HQ", creditLimit: "500000" });
  const [prodOpen, setProdOpen] = useState(false);
  const [prodForm, setProdForm] = useState<ProdForm>({ sku: "", product: "", unitPrice: "" });
  const [vehicleLabel, setVehicleLabel] = useState("");
  // fix #1 — separate state for typed new customer name
  const [newCustName, setNewCustName] = useState("");
  const [ordPage, setOrdPage] = useState(1);
  const [dspPage, setDspPage] = useState(1);
  const [recPage, setRecPage] = useState(1);
  const [retPage, setRetPage] = useState(1);

  // fix #10 — overdue detection via interval, not just mount
  useEffect(() => {
    const check = () => {
      const now = todayISO();
      const overdue = db.orders.filter(o =>
        o.dueDate && o.dueDate < now && !["Delivered","Cancelled","Overdue"].includes(o.status)
      );
      if (overdue.length) {
        update(d => {
          d.orders.forEach(o => {
            if (o.dueDate && o.dueDate < now && !["Delivered","Cancelled","Overdue"].includes(o.status)) {
              o.status = "Overdue";
              notify(d, "stock", `Order ${o.id} for ${o.customer} is overdue (due ${o.dueDate}).`, "high");
            }
          });
        });
      }
    };
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.orders]);

  // KPIs
  const totalRevenue = db.orders.filter(o => o.status === "Delivered").reduce((s, o) => s + o.total, 0);
  const outstanding = db.orders.filter(o => ["Dispatched","Overdue","Approved"].includes(o.status)).reduce((s, o) => s + o.total, 0);
  const overdueCount = db.orders.filter(o => o.status === "Overdue").length;
  const pendingCount = db.orders.filter(o => o.status === "Pending" || o.status === "Approved").length;

  // fix #8 — credit exposure per customer
  function customerExposure(name: string) {
    return db.orders
      .filter(o => o.customer === name && ["Pending","Approved","Dispatched","Overdue"].includes(o.status))
      .reduce((s, o) => s + o.total, 0);
  }

  // stock helpers
  function stockAvailable(lines: OrderLine[]) {
    return lines.every(line => {
      const item = db.stock.find(s => s.sku === line.sku);
      return item && (item.onHand - item.reserved) >= line.qty;
    });
  }
  function reserveStock(d: typeof db, lines: OrderLine[]) {
    lines.forEach(line => {
      const item = d.stock.find(s => s.sku === line.sku);
      if (item) item.reserved = (item.reserved || 0) + line.qty;
    });
  }
  // fix #4 — stock floor: prevent negative reserved
  function releaseStock(d: typeof db, lines: OrderLine[]) {
    lines.forEach(line => {
      const item = d.stock.find(s => s.sku === line.sku);
      if (item) item.reserved = Math.max(0, (item.reserved || 0) - line.qty);
    });
  }
  function deductStock(d: typeof db, lines: OrderLine[]) {
    lines.forEach(line => {
      const item = d.stock.find(s => s.sku === line.sku);
      if (item) {
        item.reserved = Math.max(0, (item.reserved || 0) - line.qty);
        item.onHand = Math.max(0, item.onHand - line.qty);
      }
    });
  }

  // order line helpers
  const setLine = (i: number, field: keyof OrderLine, val: string | number) => {
    setOrderForm(f => {
      const lines = [...f.lines];
      if (field === "sku") {
        const p = activeProducts.find(p => p.sku === val) ?? activeProducts[0];
        lines[i] = { ...lines[i], sku: p.sku, product: p.product, unitPrice: p.unitPrice };
      } else if (field === "qty" || field === "unitPrice") {
        lines[i] = { ...lines[i], [field]: Math.max(1, Number(val) || 1) };
      }
      return { ...f, lines };
    });
  };
  const addLine = () => setOrderForm(f => ({ ...f, lines: [...f.lines, emptyLine()] }));
  const removeLine = (i: number) => setOrderForm(f => ({ ...f, lines: f.lines.filter((_, idx) => idx !== i) }));

  // partial delivery line helper
  const setPodLine = (i: number, qty: number) => {
    setPodForm(f => {
      const dl = [...f.deliveredLines];
      dl[i] = { ...dl[i], qty: Math.max(0, qty) };
      return { ...f, deliveredLines: dl };
    });
  };

  const submitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSell) { alert("Sales/Finance/GM role required."); return; }
    // fix #1 — resolve __new__ to typed name
    const resolvedCustomer = orderForm.customer === "__new__" ? newCustName.trim() : orderForm.customer.trim();
    if (!resolvedCustomer) { alert("Enter customer name."); return; }
    // fix #2 — guard blank SKU
    if (!orderForm.lines.length) { alert("Add at least one product line."); return; }
    if (orderForm.lines.some(l => !l.sku)) { alert("All order lines must have a product selected."); return; }
    // fix #3 — clamp credit days to minimum 1
    const creditDaysNum = Math.max(1, Number(orderForm.creditDays) || 30);
    const total = lineTotal(orderForm.lines);
    if (orderForm.paymentType === "Credit") {
      const cust = customers.find(c => c.name.toLowerCase() === resolvedCustomer.toLowerCase());
      if (cust && cust.creditLimit > 0) {
        const exposure = customerExposure(cust.name) + total;
        if (exposure > cust.creditLimit) {
          if (!confirm(`Credit limit exceeded for ${cust.name}.\nLimit: ${fmtUGX(cust.creditLimit)}\nExposure after this order: ${fmtUGX(exposure)}\nProceed anyway?`)) return;
        }
      }
    }
    const id = newId("SO", db.orders.map(o => o.id));
    const dueDate = orderForm.paymentType === "Credit" ? addDays(today, creditDaysNum) : undefined;
    const isCashOrder = orderForm.paymentType === "Cash" || orderForm.paymentType === "Mobile Money";
    const autoApprove = isCashOrder && canSell && stockAvailable(orderForm.lines);
    const order: Order = {
      id, customer: resolvedCustomer, customerPhone: orderForm.customerPhone.trim(),
      branch: orderForm.branch, paymentType: orderForm.paymentType,
      creditDays: orderForm.paymentType === "Credit" ? creditDaysNum : undefined,
      dueDate, lines: [...orderForm.lines], items: orderForm.lines.length,
      total, status: autoApprove ? "Approved" : "Pending", date: today,
      notes: orderForm.notes.trim(), createdBy: db.session?.name,
    };
    update(d => {
      d.orders.unshift(order);
      const existing = d.customers.find(c => c.name.toLowerCase() === order.customer.toLowerCase());
      if (!existing) {
        d.customers.push({ id: newId("CUST", d.customers.map(c => c.id)), name: order.customer, phone: order.customerPhone, branch: order.branch, creditLimit: 0, createdAt: today });
      }
      if (autoApprove) reserveStock(d, order.lines);
      addAudit(d, "CREATE", `Order ${id}`, `${order.customer} · ${order.branch} · ${fmtUGX(total)} · ${order.paymentType}${autoApprove ? " · auto-approved" : ""}`);
      queueSync(d, "Order", `${id} created for ${order.customer}`, { id });
      notify(d, "stock", autoApprove
        ? `Order ${id} from ${order.customer} (${fmtUGX(total)}) auto-approved — ready to dispatch.`
        : `New credit order ${id} from ${order.customer} (${fmtUGX(total)}) pending Finance approval.`,
        autoApprove ? "low" : "medium");
    });
    setOrderOpen(false);
    setOrderForm(emptyOrderForm());
    setNewCustName("");
  };

  // fix #2 — edit order before approval
  const openEdit = (o: Order) => {
    setEditOrder(o);
    setOrderForm({ customer: o.customer, customerPhone: o.customerPhone ?? "", branch: o.branch, paymentType: o.paymentType, creditDays: String(o.creditDays ?? 30), lines: [...o.lines], notes: o.notes ?? "" });
  };
  const saveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editOrder) return;
    const total = lineTotal(orderForm.lines);
    // fix #3 — clamp credit days
    const creditDaysNum = Math.max(1, Number(orderForm.creditDays) || 30);
    const dueDate = orderForm.paymentType === "Credit" ? addDays(today, creditDaysNum) : undefined;
    update(d => {
      const o = d.orders.find(x => x.id === editOrder.id);
      if (!o) return;
      o.customer = orderForm.customer.trim();
      o.customerPhone = orderForm.customerPhone.trim();
      o.branch = orderForm.branch;
      o.paymentType = orderForm.paymentType;
      o.creditDays = orderForm.paymentType === "Credit" ? creditDaysNum : undefined;
      o.dueDate = dueDate;
      o.lines = [...orderForm.lines];
      o.items = orderForm.lines.length;
      o.total = total;
      o.notes = orderForm.notes.trim();
      addAudit(d, "EDIT", `Order ${editOrder.id}`, `Edited by ${d.session?.name}`);
    });
    setEditOrder(null);
    setOrderForm(emptyOrderForm());
  };

  const approveOrder = (id: string) => {
    if (!canApprove && !canSelfApprove) { alert("Finance/GM role required to approve credit orders."); return; }
    const o = db.orders.find(x => x.id === id);
    if (!o) return;
    // fix #4 — hard block zero-stock approval for credit orders
    if (o.paymentType === "Credit" && !stockAvailable(o.lines)) {
      if (!confirm("Insufficient finished goods stock for this order. Approve anyway?")) return;
    }
    update(d => {
      const order = d.orders.find(x => x.id === id);
      if (!order) return;
      order.status = "Approved";
      reserveStock(d, order.lines);
      addAudit(d, "APPROVE", `Order ${id}`, `Approved by ${d.session?.name} · stock reserved`);
      notify(d, "stock", `Order ${id} approved. Stock reserved for ${order.customer}.`, "low");
    });
  };

  // fix #3 — flag trusted uses structured trusted field, not notes string
  const flagTrusted = (id: string) => {
    update(d => {
      const o = d.orders.find(x => x.id === id);
      if (!o) return;
      o.trusted = true;
      addAudit(d, "FLAG", `Order ${id}`, `Flagged as trusted customer by ${d.session?.name}`);
      notify(d, "stock", `Order ${id} flagged as trusted — Finance review requested.`, "medium");
    });
  };

  const cancelOrder = (id: string) => {
    if (!confirm(`Cancel order ${id}?`)) return;
    update(d => {
      const o = d.orders.find(x => x.id === id);
      if (!o) return;
      if (o.status === "Approved") releaseStock(d, o.lines);
      o.status = "Cancelled";
      addAudit(d, "CANCEL", `Order ${id}`, `Cancelled by ${d.session?.name}`);
    });
  };

  const submitDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSell) { alert("Sales/Finance/GM role required."); return; }
    // fix #7 — vehicle required
    if (!dispatchForm.vehicle.trim()) { alert("Select or add a vehicle before dispatching."); return; }
    const orderId = dispatchOpen!;
    const o = db.orders.find(x => x.id === orderId);
    if (!o) return;
    if (!dispatchForm.driver.trim()) { alert("Enter driver name."); return; }
    const dspId = newId("DSP", db.dispatches.map(d => d.id));
    const dispatchedAt = new Date().toLocaleString();
    update(d => {
      const order = d.orders.find(x => x.id === orderId);
      if (!order) return;
      order.status = "Dispatched";
      deductStock(d, order.lines);
      const dsp: Dispatch = {
        id: dspId, orderId, customer: order.customer, customerPhone: order.customerPhone,
        branch: order.branch, lines: [...order.lines], total: order.total,
        status: "Dispatched", vehicle: dispatchForm.vehicle,
        driver: dispatchForm.driver.trim(), driverPhone: dispatchForm.driverPhone.trim(),
        route: dispatchForm.route.trim(), dispatchedAt,
        estimatedArrival: dispatchForm.estimatedArrival, stockReserved: true,
      };
      d.dispatches.unshift(dsp);
      addAudit(d, "DISPATCH", `Dispatch ${dspId}`, `Order ${orderId} → ${order.customer} via ${dispatchForm.vehicle} · Driver: ${dispatchForm.driver}`);
      queueSync(d, "Dispatch", `${dspId} dispatched for ${orderId}`, dsp);
      notify(d, "stock", `Dispatch ${dspId}: ${order.customer} · ${dispatchForm.vehicle} · Driver ${dispatchForm.driver}.`, "low");
    });
    setDispatchOpen(null);
    setDispatchForm(emptyDispatchForm());
  };

  // fix #4 — partial delivery in PoD
  const submitPoD = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSell) { alert("Sales/Finance/GM role required."); return; }
    if (!podForm.podName.trim()) { alert("Enter receiver name."); return; }
    if (!podForm.signature.trim()) { alert("Receiver signature required."); return; }
    const podTime = new Date().toLocaleString();
    const isPartial = podForm.partial && podForm.deliveredLines.some(l => l.qty > 0);
    update(d => {
      const dsp = d.dispatches.find(x => x.id === podOpen);
      if (!dsp) return;
      const deliveredLines = isPartial ? podForm.deliveredLines.filter(l => l.qty > 0) : dsp.lines;
      dsp.status = isPartial ? "Partial" : "Delivered";
      dsp.deliveredLines = deliveredLines;
      dsp.podName = podForm.podName.trim();
      dsp.podPhone = podForm.podPhone.trim();
      dsp.podNote = podForm.podNote.trim();
      dsp.gps = podForm.gps.trim();
      dsp.signature = podForm.signature.trim();
      dsp.podTime = podTime;
      const order = d.orders.find(x => x.id === dsp.orderId);
      if (order) order.status = isPartial ? "Dispatched" : "Delivered";
      if (isPartial) {
        dsp.lines.forEach(line => {
          const delivered = deliveredLines.find(l => l.sku === line.sku)?.qty || 0;
          const undelivered = Math.max(0, line.qty - delivered);
          const item = d.stock.find(s => s.sku === line.sku);
          if (item && undelivered > 0) item.onHand += undelivered;
        });
      }
      addAudit(d, "POD", `Dispatch ${dsp.id}`, `${isPartial ? "Partial delivery" : "Delivered"} to ${dsp.customer} · Received by ${podForm.podName}`);
      queueSync(d, "PoD", `PoD captured for ${dsp.id}`, { id: dsp.id });
      notify(d, "sync", `PoD confirmed: ${dsp.id} ${isPartial ? "partially" : "fully"} delivered to ${dsp.customer}.`, "low");
    });
    setPodOpen(null);
    setPodForm({ podName: "", podPhone: "", podNote: "", gps: "2.2499,32.9000", signature: "", partial: false, deliveredLines: [] });
  };

  const submitReturn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnReason.trim()) { alert("Enter return reason."); return; }
    update(d => {
      const dsp = d.dispatches.find(x => x.id === returnOpen);
      if (!dsp) return;
      dsp.status = "Returned";
      dsp.returnReason = returnReason.trim();
      (dsp.deliveredLines ?? dsp.lines).forEach(line => {
        const item = d.stock.find(s => s.sku === line.sku);
        if (item) item.onHand += line.qty;
      });
      const order = d.orders.find(x => x.id === dsp.orderId);
      if (order) order.status = "Cancelled";
      addAudit(d, "RETURN", `Dispatch ${dsp.id}`, `Returned: ${returnReason} · stock restored`);
      notify(d, "stock", `Dispatch ${dsp.id} returned by ${dsp.customer}: ${returnReason}. Stock restored.`, "high");
    });
    setReturnOpen(null);
    setReturnReason("");
  };

  // Pain point 4: credit collections require Finance; cash collections are fine for branch manager
  const recordCollection = (id: string) => {
    const o = db.orders.find(x => x.id === id);
    if (!o) return;
    if (o.paymentType === "Credit" && !canApprove) {
      alert(`Credit collection for ${o.customer} must be confirmed by Finance/GM.\nUse \"Flag Trusted\" to notify Finance, or ask Finance to record this collection.`);
      return;
    }
    if (!db.dispatches.some(dsp => dsp.orderId === id && (dsp.status === "Delivered" || dsp.status === "Partial"))) {
      alert("Capture Proof of Delivery before recording collection.");
      return;
    }
    if (!confirm(`Confirm payment collection for order ${id}?\nCustomer: ${o.customer}\nAmount: ${fmtUGX(o.total)}\n\nThis will mark the order as Delivered.`)) return;
    update(d => {
      const ord = d.orders.find(x => x.id === id);
      if (!ord) return;
      ord.status = "Delivered";
      addAudit(d, "COLLECTION", `Order ${id}`, `Payment collected · ${fmtUGX(ord.total)} · by ${d.session?.name}`);
      notify(d, "payout", `Collection recorded for ${id}: ${fmtUGX(ord.total)}.`, "low");
    });
  };

  // fix #8 — structured chase log
  const submitChase = () => {
    if (!chaseOpen) return;
    const note = chaseNote.trim() || "Follow-up call made";
    update(d => {
      const o = d.orders.find(x => x.id === chaseOpen);
      if (!o) return;
      const entry: ChaseEntry = { date: new Date().toISOString(), by: d.session?.name || "System", note };
      if (!o.chaseLog) o.chaseLog = [];
      o.chaseLog.unshift(entry);
      addAudit(d, "CHASE", `Order ${chaseOpen}`, note);
      notify(d, "payout", `Chase logged for ${chaseOpen} — ${o.customer}: ${note}`, "medium");
    });
    setChaseOpen(null);
    setChaseNote("");
  };

  // fix #3 — add product to catalogue
  const addProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodForm.sku.trim() || !prodForm.product.trim() || !prodForm.unitPrice) { alert("Fill all product fields."); return; }
    update(d => {
      d.productCatalogue.push({ sku: prodForm.sku.trim().toUpperCase(), product: prodForm.product.trim(), unitPrice: Number(prodForm.unitPrice), active: true });
      addAudit(d, "CREATE", `Product ${prodForm.sku}`, `Added to catalogue by ${d.session?.name}`);
    });
    setProdForm({ sku: "", product: "", unitPrice: "" });
    setProdOpen(false);
  };
  const toggleProduct = (sku: string) => {
    update(d => {
      const p = d.productCatalogue.find(x => x.sku === sku);
      if (p) p.active = !p.active;
    });
  };
  const addVehicle = () => {
    if (!vehicleLabel.trim()) return;
    update(d => {
      d.vehicles.push({ id: newId("V", d.vehicles.map(v => v.id)), label: vehicleLabel.trim(), active: true });
    });
    setVehicleLabel("");
  };
  const toggleVehicle = (id: string) => {
    update(d => {
      const v = d.vehicles.find(x => x.id === id);
      if (v) v.active = !v.active;
    });
  };
  const addCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!custForm.name.trim()) { alert("Enter customer name."); return; }
    const snapshot = { ...custForm };
    update(d => {
      const exists = d.customers.find(c => c.name.toLowerCase() === snapshot.name.trim().toLowerCase());
      if (exists) { return; }
      d.customers.push({ id: newId("CUST", d.customers.map(c => c.id)), name: snapshot.name.trim(), phone: snapshot.phone.trim(), branch: snapshot.branch, creditLimit: Number(snapshot.creditLimit) || 0, createdAt: today });
      addAudit(d, "CREATE", `Customer ${snapshot.name}`, `Registered by ${d.session?.name}`);
    });
    setCustForm({ name: "", phone: "", branch: "Lira HQ", creditLimit: "500000" });
    setCustOpen(false);
    setTab("catalogue");
  };

  // filtered + paged data
  const filteredOrders = useMemo(() => db.orders.filter(o => {
    const q = search.toLowerCase();
    const matchSearch = !q || o.id.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q) || o.branch.toLowerCase().includes(q);
    const matchStatus = statusFilter === "All" || o.status === statusFilter;
    return matchSearch && matchStatus;
  }), [db.orders, search, statusFilter]);
  const pagedOrders = filteredOrders.slice((ordPage - 1) * PAGE, ordPage * PAGE);

  const filteredDispatches = useMemo(() => db.dispatches.filter(d => {
    const q = dSearch.toLowerCase();
    return !q || d.id.toLowerCase().includes(q) || d.customer.toLowerCase().includes(q) || (d.driver ?? "").toLowerCase().includes(q);
  }), [db.dispatches, dSearch]);
  const pagedDispatches = filteredDispatches.slice((dspPage - 1) * PAGE, dspPage * PAGE);

  const receivables = useMemo(() => db.orders.filter(o => ["Dispatched","Overdue","Approved"].includes(o.status)), [db.orders]);
  const filteredReceivables = useMemo(() => receivables.filter(o => {
    const q = rSearch.toLowerCase();
    return !q || o.id.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q);
  }), [receivables, rSearch]);
  const pagedReceivables = filteredReceivables.slice((recPage - 1) * PAGE, recPage * PAGE);
  const totalReceivables = receivables.reduce((s, o) => s + o.total, 0);

  const returnedDispatches = useMemo(() => db.dispatches.filter(d => d.status === "Returned"), [db.dispatches]);
  const filteredReturns = useMemo(() => returnedDispatches.filter(d => {
    const q = retSearch.toLowerCase();
    return !q || d.id.toLowerCase().includes(q) || d.customer.toLowerCase().includes(q);
  }), [returnedDispatches, retSearch]);
  const pagedReturns = filteredReturns.slice((retPage - 1) * PAGE, retPage * PAGE);

  // fix #10 — aging buckets for receivables
  const agingBuckets = useMemo(() => {
    const b = { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
    receivables.forEach(o => {
      const age = ageDays(o.date);
      if (age <= 30) b["0-30"] += o.total;
      else if (age <= 60) b["31-60"] += o.total;
      else if (age <= 90) b["61-90"] += o.total;
      else b["90+"] += o.total;
    });
    return b;
  }, [receivables]);

  const exportReceivablesCSV = () => {
    if (!canApprove) { alert("Finance/GM role required to export receivables."); return; }
    const rows = [
      ["Order","Customer","Phone","Branch","Type","Total","Due Date","Age (days)","Status"],
      ...receivables.map(o => [o.id, o.customer, o.customerPhone, o.branch, o.paymentType, String(o.total), o.dueDate || "", String(ageDays(o.date)), o.status]),
    ];
    const csv = rows.map(r => r.map(c => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `receivables-${today}.csv`;
    a.click();
  };

  const TABS: { key: Tab; label: string }[] = [
    { key: "orders",      label: `Orders (${db.orders.filter(o => o.status !== "Delivered" && o.status !== "Cancelled").length})` },
    { key: "dispatch",    label: `Dispatch (${db.dispatches.filter(d => d.status === "Dispatched").length} active)` },
    { key: "receivables", label: `Receivables (${receivables.length})` },
    { key: "returns",     label: `Returns (${returnedDispatches.length})` },
    { key: "catalogue",   label: "Catalogue" },
  ];

  return (
    <AppShell title="Sales & Dispatch" action={
      canSell ? (
        <div className="flex gap-2">
          <button className="btn-ghost text-sm" onClick={() => setCustOpen(true)}>+ Customer</button>
          <button className="btn-primary" onClick={() => setOrderOpen(true)}>+ New Order</button>
        </div>
      ) : undefined
    }>
      {/* Pain point 3: trusted credit orders banner for Finance */}
      {canApprove && (() => {
        const trusted = db.orders.filter(o => o.status === "Pending" && o.trusted);
        if (!trusted.length) return null;
        return (
          <div className="mb-4 rounded-xl bg-blue-50 border border-blue-200 px-4 py-3">
            <p className="text-blue-800 font-semibold text-sm mb-2">⚡ {trusted.length} credit order{trusted.length > 1 ? "s" : ""} flagged as Trusted Customer — awaiting your approval</p>
            <div className="flex flex-wrap gap-2">
              {trusted.map(o => (
                <button key={o.id} onClick={() => approveOrder(o.id)}
                  className="text-xs bg-blue-100 text-blue-800 rounded-full px-3 py-1 font-medium hover:bg-blue-200">
                  {o.id} · {o.customer} · {fmtUGX(o.total)} → Approve
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        {[
          { label: "Revenue (Delivered)", value: fmtUGX(totalRevenue), tone: "good" },
          { label: "Outstanding",         value: fmtUGX(outstanding),  tone: outstanding > 0 ? "warn" : "good" },
          { label: "Pending / Approved",  value: String(pendingCount),  tone: pendingCount > 0 ? "warn" : "good" },
          { label: "Overdue Orders",      value: String(overdueCount),  tone: overdueCount > 0 ? "bad" : "good" },
        ].map(k => (
          <div key={k.label} className="card p-4">
            <p className="text-xs text-slate-500 font-medium">{k.label}</p>
            <p className={`mt-1 text-xl font-bold ${k.tone === "bad" ? "text-red-700" : k.tone === "warn" ? "text-amber-700" : "text-slate-800"}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 mb-5">
        {TABS.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-3 py-2 text-sm font-semibold border-b-2 -mb-px whitespace-nowrap ${tab === t.key ? "border-amber-700 text-amber-800" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ── ORDERS TAB ── */}
      {tab === "orders" && (
        <div className="card">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3">
            <input className="input flex-1" placeholder="Search order, customer, branch…" value={search} onChange={e => { setSearch(e.target.value); setOrdPage(1); }} />
            <select className="input w-full sm:w-40" value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setOrdPage(1); }}>
              {["All","Pending","Approved","Dispatched","Delivered","Overdue","Cancelled"].map(s => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Order</th><th>Date</th><th>Customer</th><th className="hidden md:table-cell">Branch</th><th className="hidden sm:table-cell">Type</th><th>Total</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {pagedOrders.map(o => (
                  <tr key={o.id}>
                    <td><button className="font-medium text-amber-700 hover:underline" onClick={() => setViewOrder(o)}>{o.id}</button></td>
                    <td className="text-xs">{o.date}</td>
                    <td>
                      <div className="font-medium text-slate-800">{o.customer}</div>
                      <div className="text-[11px] text-slate-500">{o.customerPhone}</div>
                    </td>
                    <td className="hidden md:table-cell">{o.branch}</td>
                    <td className="hidden sm:table-cell"><StatusBadge status={o.paymentType} /></td>
                    <td className="font-medium">{fmtUGX(o.total)}</td>
                    <td><StatusBadge status={o.status} /></td>
                    <td>
                      <div className="flex flex-wrap gap-x-2 gap-y-1">
                        {/* fix #9 — single Approve button, mutually exclusive between canApprove and canSelfApprove */}
                        {o.status === "Pending" && (canApprove || (canSelfApprove && (o.paymentType === "Cash" || o.paymentType === "Mobile Money"))) && (
                          <button className="text-xs text-green-700 font-semibold" onClick={() => approveOrder(o.id)}>Approve</button>
                        )}
                        {canSell && !canApprove && o.status === "Pending" && o.paymentType === "Credit" && !o.trusted && <button className="text-xs text-blue-600 font-semibold" onClick={() => flagTrusted(o.id)}>Flag Trusted</button>}
                        {canSell && o.status === "Pending" && <button className="text-xs text-blue-600 font-semibold" onClick={() => openEdit(o)}>Edit</button>}
                        {canSell && o.status === "Approved" && <button className="text-xs text-amber-700 font-semibold" onClick={() => { setDispatchOpen(o.id); setDispatchForm(emptyDispatchForm()); }}>Dispatch</button>}
                        {(o.status === "Pending" || o.status === "Approved") && canSell && <button className="text-xs text-red-600 font-semibold" onClick={() => cancelOrder(o.id)}>Cancel</button>}
                        <button className="text-xs text-slate-500 font-semibold" onClick={() => setPrintOrder(o)}>Print</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!pagedOrders.length && <tr><td colSpan={8} className="text-center text-slate-500 py-8">No orders found.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager page={ordPage} total={filteredOrders.length} onPage={setOrdPage} />
        </div>
      )}

      {/* ── DISPATCH TAB ── */}
      {tab === "dispatch" && (
        <div className="card">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
            <div>
              <h3 className="font-semibold text-slate-800">Active & Completed Dispatches</h3>
              <p className="text-xs text-slate-500">Capture Proof of Delivery once goods are received by customer.</p>
            </div>
            <input className="input sm:ml-auto sm:w-56" placeholder="Search dispatch, customer…" value={dSearch} onChange={e => { setDSearch(e.target.value); setDspPage(1); }} />
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Dispatch</th><th>Order</th><th>Customer</th><th className="hidden md:table-cell">Vehicle / Driver</th><th className="hidden sm:table-cell">Dispatched</th><th>Status</th><th>PoD</th><th>Actions</th></tr></thead>
              <tbody>
                {pagedDispatches.map(d => (
                  <tr key={d.id}>
                    <td className="font-mono text-xs font-medium text-slate-800">{d.id}</td>
                    <td className="text-xs">{d.orderId}</td>
                    <td>
                      <div className="font-medium text-slate-800">{d.customer}</div>
                      <div className="text-[11px] text-slate-500">{d.branch}</div>
                    </td>
                    <td className="hidden md:table-cell text-xs">
                      <div>{d.vehicle}</div>
                      <div className="text-slate-500">{d.driver}{d.driverPhone ? ` · ${d.driverPhone}` : ""}</div>
                    </td>
                    <td className="hidden sm:table-cell text-xs">{d.dispatchedAt}</td>
                    <td><StatusBadge status={d.status} /></td>
                    <td className="text-xs">
                      {d.podName ? (
                        <div>
                          <div className="font-medium text-green-700">{d.podName}</div>
                          <div className="text-slate-500">{d.podTime}</div>
                        </div>
                      ) : <span className="text-slate-400">—</span>}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-x-2 gap-y-1">
                        {canSell && (d.status === "Dispatched" || d.status === "Partial") && (
                          <button className="text-xs text-green-700 font-semibold" onClick={() => {
                            setPodOpen(d.id);
                            setPodForm({ podName: "", podPhone: "", podNote: "", gps: "2.2499,32.9000", signature: "", partial: false, deliveredLines: d.lines.map(l => ({ ...l })) });
                          }}>Capture PoD</button>
                        )}
                        {canSell && (d.status === "Dispatched" || d.status === "Partial") && <button className="text-xs text-red-600 font-semibold" onClick={() => { setReturnOpen(d.id); setReturnReason(""); }}>Return</button>}
                      </div>
                    </td>
                  </tr>
                ))}
                {!pagedDispatches.length && <tr><td colSpan={8} className="text-center text-slate-500 py-8">No dispatches yet.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager page={dspPage} total={filteredDispatches.length} onPage={setDspPage} />
        </div>
      )}

      {/* ── RECEIVABLES TAB ── */}
      {tab === "receivables" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="card p-4"><p className="text-xs text-slate-500">Total Outstanding</p><p className="text-xl font-bold text-amber-700 mt-1">{fmtUGX(totalReceivables)}</p></div>
            <div className="card p-4"><p className="text-xs text-slate-500">Overdue Amount</p><p className="text-xl font-bold text-red-700 mt-1">{fmtUGX(receivables.filter(o => o.status === "Overdue").reduce((s, o) => s + o.total, 0))}</p></div>
            <div className="card p-4"><p className="text-xs text-slate-500">Avg Age (days)</p><p className="text-xl font-bold text-slate-800 mt-1">{receivables.length ? Math.round(receivables.reduce((s, o) => s + ageDays(o.date), 0) / receivables.length) : 0}</p></div>
            <div className="card p-4"><p className="text-xs text-slate-500">Count</p><p className="text-xl font-bold text-slate-800 mt-1">{receivables.length}</p></div>
          </div>
          {/* fix #10 — aging buckets */}
          <div className="card p-4">
            <p className="text-xs font-semibold text-slate-500 uppercase mb-3">Aging Buckets</p>
            <div className="grid grid-cols-4 gap-3">
              {(["0-30","31-60","61-90","90+"] as const).map(b => (
                <div key={b} className={`rounded-lg p-3 border ${b === "90+" ? "bg-red-50 border-red-200" : b === "61-90" ? "bg-amber-50 border-amber-200" : b === "31-60" ? "bg-yellow-50 border-yellow-200" : "bg-green-50 border-green-200"}`}>
                  <p className="text-xs font-semibold text-slate-600">{b} days</p>
                  <p className={`text-sm font-bold mt-1 ${b === "90+" ? "text-red-700" : b === "61-90" ? "text-amber-700" : b === "31-60" ? "text-yellow-700" : "text-green-700"}`}>{fmtUGX(agingBuckets[b])}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
              <div><h3 className="font-semibold text-slate-800">Receivables Aging</h3><p className="text-xs text-slate-500">Credit and dispatched orders pending collection.</p></div>
              <div className="sm:ml-auto flex gap-2">
                <input className="input sm:w-56" placeholder="Search order, customer…" value={rSearch} onChange={e => { setRSearch(e.target.value); setRecPage(1); }} />
                {/* fix #10 — CSV export */}
                {canApprove && <button className="btn-secondary text-sm whitespace-nowrap" onClick={exportReceivablesCSV}>Export CSV</button>}
              </div>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Order</th><th>Customer</th><th className="hidden sm:table-cell">Branch</th><th>Amount</th><th className="hidden md:table-cell">Type</th><th>Due Date</th><th>Age</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {pagedReceivables.map(o => {
                    const age = ageDays(o.date);
                    const overdue = o.status === "Overdue";
                    return (
                      <tr key={o.id}>
                        <td className="font-medium text-slate-800">{o.id}</td>
                        <td><div>{o.customer}</div><div className="text-[11px] text-slate-500">{o.customerPhone}</div></td>
                        <td className="hidden sm:table-cell">{o.branch}</td>
                        <td className="font-medium">{fmtUGX(o.total)}</td>
                        <td className="hidden md:table-cell"><StatusBadge status={o.paymentType} /></td>
                        <td className="text-xs">{o.dueDate || "—"}</td>
                        <td className={`font-semibold text-sm ${overdue ? "text-red-700" : age > 14 ? "text-amber-700" : "text-slate-600"}`}>{age}d</td>
                        <td><StatusBadge status={o.status} /></td>
                        <td>
                          <div className="flex flex-wrap gap-x-2 gap-y-1">
                            {/* Pain point 4: cash collection ok for branch manager; credit needs Finance */}
                            {canSell && (o.paymentType !== "Credit" || canApprove) && (
                              <button className="text-xs text-green-700 font-semibold" onClick={() => recordCollection(o.id)}>Record Collection</button>
                            )}
                            {canSell && o.paymentType === "Credit" && !canApprove && (
                              <button className="text-xs text-slate-500 font-semibold" onClick={() => recordCollection(o.id)}>Collect (Finance req.)</button>
                            )}
                            {/* Pain point 5: chase log for branch manager */}
                            {canSell && (
                              <button className="text-xs text-amber-700 font-semibold" onClick={() => { setChaseOpen(o.id); setChaseNote(""); }}>Log Chase</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!pagedReceivables.length && <tr><td colSpan={9} className="text-center text-slate-500 py-8">No outstanding receivables.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={recPage} total={filteredReceivables.length} onPage={setRecPage} />
          </div>
        </div>
      )}

      {/* ── RETURNS TAB ── */}
      {tab === "returns" && (
        <div className="card">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
            <div><h3 className="font-semibold text-slate-800">Returned Dispatches</h3><p className="text-xs text-slate-500">Stock is automatically restored to warehouse on return.</p></div>
            <input className="input sm:ml-auto sm:w-56" placeholder="Search dispatch, customer…" value={retSearch} onChange={e => { setRetSearch(e.target.value); setRetPage(1); }} />
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Dispatch</th><th>Order</th><th>Customer</th><th>Amount</th><th>Return Reason</th><th className="hidden sm:table-cell">Date</th></tr></thead>
              <tbody>
                {pagedReturns.map(d => (
                  <tr key={d.id}>
                    <td className="font-mono text-xs font-medium">{d.id}</td>
                    <td>{d.orderId}</td>
                    <td>{d.customer}<div className="text-[11px] text-slate-500">{d.branch}</div></td>
                    <td>{fmtUGX(d.total)}</td>
                    <td className="text-sm text-red-700">{d.returnReason}</td>
                    <td className="hidden sm:table-cell text-xs">{d.dispatchedAt}</td>
                  </tr>
                ))}
                {!pagedReturns.length && <tr><td colSpan={6} className="text-center text-slate-500 py-8">No returns recorded.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager page={retPage} total={filteredReturns.length} onPage={setRetPage} />
        </div>
      )}

      {/* ── CATALOGUE TAB (fix #3 + #7) ── */}
      {tab === "catalogue" && (
        <div className="space-y-6">
          {/* Products */}
          <div className="card">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div><h3 className="font-semibold text-slate-800">Product Catalogue</h3><p className="text-xs text-slate-500">Manage products and prices available on orders.</p></div>
              {canApprove && <button className="btn-primary text-sm" onClick={() => setProdOpen(true)}>+ Add Product</button>}
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>SKU</th><th>Product</th><th>Unit Price</th><th>Status</th>{canApprove && <th>Action</th>}</tr></thead>
                <tbody>
                  {products.map(p => (
                    <tr key={p.sku}>
                      <td className="font-mono text-xs">{p.sku}</td>
                      <td className="font-medium">{p.product}</td>
                      <td>{fmtUGX(p.unitPrice)}</td>
                      <td><StatusBadge status={p.active ? "Active" : "Inactive"} /></td>
                      {canApprove && <td><button className={`text-xs font-semibold ${p.active ? "text-red-600" : "text-green-700"}`} onClick={() => toggleProduct(p.sku)}>{p.active ? "Deactivate" : "Activate"}</button></td>}
                    </tr>
                  ))}
                  {!products.length && <tr><td colSpan={5} className="text-center text-slate-500 py-6">No products in catalogue.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          {/* Vehicles */}
          <div className="card">
            <div className="p-4 border-b border-slate-200"><h3 className="font-semibold text-slate-800">Vehicles</h3><p className="text-xs text-slate-500">Manage dispatch vehicles.</p></div>
            <div className="p-4 space-y-3">
              {canApprove && (
                <div className="flex gap-2">
                  <input className="input flex-1" placeholder="e.g. UG 005E - Lorry" value={vehicleLabel} onChange={e => setVehicleLabel(e.target.value)} />
                  <button className="btn-primary text-sm" onClick={addVehicle}>Add</button>
                </div>
              )}
              <div className="space-y-2">
                {vehicles.map(v => (
                  <div key={v.id} className="flex items-center justify-between p-2 rounded-lg border border-slate-200">
                    <span className="text-sm font-medium text-slate-800">{v.label}</span>
                    <div className="flex items-center gap-3">
                      <StatusBadge status={v.active ? "Active" : "Inactive"} />
                      {canApprove && <button className={`text-xs font-semibold ${v.active ? "text-red-600" : "text-green-700"}`} onClick={() => toggleVehicle(v.id)}>{v.active ? "Deactivate" : "Activate"}</button>}
                    </div>
                  </div>
                ))}
                {!vehicles.length && <p className="text-sm text-slate-500 text-center py-4">No vehicles registered.</p>}
              </div>
            </div>
          </div>

          {/* Customers */}
          <div className="card">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div><h3 className="font-semibold text-slate-800">Customer Registry</h3><p className="text-xs text-slate-500">Registered customers with credit limits.</p></div>
              {canSell && <button className="btn-primary text-sm" onClick={() => setCustOpen(true)}>+ Add Customer</button>}
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Name</th><th>Phone</th><th>Branch</th><th>Credit Limit</th><th>Exposure</th></tr></thead>
                <tbody>
                  {customers.map(c => {
                    const exp = customerExposure(c.name);
                    const over = c.creditLimit > 0 && exp > c.creditLimit;
                    return (
                      <tr key={c.id}>
                        <td className="font-medium">{c.name}</td>
                        <td className="text-xs">{c.phone}</td>
                        <td>{c.branch}</td>
                        <td>{c.creditLimit > 0 ? fmtUGX(c.creditLimit) : <span className="text-slate-400">No limit</span>}</td>
                        <td className={`font-semibold ${over ? "text-red-700" : "text-slate-700"}`}>{fmtUGX(exp)}{over && " ⚠"}</td>
                      </tr>
                    );
                  })}
                  {!customers.length && <tr><td colSpan={5} className="text-center text-slate-500 py-6">No customers registered.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── ORDER DETAIL MODAL ── */}
      <Modal open={!!viewOrder} onClose={() => setViewOrder(null)} title={`Order ${viewOrder?.id || ""}`}>
        {viewOrder && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div><p className="text-xs text-slate-500">Customer</p><p className="font-medium">{viewOrder.customer}</p><p className="text-xs text-slate-500">{viewOrder.customerPhone}</p></div>
              <div><p className="text-xs text-slate-500">Branch</p><p className="font-medium">{viewOrder.branch}</p></div>
              <div><p className="text-xs text-slate-500">Payment</p><p className="font-medium">{viewOrder.paymentType}{viewOrder.creditDays ? ` · ${viewOrder.creditDays} days` : ""}</p></div>
              <div><p className="text-xs text-slate-500">Due Date</p><p className="font-medium">{viewOrder.dueDate || "—"}</p></div>
              <div><p className="text-xs text-slate-500">Date</p><p className="font-medium">{viewOrder.date}</p></div>
              <div><p className="text-xs text-slate-500">Created by</p><p className="font-medium">{viewOrder.createdBy || "—"}</p></div>
            </div>
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-slate-50"><tr><th className="text-left px-3 py-2 text-xs text-slate-500">Product</th><th className="text-right px-3 py-2 text-xs text-slate-500">Qty</th><th className="text-right px-3 py-2 text-xs text-slate-500">Unit Price</th><th className="text-right px-3 py-2 text-xs text-slate-500">Subtotal</th></tr></thead>
                <tbody>
                  {viewOrder.lines.map((l, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="px-3 py-2">{l.product}</td>
                      <td className="px-3 py-2 text-right">{l.qty.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right">{fmtUGX(l.unitPrice)}</td>
                      <td className="px-3 py-2 text-right font-medium">{fmtUGX(l.qty * l.unitPrice)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-200 bg-slate-50">
                    <td colSpan={3} className="px-3 py-2 font-semibold text-right">Total</td>
                    <td className="px-3 py-2 font-bold text-right text-amber-700">{fmtUGX(viewOrder.total)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {viewOrder.notes && <div className="p-3 bg-slate-50 rounded-lg text-xs text-slate-600"><strong>Notes:</strong> {viewOrder.notes}</div>}
            <div className="flex justify-between items-center pt-1">
              <StatusBadge status={viewOrder.status} />
              <div className="flex gap-2">
                <button className="btn-ghost text-sm" onClick={() => { setPrintOrder(viewOrder); setViewOrder(null); }}>Print Invoice</button>
                <button className="btn-ghost text-sm" onClick={() => setViewOrder(null)}>Close</button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* ── PRINT INVOICE MODAL (fix #6) ── */}
      <Modal open={!!printOrder} onClose={() => setPrintOrder(null)} title="Invoice / Delivery Note">
        {printOrder && (
          <div className="space-y-4 text-sm" id="print-invoice">
            <div className="flex justify-between items-start border-b border-slate-200 pb-4">
              <div>
                <p className="text-xl font-bold text-amber-700">BebOne</p>
                <p className="text-xs text-slate-500">Sales Invoice / Delivery Note</p>
              </div>
              <div className="text-right">
                <p className="font-bold text-slate-800">{printOrder.id}</p>
                <p className="text-xs text-slate-500">{printOrder.date}</p>
                <StatusBadge status={printOrder.status} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase mb-1">Bill To</p>
                <p className="font-medium">{printOrder.customer}</p>
                <p className="text-xs text-slate-500">{printOrder.customerPhone}</p>
                <p className="text-xs text-slate-500">{printOrder.branch}</p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-slate-500 uppercase mb-1">Payment</p>
                <p className="font-medium">{printOrder.paymentType}</p>
                {printOrder.dueDate && <p className="text-xs text-slate-500">Due: {printOrder.dueDate}</p>}
                <p className="text-xs text-slate-500">By: {printOrder.createdBy}</p>
              </div>
            </div>
            <table className="w-full border border-slate-200 rounded-lg overflow-hidden text-sm">
              <thead className="bg-slate-50"><tr><th className="text-left px-3 py-2 text-xs">Product</th><th className="text-right px-3 py-2 text-xs">Qty</th><th className="text-right px-3 py-2 text-xs">Unit Price</th><th className="text-right px-3 py-2 text-xs">Subtotal</th></tr></thead>
              <tbody>
                {printOrder.lines.map((l, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="px-3 py-2">{l.product}</td>
                    <td className="px-3 py-2 text-right">{l.qty.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{fmtUGX(l.unitPrice)}</td>
                    <td className="px-3 py-2 text-right font-medium">{fmtUGX(l.qty * l.unitPrice)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-200 bg-amber-50">
                  <td colSpan={3} className="px-3 py-2 font-bold text-right">TOTAL</td>
                  <td className="px-3 py-2 font-bold text-right text-amber-700">{fmtUGX(printOrder.total)}</td>
                </tr>
              </tbody>
            </table>
            {printOrder.notes && <p className="text-xs text-slate-500 italic">Notes: {printOrder.notes}</p>}
            <div className="grid grid-cols-2 gap-8 pt-4 border-t border-slate-200">
              <div><p className="text-xs text-slate-500 mb-6">Authorised by:</p><div className="border-b border-slate-400 w-40" /></div>
              <div><p className="text-xs text-slate-500 mb-6">Received by:</p><div className="border-b border-slate-400 w-40" /></div>
            </div>
            <div className="flex gap-2 justify-end">
              <button className="btn-ghost text-sm" onClick={() => setPrintOrder(null)}>Close</button>
              <button className="btn-primary text-sm" onClick={() => window.print()}>Print</button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── NEW / EDIT ORDER MODAL ── */}
      <Modal open={orderOpen || !!editOrder} onClose={() => { setOrderOpen(false); setEditOrder(null); setOrderForm(emptyOrderForm()); setNewCustName(""); }} title={editOrder ? `Edit Order ${editOrder.id}` : "Create Sales Order"}>
        <form onSubmit={editOrder ? saveEdit : submitOrder} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="label">Customer</label>
              {customers.length > 0 ? (
                <select className="input" required value={orderForm.customer}
                  onChange={e => {
                    const c = customers.find(x => x.name === e.target.value);
                    setNewCustName("");
                    setOrderForm(f => ({ ...f, customer: e.target.value, customerPhone: c?.phone ?? f.customerPhone, branch: c?.branch ?? f.branch }));
                  }}>
                  <option value="" disabled>Select registered customer…</option>
                  {customers.map(c => <option key={c.id} value={c.name}>{c.name} — {c.branch}{c.creditLimit > 0 ? ` · Limit ${fmtUGX(c.creditLimit)}` : ""}</option>)}
                  <option value="__new__">+ New / unlisted customer</option>
                </select>
              ) : (
                <input className="input" required value={orderForm.customer}
                  onChange={e => setOrderForm(f => ({ ...f, customer: e.target.value }))}
                  placeholder="No customers yet — type name or add via + Customer" />
              )}
              {/* fix #1 + #6 — __new__ uses separate state, required prevents empty submit */}
              {orderForm.customer === "__new__" && (
                <input className="input mt-2" required autoFocus
                  value={newCustName}
                  placeholder="Enter customer name"
                  onChange={e => setNewCustName(e.target.value)} />
              )}
            </div>
            <div><label className="label">Phone</label><input className="input" value={orderForm.customerPhone} onChange={e => setOrderForm(f => ({ ...f, customerPhone: e.target.value }))} placeholder="07XX XXX XXX" /></div>
            <div><label className="label">Branch / Destination</label>
              <select className="input" value={orderForm.branch} onChange={e => setOrderForm(f => ({ ...f, branch: e.target.value }))}>
                {BRANCHES.map(b => <option key={b}>{b}</option>)}
              </select>
            </div>
            <div><label className="label">Payment type</label>
              <select className="input" value={orderForm.paymentType} onChange={e => setOrderForm(f => ({ ...f, paymentType: e.target.value as Order["paymentType"] }))}>
                <option>Cash</option><option>Credit</option><option>Mobile Money</option>
              </select>
            </div>
            {orderForm.paymentType === "Credit" && (
              <div><label className="label">Credit days</label><input className="input" type="number" min="1" value={orderForm.creditDays} onChange={e => setOrderForm(f => ({ ...f, creditDays: e.target.value }))} /></div>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between mb-2"><label className="label mb-0">Order lines</label><button type="button" className="text-xs text-amber-700 font-semibold" onClick={addLine}>+ Add line</button></div>
            <div className="space-y-2">
              {orderForm.lines.map((line, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-5">
                    <select className="input text-xs" value={line.sku} onChange={e => setLine(i, "sku", e.target.value)}>
                      {activeProducts.map(p => <option key={p.sku} value={p.sku}>{p.product}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2"><input className="input text-xs" type="number" min="1" placeholder="Qty" value={line.qty} onChange={e => setLine(i, "qty", e.target.value)} /></div>
                  <div className="col-span-3"><input className="input text-xs" type="number" min="0" placeholder="Unit price" value={line.unitPrice} onChange={e => setLine(i, "unitPrice", e.target.value)} /></div>
                  <div className="col-span-1 text-xs text-slate-500 text-right">{(line.qty * line.unitPrice / 1000).toFixed(0)}k</div>
                  <div className="col-span-1 text-center">{orderForm.lines.length > 1 && <button type="button" className="text-red-500 text-lg leading-none" onClick={() => removeLine(i)}>×</button>}</div>
                </div>
              ))}
            </div>
            <div className="mt-2 text-right text-sm font-semibold text-amber-700">Total: {fmtUGX(lineTotal(orderForm.lines))}</div>
          </div>
          <div><label className="label">Notes (optional)</label><textarea className="input" rows={2} value={orderForm.notes} onChange={e => setOrderForm(f => ({ ...f, notes: e.target.value }))} placeholder="Special instructions, delivery notes…" /></div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn-ghost" onClick={() => { setOrderOpen(false); setEditOrder(null); setOrderForm(emptyOrderForm()); }}>Cancel</button>
            <button type="submit" className="btn-primary">{editOrder ? "Save Changes" : "Create Order"}</button>
          </div>
        </form>
      </Modal>

      {/* ── DISPATCH MODAL ── */}
      <Modal open={!!dispatchOpen} onClose={() => setDispatchOpen(null)} title={`Dispatch Order ${dispatchOpen || ""}`}>
        {dispatchOpen && (() => {
          const o = db.orders.find(x => x.id === dispatchOpen);
          if (!o) return null;
          const avail = stockAvailable(o.lines);
          return (
            <form onSubmit={submitDispatch} className="space-y-4">
              <div className={`p-3 rounded-lg text-sm ${avail ? "bg-green-50 text-green-800 border border-green-200" : "bg-amber-50 text-amber-800 border border-amber-200"}`}>
                {avail ? "✓ Sufficient finished goods stock available." : "⚠ Stock may be insufficient. Dispatch will deduct available stock."}
              </div>
              <div className="p-3 bg-slate-50 rounded-lg text-sm space-y-1">
                <div className="font-medium text-slate-800">{o.customer} · {o.branch}</div>
                {o.lines.map((l, i) => <div key={i} className="text-slate-600 text-xs">{l.product} × {l.qty.toLocaleString()} @ {fmtUGX(l.unitPrice)}</div>)}
                <div className="font-semibold text-amber-700 pt-1">{fmtUGX(o.total)}</div>
              </div>
              <div><label className="label">Vehicle</label>
                <select className="input" value={dispatchForm.vehicle} onChange={e => setDispatchForm(f => ({ ...f, vehicle: e.target.value }))}>
                  {activeVehicles.map(v => <option key={v.id} value={v.label}>{v.label}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Driver name</label><input className="input" required value={dispatchForm.driver} onChange={e => setDispatchForm(f => ({ ...f, driver: e.target.value }))} placeholder="Driver full name" /></div>
                <div><label className="label">Driver phone</label><input className="input" value={dispatchForm.driverPhone} onChange={e => setDispatchForm(f => ({ ...f, driverPhone: e.target.value }))} placeholder="07XX XXX XXX" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Route</label><input className="input" value={dispatchForm.route} onChange={e => setDispatchForm(f => ({ ...f, route: e.target.value }))} placeholder="e.g. Lira → Gulu" /></div>
                <div><label className="label">Est. arrival</label><input className="input" type="datetime-local" value={dispatchForm.estimatedArrival} onChange={e => setDispatchForm(f => ({ ...f, estimatedArrival: e.target.value }))} /></div>
              </div>
              <div className="flex gap-2 justify-end"><button type="button" className="btn-ghost" onClick={() => setDispatchOpen(null)}>Cancel</button><button type="submit" className="btn-primary">Dispatch Now</button></div>
            </form>
          );
        })()}
      </Modal>

      {/* ── POD MODAL (fix #4 partial delivery) ── */}
      <Modal open={!!podOpen} onClose={() => setPodOpen(null)} title={`Proof of Delivery — ${podOpen || ""}`}>
        <form onSubmit={submitPoD} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Receiver name</label><input className="input" required value={podForm.podName} onChange={e => setPodForm(f => ({ ...f, podName: e.target.value }))} placeholder="Full name of receiver" /></div>
            <div><label className="label">Receiver phone</label><input className="input" value={podForm.podPhone} onChange={e => setPodForm(f => ({ ...f, podPhone: e.target.value }))} placeholder="07XX XXX XXX" /></div>
          </div>
          <div><label className="label">Delivery note</label><input className="input" value={podForm.podNote} onChange={e => setPodForm(f => ({ ...f, podNote: e.target.value }))} placeholder="Received in full / partial / damaged…" /></div>
          <div><label className="label">GPS coordinates</label><input className="input" value={podForm.gps} onChange={e => setPodForm(f => ({ ...f, gps: e.target.value }))} placeholder="lat,long" /></div>
          <div><label className="label">Receiver signature (type full name)</label><input className="input font-serif italic" required value={podForm.signature} onChange={e => setPodForm(f => ({ ...f, signature: e.target.value }))} placeholder="Receiver signs here" /></div>
          <div className="flex items-center gap-2">
            <input type="checkbox" id="partial-chk" checked={podForm.partial} onChange={e => setPodForm(f => ({ ...f, partial: e.target.checked }))} className="accent-amber-600" />
            <label htmlFor="partial-chk" className="text-sm text-slate-700 font-medium">Partial delivery — specify quantities delivered</label>
          </div>
          {podForm.partial && (
            <div className="space-y-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
              <p className="text-xs font-semibold text-amber-800">Enter actual quantities delivered (0 = not delivered):</p>
              {podForm.deliveredLines.map((l, i) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="text-xs text-slate-700 flex-1">{l.product}</span>
                  <input className="input w-24 text-xs" type="number" min="0" value={l.qty} onChange={e => setPodLine(i, Number(e.target.value))} />
                  <span className="text-xs text-slate-500">of {db.dispatches.find(d => d.id === podOpen)?.lines[i]?.qty ?? "?"}</span>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-slate-500">Timestamp and user will be recorded automatically. PoD confirms delivery and closes the receivable.</p>
          <div className="flex gap-2 justify-end"><button type="button" className="btn-ghost" onClick={() => setPodOpen(null)}>Cancel</button><button type="submit" className="btn-primary">Confirm Delivery</button></div>
        </form>
      </Modal>

      {/* ── RETURN MODAL ── */}
      <Modal open={!!returnOpen} onClose={() => setReturnOpen(null)} title={`Record Return — ${returnOpen || ""}`}>
        <form onSubmit={submitReturn} className="space-y-4">
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">Returning this dispatch will restore stock to the warehouse and cancel the linked order.</div>
          <div><label className="label">Return reason</label><textarea className="input" rows={3} required value={returnReason} onChange={e => setReturnReason(e.target.value)} placeholder="e.g. Customer refused delivery / damaged goods / wrong items…" /></div>
          <div className="flex gap-2 justify-end"><button type="button" className="btn-ghost" onClick={() => setReturnOpen(null)}>Cancel</button><button type="submit" className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-red-700">Confirm Return</button></div>
        </form>
      </Modal>

      {/* ── ADD PRODUCT MODAL ── */}
      <Modal open={prodOpen} onClose={() => setProdOpen(false)} title="Add Product to Catalogue">
        <form onSubmit={addProduct} className="space-y-4">
          <div><label className="label">SKU</label><input className="input" required value={prodForm.sku} onChange={e => setProdForm(f => ({ ...f, sku: e.target.value }))} placeholder="e.g. BBMF-500-PET" /></div>
          <div><label className="label">Product name</label><input className="input" required value={prodForm.product} onChange={e => setProdForm(f => ({ ...f, product: e.target.value }))} placeholder="e.g. Beb Big Men 500ml PET" /></div>
          <div><label className="label">Unit price (UGX)</label><input className="input" required type="number" min="0" value={prodForm.unitPrice} onChange={e => setProdForm(f => ({ ...f, unitPrice: e.target.value }))} placeholder="e.g. 3500" /></div>
          <div className="flex gap-2 justify-end"><button type="button" className="btn-ghost" onClick={() => setProdOpen(false)}>Cancel</button><button type="submit" className="btn-primary">Add Product</button></div>
        </form>
      </Modal>

      {/* ── ADD CUSTOMER MODAL ── */}
      <Modal open={custOpen} onClose={() => setCustOpen(false)} title="Register Customer">
        <form onSubmit={addCustomer} className="space-y-4">
          <div><label className="label">Customer / Agent name</label><input className="input" required value={custForm.name} onChange={e => setCustForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Akena Distributors" /></div>
          <div><label className="label">Phone</label><input className="input" value={custForm.phone} onChange={e => setCustForm(f => ({ ...f, phone: e.target.value }))} placeholder="07XX XXX XXX" /></div>
          <div><label className="label">Branch</label>
            <select className="input" value={custForm.branch} onChange={e => setCustForm(f => ({ ...f, branch: e.target.value }))}>
              {BRANCHES.map(b => <option key={b}>{b}</option>)}
            </select>
          </div>
          <div><label className="label">Credit limit (UGX, 0 = no limit)</label><input className="input" type="number" min="0" value={custForm.creditLimit} onChange={e => setCustForm(f => ({ ...f, creditLimit: e.target.value }))} /></div>
          <div className="flex gap-2 justify-end"><button type="button" className="btn-ghost" onClick={() => setCustOpen(false)}>Cancel</button><button type="submit" className="btn-primary">Register Customer</button></div>
        </form>
      </Modal>

      <Modal open={!!chaseOpen} onClose={() => setChaseOpen(null)} title={`Log Chase — Order ${chaseOpen || ""}`}>
        {chaseOpen && (() => {
          const o = db.orders.find(x => x.id === chaseOpen);
          if (!o) return null;
          return (
            <div className="space-y-4">
              <div className="p-3 bg-slate-50 rounded-lg text-sm space-y-1">
                <div className="font-medium text-slate-800">{o.customer}</div>
                <div className="text-slate-500">{o.customerPhone} · {fmtUGX(o.total)} · due {o.dueDate || "—"}</div>
              </div>
              {/* fix #8 — structured chase log */}
              {(o.chaseLog ?? []).length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-slate-500 uppercase">Previous chase attempts</p>
                  {(o.chaseLog ?? []).map((c, i) => (
                    <div key={i} className="text-xs text-slate-600 bg-amber-50 rounded px-2 py-1">
                      <span className="font-semibold text-amber-800">{new Date(c.date).toLocaleString()}</span> · {c.by} — {c.note}
                    </div>
                  ))}
                </div>
              )}
              <div>
                <label className="label">What happened? (call, visit, WhatsApp, promised date…)</label>
                <textarea className="input" rows={3} value={chaseNote}
                  onChange={e => setChaseNote(e.target.value)}
                  placeholder="e.g. Called Okello, promised to pay Friday 14 June. Will follow up."
                />
              </div>
              <div className="flex gap-2 justify-end">
                <button className="btn-ghost" onClick={() => setChaseOpen(null)}>Cancel</button>
                <button className="btn-primary" onClick={submitChase}>Save Chase Log</button>
              </div>
            </div>
          );
        })()}
      </Modal>

    </AppShell>
  );
}
