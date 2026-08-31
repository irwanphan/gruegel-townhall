import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { fetchInstances, fetchStates, issueCommand } from "@/lib/panel";
import { countdown, wib } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/review")({
  head: () => ({
    meta: [
      { title: "Review Mode — Trading Bot Control Panel" },
      { name: "description", content: "Review terstruktur wajib sebelum bot boleh resume setelah risk guard trip." },
      { property: "og:title", content: "Review Mode — Trading Bot Control Panel" },
      { property: "og:description", content: "Checklist dan cooldown 24 jam sebelum resume." },
    ],
  }),
  component: ReviewPage,
});

const CHECKS = [
  { key: "market_differs", label: "Kondisi pasar saat ini berbeda dari asumsi strategi?" },
  { key: "data_anomaly", label: "Ada anomali data (spread, slippage, gap)?" },
  { key: "bug_in_log", label: "Ada bug / error di log?" },
] as const;

const DECISIONS = [
  { value: "resume_normal", label: "Resume normal" },
  { value: "resume_half_size", label: "Resume half size" },
  { value: "stay_paused", label: "Tetap paused" },
] as const;

type Summary = { pair: string; side: string; duration: string; r: string; exit_reason: string };

async function fetchOpenReviews() {
  const { data, error } = await supabase
    .from("reviews")
    .select("*")
    .is("resolved_at", null)
    .order("tripped_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

function ReviewPage() {
  const qc = useQueryClient();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const { data: reviews = [], isLoading } = useQuery({ queryKey: ["reviews"], queryFn: fetchOpenReviews });
  const { data: instances = [] } = useQuery({ queryKey: ["instances"], queryFn: fetchInstances });
  const { data: states = [] } = useQuery({ queryKey: ["states"], queryFn: fetchStates });

  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [decision, setDecision] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const review = reviews[0];
  const cd = review ? countdown(review.resumable_at as string) : null;
  const checklistDone = CHECKS.every((c) => checks[c.key] !== undefined);
  const ready = checklistDone && decision !== "" && notes.trim().length >= 50 && !cd;

  async function submit() {
    if (!review) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("reviews")
        .update({
          checklist: checks,
          decision,
          notes: notes.trim(),
          resolved_at: new Date().toISOString(),
        })
        .eq("id", review.id as string);
      if (error) throw error;

      if (decision !== "stay_paused") {
        await issueCommand(review.instance_id as string, "RESUME");
        toast.success("Review disimpan & command RESUME terkirim");
      } else {
        toast.success("Review disimpan — bot tetap paused");
      }
      qc.invalidateQueries({ queryKey: ["reviews"] });
      qc.invalidateQueries({ queryKey: ["commands"] });
      setChecks({});
      setDecision("");
      setNotes("");
    } catch (e) {
      toast.error("Gagal menyimpan review", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell title="Review Mode">
      {isLoading && <p className="text-sm text-muted-foreground">Memuat…</p>}
      {!isLoading && !review && (
        <div className="rounded-lg border border-border bg-card p-6 text-center">
          <p className="text-sm text-muted-foreground">
            Tidak ada review yang tertunda. Risk guard semua instance dalam kondisi normal.
          </p>
          <div className="mt-4 space-y-1 text-xs text-muted-foreground">
            {states.map((s) => (
              <p key={s.instance_id}>
                {instances.find((i) => i.id === s.instance_id)?.name}: {s.risk_status}
              </p>
            ))}
          </div>
        </div>
      )}

      {review && (
        <div className="space-y-4">
          <section className="rounded-lg border border-danger/30 bg-danger/5 p-4">
            <p className="text-[10px] uppercase tracking-widest text-danger">Risk guard tripped</p>
            <h2 className="mt-1 text-sm font-medium">
              {instances.find((i) => i.id === review.instance_id)?.name ?? "Instance"}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {(review.trip_reason as string) ?? "—"} · {wib(review.tripped_at as string)}
            </p>
          </section>

          <section className="rounded-lg border border-border bg-card p-4">
            <h3 className="text-xs uppercase tracking-wider text-muted-foreground">Trade yang kalah</h3>
            <ul className="mt-2 divide-y divide-border text-sm">
              {((review.summary as Summary[]) ?? []).map((t, i) => (
                <li key={i} className="flex items-center justify-between py-2">
                  <span>
                    {t.pair} <span className="text-muted-foreground">{t.side}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t.duration} · {t.exit_reason} · <span className="tabular text-foreground">{t.r}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg border border-border bg-card p-4">
            <h3 className="text-xs uppercase tracking-wider text-muted-foreground">Checklist</h3>
            <div className="mt-3 space-y-3">
              {CHECKS.map((c) => (
                <div key={c.key} className="flex items-start gap-3">
                  <Checkbox
                    id={c.key}
                    checked={checks[c.key] === true}
                    onCheckedChange={(v) => setChecks({ ...checks, [c.key]: v === true })}
                  />
                  <Label htmlFor={c.key} className="text-sm leading-snug font-normal">
                    {c.label}
                  </Label>
                </div>
              ))}
            </div>

            <h3 className="mt-5 text-xs uppercase tracking-wider text-muted-foreground">Keputusan</h3>
            <div className="mt-2 grid gap-2">
              {DECISIONS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => setDecision(d.value)}
                  className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                    decision === d.value ? "border-primary bg-primary/10 text-foreground" : "border-border bg-surface-2"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>

            <h3 className="mt-5 text-xs uppercase tracking-wider text-muted-foreground">Catatan (min. 50 karakter)</h3>
            <Textarea
              className="mt-2"
              rows={5}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Apa yang terjadi, dan apa yang membuatmu yakin boleh lanjut?"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">{notes.trim().length}/50</p>

            <div className="mt-4 rounded-md bg-surface-2 px-3 py-2 text-xs">
              {cd ? (
                <span className="text-warn">Cooldown wajib — resume tersedia dalam <span className="tabular">{cd}</span></span>
              ) : (
                <span className="text-ok">Cooldown selesai</span>
              )}
            </div>

            <Button className="mt-4 h-12 w-full" disabled={!ready || busy} onClick={submit}>
              Simpan review & lanjutkan
            </Button>
          </section>
        </div>
      )}
    </AppShell>
  );
}
