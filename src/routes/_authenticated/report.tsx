import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/report")({
  head: () => ({
    meta: [
      { title: "Laporan Mingguan — Trading Bot Control Panel" },
      { name: "description", content: "Rekap mingguan: win rate, avg R, total R, trip risk guard, dan PnL nominal." },
      { property: "og:title", content: "Laporan Mingguan — Trading Bot Control Panel" },
      { property: "og:description", content: "Satu-satunya tempat PnL nominal ditampilkan." },
    ],
  }),
  component: ReportPage,
});

type Row = {
  instance_id: string;
  instance_name: string;
  trades_count: number;
  win_rate: number;
  avg_r: number;
  total_r: number;
  pnl_nominal: number;
  risk_trips: number;
};

function mondayOf(offsetWeeks: number) {
  const d = new Date();
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day - offsetWeeks * 7);
  return d.toISOString().slice(0, 10);
}

const rupiah = (n: number) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n);

function ReportPage() {
  const [offset, setOffset] = useState(0);
  const weekStart = mondayOf(offset);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["weekly", weekStart],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("weekly_report", { week_start: weekStart });
      if (error) throw error;
      return (data ?? []) as unknown as Row[];
    },
  });

  return (
    <AppShell title="Laporan Mingguan">
      <div className="mb-3 flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => setOffset(offset + 1)}>
          ← Minggu sebelumnya
        </Button>
        <span className="tabular text-xs text-muted-foreground">Mulai {weekStart}</span>
        <Button variant="ghost" size="sm" disabled={offset === 0} onClick={() => setOffset(offset - 1)}>
          Berikutnya →
        </Button>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Memuat…</p>}

      <div className="space-y-3">
        {rows.map((r) => (
          <section key={r.instance_id} className="rounded-lg border border-border bg-card p-4">
            <h2 className="text-sm font-medium">{r.instance_name}</h2>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              {[
                ["Trade", r.trades_count],
                ["Win rate", `${r.win_rate}%`],
                ["Avg R", `${r.avg_r}R`],
                ["Total R", `${r.total_r}R`],
                ["Trip risk guard", r.risk_trips],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-md bg-surface-2 px-3 py-2">
                  <dt className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</dt>
                  <dd className="tabular mt-0.5 text-base">{String(value)}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 rounded-md border border-border px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">PnL nominal minggu ini</p>
              <p className="tabular mt-0.5 text-lg">{rupiah(Number(r.pnl_nominal))}</p>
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
