"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { fetchMe, canAccess, roleHome } from "@/lib/store";

const publicPaths = ["/", "/login", "/setup"];
export default function RouteGuard() {
  const path = usePathname();
  const router = useRouter();
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      const session = await fetchMe();
      if (!alive) return;
      const isPublic = publicPaths.includes(path);
      if (!session && !isPublic) router.replace("/login");
      else if (session && isPublic && path !== "/") router.replace(roleHome(session.role));
      else if (session && !isPublic && !canAccess(session.role, path)) router.replace(roleHome(session.role));
      setOk(true);
    })();
    return () => { alive = false; };
  }, [path, router]);
  if (!ok) return null;
  return null;
}
