"use client";
import { useState, useEffect } from "react";
import Link from "next/link";

const NAV = [
  { label: "Products", href: "#products" },
  { label: "About",    href: "#about"    },
  { label: "Story",    href: "#story"    },
  { label: "Contact",  href: "#contact"  },
];

const PRODUCTS = [
  { name: "Beb Big Men 330ml Can",  tag: "Bold & Refreshing", desc: "A full-bodied craft blend brewed for the bold. Crisp, clean, and made for the moment.", from: "#78350f", to: "#b45309", badge: "Best Seller",   vol: "330ml · Can" },
  { name: "Beb Mixed Fruit 500ml",  tag: "Tropical Burst",    desc: "A vibrant fusion of Uganda's finest tropical fruits. Naturally refreshing, every sip.",   from: "#c2410c", to: "#ca8a04", badge: "Fan Favourite", vol: "500ml · PET" },
  { name: "Beb Mixed Fruit 1L",     tag: "Family Size",       desc: "More of what you love. Share the tropical goodness with everyone at the table.",            from: "#a16207", to: "#4d7c0f", badge: "Value Pack",    vol: "1L · PET"    },
  { name: "Beb Kombucha 330ml",     tag: "Live & Lively",     desc: "Naturally fermented, gut-friendly kombucha with a tangy twist. Wellness in every can.",    from: "#065f46", to: "#0f766e", badge: "Health Pick",   vol: "330ml · Can" },
  { name: "Beb Box Wine 5L",        tag: "Celebrate Big",     desc: "Premium Ugandan wine in a convenient box. Perfect for gatherings, events, and celebrations.", from: "#581c87", to: "#9f1239", badge: "Premium",       vol: "5L · Box"    },
];

const STATS = [
  { value: "18,000+", label: "Cartons per day"   },
  { value: "2,000+",  label: "Contract farmers"      },
  { value: "10+",     label: "Branches & depots" },
  { value: "5",       label: "Export markets"    },
];

const VALUES = [
  { icon: "🌿", title: "Farm to Bottle",   desc: "We source directly from over 2,000 contracted farmers across Northern Uganda, ensuring freshness and fair pay at every harvest." },
  { icon: "🏭", title: "Lira Crafted",     desc: "Every product is brewed, blended, and bottled at our state-of-the-art plant in Lira — the heart of Uganda's North." },
  { icon: "✅", title: "Quality First",    desc: "Rigorous QA at every stage — from raw material intake to finished goods release. ISO-aligned traceability on every batch." },
  { icon: "🌍", title: "Built for Africa", desc: "Designed for Uganda's climate, culture, and taste. Proudly exported to Kenya, South Sudan, and beyond." },
];

const MARKETS = ["Lira HQ", "Kampala", "Gulu", "Arua", "Mbale", "Soroti", "Export — Kenya", "Export — South Sudan"];

const TESTIMONIALS = [
  { name: "Okello James",   role: "Distributor, Gulu",    text: "Beb Mixed Fruit moves faster than any other brand on my shelves. Customers come back every week." },
  { name: "Auma Grace",     role: "Retailer, Kampala",    text: "The Box Wine is perfect for events. My clients love the quality and the price is unbeatable." },
  { name: "Odong Patrick",  role: "Contract Farmer, Lira",    text: "Beb Wine pays us fairly and on time. I have expanded my farm because of this partnership." },
];

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeProduct, setActiveProduct] = useState(0);
  const [testimonialIdx, setTestimonialIdx] = useState(0);

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", fn);
    return () => window.removeEventListener("scroll", fn);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setTestimonialIdx(i => (i + 1) % TESTIMONIALS.length), 4000);
    return () => clearInterval(t);
  }, []);

  const prod = PRODUCTS[activeProduct];

  return (
    <div className="min-h-screen bg-[#0d1a0f] text-white overflow-x-hidden font-sans">

      {/* ── NAVBAR ── */}
      <header className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${scrolled ? "bg-[#0d1a0f]/96 backdrop-blur-md shadow-xl shadow-black/30" : "bg-transparent"}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between h-16 md:h-20">
          <a href="#" className="flex items-center gap-3 group">
            <div className="w-9 h-9 md:w-11 md:h-11 rounded-xl bg-amber-600 flex items-center justify-center font-extrabold text-lg md:text-xl group-hover:bg-amber-500 transition-colors">B</div>
            <div>
              <div className="font-bold text-lg md:text-xl leading-tight tracking-tight">BebOne</div>
              <div className="text-[10px] text-amber-400 tracking-widest uppercase hidden sm:block">Beb Wine Company</div>
            </div>
          </a>
          <nav className="hidden md:flex items-center gap-8">
            {NAV.map(n => (
              <a key={n.label} href={n.href} className="text-sm font-medium text-slate-300 hover:text-amber-400 transition-colors">{n.label}</a>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <Link href="/login" className="hidden sm:inline-flex items-center px-4 py-2 rounded-lg border border-amber-600/60 text-amber-400 text-sm font-semibold hover:bg-amber-600 hover:text-white hover:border-amber-600 transition-all">
              Staff Login
            </Link>
            <button className="md:hidden p-2 rounded-lg hover:bg-white/10 transition-colors" onClick={() => setMenuOpen(v => !v)} aria-label="Menu">
              <svg width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
                {menuOpen
                  ? <><line x1="6" y1="6" x2="18" y2="18"/><line x1="6" y1="18" x2="18" y2="6"/></>
                  : <><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></>
                }
              </svg>
            </button>
          </div>
        </div>
        {menuOpen && (
          <div className="md:hidden bg-[#0d1a0f] border-t border-white/10 px-5 py-4 space-y-1">
            {NAV.map(n => (
              <a key={n.label} href={n.href} onClick={() => setMenuOpen(false)}
                className="block text-sm font-medium text-slate-300 hover:text-amber-400 py-3 border-b border-white/5 last:border-0 transition-colors">{n.label}</a>
            ))}
            <Link href="/login" className="block text-center mt-3 px-4 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-bold transition-colors">
              Staff Login
            </Link>
          </div>
        )}
      </header>

      {/* ── HERO ── */}
      <section className="relative min-h-screen flex items-center justify-center overflow-hidden">
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-20 -left-20 w-[500px] h-[500px] bg-amber-600/15 rounded-full blur-3xl"/>
          <div className="absolute bottom-0 right-0 w-[400px] h-[400px] bg-emerald-700/15 rounded-full blur-3xl"/>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] bg-amber-900/8 rounded-full blur-3xl"/>
        </div>
        <div className="absolute inset-0 opacity-[0.035]" style={{backgroundImage:"linear-gradient(rgba(255,255,255,.2) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.2) 1px,transparent 1px)", backgroundSize:"64px 64px"}}/>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-28 pb-20 text-center">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-600/20 border border-amber-600/30 text-amber-400 text-xs font-bold tracking-widest uppercase mb-8">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"/>
            Crafted in Lira, Uganda
          </div>

          <h1 className="text-5xl sm:text-6xl md:text-7xl lg:text-8xl font-extrabold leading-[1.05] tracking-tight mb-6">
            <span className="block text-white">A Taste of</span>
            <span className="block bg-gradient-to-r from-amber-300 via-orange-400 to-amber-600 bg-clip-text text-transparent pb-2">Memory.</span>
          </h1>

          <p className="max-w-2xl mx-auto text-lg sm:text-xl text-slate-300 leading-relaxed mb-10">
            Uganda&apos;s finest beverages — brewed from farm-fresh ingredients,<br className="hidden sm:block"/> crafted with pride, and shared across East Africa.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-16">
            <a href="#products" className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-base transition-all shadow-lg shadow-amber-900/50 hover:-translate-y-0.5 active:translate-y-0">
              Explore Products
            </a>
            <a href="#about" className="w-full sm:w-auto px-8 py-3.5 rounded-xl border border-white/20 hover:border-amber-500/60 text-white font-semibold text-base transition-all hover:bg-white/5">
              Our Story
            </a>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 max-w-3xl mx-auto">
            {STATS.map(s => (
              <div key={s.label} className="bg-white/5 border border-white/10 rounded-2xl p-4 md:p-5 backdrop-blur-sm hover:bg-white/8 hover:border-amber-600/30 transition-all">
                <div className="text-2xl sm:text-3xl font-extrabold text-amber-400">{s.value}</div>
                <div className="text-xs sm:text-sm text-slate-400 mt-1">{s.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 text-slate-500 text-xs animate-bounce select-none">
          <span>Scroll</span>
          <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 3v10M4 9l4 4 4-4"/></svg>
        </div>
      </section>

      {/* ── PRODUCTS ── */}
      <section id="products" className="py-20 md:py-28 relative">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-20 bg-gradient-to-b from-transparent to-amber-600/30"/>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12 md:mb-16">
            <p className="text-amber-400 text-xs font-bold tracking-widest uppercase mb-3">Our Range</p>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-white mb-4">Crafted for Every Occasion</h2>
            <p className="text-slate-400 max-w-xl mx-auto text-base sm:text-lg">From bold cans to family packs and premium wines — there is a Beb for every moment.</p>
          </div>

          {/* Product selector tabs */}
          <div className="flex gap-2 overflow-x-auto pb-2 mb-8 scrollbar-hide justify-start md:justify-center">
            {PRODUCTS.map((pr, i) => (
              <button key={pr.name} onClick={() => setActiveProduct(i)}
                className={`flex-shrink-0 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all border ${activeProduct === i ? "bg-amber-600 border-amber-600 text-white shadow-lg shadow-amber-900/40" : "border-white/15 text-slate-400 hover:border-white/30 hover:text-white"}`}>
                {pr.tag}
              </button>
            ))}
          </div>

          {/* Active product card */}
          <div className="rounded-3xl overflow-hidden border border-white/10 shadow-2xl shadow-black/50">
            <div className="grid grid-cols-1 lg:grid-cols-2">
              {/* Visual panel */}
              <div className="relative min-h-[280px] sm:min-h-[360px] lg:min-h-[440px] flex items-center justify-center p-10"
                style={{background: `linear-gradient(135deg, ${prod.from}, ${prod.to})`}}>
                <div className="absolute inset-0 opacity-20" style={{backgroundImage:"radial-gradient(circle at 30% 70%, rgba(255,255,255,0.3) 0%, transparent 50%)"}}/>
                <div className="relative text-center">
                  <div className="w-28 h-28 sm:w-36 sm:h-36 md:w-44 md:h-44 mx-auto rounded-3xl bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center mb-6 shadow-2xl">
                    <span className="text-5xl sm:text-6xl md:text-7xl">🍶</span>
                  </div>
                  <div className="inline-block px-3 py-1 rounded-full bg-white/20 text-white text-xs font-bold tracking-wider uppercase mb-2">{prod.badge}</div>
                  <p className="text-white/70 text-sm">{prod.vol}</p>
                </div>
              </div>
              {/* Info panel */}
              <div className="bg-[#111f14] p-8 sm:p-10 lg:p-12 flex flex-col justify-center">
                <p className="text-amber-400 text-xs font-bold tracking-widest uppercase mb-3">{prod.tag}</p>
                <h3 className="text-2xl sm:text-3xl font-extrabold text-white mb-4 leading-tight">{prod.name}</h3>
                <p className="text-slate-300 text-base leading-relaxed mb-8">{prod.desc}</p>
                <div className="flex flex-wrap gap-3 mb-8">
                  {["Natural Ingredients", "No Preservatives", "Uganda Made"].map(t => (
                    <span key={t} className="px-3 py-1.5 rounded-full bg-white/8 border border-white/10 text-slate-300 text-xs font-medium">{t}</span>
                  ))}
                </div>
                <div className="flex gap-3">
                  <a href="#contact" className="flex-1 text-center px-5 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm transition-all">Order Now</a>
                  <a href="#about" className="flex-1 text-center px-5 py-3 rounded-xl border border-white/20 hover:border-white/40 text-white font-semibold text-sm transition-all hover:bg-white/5">Learn More</a>
                </div>
              </div>
            </div>
          </div>

          {/* Product grid thumbnails */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 mt-6">
            {PRODUCTS.map((pr, i) => (
              <button key={pr.name} onClick={() => setActiveProduct(i)}
                className={`rounded-2xl p-4 text-left border transition-all ${activeProduct === i ? "border-amber-600/60 bg-amber-600/10" : "border-white/8 bg-white/3 hover:bg-white/6 hover:border-white/20"}`}>
                <div className="w-10 h-10 rounded-xl mb-3 flex items-center justify-center text-2xl"
                  style={{background: `linear-gradient(135deg, ${pr.from}, ${pr.to})`}}>🍶</div>
                <p className="text-xs font-semibold text-white leading-tight">{pr.name}</p>
                <p className="text-[10px] text-slate-500 mt-0.5">{pr.vol}</p>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ── ABOUT / VALUES ── */}
      <section id="about" className="py-20 md:py-28 bg-[#0a1509]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-20 items-center">
            <div>
              <p className="text-amber-400 text-xs font-bold tracking-widest uppercase mb-3">Who We Are</p>
              <h2 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-white mb-6 leading-tight">
                Northern Uganda&apos;s<br/>Beverage Pioneer.
              </h2>
              <p className="text-slate-300 text-base sm:text-lg leading-relaxed mb-6">
                Beb Wine Company Limited is headquartered in Lira, Uganda. We operate a fully integrated supply chain — from contracting farmers for raw materials, through our modern production plant, to distribution across Uganda and East Africa.
              </p>
              <p className="text-slate-400 text-base leading-relaxed mb-8">
                Our mission is simple: deliver world-class beverages made from Uganda&apos;s finest natural ingredients, while creating sustainable livelihoods for thousands of farming families in the North.
              </p>
              <div className="flex flex-wrap gap-3">
                <a href="#contact" className="px-6 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm transition-all">Get in Touch</a>
                <a href="#story" className="px-6 py-3 rounded-xl border border-white/20 hover:border-white/40 text-white font-semibold text-sm transition-all hover:bg-white/5">Read Our Story</a>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {VALUES.map(v => (
                <div key={v.title} className="bg-white/4 border border-white/10 rounded-2xl p-5 hover:bg-white/7 hover:border-amber-600/20 transition-all">
                  <div className="text-3xl mb-3">{v.icon}</div>
                  <h4 className="font-bold text-white mb-2">{v.title}</h4>
                  <p className="text-slate-400 text-sm leading-relaxed">{v.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── STORY / TIMELINE ── */}
      <section id="story" className="py-20 md:py-28 relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute right-0 top-1/2 -translate-y-1/2 w-96 h-96 bg-amber-600/8 rounded-full blur-3xl"/>
        </div>
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-14">
            <p className="text-amber-400 text-xs font-bold tracking-widest uppercase mb-3">Our Journey</p>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-white mb-4">From Lira to East Africa</h2>
            <p className="text-slate-400 max-w-xl mx-auto">A story of passion, community, and craft — built one bottle at a time.</p>
          </div>
          <div className="relative">
            <div className="absolute left-4 sm:left-1/2 sm:-translate-x-px top-0 bottom-0 w-px bg-gradient-to-b from-amber-600/60 via-amber-600/30 to-transparent"/>
            {[
              { year: "2018", title: "Founded in Lira",          desc: "Beb Wine Company Limited was established with a vision to produce premium beverages from Uganda's rich agricultural heartland." },
              { year: "2019", title: "First Farmer Supply Partnerships",  desc: "Contracted the first 200 farmers across Lira and Oyam districts, building a reliable, traceable raw material supply chain." },
              { year: "2021", title: "Plant Expansion",          desc: "Commissioned PET and Can lines at the Lira plant, scaling capacity to 18,000+ cartons per day across 5 product lines." },
              { year: "2023", title: "Regional Distribution",    desc: "Expanded to 10+ branches and depots across Uganda. Launched export operations to Kenya and South Sudan." },
              { year: "2026", title: "BebOne Platform",          desc: "Launched BebOne — our integrated digital operations platform connecting farm, factory, and market in real time." },
            ].map((item, i) => (
              <div key={item.year} className={`relative flex gap-6 sm:gap-0 mb-10 last:mb-0 ${i % 2 === 0 ? "sm:flex-row" : "sm:flex-row-reverse"}`}>
                <div className={`hidden sm:block sm:w-1/2 ${i % 2 === 0 ? "sm:pr-10 text-right" : "sm:pl-10 text-left"}`}>
                  <div className="bg-white/4 border border-white/10 rounded-2xl p-5 hover:bg-white/7 transition-all inline-block text-left">
                    <div className="text-amber-400 font-extrabold text-lg mb-1">{item.year}</div>
                    <h4 className="font-bold text-white mb-2">{item.title}</h4>
                    <p className="text-slate-400 text-sm leading-relaxed">{item.desc}</p>
                  </div>
                </div>
                <div className="relative flex-shrink-0 flex items-start sm:items-center justify-center w-8 sm:w-0">
                  <div className="w-4 h-4 rounded-full bg-amber-600 border-2 border-amber-400 shadow-lg shadow-amber-900/50 sm:absolute sm:left-1/2 sm:-translate-x-1/2 z-10"/>
                </div>
                <div className="flex-1 sm:w-1/2 sm:hidden">
                  <div className="bg-white/4 border border-white/10 rounded-2xl p-5">
                    <div className="text-amber-400 font-extrabold text-lg mb-1">{item.year}</div>
                    <h4 className="font-bold text-white mb-2">{item.title}</h4>
                    <p className="text-slate-400 text-sm leading-relaxed">{item.desc}</p>
                  </div>
                </div>
                <div className={`hidden sm:block sm:w-1/2 ${i % 2 === 0 ? "sm:pl-10" : "sm:pr-10"}`}/>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── MARKETS ── */}
      <section className="py-16 md:py-20 bg-[#0a1509]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <p className="text-amber-400 text-xs font-bold tracking-widest uppercase mb-3">Where We Are</p>
          <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-white mb-10">Available Across East Africa</h2>
          <div className="flex flex-wrap justify-center gap-3">
            {MARKETS.map(m => (
              <div key={m} className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/5 border border-white/10 hover:border-amber-600/40 hover:bg-amber-600/10 transition-all">
                <span className="w-2 h-2 rounded-full bg-amber-500"/>
                <span className="text-sm font-medium text-slate-300">{m}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── TESTIMONIALS ── */}
      <section className="py-20 md:py-28 relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute left-0 top-1/2 -translate-y-1/2 w-80 h-80 bg-emerald-700/10 rounded-full blur-3xl"/>
        </div>
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <p className="text-amber-400 text-xs font-bold tracking-widest uppercase mb-3">Voices</p>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-white mb-12">What People Say</h2>
          <div className="relative min-h-[180px]">
            {TESTIMONIALS.map((t, i) => (
              <div key={t.name} className={`absolute inset-0 transition-all duration-700 ${i === testimonialIdx ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 pointer-events-none"}`}>
                <div className="bg-white/4 border border-white/10 rounded-3xl p-8 sm:p-10">
                  <p className="text-xl sm:text-2xl text-white font-medium leading-relaxed mb-6 italic">&ldquo;{t.text}&rdquo;</p>
                  <div className="flex items-center justify-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-amber-600 flex items-center justify-center font-bold text-white">{t.name[0]}</div>
                    <div className="text-left">
                      <div className="font-semibold text-white text-sm">{t.name}</div>
                      <div className="text-slate-400 text-xs">{t.role}</div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-center gap-2 mt-6">
            {TESTIMONIALS.map((_, i) => (
              <button key={i} onClick={() => setTestimonialIdx(i)}
                className={`w-2 h-2 rounded-full transition-all ${i === testimonialIdx ? "bg-amber-500 w-6" : "bg-white/20 hover:bg-white/40"}`}/>
            ))}
          </div>
        </div>
      </section>

      {/* ── CONTACT / CTA ── */}
      <section id="contact" className="py-20 md:py-28 bg-[#0a1509]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-20">
            <div>
              <p className="text-amber-400 text-xs font-bold tracking-widest uppercase mb-3">Get in Touch</p>
              <h2 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-white mb-6 leading-tight">
                Partner with<br/>Beb Wine.
              </h2>
              <p className="text-slate-300 text-base sm:text-lg leading-relaxed mb-8">
                Whether you are a distributor, retailer, event organiser, or contract farmer — we would love to hear from you. Reach out to our team in Lira.
              </p>
              <div className="space-y-4">
                {[
                  { icon: "📍", label: "Address",  value: "Plot 14, Lira Industrial Area, Lira City, Uganda" },
                  { icon: "📞", label: "Phone",    value: "+256 700 000 000" },
                  { icon: "✉️", label: "Email",    value: "info@bebwine.co.ug" },
                  { icon: "🕐", label: "Hours",    value: "Mon – Fri: 8:00am – 5:00pm EAT" },
                ].map(c => (
                  <div key={c.label} className="flex items-start gap-4">
                    <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-lg flex-shrink-0">{c.icon}</div>
                    <div>
                      <div className="text-xs text-slate-500 font-medium uppercase tracking-wider">{c.label}</div>
                      <div className="text-slate-200 text-sm mt-0.5">{c.value}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-white/4 border border-white/10 rounded-3xl p-6 sm:p-8">
              <h3 className="font-bold text-white text-xl mb-6">Send us a message</h3>
              <form className="space-y-4" onSubmit={e => { e.preventDefault(); alert("Message sent! Our team will be in touch shortly."); }}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">Full Name</label>
                    <input className="w-full bg-white/5 border border-white/15 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/30 transition-all" placeholder="Your name" required/>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">Phone / Email</label>
                    <input className="w-full bg-white/5 border border-white/15 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/30 transition-all" placeholder="07XX or email" required/>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">I am a</label>
                  <select className="w-full bg-white/5 border border-white/15 rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/30 transition-all">
                    <option value="" className="bg-[#0d1a0f]">Select your role</option>
                    {["Distributor / Wholesaler", "Retailer / Shop", "Event Organiser", "Contract Farmer", "Export Partner", "Other"].map(o => (
                      <option key={o} value={o} className="bg-[#0d1a0f]">{o}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">Message</label>
                  <textarea rows={4} className="w-full bg-white/5 border border-white/15 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/30 transition-all resize-none" placeholder="Tell us how we can help…" required/>
                </div>
                <button type="submit" className="w-full py-3.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm transition-all shadow-lg shadow-amber-900/40 hover:-translate-y-0.5 active:translate-y-0">
                  Send Message
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className="bg-[#060e07] border-t border-white/8 py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 mb-10">
            <div className="sm:col-span-2 lg:col-span-1">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-amber-600 flex items-center justify-center font-extrabold text-lg">B</div>
                <div>
                  <div className="font-bold text-white">BebOne</div>
                  <div className="text-[10px] text-amber-400 tracking-widest uppercase">Beb Wine Company</div>
                </div>
              </div>
              <p className="text-slate-500 text-sm leading-relaxed mb-4">A Taste of Memory. Crafted in Lira, Uganda for East Africa and beyond.</p>
              <div className="flex gap-3">
                {["f", "t", "in", "yt"].map(s => (
                  <a key={s} href="#" className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-xs text-slate-400 hover:bg-amber-600 hover:border-amber-600 hover:text-white transition-all font-bold">{s}</a>
                ))}
              </div>
            </div>
            <div>
              <h4 className="font-bold text-white text-sm mb-4 uppercase tracking-wider">Products</h4>
              <ul className="space-y-2">
                {PRODUCTS.map(p => (
                  <li key={p.name}><a href="#products" className="text-slate-500 hover:text-amber-400 text-sm transition-colors">{p.name}</a></li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="font-bold text-white text-sm mb-4 uppercase tracking-wider">Company</h4>
              <ul className="space-y-2">
                {["About Us", "Our Story", "Farmer Supply Programme", "Careers", "News"].map(l => (
                  <li key={l}><a href="#about" className="text-slate-500 hover:text-amber-400 text-sm transition-colors">{l}</a></li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="font-bold text-white text-sm mb-4 uppercase tracking-wider">Markets</h4>
              <ul className="space-y-2">
                {MARKETS.slice(0, 6).map(m => (
                  <li key={m}><span className="text-slate-500 text-sm">{m}</span></li>
                ))}
              </ul>
            </div>
          </div>
          <div className="border-t border-white/8 pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
            <p>&copy; 2026 Beb Wine Company Limited. All rights reserved. Lira, Uganda.</p>
            <div className="flex gap-4">
              <a href="#" className="hover:text-slate-400 transition-colors">Privacy Policy</a>
              <a href="#" className="hover:text-slate-400 transition-colors">Terms of Use</a>
              <Link href="/login" className="hover:text-amber-400 transition-colors">Staff Portal</Link>
            </div>
          </div>
        </div>
      </footer>

    </div>
  );
}
