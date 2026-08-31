import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { fetchInstances } from "@/lib/panel";

export const Route = createFileRoute("/_authenticated/report")({
  head: () => ({
    meta: [
      { title: "Laporan Mingguan — Trading Bot Control Panel" },
      {
        name: "description",
        content: "Rekap mingguan: win rate, avg R, total R, trip risk guard, dan PnL nominal.",
      },
      { property: "og:title", content: "Laporan Mingguan — Trading Bot Control Panel" },
      { property: "og:description", content: "Satu-satunya tempat PnL nominal ditampilkan." },
    ],
  }),
  component: ReportPage,
});

// Kolom view `weekly_report` (schema bot): satu row per instance per minggu.
type WeeklyRow = {
  instance_id: string;
  week: string; // timestamp awal minggu (Senin, Asia/Jakarta)
  trades: number;
  win_rate: number; // fraksi 0..1
  avg_r: number;
  total_r: number;
  pnl_nominal: number;
};

function mondayOf(offsetWeeks: number) {
  const d = new Date();
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day - offsetWeeks * 7);
  return d.toISOString().slice(0, 10);
}

// pnl_nominal dalam mata uang akun instance: crypto Indodax = IDR, forex MT5 = USD.
const money = (n: number, market?: string) => {
  const idr = market !== "forex";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: idr ? "IDR" : "USD",
    maximumFractionDigits: idr ? 0 : 2,
  }).format(n);
};

async function fetchWeekly() {
  const { data, error } = await supabase.from("weekly_report").select("*");
  if (error) throw error;
  return (data ?? []) as WeeklyRow[];
}

async function fetchTripCounts() {
  const { data, error } = await supabase.from("reviews").select("instance_id,tripped_at");
  if (error) throw error;
  return (data ?? []) as { instance_id: string; tripped_at: string }[];
}

function ReportPage() {
  const [offset, setOffset] = useState(0);
  const weekStart = mondayOf(offset);

  const { data: rows = [], isLoading } = useQuery({ queryKey: ["weekly"], queryFn: fetchWeekly });
  const { data: instances = [] } = useQuery({ queryKey: ["instances"], queryFn: fetchInstances });
  const { data: trips = [] } = useQuery({ queryKey: ["trip-counts"], queryFn: fetchTripCounts });

  const nameOf = (id: string) => instances.find((i) => i.id === id)?.name ?? id;
  const marketOf = (id: string) => instances.find((i) => i.id === id)?.market;

  const weekEnd = new Date(`${weekStart}T00:00:00+07:00`);
  weekEnd.setDate(weekEnd.getDate() + 7);
  const tripCount = (id: string) =>
    trips.filter(
      (t) =>
        t.instance_id === id &&
        new Date(t.tripped_at) >= new Date(`${weekStart}T00:00:00+07:00`) &&
        new Date(t.tripped_at) < weekEnd,
    ).length;

  const weekRows = rows.filter((r) => r.week.slice(0, 10) === weekStart);

  return (
    <AppShell title="Laporan Mingguan">
      <div className="mb-3 flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => setOffset(offset + 1)}>
          ← Minggu sebelumnya
        </Button>
        <span className="tabular text-xs text-muted-foreground">Mulai {weekStart}</span>
        <Button
          variant="ghost"
          size="sm"
          disabled={offset === 0}
          onClick={() => setOffset(offset - 1)}
        >
          Berikutnya →
        </Button>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Memuat…</p>}
      {!isLoading && weekRows.length === 0 && (
        <p className="py-12 text-center text-sm text-muted-foreground">
          Tidak ada trade tertutup di minggu ini.
        </p>
      )}

      <div className="space-y-3">
        {weekRows.map((r) => (
          <section key={r.instance_id} className="rounded-lg border border-border bg-card p-4">
            <h2 className="text-sm font-medium">{nameOf(r.instance_id)}</h2>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              {[
                ["Trade", r.trades],
                ["Win rate", `${Math.round(Number(r.win_rate) * 100)}%`],
                ["Avg R", `${Number(r.avg_r).toFixed(2)}R`],
                ["Total R", `${Number(r.total_r).toFixed(2)}R`],
                ["Trip risk guard", tripCount(r.instance_id)],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-md bg-surface-2 px-3 py-2">
                  <dt className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {label}
                  </dt>
                  <dd className="tabular mt-0.5 text-base">{String(value)}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 rounded-md border border-border px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                PnL nominal minggu ini
              </p>
              <p className="tabular mt-0.5 text-lg">
                {money(Number(r.pnl_nominal), marketOf(r.instance_id))}
              </p>
            </div>
          </section>
        ))}
      </div>

      <p className="mt-4 text-[11px] text-muted-foreground">
        Halaman ini satu-satunya tempat PnL nominal ditampilkan, dan hanya per minggu.
      </p>
    </AppShell>
  );
}
