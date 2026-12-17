"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { login, roleHome } from "@/lib/store";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!username || !password) { setError("Username and password are required"); return; }
    setLoading(true);
    try {
      const session = await login(username, password);
      router.push(roleHome(session.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-white relative overflow-hidden">
      {/* Subtle amber glow top-left */}
      <div className="absolute -top-20 -left-20 w-[400px] h-[400px] rounded-full blur-3xl pointer-events-none" style={{ background: "rgba(217,119,6,0.08)" }}/>
      {/* Subtle amber glow bottom-right */}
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
          <h1 className="text-3xl font-bold text-slate-800 mb-1">Login</h1>
          <p className="text-slate-500 text-sm mb-7">Welcome back, please login to your account</p>

          <form onSubmit={submit} className="space-y-4">
            {/* Username */}
            <div className="flex items-center rounded-xl px-4 py-3 border border-slate-200 bg-slate-50 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
              <input
                className="flex-1 bg-transparent text-slate-800 placeholder-slate-400 text-sm outline-none"
                type="text"
                placeholder="User Name"
                autoComplete="username"
                value={username}
                onChange={e => setUsername(e.target.value)}
              />
              <svg className="w-5 h-5 text-slate-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
              </svg>
            </div>

            {/* Password */}
            <div className="flex items-center rounded-xl px-4 py-3 border border-slate-200 bg-slate-50 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
              <input
                className="flex-1 bg-transparent text-slate-800 placeholder-slate-400 text-sm outline-none"
                type={showPassword ? "text" : "password"}
                placeholder="Password"
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              <button type="button" onClick={() => setShowPassword(v => !v)} className="shrink-0">
                {showPassword ? (
                  <svg className="w-5 h-5 text-slate-400" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5 text-slate-400" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
                  </svg>
                )}
              </button>
            </div>

            {/* Remember me */}
            <label className="flex items-center gap-2 cursor-pointer">
              <div
                onClick={() => setRemember(v => !v)}
                className="w-5 h-5 rounded flex items-center justify-center shrink-0 transition-colors"
                style={{ background: remember ? "#d97706" : "#f1f5f9", border: `1px solid ${remember ? "#d97706" : "#cbd5e1"}` }}
              >
                {remember && (
                  <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                )}
              </div>
              <span className="text-slate-600 text-sm">Remember me</span>
            </label>

            {error && <p className="text-red-500 text-xs">{error}</p>}

            {/* Login button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-xl font-bold text-white text-base mt-1 bg-amber-600 hover:bg-amber-500 transition-colors shadow-lg shadow-amber-200"
            >
              {loading ? "Signing in..." : "Login"}
            </button>
          </form>

          <p className="text-center text-slate-500 text-sm mt-5">
            Don&apos;t have an account?{" "}
            <Link href="/setup" className="font-bold text-amber-600 hover:text-amber-500">Signup</Link>
          </p>
        </div>

        <p className="text-center text-slate-400 text-xs mt-6">
          © 2026 Beb Wine Company Limited
        </p>
      </div>
    </div>
  );
}
