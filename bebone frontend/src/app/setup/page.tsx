"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setup, roleHome } from "@/lib/store";

export default function SetupPage() {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "", branch: "Lira HQ" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (form.password.length < 8) { setError("Password must be at least 8 characters"); return; }
    if (form.password !== form.confirm) { setError("Passwords do not match"); return; }
    setLoading(true);
    try {
      const session = await setup(form.name, form.email, form.password, "GM / Executive", form.branch);
      router.push(roleHome(session.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Setup failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-white relative overflow-hidden">
      {/* Subtle amber glows */}
      <div className="absolute -top-20 -left-20 w-[400px] h-[400px] rounded-full blur-3xl pointer-events-none" style={{ background: "rgba(217,119,6,0.08)" }}/>
      <div className="absolute bottom-0 right-0 w-[350px] h-[350px] rounded-full blur-3xl pointer-events-none" style={{ background: "rgba(245,158,11,0.07)" }}/>

      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex items-center gap-3 mb-8 justify-center">
          <div className="w-11 h-11 rounded-xl bg-amber-600 flex items-center justify-center font-extrabold text-white text-xl">B</div>
          <div>
            <div className="text-xl font-bold text-slate-800">BebOne</div>
            <div className="text-xs text-amber-600 tracking-widest uppercase">Beb Wine Company</div>
          </div>
        </div>

        {/* Card */}
        <div className="bg-white rounded-3xl p-8 shadow-xl border border-slate-100">
          <h1 className="text-3xl font-bold text-slate-800 mb-1">Sign Up</h1>
          <p className="text-slate-500 text-sm mb-7">Create the first administrator account</p>

          <form onSubmit={submit} className="space-y-4">
            {/* Full Name */}
            <div className="flex items-center rounded-xl px-4 py-3 border border-slate-200 bg-slate-50 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
              <input
                className="flex-1 bg-transparent text-slate-800 placeholder-slate-400 text-sm outline-none"
                placeholder="Full Name"
                value={form.name}
                onChange={e => setForm({...form, name: e.target.value})}
                required
              />
              <svg className="w-5 h-5 text-slate-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
              </svg>
            </div>

            {/* Email */}
            <div className="flex items-center rounded-xl px-4 py-3 border border-slate-200 bg-slate-50 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
              <input
                className="flex-1 bg-transparent text-slate-800 placeholder-slate-400 text-sm outline-none"
                type="email"
                placeholder="Email Address"
                value={form.email}
                onChange={e => setForm({...form, email: e.target.value})}
                required
              />
              <svg className="w-5 h-5 text-slate-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
              </svg>
            </div>

            {/* Branch */}
            <div className="flex items-center rounded-xl px-4 py-3 border border-slate-200 bg-slate-50 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
              <select
                className="flex-1 bg-transparent text-slate-800 text-sm outline-none appearance-none"
                value={form.branch}
                onChange={e => setForm({...form, branch: e.target.value})}
              >
                <option>Lira HQ</option>
                <option>Lira Plant</option>
                <option>Kampala Depot</option>
                <option>Gulu Branch</option>
                <option>Apac Field</option>
              </select>
              <svg className="w-4 h-4 text-slate-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
              </svg>
            </div>

            {/* Password */}
            <div className="flex items-center rounded-xl px-4 py-3 border border-slate-200 bg-slate-50 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
              <input
                className="flex-1 bg-transparent text-slate-800 placeholder-slate-400 text-sm outline-none"
                type="password"
                placeholder="Password"
                value={form.password}
                onChange={e => setForm({...form, password: e.target.value})}
                required
              />
              <svg className="w-5 h-5 text-slate-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
              </svg>
            </div>

            {/* Confirm Password */}
            <div className="flex items-center rounded-xl px-4 py-3 border border-slate-200 bg-slate-50 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
              <input
                className="flex-1 bg-transparent text-slate-800 placeholder-slate-400 text-sm outline-none"
                type="password"
                placeholder="Confirm Password"
                value={form.confirm}
                onChange={e => setForm({...form, confirm: e.target.value})}
                required
              />
              <svg className="w-5 h-5 text-slate-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>

            {error && <p className="text-red-500 text-xs">{error}</p>}

            {/* Submit button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-xl font-bold text-white text-base mt-1 bg-amber-600 hover:bg-amber-500 transition-colors shadow-lg shadow-amber-200"
            >
              {loading ? "Creating account..." : "Create Account"}
            </button>
          </form>

          <p className="text-center text-slate-500 text-sm mt-5">
            Already have an account?{" "}
            <Link href="/login" className="font-bold text-amber-600 hover:text-amber-500">Login</Link>
          </p>
        </div>

        <p className="text-center text-slate-400 text-xs mt-6">
          © 2026 Beb Wine Company Limited
        </p>
      </div>
    </div>
  );
}
