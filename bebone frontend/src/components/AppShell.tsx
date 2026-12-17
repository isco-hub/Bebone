"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useDB, logout, allowedNav, canAccess, roleHome } from "@/lib/store";

export default function AppShell({ children, title, action }: { children: React.ReactNode; title: string; action?: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { db } = useDB();
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [hadSession, setHadSession] = useState(false);
  const role = db.session?.role || "";
  const user = db.session || { name: "User", role: "Role", branch: "" };
  const nav = allowedNav(role);
  const highAlerts = db.alerts.filter(a => a.severity === 'high').length;
  const pendingSync = db.syncQueue.filter(s => s.status === 'Pending Sync').length;
  useEffect(() => {
    setOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const on = () => setOnline(true); const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  useEffect(() => {
    if (role) setHadSession(true);
    else if (hadSession) router.replace('/login');
  }, [role, hadSession, router]);
  useEffect(() => {
    if (role && !canAccess(role, path)) router.replace(roleHome(role));
  }, [role, path, router]);
  const signOut = async () => { await logout(); router.push('/login'); };
  const initials = user.name.split(' ').map(s=>s[0]).slice(0,2).join('');
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="lg:hidden sticky top-0 z-40 flex items-center justify-between bg-[#1a2e22] text-white px-4 py-3 shadow">
        <button onClick={() => setOpen(!open)} className="p-2 -ml-2 rounded hover:bg-white/10" aria-label="Menu">
          <svg width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h16M3 11h16M3 16h16"/></svg>
        </button>
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded bg-amber-600 flex items-center justify-center text-xs font-bold">B</span>
          <span className="font-bold tracking-wide">BebOne</span>
        </div>
        <div className="relative text-sm">🔔{highAlerts > 0 && <span className="absolute -top-1 -right-2 bg-red-500 text-[10px] rounded-full w-4 h-4 flex items-center justify-center">{highAlerts}</span>}</div>
      </div>
      {open && <div className="fixed inset-0 bg-black/40 z-40 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={`fixed top-0 left-0 z-50 h-full w-64 bg-[#17281d] text-slate-100 flex flex-col transform transition-transform duration-200 lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="px-5 py-5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-600 flex items-center justify-center font-extrabold text-white text-lg">B</div>
            <div><div className="font-bold text-lg leading-tight">BebOne</div><div className="text-[11px] text-slate-300">Beb Wine Operations</div></div>
          </div>
        </div>
        <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto">
          {nav.map(n => { const active = path === n.href || path.startsWith(n.href + '/'); return (
            <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${active ? 'bg-amber-600 text-white' : 'text-slate-200 hover:bg-white/10'}`}>
              <span className="w-5 text-center text-base">{n.icon}</span>{n.label}
            </Link>); })}
        </nav>
        <div className="px-4 py-4 border-t border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-amber-700 flex items-center justify-center text-sm font-bold">{initials}</div>
            <div className="min-w-0"><div className="text-sm font-medium truncate">{user.name}</div><div className="text-[11px] text-slate-300 truncate">{user.role} · {user.branch}</div></div>
          </div>
          <button onClick={signOut} className="mt-3 block text-xs text-slate-300 hover:text-white">Sign out</button>
        </div>
      </aside>
      <div className="lg:pl-64">
        <header className="hidden lg:flex sticky top-0 z-30 items-center justify-between bg-white/90 backdrop-blur border-b border-slate-200 px-6 py-3">
          <div><h1 className="text-xl font-bold text-slate-800">{title}</h1><p className="text-xs text-slate-500">Beb Wine Company Limited · Lira, Uganda</p></div>
          <div className="flex items-center gap-3">
            <div className={`hidden md:flex items-center gap-2 text-xs px-3 py-1.5 rounded-full ${online ? 'text-green-700 bg-green-50' : 'text-amber-700 bg-amber-50'}`}>
              <span className={`w-2 h-2 rounded-full ${online ? 'bg-green-500' : 'bg-amber-500'}`}></span>{online ? 'System online' : 'Offline mode'}{pendingSync>0 ? ` · ${pendingSync} pending sync` : ' · Synced'}
            </div>
            <Link href="/notifications" className="relative w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center" aria-label="Notifications">🔔{highAlerts > 0 && <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] rounded-full w-4 h-4 flex items-center justify-center">{highAlerts}</span>}</Link>
            <div className="w-9 h-9 rounded-full bg-amber-700 text-white flex items-center justify-center text-sm font-bold">{initials}</div>
          </div>
        </header>
        <main className="p-4 md:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5 lg:hidden">
            <h1 className="text-xl font-bold text-slate-800">{title}</h1>{action}
          </div>
          <div className="hidden lg:flex items-center justify-end mb-4">{action}</div>
          {children}
        </main>
      </div>
    </div>
  );
}
