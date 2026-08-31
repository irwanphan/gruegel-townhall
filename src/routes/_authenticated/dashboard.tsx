import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { RevealPositions } from "@/components/RevealPositions";
import {
  engineStatus,
  fetchInstances,
  fetchStates,
  type BotInstance,
  type BotState,
  type EngineStatus,
} from "@/lib/panel";
import { relative, wib } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Status Bot — Trading Bot Control Panel" },
      { name: "description", content: "Pantau kesehatan bot: heartbeat, risk guard, drawdown, dan koneksi broker tanpa PnL berjalan." },
      { property: "og:title", content: "Status Bot — Trading Bot Control Panel" },
      { property: "og:description", content: "Pantau kesehatan bot tanpa terpancing PnL berjalan." },
    ],
  }),
  component: Dashboard,
});

const STATUS_STYLE: Record<EngineStatus, string> = {
  RUNNING: "text-ok border-ok/40 bg-ok/10",
  PAUSED: "text-warn border-warn/40 bg-warn/10",
  STOPPED: "text-muted-foreground border-border bg-muted",
  OFFLINE: "text-danger border-danger/40 bg-danger/10",
};

function Bar({ label, value, limit }: { label: string; value: number; limit: number }) {
  const pct = Math.min(100, Math.round((value / limit) * 100));
  return (
    <div>
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>{label}</span>
        <span className="tabular">{pct}% dari limit</span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-muted">
        <div
          className={`h-1.5 rounded-full ${pct > 80 ? "bg-danger/70" : pct > 50 ? "bg-warn/70" : "bg-primary/70"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-md bg-surface-2 px-3 py-2">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="tabular mt-0.5 text-lg font-medium">{value}</p>
    </div>
  );
}

function InstanceCard({ bot, state }: { bot: BotInstance; state?: BotState | undefined }) {
  const status = engineStatus(bot);
  return (
    <article className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">{bot.name}</h2>
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{bot.market}</p>
        </div>
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${STATUS_STYLE[status]}`}>
          {status}
        </span>
      </div>

      <dl className="mt-3 space-y-1 text-xs text-muted-foreground">
        <div className="flex justify-between">
          <dt>Heartbeat</dt>
          <dd className="text-foreground">
            {relative(bot.last_heartbeat)} · {wib(bot.last_heartbeat)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt>Broker</dt>
          <dd className={bot.broker_connected ? "text-ok" : "text-danger"}>
            {bot.broker_connected ? "Connected" : "Disconnected"}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt>Risk guard</dt>
          <dd className={state?.risk_status === "TRIPPED" ? "text-danger" : "text-ok"}>
            {state?.risk_status ?? "—"}
            {state?.trip_reason ? ` · ${state.trip_reason}` : ""}
          </dd>
        </div>
      </dl>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <Metric label="Loss beruntun" value={state?.consecutive_losses ?? 0} />
        <Metric label="Trade hari ini" value={state?.trades_today ?? 0} />
        <Metric label="Posisi terbuka" value={state?.open_positions_count ?? 0} />
      </div>

      <div className="mt-3 space-y-2">
        <Bar label="Drawdown harian" value={Number(state?.dd_daily_pct ?? 0)} limit={3} />
        <Bar label="Drawdown mingguan" value={Number(state?.dd_weekly_pct ?? 0)} limit={6} />
      </div>

      <RevealPositions instanceId={bot.id} openCount={state?.open_positions_count ?? 0} />
    </article>
  );
}

function Dashboard() {
  const qc = useQueryClient();
  const { data: instances = [] } = useQuery({
    queryKey: ["instances"],
    queryFn: fetchInstances,
    refetchInterval: 10_000,
  });
  const { data: states = [] } = useQuery({
    queryKey: ["states"],
    queryFn: fetchStates,
    refetchInterval: 10_000,
  });

  useEffect(() => {
    const channel = supabase
      .channel("panel-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "bot_instances" }, () =>
        qc.invalidateQueries({ queryKey: ["instances"] }),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "bot_state" }, () =>
        qc.invalidateQueries({ queryKey: ["states"] }),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "commands" }, () =>
        qc.invalidateQueries({ queryKey: ["commands"] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [qc]);

  return (
    <AppShell title="Status">
      <div className="space-y-3">
        {instances.map((bot) => (
          <InstanceCard key={bot.id} bot={bot} state={states.find((s) => s.instance_id === bot.id)} />
        ))}
        {instances.length === 0 && (
          <p className="py-16 text-center text-sm text-muted-foreground">Belum ada bot instance terdaftar.</p>
        )}
      </div>
    </AppShell>
  );
}
