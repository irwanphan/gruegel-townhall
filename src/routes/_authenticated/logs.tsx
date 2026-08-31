import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchCommands, fetchInstances } from "@/lib/panel";
import { wib } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/logs")({
  head: () => ({
    meta: [
      { title: "Log & History — Trading Bot Control Panel" },
      {
        name: "description",
        content:
          "Event log realtime, riwayat trade tertutup dalam R-multiple, dan histori command.",
      },
      { property: "og:title", content: "Log & History — Trading Bot Control Panel" },
      {
        property: "og:description",
        content: "Event log, trade tertutup, dan histori command bot.",
      },
    ],
  }),
  component: LogsPage,
});

const LEVEL_COLOR: Record<string, string> = {
  info: "text-muted-foreground",
  warning: "text-warn",
  error: "text-danger",
};

const ALL = "all";
const INSTANCE_STORAGE_KEY = "panel:selected-instance";

function LogsPage() {
  const qc = useQueryClient();
  const [level, setLevel] = useState("all");
  const [date, setDate] = useState("");
  const [instanceId, setInstanceId] = useState<string>(ALL);

  useEffect(() => {
    const saved = window.localStorage.getItem(INSTANCE_STORAGE_KEY);
    if (saved) setInstanceId(saved);
  }, []);

  const selectInstance = (value: string) => {
    setInstanceId(value);
    window.localStorage.setItem(INSTANCE_STORAGE_KEY, value);
  };

  const { data: instances = [] } = useQuery({ queryKey: ["instances"], queryFn: fetchInstances });
  const nameOf = (id: string) => instances.find((i) => i.id === id)?.name ?? "—";

  const { data: events = [] } = useQuery({
    queryKey: ["events", level, date, instanceId],
    queryFn: async () => {
      let q = supabase
        .from("events")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      // Bot menulis level UPPERCASE ("INFO"/"WARNING"/"ERROR"); filter case-insensitive.
      if (level !== "all") q = q.ilike("level", level);
      if (instanceId !== ALL) q = q.eq("instance_id", instanceId);
      if (date) {
        const start = new Date(`${date}T00:00:00+07:00`).toISOString();
        const end = new Date(`${date}T23:59:59+07:00`).toISOString();
        q = q.gte("created_at", start).lte("created_at", end);
      }
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 10_000,
  });

  const { data: trades = [] } = useQuery({
    queryKey: ["trades", instanceId, date],
    queryFn: async () => {
      let q = supabase
        .from("trades")
        .select("id,instance_id,pair,side,entry_at,exit_at,r_multiple,exit_reason")
        .not("exit_at", "is", null)
        .order("exit_at", { ascending: false })
        .limit(100);
      if (instanceId !== ALL) q = q.eq("instance_id", instanceId);
      if (date) {
        const start = new Date(`${date}T00:00:00+07:00`).toISOString();
        const end = new Date(`${date}T23:59:59+07:00`).toISOString();
        q = q.gte("exit_at", start).lte("exit_at", end);
      }
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: commands = [] } = useQuery({
    queryKey: ["commands", instanceId, date],
    queryFn: async () => {
      const all = await fetchCommands(200);
      return all.filter((c) => {
        if (instanceId !== ALL && (c as { instance_id: string }).instance_id !== instanceId)
          return false;
        if (date) {
          const issued = new Date((c as { issued_at: string }).issued_at).getTime();
          const start = new Date(`${date}T00:00:00+07:00`).getTime();
          const end = new Date(`${date}T23:59:59+07:00`).getTime();
          if (issued < start || issued > end) return false;
        }
        return true;
      });
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel("logs-realtime")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "events" }, () =>
        qc.invalidateQueries({ queryKey: ["events"] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [qc]);

  return (
    <AppShell title="Log & History">
      <div className="mb-3">
        <Select value={instanceId} onValueChange={selectInstance}>
          <SelectTrigger className="h-9 w-full text-xs" aria-label="Filter instance">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua instance</SelectItem>
            {instances.map((i) => (
              <SelectItem key={i.id} value={i.id}>
                {i.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Tabs defaultValue="events">
        <TabsList className="w-full">
          <TabsTrigger value="events" className="flex-1">
            Event
          </TabsTrigger>
          <TabsTrigger value="trades" className="flex-1">
            Trade
          </TabsTrigger>
          <TabsTrigger value="commands" className="flex-1">
            Command
          </TabsTrigger>
        </TabsList>

        <TabsContent value="events" className="mt-3 space-y-3">
          <div className="flex gap-2">
            <Select value={level} onValueChange={setLevel}>
              <SelectTrigger className="h-9 flex-1 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua level</SelectItem>
                <SelectItem value="info">Info</SelectItem>
                <SelectItem value="warning">Warning</SelectItem>
                <SelectItem value="error">Error</SelectItem>
              </SelectContent>
            </Select>
            <Input
              type="date"
              className="h-9 flex-1 text-xs"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {events.map((e) => (
              <li key={e.id as string} className="px-3 py-2 text-xs">
                <div className="flex items-center justify-between">
                  <span
                    className={`uppercase tracking-wider ${LEVEL_COLOR[(e.level as string)?.toLowerCase()] ?? "text-muted-foreground"}`}
                  >
                    {e.level as string}
                  </span>
                  <span className="text-muted-foreground">{wib(e.created_at as string)}</span>
                </div>
                <p className="mt-1 text-foreground">{e.message as string}</p>
                <p className="text-[10px] text-muted-foreground">
                  {nameOf(e.instance_id as string)}
                </p>
              </li>
            ))}
            {events.length === 0 && (
              <li className="px-3 py-6 text-center text-xs text-muted-foreground">Kosong</li>
            )}
          </ul>
        </TabsContent>

        <TabsContent value="trades" className="mt-3">
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {trades.map((t) => (
              <li key={t.id as string} className="px-3 py-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-sm">
                    {t.pair as string}{" "}
                    <span className="text-muted-foreground">{t.side as string}</span>
                  </span>
                  <span
                    className={`tabular text-sm ${Number(t.r_multiple) >= 0 ? "text-ok" : "text-muted-foreground"}`}
                  >
                    {Number(t.r_multiple) > 0 ? "+" : ""}
                    {Number(t.r_multiple).toFixed(1)}R
                  </span>
                </div>
                <p className="mt-1 text-muted-foreground">
                  {wib(t.entry_at as string)} → {wib(t.exit_at as string)} ·{" "}
                  {t.exit_reason as string}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Nominal PnL hanya tersedia di Laporan Mingguan.
          </p>
        </TabsContent>

        <TabsContent value="commands" className="mt-3">
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {commands.map((c) => (
              <li
                key={c.id as string}
                className="flex items-center justify-between px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-mono text-sm">{c.type as string}</p>
                  <p className="text-muted-foreground">
                    {nameOf(c.instance_id as string)} · {wib(c.issued_at as string)}
                  </p>
                </div>
                <span
                  className={
                    c.status === "failed"
                      ? "text-danger"
                      : c.status === "executed"
                        ? "text-ok"
                        : "text-warn"
                  }
                >
                  {c.status as string}
                </span>
              </li>
            ))}
            {commands.length === 0 && (
              <li className="px-3 py-6 text-center text-xs text-muted-foreground">
                Belum ada command
              </li>
            )}
          </ul>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}
