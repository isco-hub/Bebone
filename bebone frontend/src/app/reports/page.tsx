"use client";
import { useMemo, useState, useEffect } from "react";
import AppShell from "@/components/AppShell";
import { useDB, addAudit, can } from "@/lib/store";
import { downloadCSV, printSection } from "@/lib/utils";
import { todayISO } from "@/lib/production";
import {
  REPORT_DEFINITIONS, branchOptions, buildDocuments, buildReportRows,
  resolveScope,
  type OperationalDocument, type ReportId, type ReportPeriod, type ReportRow,
} from "@/lib/reports";

const DOC_PAGE = 20;
const PREVIEW_PAGE = 25;

// Sensitive reports restricted to Finance/GM/Admin
const RESTRICTED: ReportId[] = ["receivables", "farmers", "compliance"];

function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between px-4 py-2 border-t border-slate-200 text-xs text-slate-500">
      <span>{total} records · page {page} of {pages}</span>
      <div className="flex gap-1">
        <button disabled={page === 1} onClick={() => onPage(page - 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">‹</button>
        <button disabled={page === pages} onClick={() => onPage(page + 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">›</button>
      </div>
    </div>
  );
}

export default function ReportsPage() {
  const { db, update, refresh } = useDB();
  const role = db.session?.role || "";
  const canFinance = can(role, "export") || can(role, "admin"); // Finance + GM get full export + restricted reports
  const today = todayISO();

  const [period, setPeriod] = useState<ReportPeriod>("today");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [branch, setBranch] = useState("All Branches");
  const [selectedReport, setSelectedReport] = useState<ReportId>("production");
  const [docQuery, setDocQuery] = useState("");
  const [lastGenerated, setLastGenerated] = useState("");
  const [docPage, setDocPage] = useState(1);
  const [previewPage, setPreviewPage] = useState(1);
  const [lastUpdated, setLastUpdated] = useState("");
  useEffect(() => {
    const t = setInterval(() => {
      refresh();
      setLastUpdated(new Date().toLocaleTimeString());
    }, 10_000);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // also update timestamp whenever db changes
  useEffect(() => { setLastUpdated(new Date().toLocaleTimeString()); }, [db]);

  const scope = useMemo(() => resolveScope(period, from, to), [period, from, to]);
  const branches = useMemo(() => branchOptions(db), [db]);
  const activeBranch = branches.includes(branch) ? branch : "All Branches";

  // W9: only compute the selected report lazily; KPI counts are cheap direct filters
  const selectedRows = useMemo(
    () => buildReportRows(db, selectedReport, scope, activeBranch),
    [db, selectedReport, scope, activeBranch],
  );

  const kpiCounts = useMemo(() => ({
    production: db.batches.filter(b => scope.all || (b.date >= scope.from && b.date <= scope.to)).length,
    farmers: db.deliveries.filter(d => scope.all || (d.date >= scope.from && d.date <= scope.to)).length,
    sales: db.orders.filter(o => scope.all || (o.date >= scope.from && o.date <= scope.to)).length,
    compliance: db.lots.length,
  }), [db, scope]);

  const documents = useMemo(
    () => buildDocuments(db, scope, activeBranch),
    [db, scope, activeBranch],
  );

  const filteredDocuments = useMemo(() => {
    const query = docQuery.trim().toLowerCase();
    if (!query) return documents;
    return documents.filter(doc =>
      [doc.id, doc.kind, doc.recordId, doc.party, doc.branch, doc.status].join(" ").toLowerCase().includes(query)
    );
  }, [documents, docQuery]);

  // reset pages when filters change
  useEffect(() => { setPreviewPage(1); }, [selectedReport, scope, activeBranch]);
  useEffect(() => { setDocPage(1); }, [filteredDocuments.length]);

  const selected = REPORT_DEFINITIONS.find(def => def.id === selectedReport) || REPORT_DEFINITIONS[0];
  const columns = selectedRows.length ? Object.keys(selectedRows[0]) : [];
  const pagedPreview = selectedRows.slice((previewPage - 1) * PREVIEW_PAGE, previewPage * PREVIEW_PAGE);
  const pagedDocs = filteredDocuments.slice((docPage - 1) * DOC_PAGE, docPage * DOC_PAGE);
  const recentExports = db.audit.filter(a => a.action === "REPORT").slice(0, 6);

  const liveCounts = [
    { label: "Batches in scope", value: kpiCounts.production },
    { label: "Deliveries in scope", value: kpiCounts.farmers },
    { label: "Orders in scope", value: kpiCounts.sales },
    { label: "Lots / QC records", value: kpiCounts.compliance },
    { label: "Operational documents", value: documents.length },
  ];

  const resetScope = () => { setPeriod("today"); setFrom(today); setTo(today); setBranch("All Branches"); };

  const printReport = (name: string, rows: ReportRow[]) => {
    if (!rows.length) return;
    const headers = Object.keys(rows[0]);
    const meta = `<p><strong>Period:</strong> ${esc(scope.label)} &nbsp;|&nbsp; <strong>Scope:</strong> ${esc(activeBranch)} &nbsp;|&nbsp; <strong>Records:</strong> ${rows.length} &nbsp;|&nbsp; <strong>Generated:</strong> ${esc(new Date().toLocaleString())}</p>`;
    const html = `${meta}<table><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${headers.map(h => `<td>${esc(row[h])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    printSection(name, html);
  };

  const generateReport = (id: ReportId, name: string, mode: "csv" | "pdf") => {
    // W10: block restricted reports for non-Finance users
    if (RESTRICTED.includes(id) && !canFinance) {
      alert("This report requires Finance/GM/Admin role.");
      return;
    }
    const rows = id === selectedReport ? selectedRows : buildReportRows(db, id, scope, activeBranch);
    if (!rows.length) return;
    update(d => addAudit(d, "REPORT", name, `Generated ${mode.toUpperCase()} · ${rows.length} record(s) · ${scope.label} · ${activeBranch}`));
    setLastGenerated(`${name} · ${rows.length} record(s) · ${new Date().toLocaleTimeString()}`);
    if (mode === "csv") {
      const filename = `${id}-${scope.from}-${scope.to}-${activeBranch.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`;
      downloadCSV(filename, rows);
    } else {
      printReport(name, rows);
    }
  };

  const printDocument = (doc: OperationalDocument) => {
    const meta = [
      ["Document No.", doc.id], ["Record", doc.recordId], ["Party", doc.party],
      ["Branch", doc.branch], ["Date", doc.date || "—"], ["Status", doc.status],
    ];
    const html = `<p><strong>Beb Wine Company Limited</strong> · Generated ${esc(new Date().toLocaleString())}</p><table><tbody>${meta.map(([l, v]) => `<tr><th style="width:28%">${esc(l)}</th><td>${esc(v)}</td></tr>`).join("")}</tbody></table><h3>${esc(doc.kind)}</h3><table><tbody>${doc.details.map(d => `<tr><th style="width:28%">${esc(d.label)}</th><td>${esc(d.value)}</td></tr>`).join("")}</tbody></table>${doc.note ? `<p><strong>Notes:</strong> ${esc(doc.note)}</p>` : ""}`;
    printSection(`${doc.kind} — ${doc.id}`, html);
  };

  return (
    <AppShell title="Reports & Documents" action={
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-1.5 text-xs text-green-700">
          <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
          LIVE{lastUpdated && ` · ${lastUpdated}`}
        </span>
        <button type="button" className="btn-ghost" onClick={() => { refresh(); setLastUpdated(new Date().toLocaleTimeString()); }}>Refresh</button>
      </div>
    }>
      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
        {liveCounts.map(item => (
          <div key={item.label} className="card p-4">
            <p className="text-xs text-slate-500">{item.label}</p>
            <p className="text-2xl font-bold text-slate-800 mt-1">{item.value.toLocaleString()}</p>
          </div>
        ))}
      </div>

      {/* Scope bar */}
      <div className="card p-5 mb-6">
        <div className="flex flex-col xl:flex-row xl:items-end gap-4">
          <div className="flex-1">
            <h3 className="font-semibold text-slate-800">Report scope</h3>
            <p className="text-sm text-slate-500">Reports and documents are built directly from the shared operational database and update with live records.</p>
            <p className="text-xs text-slate-400 mt-1">{scope.label} · {activeBranch} · {selected.mode === "snapshot" ? "Current snapshot" : "Date-range"}</p>
            {lastGenerated && <p className="text-xs text-green-700 mt-2">✓ {lastGenerated}</p>}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="label">Period</label>
              <select className="input !w-auto" value={period} onChange={e => setPeriod(e.target.value as ReportPeriod)}>
                <option value="today">Today</option>
                <option value="week">This Week</option>
                <option value="month">This Month</option>
                <option value="custom">Custom Range</option>
                <option value="all">All Time</option>
              </select>
            </div>
            {period === "custom" && (
              <>
                <div><label className="label">From</label><input type="date" className="input !w-auto" value={from} onChange={e => setFrom(e.target.value)} /></div>
                <div><label className="label">To</label><input type="date" className="input !w-auto" value={to} onChange={e => setTo(e.target.value)} /></div>
              </>
            )}
            <div>
              <label className="label">Branch</label>
              <select className="input !w-auto" value={activeBranch} onChange={e => setBranch(e.target.value)}>
                {branches.map(item => <option key={item}>{item}</option>)}
              </select>
            </div>
            <button type="button" className="btn-ghost" onClick={resetScope}>Reset</button>
          </div>
        </div>
        <p className="text-[11px] text-slate-400 mt-3">Stock, receivables, lot traceability, and compliance are current snapshots. Financial and production reports honour the selected date range.</p>
      </div>

      {/* Report cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
        {REPORT_DEFINITIONS.map(report => {
          const isRestricted = RESTRICTED.includes(report.id) && !canFinance;
          const active = selected.id === report.id;
          const count = active ? selectedRows.length : kpiCounts[report.id as keyof typeof kpiCounts] ?? "—";
          return (
            <div key={report.id} className={`card p-5 flex flex-col ${active ? "ring-2 ring-amber-500" : ""} ${isRestricted ? "opacity-60" : ""}`}>
              <button type="button" className="text-left flex-1" onClick={() => !isRestricted && setSelectedReport(report.id)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center font-bold text-lg">▥</div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-1 rounded-full">{report.cadence}</span>
                    {isRestricted
                      ? <span className="text-[11px] bg-red-50 text-red-600 px-2 py-1 rounded-full">Finance/GM only</span>
                      : <span className={`text-[11px] px-2 py-1 rounded-full ${count ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-500"}`}>{typeof count === "number" ? count : count} records</span>
                    }
                  </div>
                </div>
                <h4 className="mt-4 font-semibold text-slate-800">{report.name}</h4>
                <p className="mt-1 text-sm text-slate-500">{report.description}</p>
                <p className="mt-2 text-[11px] text-slate-400">{report.mode === "snapshot" ? "Snapshot" : "Period"} · {report.formats}</p>
              </button>
              <div className="mt-4 flex items-center justify-between">
                <button type="button" className="btn-ghost text-xs disabled:opacity-40" disabled={isRestricted} onClick={() => setSelectedReport(report.id)}>Preview</button>
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost text-xs disabled:opacity-40" disabled={isRestricted} onClick={() => generateReport(report.id, report.name, "csv")}>CSV</button>
                  <button type="button" className="btn-primary text-xs disabled:opacity-40" disabled={isRestricted} onClick={() => generateReport(report.id, report.name, "pdf")}>PDF</button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Preview table — W4: paginated */}
      <div className="card mb-6">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h3 className="font-semibold text-slate-800">{selected.name}</h3>
            <p className="text-xs text-slate-500">{scope.label} · {activeBranch} · {selectedRows.length} live record(s)</p>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn-ghost text-xs disabled:opacity-40" disabled={!selectedRows.length} onClick={() => generateReport(selected.id, selected.name, "csv")}>Export CSV</button>
            <button type="button" className="btn-primary text-xs disabled:opacity-40" disabled={!selectedRows.length} onClick={() => generateReport(selected.id, selected.name, "pdf")}>Print / PDF</button>
          </div>
        </div>
        {selectedRows.length ? (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead><tr>{columns.map(col => <th key={col}>{col}</th>)}</tr></thead>
                <tbody>
                  {pagedPreview.map((row, i) => (
                    <tr key={`${selected.id}-${i}`} className={row["Batch"] === "TOTAL" || row["Order"] === "TOTAL" || row["SKU"] === "TOTAL" || row["Lot"] === "TOTAL" ? "font-bold bg-slate-50" : ""}>
                      {columns.map(col => <td key={col}>{formatCell(row[col])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={previewPage} total={selectedRows.length} size={PREVIEW_PAGE} onPage={setPreviewPage} />
          </>
        ) : (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-700">No live records match this report and scope.</p>
            <p className="text-xs text-slate-500 mt-1">Create the underlying operational records or change the period/branch filters.</p>
          </div>
        )}
      </div>

      {/* Documents + recent exports */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
        <div className="card xl:col-span-3">
          <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h3 className="font-semibold text-slate-800">Operational documents</h3>
              <p className="text-xs text-slate-500">Receipts, batch records, QC certificates, dispatch notes, payout advices, and work orders generated from real records.</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">{filteredDocuments.length} document(s)</span>
              <input className="input !w-56" value={docQuery} onChange={e => { setDocQuery(e.target.value); setDocPage(1); }} placeholder="Search document or party" />
            </div>
          </div>
          {pagedDocs.length ? (
            <>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Document</th><th>Type</th><th>Record</th><th>Party</th><th>Branch</th><th>Date</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {pagedDocs.map(doc => {
                      const isPayoutOrAR = doc.kind === "Payout Advice" || doc.kind === "Dispatch Note / PoD";
                      const blocked = isPayoutOrAR && !canFinance;
                      return (
                        <tr key={doc.id}>
                          <td className="font-mono text-xs font-medium">{doc.id}</td>
                          <td>{doc.kind}</td>
                          <td className="text-xs">{doc.recordId}</td>
                          <td>{doc.party}</td>
                          <td>{doc.branch}</td>
                          <td>{doc.date || "—"}</td>
                          <td className="text-xs">{doc.status}</td>
                          <td>
                            {blocked
                              ? <span className="text-xs text-slate-400">Finance only</span>
                              : <button type="button" className="text-xs text-amber-700 font-semibold" onClick={() => printDocument(doc)}>Print</button>
                            }
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {/* W3: paginated documents */}
              <Pager page={docPage} total={filteredDocuments.length} size={DOC_PAGE} onPage={setDocPage} />
            </>
          ) : (
            <p className="p-6 text-sm text-slate-500">{docQuery ? "No documents match your search." : "No operational documents yet. Records will appear here as deliveries, batches, QC decisions, dispatches, payouts, and work orders are created."}</p>
          )}
        </div>

        <div className="card p-5">
          <h3 className="font-semibold text-slate-800">Recent exports</h3>
          <p className="text-xs text-slate-500 mt-1">Persisted report generation audit entries.</p>
          <div className="mt-4 space-y-3">
            {recentExports.map(entry => (
              <div key={`${entry.time}-${entry.entity}`} className="border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                <p className="text-sm font-medium text-slate-700">{entry.entity}</p>
                <p className="text-xs text-slate-500 mt-0.5">{entry.detail}</p>
                <p className="text-[11px] text-slate-400 mt-1">{entry.user} · {formatDateTime(entry.time)}</p>
              </div>
            ))}
            {!recentExports.length && <p className="text-sm text-slate-500">No reports generated yet.</p>}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function formatCell(value: string | number | undefined) {
  return typeof value === "number" ? value.toLocaleString() : String(value ?? "—");
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function esc(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char));
}
