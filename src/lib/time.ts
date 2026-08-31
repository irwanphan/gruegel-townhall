const WIB = "Asia/Jakarta";

export function wib(value: string | Date | null | undefined, withDate = true) {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return (
    d.toLocaleString("id-ID", {
      timeZone: WIB,
      ...(withDate ? { day: "2-digit", month: "short" } : {}),
      hour: "2-digit",
      minute: "2-digit",
      second: withDate ? undefined : "2-digit",
    }) + " WIB"
  );
}

export function relative(value: string | null | undefined) {
  if (!value) return "tidak ada";
  const diff = Math.max(0, Date.now() - new Date(value).getTime());
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s} detik lalu`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} menit lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}

export function countdown(target: string | null | undefined) {
  if (!target) return null;
  const diff = new Date(target).getTime() - Date.now();
  if (diff <= 0) return null;
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1000);
  return `${h}j ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}d`;
}
