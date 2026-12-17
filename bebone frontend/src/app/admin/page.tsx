"use client";
import { useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import { StatusBadge } from "@/components/Ui";
import { useDB, addAudit, resetDB, can, fetchUsers, createUser, setUserStatus, fetchHealth } from "@/lib/store";
import type { UserRecord } from "@/lib/schema";

type Health = { ok: boolean; database: string; version: number; users: number; counts: Record<string, number> };

export default function AdminPage() {
  const { db, update } = useDB();
  const role = db.session?.role || "";
  const sessionName = db.session?.name || "";
  const canManageUsers = can(role, "admin") || can(role, "approve");

  const [users, setUsers] = useState<UserRecord[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [urole, setUrole] = useState("Field Officer");
  const [branch, setBranch] = useState("Lira Plant");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => {
    try {
      const [u, h] = await Promise.all([fetchUsers(), fetchHealth()]);
      setUsers(u);
      setHealth(h);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load admin data");
    }
  };

  useEffect(() => { load(); }, []);

  const addUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setNotice("");
    if (!canManageUsers) { setError("Admin/Finance/GM required"); return; }
    try {
      await createUser({ name: name || email, email, password, role: urole, branch });
      update(d => addAudit(d, "CREATE", "User", `${name || email} (${urole}, ${branch})`));
      setNotice(`User ${name || email} created`);
      setName(""); setEmail(""); setPassword("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create user");
    }
  };

  const toggleStatus = async (u: UserRecord) => {
    if (u.name === sessionName) { setError("You cannot change your own account status."); return; }
    const next: "Active" | "Inactive" = u.status === "Active" ? "Inactive" : "Active";
    const verb = next === "Inactive" ? "Deactivate" : "Reactivate";
    if (!confirm(`${verb} ${u.name} (${u.role})?${next === "Inactive" ? " Their active sessions will be terminated immediately." : ""}`)) return;
    setError(""); setNotice("");
    try {
      await setUserStatus(u.id, next);
      update(d => addAudit(d, next === "Inactive" ? "DEACTIVATE" : "REACTIVATE", "User", `${u.name} (${u.role}, ${u.branch}) → ${next}`));
      setNotice(`${u.name} ${next === "Inactive" ? "deactivated" : "reactivated"} successfully.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update user status");
    }
  };

  const exportData = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `bebone-operational-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    update(d => addAudit(d, "EXPORT", "System", "Operational data exported as JSON"));
  };

  const clearData = async () => {
    if (!confirm("Clear all operational data? Users and sessions will remain, but farmers, deliveries, batches, stock, orders, work orders, downtime, spares, alerts, and audit history will be deleted.")) return;
    try {
      await resetDB();
      setNotice("Operational data cleared");
      setError("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to clear data");
    }
  };

  const counts = health?.counts || {};
  const healthRows: [string, string][] = [
    ["API / App", health?.ok ? "Online" : "Unavailable"],
    ["Database", health ? health.database : "Checking"],
    ["State version", health ? String(health.version) : "—"],
    ["Users", health ? String(health.users) : String(users.length)],
    ["Batches", String(counts.batches || 0)],
    ["Work orders", String(counts.workOrders || 0)],
    ["Downtime events", String(counts.downtimeEvents || 0)],
    ["Orders", String(counts.orders || 0)],
    ["Deliveries", String(counts.deliveries || 0)],
    ["Stock rows", String(counts.stock || 0)],
  ];

  return (
    <AppShell title="Administration & Security">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-6">
        <div className="card">
          <div className="p-4 border-b border-slate-200">
            <h3 className="font-semibold text-slate-800">Users & Roles (RBAC)</h3>
            <p className="text-xs text-slate-500">Live accounts stored in the BebOne database. Role/branch scoped access.</p>
          </div>
          <form onSubmit={addUser} className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-slate-100">
            <input className="input" placeholder="Full name" value={name} onChange={e => setName(e.target.value)} required />
            <input className="input" placeholder="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
            <input className="input" placeholder="Temporary password (min 8)" type="password" value={password} onChange={e => setPassword(e.target.value)} required />
            <div className="flex gap-2">
              <select className="input" value={branch} onChange={e => setBranch(e.target.value)}>
                <option>Lira HQ</option><option>Lira Plant</option><option>Kampala Depot</option><option>Gulu Branch</option><option>Apac Field</option>
              </select>
              <button className="btn-primary" type="submit">Add</button>
            </div>
            <select className="input sm:col-span-2" value={urole} onChange={e => setUrole(e.target.value)}>
              <option>GM / Executive</option><option>Production Manager</option><option>QA Officer</option>
              <option>Inventory Manager</option><option>Sales/Branch Manager</option><option>Field Officer</option>
              <option>Finance/Admin</option><option>Maintenance Tech</option>
            </select>
            {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}
            {notice && <p className="text-sm text-green-700 sm:col-span-2">{notice}</p>}
          </form>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th><th>Email</th><th>Role</th><th>Branch</th><th>Status</th>
                  {canManageUsers && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id} className={u.status === "Inactive" ? "opacity-60" : ""}>
                    <td className="font-medium text-slate-800">{u.name}</td>
                    <td>{u.email}</td>
                    <td>{u.role}</td>
                    <td>{u.branch}</td>
                    <td><StatusBadge status={u.status} /></td>
                    {canManageUsers && (
                      <td>
                        {u.name === sessionName
                          ? <span className="text-xs text-slate-400">You</span>
                          : (
                            <button
                              className={`text-xs font-semibold ${u.status === "Active" ? "text-red-600 hover:text-red-800" : "text-green-700 hover:text-green-900"}`}
                              onClick={() => toggleStatus(u)}
                            >
                              {u.status === "Active" ? "Deactivate" : "Reactivate"}
                            </button>
                          )
                        }
                      </td>
                    )}
                  </tr>
                ))}
                {!users.length && (
                  <tr><td colSpan={canManageUsers ? 6 : 5} className="text-center text-slate-500 py-6">No users loaded.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="font-semibold text-slate-800 mb-1">System Health</h3>
          <p className="text-xs text-slate-500 mb-4">Live backend, database, and operational counts</p>
          <div className="space-y-2">
            {healthRows.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0">
                <span className="text-sm text-slate-600">{k}</span>
                <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
                  <span className={`w-2 h-2 rounded-full ${v === "Unavailable" ? "bg-red-500" : "bg-green-500"}`} />
                  {v}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-5 flex gap-2 flex-wrap">
            <button className="btn-ghost" onClick={load}>Refresh</button>
            <button className="btn-ghost" onClick={exportData}>Export Data</button>
            <button className="btn-ghost text-red-700 border-red-200" onClick={clearData}>Clear Operational Data</button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="p-4 border-b border-slate-200">
          <h3 className="font-semibold text-slate-800">Audit Log</h3>
          <p className="text-xs text-slate-500">Sensitive actions are recorded with user/time/entity and synced to all devices.</p>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Entity</th><th>Detail</th></tr></thead>
            <tbody>
              {db.audit.map((a, i) => (
                <tr key={i}>
                  <td className="text-xs whitespace-nowrap">{a.time}</td>
                  <td>{a.user}</td>
                  <td><span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">{a.action}</span></td>
                  <td className="font-medium text-slate-800">{a.entity}</td>
                  <td className="text-xs text-slate-500 whitespace-normal min-w-[240px]">{a.detail}</td>
                </tr>
              ))}
              {!db.audit.length && <tr><td colSpan={5} className="text-center text-slate-500 py-6">No audit entries yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
