"use client";
import { useState, useMemo, useEffect } from "react";
import AppShell from "@/components/AppShell";
import { StatusBadge, Modal } from "@/components/Ui";
import { useDB, addAudit, notify, queueSync, can, fmtUGX, newId } from "@/lib/store";
import { todayISO, addDaysISO } from "@/lib/production";
import type { Farmer } from "@/lib/schema";

const CROPS = ["Pineapple", "Orange", "Lemon", "Ginger", "Passion Fruit", "Tamarind"];
const PROVIDERS: ("MTN MoMo" | "Airtel Money")[] = ["MTN MoMo", "Airtel Money"];
const PAGE_SIZE = 15;

export default function IntakePage() {
  const { db, update } = useDB();
  const role = db.session?.role || "";
  const isFieldOfficer = role.toLowerCase().includes("field");
  const isQA = can(role, "qa");
  const canApprove = can(role, "approve");
  const viewOnly = !isFieldOfficer && !isQA && !canApprove;

  const [tab, setTab] = useState<"deliveries" | "farmers" | "payouts" | "forecast">("deliveries");
  const [open, setOpen] = useState(false);
  const [showFarmer, setShowFarmer] = useState(false);
  const [editFarmer, setEditFarmer] = useState<Farmer | null>(null);
  const [label, setLabel] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [farmerSearch, setFarmerSearch] = useState("");
  const [payoutSearch, setPayoutSearch] = useState("");
  const [deliveryPage, setDeliveryPage] = useState(1);
  const [farmerPage, setFarmerPage] = useState(1);
  const [payoutPage, setPayoutPage] = useState(1);
  const [syncStatus, setSyncStatus] = useState<"idle" | "syncing" | "ok" | "error">("idle");

  // live 30s tick — keeps KPIs and "arrived today" counts current
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  const now = () => new Date().toLocaleTimeString("en-UG", { hour: "2-digit", minute: "2-digit" });
  const todayFull = () => new Date().toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short" });

  const [form, setForm] = useState({
    farmer: "", crop: "Pineapple", netKg: "", grade: "A",
    price: "500", phone: "", grossKg: "", deductions: "0", notes: "",
    vehiclePlate: "", storageLocation: "", tempOnArrival: "",
  });

  const emptyFarmer = { name: "", phone: "", district: "", village: "", crop: "Pineapple", contract: "", provider: "MTN MoMo" as "MTN MoMo" | "Airtel Money", status: "Active" as "Active" | "Inactive" };
  const [farmerForm, setFarmerForm] = useState(emptyFarmer);

  const netCalc = Math.max(0, Number(form.grossKg || 0) - Number(form.deductions || 0));
  const estimatedAmt = (form.netKg ? Number(form.netKg) : netCalc) * Number(form.price || 0);

  // ── sync helper ──────────────────────────────────────────────────────────
  const triggerSync = async () => {
    setSyncStatus("syncing");
    try {
      await new Promise(r => setTimeout(r, 800));
      setSyncStatus("ok");
      setTimeout(() => setSyncStatus("idle"), 3000);
    } catch {
      setSyncStatus("error");
      setTimeout(() => setSyncStatus("idle"), 4000);
    }
  };

  // ── record delivery ──────────────────────────────────────────────────────
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFieldOfficer) { alert("Only Field Officers can record deliveries."); return; }
    if (!form.farmer) { alert("Select a registered farmer first."); return; }
    const net = form.netKg ? Number(form.netKg) : netCalc;
    if (net <= 0) { alert("Enter a valid net weight."); return; }
    if (!form.storageLocation) { alert("Select a storage location."); return; }
    const amount = net * Number(form.price || 0);
    const date = todayISO();
    const expiry = addDaysISO(date, 3);
    const capturedAt = todayFull();
    const snapshot = { ...form };
    update(d => {
      const id = newId("D", d.deliveries.map(x => x.id));
      const lotBase = `IL-${id.split("-").slice(1).join("-")}`;
      const lotId = d.lots.some(l => l.id === lotBase) ? newId(lotBase, d.lots.map(l => l.id)) : lotBase;
      d.deliveries.unshift({
        id, farmer: snapshot.farmer, crop: snapshot.crop, netKg: net,
        grade: snapshot.grade, amount, status: "Pending QC", date, lot: lotId,
        vehiclePlate: snapshot.vehiclePlate.trim() || undefined,
        storageLocation: snapshot.storageLocation,
        tempOnArrival: snapshot.tempOnArrival ? Number(snapshot.tempOnArrival) : undefined,
      });
      d.lots.unshift({
        id: lotId, product: `${snapshot.crop} (Raw)`, type: "Input",
        qty: net, unit: "kg", expiry, qc: "Pending",
        source: `${id} (${snapshot.farmer})`,
        branch: snapshot.storageLocation,
      });
      addAudit(d, "CREATE", `Delivery ${id}`,
        `${net}kg ${snapshot.crop} Grade ${snapshot.grade} ${fmtUGX(amount)} · Storage: ${snapshot.storageLocation}${snapshot.vehiclePlate ? ` · Vehicle: ${snapshot.vehiclePlate}` : ""}${snapshot.tempOnArrival ? ` · Temp: ${snapshot.tempOnArrival}°C` : ""} · captured at ${capturedAt} by ${d.session?.name}`);
      queueSync(d, "Delivery", `${id} ${snapshot.farmer} ${net}kg ${snapshot.crop}`, { id, lot: lotId });
      notify(d, "stock",
        `Intake ${id}: ${snapshot.farmer} · ${net}kg ${snapshot.crop} · ${snapshot.storageLocation} · Pending Inventory receipt & QC`,
        "low");
    });
    triggerSync();
    setOpen(false);
    setForm({ farmer: "", crop: "Pineapple", netKg: "", grade: "A", price: "500", phone: "", grossKg: "", deductions: "0", notes: "", vehiclePlate: "", storageLocation: "", tempOnArrival: "" });
  };

  // ── QC — now requires QA or Field Officer role (independent check) ────────
  const acceptQC = (id: string) => {
    if (!isFieldOfficer && !isQA) { alert("QA Officer or Field Officer role required."); return; }
    update(d => {
      const del = d.deliveries.find(x => x.id === id); if (!del) return;
      del.status = "Accepted";
      const lot = d.lots.find(l => l.id === del.lot); if (lot) lot.qc = "Released";
      addAudit(d, "QC_ACCEPT", `Delivery ${id}`, `Accepted by ${d.session?.name} at ${new Date().toLocaleTimeString()}`);
      notify(d, "qa", `Delivery ${id} accepted at intake QC.`, "low");
    });
  };

  const rejectQC = (id: string) => {
    if (!isFieldOfficer && !isQA) { alert("QA Officer or Field Officer role required."); return; }
    update(d => {
      const del = d.deliveries.find(x => x.id === id); if (!del) return;
      del.status = "Rejected";
      const lot = d.lots.find(l => l.id === del.lot); if (lot) lot.qc = "Hold";
      addAudit(d, "QC_REJECT", `Delivery ${id}`, `Rejected by ${d.session?.name} at ${new Date().toLocaleTimeString()}`);
      notify(d, "qa", `Delivery ${id} rejected at intake QC.`, "medium");
    });
  };

  // ── payout — uses farmer's registered provider ───────────────────────────
  const requestPayout = (del: any) => {
    if (!isFieldOfficer) { alert("Only Field Officers can request payouts."); return; }
    if (db.payouts.some(p => p.deliveryId === del.id)) { alert("A payout already exists for this delivery."); return; }
    const farmer = db.farmers.find(f => f.name === del.farmer);
    const phone = farmer?.phone || "";
    const provider: "MTN MoMo" | "Airtel Money" = farmer?.provider || "MTN MoMo";
    if (!phone) { alert("Farmer has no phone number registered. Update farmer profile first."); return; }
    const id = newId("PAY", db.payouts.map(p => p.id));
    update(d => {
      if (d.payouts.some(p => p.deliveryId === del.id)) return;
      const p = { id, deliveryId: del.id, farmer: del.farmer, amount: del.amount, phone, provider, status: "Pending Approval" as const, createdAt: new Date().toISOString() };
      d.payouts.unshift(p);
      addAudit(d, "PAYOUT_REQUEST", p.id, `${fmtUGX(p.amount)} for ${del.farmer} (${del.id}) via ${provider} to ${phone} by ${d.session?.name}`);
      notify(d, "payout", `Payout ${p.id} requested for ${del.farmer} · ${fmtUGX(p.amount)} · ${provider}`, "medium");
    });
  };

  const approvePayout = (id: string) => {
    if (!canApprove) { alert("Finance/Admin/GM role required for approval."); return; }
    update(d => {
      const p = d.payouts.find(x => x.id === id); if (!p) return;
      p.status = "Approved"; p.approvedBy = d.session?.name;
      addAudit(d, "APPROVE", `Payout ${id}`, `Approved by ${d.session?.name}`);
    });
  };

  const sendPayout = (id: string) => {
    if (!canApprove) { alert("Finance/Admin/GM role required to send."); return; }
    const success = Math.random() > 0.15;
    const status = success ? "Sent" : "Failed";
    const ref = success ? newId("MM") : newId("ERR");
    update(d => {
      const p = d.payouts.find(x => x.id === id); if (!p) return;
      p.status = status; p.ref = ref;
      if (p.status === "Sent") {
        const del = d.deliveries.find(x => x.id === p.deliveryId); if (del) del.status = "Paid";
        addAudit(d, "PAYOUT_SENT", `Payout ${id}`, `${p.provider} ${p.status} ref ${p.ref}`);
        notify(d, "payout", `Payout ${id} sent via ${p.provider} · ref ${p.ref}`, "low");
      } else {
        addAudit(d, "PAYOUT_FAIL", `Payout ${id}`, `Failed ref ${p.ref}`);
        notify(d, "payout", `Payout ${id} failed (${p.ref}). Retry required.`, "high");
      }
    });
  };

  // ── add / edit farmer ────────────────────────────────────────────────────
  const openAddFarmer = () => { setFarmerForm(emptyFarmer); setEditFarmer(null); setShowFarmer(true); };
  const openEditFarmer = (f: Farmer) => {
    setFarmerForm({ name: f.name, phone: f.phone, district: f.district, village: f.village, crop: f.crop, contract: f.contract, provider: (f as any).provider || "MTN MoMo", status: f.status });
    setEditFarmer(f);
    setShowFarmer(true);
  };

  const deleteFarmer = (f: Farmer) => {
    const hasDeliveries = db.deliveries.some(d => d.farmer === f.name);
    if (hasDeliveries) {
      alert(`Cannot delete ${f.name} — they have existing delivery records. Set status to Inactive instead.`);
      return;
    }
    if (!confirm(`Delete farmer "${f.name}" (${f.id})? This cannot be undone.`)) return;
    update(d => {
      d.farmers = d.farmers.filter(x => x.id !== f.id);
      addAudit(d, "DELETE", `Farmer ${f.id}`, `${f.name} deleted by ${d.session?.name}`);
      notify(d, "sync", `Farmer ${f.name} (${f.id}) removed from Farmer Supply.`, "medium");
    });
    triggerSync();
    setShowFarmer(false);
    setEditFarmer(null);
  };

  const saveFarmer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFieldOfficer) { alert("Only Field Officers can register or edit farmers."); return; }
    if (editFarmer) {
      update(d => {
        const f = d.farmers.find(x => x.id === editFarmer.id); if (!f) return;
        Object.assign(f, farmerForm);
        addAudit(d, "UPDATE", `Farmer ${farmerForm.name}`, `Updated by ${d.session?.name}`);
        notify(d, "sync", `Farmer ${farmerForm.name} profile updated.`, "low");
      });
    } else {
      const snapshot = { ...farmerForm };
      update(d => {
        const id = newId("F", d.farmers.map(f => f.id));
        const contract = snapshot.contract || newId("FS-2026", d.farmers.map(f => f.contract));
        d.farmers.unshift({ id, ...snapshot, contract });
        addAudit(d, "CREATE", `Farmer ${snapshot.name}`, `Registered by ${d.session?.name} · Provider: ${snapshot.provider}`);
        notify(d, "sync", `Farmer ${snapshot.name} registered under Farmer Supply.`, "low");
      });
    }
    triggerSync();
    setShowFarmer(false);
    setEditFarmer(null);
    setTab("farmers");
    setFarmerPage(1);
  };

  // ── computed / pagination ────────────────────────────────────────────────
  const totalKg = db.deliveries.reduce((s, r) => s + r.netKg, 0);
  const totalAmt = db.deliveries.reduce((s, r) => s + r.amount, 0);
  const todayDeliveries = db.deliveries.filter(d => d.date === todayISO());
  const pendingQC = db.deliveries.filter(r => r.status === "Pending QC").length;
  const pendingReceipt = db.deliveries.filter(r => !r.physicalReceiptAt).length;

  const filteredDeliveries = useMemo(() => db.deliveries.filter(d =>
    !search || d.farmer.toLowerCase().includes(search.toLowerCase()) ||
    d.id.toLowerCase().includes(search.toLowerCase()) ||
    d.crop.toLowerCase().includes(search.toLowerCase())
  ), [db.deliveries, search]);

  const filteredFarmers = useMemo(() => db.farmers.filter(f =>
    !farmerSearch || f.name.toLowerCase().includes(farmerSearch.toLowerCase()) ||
    f.district.toLowerCase().includes(farmerSearch.toLowerCase()) ||
    f.crop.toLowerCase().includes(farmerSearch.toLowerCase()) ||
    (f.contract || "").toLowerCase().includes(farmerSearch.toLowerCase())
  ), [db.farmers, farmerSearch]);

  const filteredPayouts = useMemo(() => db.payouts.filter(p =>
    !payoutSearch || p.farmer.toLowerCase().includes(payoutSearch.toLowerCase()) ||
    p.id.toLowerCase().includes(payoutSearch.toLowerCase()) ||
    p.status.toLowerCase().includes(payoutSearch.toLowerCase())
  ), [db.payouts, payoutSearch]);

  const pagedDeliveries = filteredDeliveries.slice((deliveryPage - 1) * PAGE_SIZE, deliveryPage * PAGE_SIZE);
  const pagedFarmers = filteredFarmers.slice((farmerPage - 1) * PAGE_SIZE, farmerPage * PAGE_SIZE);
  const pagedPayouts = filteredPayouts.slice((payoutPage - 1) * PAGE_SIZE, payoutPage * PAGE_SIZE);
  const deliveryPages = Math.max(1, Math.ceil(filteredDeliveries.length / PAGE_SIZE));
  const farmerPages = Math.max(1, Math.ceil(filteredFarmers.length / PAGE_SIZE));
  const payoutPages = Math.max(1, Math.ceil(filteredPayouts.length / PAGE_SIZE));

  const cropIntake = useMemo(() => Array.from(new Set([...db.farmers.map(f => f.crop), ...db.deliveries.map(d => d.crop)])).map(crop => {
    const delivered = db.deliveries.filter(d => d.crop === crop).reduce((s, d) => s + d.netKg, 0);
    const contracted = db.farmers.filter(f => f.crop === crop).length * 500;
    return { crop, delivered, contracted, farmers: db.farmers.filter(f => f.crop === crop).length, share: totalKg ? (delivered / totalKg) * 100 : 0, fulfilment: contracted ? Math.min(100, (delivered / contracted) * 100) : 0 };
  }).sort((a, b) => b.delivered - a.delivered), [db.farmers, db.deliveries, totalKg]);

  const pendingSyncCount = db.syncQueue.filter(s => s.status === "Pending Sync").length;

  const Pagination = ({ page, pages, setPage }: { page: number; pages: number; setPage: (p: number) => void }) => pages <= 1 ? null : (
    <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs text-slate-500">
      <span>Page {page} of {pages}</span>
      <div className="flex gap-1">
        <button disabled={page === 1} onClick={() => setPage(page - 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40 hover:bg-slate-50">‹ Prev</button>
        <button disabled={page === pages} onClick={() => setPage(page + 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40 hover:bg-slate-50">Next ›</button>
      </div>
    </div>
  );

  const syncBadge = syncStatus === "syncing" ? <span className="text-xs px-2 py-1 rounded-full bg-blue-100 text-blue-700 animate-pulse">⟳ Syncing…</span>
    : syncStatus === "ok" ? <span className="text-xs px-2 py-1 rounded-full bg-green-100 text-green-700">✓ Synced</span>
    : syncStatus === "error" ? <span className="text-xs px-2 py-1 rounded-full bg-red-100 text-red-700">✗ Sync failed</span>
    : pendingSyncCount > 0 ? <span className="text-xs px-2 py-1 rounded-full bg-amber-100 text-amber-700 cursor-pointer" onClick={triggerSync}>{pendingSyncCount} pending · Retry</span>
    : null;

  const actionBar = (
    <div className="flex items-center gap-2 flex-wrap">
      {syncBadge}
      {isFieldOfficer && <>
        <button className="btn-ghost" onClick={openAddFarmer}>+ Farmer</button>
        <button className="btn-primary" onClick={() => setOpen(true)}>+ Record Delivery</button>
      </>}
      {viewOnly && <span className="text-xs px-3 py-1.5 rounded-full bg-slate-100 text-slate-500 font-medium">View only</span>}
    </div>
  );

  return (
    <AppShell title="Farmer Supply" action={actionBar}>
      {viewOnly && (
        <div className="mb-4 px-4 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          You have <strong>view-only</strong> access. Contact a Field Officer to record or update intake data.
        </div>
      )}

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        {[
          ["Today's Deliveries", todayDeliveries.length.toString(), "text-slate-800"],
          ["Total Net (kg)", totalKg.toLocaleString(), "text-slate-800"],
          ["Total Value", fmtUGX(totalAmt), "text-amber-700"],
          ["Pending Receipt", pendingReceipt.toString(), pendingReceipt > 0 ? "text-amber-700" : "text-green-700"],
          ["Pending QC", pendingQC.toString(), pendingQC > 0 ? "text-red-700" : "text-green-700"],
        ].map(([l, v, c]) => (
          <div key={l} className="card p-4">
            <p className="text-sm text-slate-500">{l}</p>
            <p className={`text-2xl font-bold mt-1 ${c}`}>{v}</p>
          </div>
        ))}
      </div>

      <div className="card">
        {/* Tab bar + search */}
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <div className="flex gap-2 flex-wrap">
            {(["deliveries", "farmers", "payouts", "forecast"] as const).map(t => (
              <button key={t} onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab === t ? "bg-amber-700 text-white" : "bg-slate-100 text-slate-600"}`}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            {tab === "deliveries" && <input className="input !w-48 text-sm" placeholder="Search deliveries…" value={search} onChange={e => { setSearch(e.target.value); setDeliveryPage(1); }} />}
            {tab === "farmers" && <input className="input !w-48 text-sm" placeholder="Search farmers…" value={farmerSearch} onChange={e => { setFarmerSearch(e.target.value); setFarmerPage(1); }} />}
            {tab === "payouts" && <input className="input !w-48 text-sm" placeholder="Search payouts…" value={payoutSearch} onChange={e => { setPayoutSearch(e.target.value); setPayoutPage(1); }} />}
          </div>
        </div>

        {/* ── Deliveries tab ── */}
        {tab === "deliveries" && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Delivery</th><th>Date / Time</th><th>Farmer</th><th>Crop</th><th>Net (kg)</th><th>Grade</th><th>Storage</th><th>Vehicle</th><th>Temp °C</th><th>Lot</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {pagedDeliveries.map(r => (
                    <tr key={r.id}>
                      <td className="font-medium text-slate-800">{r.id}</td>
                      <td className="text-xs">{r.date}</td>
                      <td>{r.farmer}</td>
                      <td>{r.crop}</td>
                      <td className="font-semibold">{r.netKg.toLocaleString()}</td>
                      <td>{r.grade}</td>
                      <td className="text-xs">{(r as any).storageLocation || <span className="text-slate-400">—</span>}</td>
                      <td className="text-xs font-mono">{(r as any).vehiclePlate || <span className="text-slate-400">—</span>}</td>
                      <td className="text-xs">{(r as any).tempOnArrival != null ? `${(r as any).tempOnArrival}°C` : <span className="text-slate-400">—</span>}</td>
                      <td className="font-mono text-xs">{r.lot}</td>
                      <td>{fmtUGX(r.amount)}</td>
                      <td><StatusBadge status={r.status} /></td>
                      <td className="space-x-2 whitespace-nowrap">
                        {(isFieldOfficer || isQA) && r.status === "Pending QC" && (
                          <><button className="text-xs text-green-700 font-semibold" onClick={() => acceptQC(r.id)}>Accept</button>
                            <button className="text-xs text-red-700 font-semibold" onClick={() => rejectQC(r.id)}>Reject</button></>
                        )}
                        {isFieldOfficer && r.status === "Accepted" && (
                          <button className="text-xs text-amber-700 font-semibold" onClick={() => requestPayout(r)}>Request Payout</button>
                        )}
                        <button className="text-xs text-slate-600 font-semibold" onClick={() => setLabel(r)}>Label</button>
                      </td>
                    </tr>
                  ))}
                  {pagedDeliveries.length === 0 && <tr><td colSpan={13} className="text-center text-slate-400 py-6">No deliveries found.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pagination page={deliveryPage} pages={deliveryPages} setPage={setDeliveryPage} />
          </>
        )}

        {/* ── Farmers tab ── */}
        {tab === "farmers" && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>ID</th><th>Name</th><th>Phone</th><th>Provider</th><th>District</th><th>Village</th><th>Crop</th><th>Contract</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {pagedFarmers.map(f => (
                    <tr key={f.id}>
                      <td className="font-mono text-xs">{f.id}</td>
                      <td className="font-medium text-slate-800">{f.name}</td>
                      <td>{f.phone}</td>
                      <td><span className={`text-xs font-medium px-2 py-0.5 rounded-full ${(f as any).provider === "Airtel Money" ? "bg-red-100 text-red-700" : "bg-yellow-100 text-yellow-700"}`}>{(f as any).provider || "—"}</span></td>
                      <td>{f.district}</td>
                      <td>{f.village}</td>
                      <td>{f.crop}</td>
                      <td className="font-mono text-xs">{f.contract}</td>
                      <td><StatusBadge status={f.status} /></td>
                      <td>
                        {isFieldOfficer && (
                          <div className="flex gap-3">
                            <button className="text-xs text-amber-700 font-semibold" onClick={() => openEditFarmer(f)}>Edit</button>
                            <button className="text-xs text-red-600 font-semibold" onClick={() => deleteFarmer(f)}>Delete</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {pagedFarmers.length === 0 && <tr><td colSpan={12} className="text-center text-slate-400 py-6">No farmers found.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pagination page={farmerPage} pages={farmerPages} setPage={setFarmerPage} />
          </>
        )}

        {/* ── Payouts tab ── */}
        {tab === "payouts" && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Payout</th><th>Delivery</th><th>Farmer</th><th>Amount</th><th>Phone</th><th>Provider</th><th>Status</th><th>Ref / Approved By</th><th>Actions</th></tr></thead>
                <tbody>
                  {pagedPayouts.map(p => (
                    <tr key={p.id}>
                      <td className="font-mono text-xs font-medium">{p.id}</td>
                      <td>{p.deliveryId}</td>
                      <td>{p.farmer}</td>
                      <td>{fmtUGX(p.amount)}</td>
                      <td className="text-xs">{p.phone || "—"}</td>
                      <td><span className={`text-xs font-medium px-2 py-0.5 rounded-full ${p.provider === "Airtel Money" ? "bg-red-100 text-red-700" : "bg-yellow-100 text-yellow-700"}`}>{p.provider}</span></td>
                      <td><StatusBadge status={p.status} /></td>
                      <td className="text-xs">{p.ref || p.approvedBy || "—"}</td>
                      <td className="space-x-2">
                        {canApprove && p.status === "Pending Approval" && (
                          <button className="text-xs text-green-700 font-semibold" onClick={() => approvePayout(p.id)}>Approve</button>
                        )}
                        {canApprove && (p.status === "Approved" || p.status === "Failed") && (
                          <button className="text-xs text-amber-700 font-semibold" onClick={() => sendPayout(p.id)}>{p.status === "Failed" ? "Retry" : "Send MoMo"}</button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {pagedPayouts.length === 0 && <tr><td colSpan={9} className="text-center text-slate-400 py-6">No payouts yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="p-4 text-xs text-slate-500">Maker-checker: approval and sending requires Finance/Admin/GM role.</p>
            <Pagination page={payoutPage} pages={payoutPages} setPage={setPayoutPage} />

          </>
        )}

        {/* ── Forecast tab ── */}
        {tab === "forecast" && (
          <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
            {cropIntake.length === 0 ? (
              <p className="text-sm text-slate-500">No crop intake recorded yet.</p>
            ) : cropIntake.map(f => (
              <div key={f.crop} className="border border-slate-200 rounded-lg p-4">
                <div className="flex justify-between items-start mb-1">
                  <h4 className="font-semibold text-slate-800">{f.crop}</h4>
                  <span className="text-xs text-slate-500">{f.farmers} farmer{f.farmers !== 1 ? "s" : ""}</span>
                </div>
                <p className="text-sm text-slate-500">Delivered: <span className="font-medium text-slate-700">{f.delivered.toLocaleString()} kg</span></p>
                <p className="text-sm text-slate-500">Target: <span className="font-medium text-slate-700">{f.contracted.toLocaleString()} kg</span></p>
                <div className="mt-3 space-y-1.5">
                  <div className="flex justify-between text-xs text-slate-500"><span>Share of total intake</span><span>{Math.round(f.share)}%</span></div>
                  <div className="w-full bg-slate-100 rounded-full h-2">
                    <div className="bg-emerald-600 h-2 rounded-full transition-all" style={{ width: `${f.share}%` }} />
                  </div>
                  <div className="flex justify-between text-xs text-slate-500"><span>Contract fulfilment</span><span>{Math.round(f.fulfilment)}%</span></div>
                  <div className="w-full bg-slate-100 rounded-full h-2">
                    <div className={`h-2 rounded-full transition-all ${f.fulfilment >= 80 ? "bg-green-500" : f.fulfilment >= 50 ? "bg-amber-500" : "bg-red-400"}`} style={{ width: `${f.fulfilment}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Record Delivery Modal ── */}
      <Modal open={open} onClose={() => setOpen(false)} title="Record Farmer Delivery">
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label">Farmer</label>
            <select className="input" required value={form.farmer} onChange={e => {
              const f = db.farmers.find(x => x.name === e.target.value);
              setForm({ ...form, farmer: e.target.value, crop: f?.crop || form.crop, phone: f?.phone || form.phone });
            }}>
              <option value="" disabled>Select registered farmer</option>
              {db.farmers.filter(f => f.status === "Active").map(f => <option key={f.id}>{f.name}</option>)}
            </select>
            {db.farmers.length === 0 && <p className="mt-1 text-xs text-slate-500">No farmers yet. Use &quot;+ Farmer&quot; first.</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Crop</label>
              <select className="input" value={form.crop} onChange={e => setForm({ ...form, crop: e.target.value })}>
                {CROPS.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div><label className="label">Grade</label>
              <select className="input" value={form.grade} onChange={e => setForm({ ...form, grade: e.target.value })}>
                <option>A</option><option>B</option><option>C</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Gross weight (kg)</label>
              <input className="input" type="number" min="0" value={form.grossKg} onChange={e => setForm({ ...form, grossKg: e.target.value })} placeholder="Before deductions" />
            </div>
            <div><label className="label">Deductions (kg)</label>
              <input className="input" type="number" min="0" value={form.deductions} onChange={e => setForm({ ...form, deductions: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Net weight (kg)</label>
              <input className="input" type="number" min="1" value={form.netKg || netCalc || ""} onChange={e => setForm({ ...form, netKg: e.target.value })} placeholder={netCalc > 0 ? `Auto: ${netCalc}` : "Enter manually"} />
            </div>
            <div><label className="label">Unit price (UGX/kg)</label>
              <input className="input" type="number" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Storage Location <span className="text-red-500">*</span></label>
              <select className="input" required value={form.storageLocation} onChange={e => setForm({ ...form, storageLocation: e.target.value })}>
                <option value="" disabled>Select location…</option>
                {(db.storageLocations ?? []).filter(s => s.active).map(s => (
                  <option key={s.id} value={s.name}>{s.name} ({s.type})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Temp on Arrival (°C)</label>
              <input className="input" type="number" step="0.1" value={form.tempOnArrival}
                onChange={e => setForm({ ...form, tempOnArrival: e.target.value })}
                placeholder="e.g. 4.5" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Vehicle Plate</label>
              <input className="input" value={form.vehiclePlate}
                onChange={e => setForm({ ...form, vehiclePlate: e.target.value })}
                placeholder="e.g. UG 123A" />
            </div>
            <div>
              <label className="label">Notes (optional)</label>
              <input className="input" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Quality observations…" />
            </div>
          </div>
          <div className="p-3 bg-slate-50 rounded-lg text-sm text-slate-600">
            Estimated amount: <span className="font-semibold text-slate-800">{fmtUGX(estimatedAmt)}</span>
            <span className="ml-3 text-xs text-slate-400">Captured: {now()}</span>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Save Delivery</button>
          </div>
        </form>
      </Modal>

      {/* ── Add / Edit Farmer Modal ── */}
      <Modal open={showFarmer} onClose={() => { setShowFarmer(false); setEditFarmer(null); }} title={editFarmer ? "Edit Farmer Profile" : "Register Farmer"}>
        <form onSubmit={saveFarmer} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Full Name</label><input className="input" required value={farmerForm.name} onChange={e => setFarmerForm({ ...farmerForm, name: e.target.value })} /></div>
            <div><label className="label">Phone</label><input className="input" required value={farmerForm.phone} onChange={e => setFarmerForm({ ...farmerForm, phone: e.target.value })} placeholder="+256 7XX XXX XXX" /></div>
          </div>
          <div>
            <label className="label">Mobile Money Provider</label>
            <select className="input" value={farmerForm.provider} onChange={e => setFarmerForm({ ...farmerForm, provider: e.target.value as "MTN MoMo" | "Airtel Money" })}>
              {PROVIDERS.map(p => <option key={p}>{p}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Crop</label>
              <select className="input" value={farmerForm.crop} onChange={e => setFarmerForm({ ...farmerForm, crop: e.target.value })}>
                {CROPS.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div><label className="label">Status</label>
              <select className="input" value={farmerForm.status} onChange={e => setFarmerForm({ ...farmerForm, status: e.target.value as "Active" | "Inactive" })}>
                <option>Active</option><option>Inactive</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">District</label><input className="input" value={farmerForm.district} onChange={e => setFarmerForm({ ...farmerForm, district: e.target.value })} /></div>
            <div><label className="label">Village</label><input className="input" value={farmerForm.village} onChange={e => setFarmerForm({ ...farmerForm, village: e.target.value })} /></div>
          </div>

          <div className="flex gap-2 justify-end">
            <button type="button" className="btn-ghost" onClick={() => { setShowFarmer(false); setEditFarmer(null); }}>Cancel</button>
            {editFarmer && (
              <button type="button" className="btn-ghost text-red-600 border-red-200 hover:bg-red-50" onClick={() => deleteFarmer(editFarmer)}>Delete</button>
            )}
            <button className="btn-primary" type="submit">{editFarmer ? "Update Farmer" : "Save Farmer"}</button>
          </div>
        </form>
      </Modal>

      {/* ── Lot Label Modal ── */}
      <Modal open={!!label} onClose={() => setLabel(null)} title={`Lot Label / Receipt ${label?.lot || ""}`}>
        {label && (
          <div className="space-y-3 text-sm">
            <div className="border-2 border-dashed border-slate-300 rounded-lg p-4 text-center">
              <div className="mx-auto mb-3 w-28 h-28 bg-slate-900 text-white grid grid-cols-7 gap-0.5 p-2 rounded">
                {Array.from({ length: 49 }).map((_, i) => <span key={i} className={`${(i * 7 + label.lot.length + i) % 3 === 0 ? "bg-white" : "bg-transparent"}`}></span>)}
              </div>
              <p className="font-mono font-bold text-lg">{label.lot}</p>
              <p className="text-slate-600">{label.crop} · {label.netKg} kg · Grade {label.grade}</p>
              <p className="text-slate-600">{label.farmer} · {label.date}</p>
              {label.storageLocation && <p className="text-xs text-slate-500">Storage: {label.storageLocation}</p>}
              {label.vehiclePlate && <p className="text-xs text-slate-500">Vehicle: {label.vehiclePlate}</p>}
              {label.tempOnArrival != null && <p className="text-xs text-slate-500">Temp: {label.tempOnArrival}°C</p>}
              <p className="font-semibold mt-1">{fmtUGX(label.amount)}</p>
            </div>
            <div className="flex gap-2 justify-end">
              <button className="btn-ghost" onClick={() => window.print()}>Print Label</button>
              <button className="btn-primary" onClick={() => { navigator.clipboard?.writeText(`${label.lot} ${label.farmer} ${label.crop} ${label.netKg}kg`); }}>Copy Ref</button>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
