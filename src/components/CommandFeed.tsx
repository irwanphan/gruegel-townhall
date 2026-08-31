import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { COMMAND_ACK_TIMEOUT_MS, fetchCommands, fetchInstances } from "@/lib/panel";
import { wib } from "@/lib/time";

const STEPS = ["pending", "acknowledged", "executed"] as const;

/** Bot menulis `result: { error: "..." }` saat command gagal (lihat hub.done). */
function commandError(result: unknown): string | null {
  if (result && typeof result === "object" && "error" in result) {
    const err = (result as { error: unknown }).error;
    if (typeof err === "string" && err.trim()) return err;
  }
  return null;
}

export function CommandFeed() {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const { data: commands = [] } = useQuery({
    queryKey: ["commands"],
    queryFn: () => fetchCommands(5),
    refetchInterval: 10_000,
  });
  const { data: instances = [] } = useQuery({ queryKey: ["instances"], queryFn: fetchInstances });

  const active = commands.filter(
    (c) =>
      c.status === "pending" ||
      c.status === "failed" ||
      Date.now() - new Date(c.issued_at as string).getTime() < 120_000,
  );
  if (active.length === 0) return null;

  return (
    <div className="mb-4 space-y-2">
      {active.map((c) => {
        const stale =
          c.status === "pending" &&
          Date.now() - new Date(c.issued_at as string).getTime() > COMMAND_ACK_TIMEOUT_MS;
        const idx = STEPS.indexOf(c.status as (typeof STEPS)[number]);
        return (
          <div
            key={c.id as string}
            className="rounded-md border border-border bg-card px-3 py-2 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm">{c.type as string}</span>
              <span className="text-muted-foreground">
                {instances.find((i) => i.id === c.instance_id)?.name ?? "—"}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-1">
              {STEPS.map((s, i) => (
                <div
                  key={s}
                  className={`h-1 flex-1 rounded-full ${
                    c.status === "failed" ? "bg-danger/70" : i <= idx ? "bg-primary/80" : "bg-muted"
                  }`}
                />
              ))}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>
                {c.status as string} · {wib(c.issued_at as string)}
              </span>
              {c.status === "failed" && <span className="text-danger">gagal dieksekusi</span>}
            </div>
            {c.status === "failed" && commandError(c.result) && (
              <p className="mt-2 rounded bg-danger/10 px-2 py-1 font-mono text-[11px] leading-snug text-danger">
                {commandError(c.result)}
              </p>
            )}
            {stale && (
              <p className="mt-2 flex items-center gap-1.5 rounded bg-warn/10 px-2 py-1 text-[11px] text-warn">
                <AlertTriangle className="size-3.5 shrink-0" />
                Bot tidak merespons — cek server. Command tetap antre.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
