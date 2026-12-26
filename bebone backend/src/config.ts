const LOCAL_ORIGIN = /^http:\/\/localhost:\d+$/;

export function isAllowedOrigin(origin: string | undefined | null): boolean {
  if (!origin) return true;
  const configured = process.env.CORS_ORIGIN;
  if (configured) {
    const allowed = configured.split(',').map(o => o.trim()).filter(Boolean);
    return allowed.includes(origin);
  }
  return LOCAL_ORIGIN.test(origin);
}

export function corsOriginOption(origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) {
  callback(null, isAllowedOrigin(origin));
}
