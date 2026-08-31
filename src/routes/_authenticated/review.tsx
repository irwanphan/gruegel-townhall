import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { fetchInstances, fetchStates } from "@/lib/panel";
import { countdown, wib } from "@/lib/time";
import {
  DECISION_LABEL,
  assessTrip,
  fetchReviewEvidence,
  type Decision,
} from "@/lib/review-assessment";

export const Route = createFileRoute("/_authenticated/review")({
  head: () => ({
    meta: [
      { title: "Review Mode — Trading Bot Control Panel" },
      {
        name: "description",
        content: "Review terstruktur wajib sebelum bot boleh resume setelah risk guard trip.",
      },
      { property: "og:title", content: "Review Mode — Trading Bot Control Panel" },
      {
        property: "og:description",
        content: "Bukti trip + penilaian otomatis + cooldown sebelum resume.",
      },
    ],
  }),
  component: ReviewPage,
});

const CHECKS = [
  { key: "market_differs", label: "Kondisi pasar sekarang berbeda dari asumsi strategi?" },
  { key: "data_anomaly", label: "Ada anomali data (feed candle, spread, gap)?" },
  { key: "bug_in_log", label: "Ada bug / error lain di log?" },
] as const;

const DECISIONS = [
  { value: "resume_normal", label: "Resume normal" },
  { value: "resume_half_size", label: "Resume half size" },
  { value: "stay_paused", label: "Tetap paused" },
] as const;

// Bot menulis `summary` sebagai objek kecil, mis. {"consecutive_losses": 3}
// (lihat executor._on_trip). Seed lama Lovable memakai array of trade — dukung
// keduanya supaya halaman tidak crash.
const SUMMARY_LABELS: Record<string, string> = {
  consecutive_losses: "Loss beruntun",
  daily_dd_pct: "Drawdown harian (%)",
  weekly_dd_pct: "Drawdown mingguan (%)",
};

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

  const { data: reviews = [], isLoading } = useQuery({
    queryKey: ["reviews"],
    queryFn: fetchOpenReviews,
  });
  const { data: instances = [] } = useQuery({ queryKey: ["instances"], queryFn: fetchInstances });
  const { data: states = [] } = useQuery({ queryKey: ["states"], queryFn: fetchStates });

  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [decision, setDecision] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const review = reviews[0];
  // Review yang decision-nya sudah diisi tapi resolved_at masih null =
  // sudah disubmit, tinggal menunggu bot mengeksekusi resume-nya sendiri.
  const submitted = review ? review.decision != null : false;
  const cd = review ? countdown(review.resumable_at as string) : null;

  const { data: evidenceRaw } = useQuery({
    queryKey: ["review-evidence", review?.id],
    queryFn: () => fetchReviewEvidence(review!.instance_id as string, review!.tripped_at as string),
    enabled: !!review,
  });
  const evidence = evidenceRaw
    ? {
        ...evidenceRaw,
        losingTrades: evidenceRaw.losingTrades ?? [],
        errors: evidenceRaw.errors ?? [],
        feedErrors: evidenceRaw.feedErrors ?? [],
        bugErrors: evidenceRaw.bugErrors ?? [],
        dataWarnCount: evidenceRaw.dataWarnCount ?? 0,
      }
    : null;
  const assessment = useMemo(() => (evidenceRaw ? assessTrip(evidenceRaw) : null), [evidenceRaw]);

  const checkHint: Record<string, string | null> = {
    market_differs: null,
    data_anomaly: evidence
      ? `log: ${evidence.dataWarnCount} peringatan data · ${evidence.feedErrors.length} error feed`
      : null,
    bug_in_log: evidence
      ? `log: ${evidence.bugErrors.length} error (di luar feed & notifikasi trip)`
      : null,
  };

  const checklistDone = CHECKS.every((c) => checks[c.key] !== undefined);
  const ready = checklistDone && decision !== "" && notes.trim().length >= 50 && !cd;

  function applyAssessmentDraft() {
    if (!assessment) return;
    setDecision(assessment.recommendation);
    setChecks({
      // Penilaian tidak menilai "kondisi pasar" — biarkan kamu yang jawab, default Tidak.
      market_differs: false,
      data_anomaly:
        !!evidence && (evidence.feedErrors.length > 0 || evidence.dataWarnCount >= 12),
      bug_in_log: !!evidence && evidence.bugErrors.length > 0,
    });
    setNotes(
      `Penilaian otomatis: ${assessment.severity.toUpperCase()}. ` +
        assessment.reasons.join(" ") +
        ` Rekomendasi: ${DECISION_LABEL[assessment.recommendation]}.`,
    );
  }

  async function submit() {
    if (!review) return;
    setBusy(true);
    try {
      // HANYA isi checklist/decision/notes. JANGAN set resolved_at dan JANGAN
      // kirim command RESUME: bot yang memilih review dengan
      // `decision != null AND resolved_at IS NULL`, memeriksa cooldown-nya
      // sendiri, lalu resume dan menutup review (set resolved_at). Ini
      // satu-satunya jalur resume yang sah (review + cooldown).
      const { error } = await supabase
        .from("reviews")
        .update({
          checklist: checks,
          decision,
          notes: notes.trim(),
        })
        .eq("id", review.id as string);
      if (error) throw error;

      toast.success(
        decision === "stay_paused"
          ? "Review disimpan — bot tetap paused"
          : "Review disimpan — bot akan resume sendiri setelah cooldown selesai",
      );
      qc.invalidateQueries({ queryKey: ["reviews"] });
      setChecks({});
      setDecision("");
      setNotes("");
    } catch (e) {
      toast.error("Gagal menyimpan review", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const summaryEntries =
    review && review.summary && typeof review.summary === "object" && !Array.isArray(review.summary)
      ? Object.entries(review.summary as Record<string, unknown>)
      : [];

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
            {summaryEntries.length > 0 && (
              <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {summaryEntries.map(([k, v]) => (
                  <div key={k} className="flex gap-1.5">
                    <dt className="text-muted-foreground">{SUMMARY_LABELS[k] ?? k}:</dt>
                    <dd className="tabular text-foreground">{String(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          {/* ---- Penilaian otomatis ---- */}
          {assessment && (
            <section
              className={`rounded-lg border p-4 ${
                assessment.severity === "anomali"
                  ? "border-warn/40 bg-warn/5"
                  : "border-ok/40 bg-ok/5"
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs uppercase tracking-wider text-muted-foreground">
                  Penilaian otomatis
                </h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase ${
                    assessment.severity === "anomali" ? "bg-warn/20 text-warn" : "bg-ok/20 text-ok"
                  }`}
                >
                  {assessment.severity}
                </span>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-foreground">
                {assessment.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
              <p className="mt-3 text-xs">
                Rekomendasi:{" "}
                <span className="font-medium text-foreground">
                  {DECISION_LABEL[assessment.recommendation]}
                </span>
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Ini bantuan baca, bukan keputusan. Kamu tetap yang memutuskan & mengisi checklist.
              </p>
            </section>
          )}

          {/* ---- Bukti: trade rugi & drawdown ---- */}
          {evidence && (
            <section className="rounded-lg border border-border bg-card p-4">
              <h3 className="text-xs uppercase tracking-wider text-muted-foreground">
                Trade rugi ({evidence.losingTrades.length}) · drawdown
              </h3>
              <ul className="mt-2 divide-y divide-border text-sm">
                {evidence.losingTrades.map((t) => (
                  <li key={String(t.id)} className="flex items-center justify-between py-2">
                    <span>
                      {t.pair} <span className="text-muted-foreground">{t.side}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t.exit_reason} ·{" "}
                      <span className="tabular text-foreground">
                        {(t.r_multiple ?? 0).toFixed(2)}R
                      </span>{" "}
                      · {wib(t.exit_at)}
                    </span>
                  </li>
                ))}
                {evidence.losingTrades.length === 0 && (
                  <li className="py-2 text-xs text-muted-foreground">
                    Tidak ada trade rugi 48 jam terakhir.
                  </li>
                )}
              </ul>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Drawdown sekarang (bisa sudah roll-over dari saat trip): harian{" "}
                <span className="tabular text-foreground">{evidence.dd_daily_pct.toFixed(2)}%</span>{" "}
                · mingguan{" "}
                <span className="tabular text-foreground">
                  {evidence.dd_weekly_pct.toFixed(2)}%
                </span>
              </p>
            </section>
          )}

          {/* ---- Bukti: log ---- */}
          {evidence && (
            <section className="rounded-lg border border-border bg-card p-4">
              <h3 className="text-xs uppercase tracking-wider text-muted-foreground">
                Log · error {evidence.errors.length} · peringatan data {evidence.dataWarnCount}
              </h3>
              <ul className="mt-2 divide-y divide-border text-xs">
                {evidence.errors.slice(0, 8).map((e, i) => (
                  <li key={i} className="py-2">
                    <span className="text-danger">ERROR</span>{" "}
                    <span className="text-muted-foreground">{wib(e.created_at)}</span>
                    <p className="mt-0.5 break-words text-foreground">{e.message.slice(0, 200)}</p>
                  </li>
                ))}
                {evidence.errors.length === 0 && (
                  <li className="py-2 text-muted-foreground">
                    Tidak ada error di log 24 jam sebelum trip.
                  </li>
                )}
              </ul>
              {evidence.errors.length > 8 && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  +{evidence.errors.length - 8} error lagi — lihat halaman Log.
                </p>
              )}
            </section>
          )}

          {submitted ? (
            <section className="space-y-3 rounded-lg border border-border bg-card p-4">
              <h3 className="text-xs uppercase tracking-wider text-muted-foreground">
                Review sudah disimpan
              </h3>
              <p className="text-sm">
                Keputusan:{" "}
                <span className="text-foreground">
                  {DECISIONS.find((d) => d.value === review.decision)?.label ??
                    String(review.decision)}
                </span>
              </p>
              {(review.notes as string) && (
                <p className="whitespace-pre-wrap rounded-md bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
                  {review.notes as string}
                </p>
              )}
              <div className="rounded-md bg-surface-2 px-3 py-2 text-xs">
                {review.decision === "stay_paused" ? (
                  <span className="text-muted-foreground">
                    Bot tetap paused. Review akan ditutup oleh bot.
                  </span>
                ) : cd ? (
                  <span className="text-warn">
                    Menunggu cooldown — bot akan resume sendiri dalam{" "}
                    <span className="tabular">{cd}</span>
                  </span>
                ) : (
                  <span className="text-ok">
                    Cooldown selesai — bot akan resume pada siklus berikutnya (± 1 menit)
                  </span>
                )}
              </div>
            </section>
          ) : (
            <section className="rounded-lg border border-border bg-card p-4">
              <h3 className="text-xs uppercase tracking-wider text-muted-foreground">Checklist</h3>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Jawab tiap item. Buktinya ada di kartu di atas.
              </p>
              <div className="mt-3 space-y-4">
                {CHECKS.map((c) => (
                  <div key={c.key}>
                    <p className="text-sm leading-snug">{c.label}</p>
                    {checkHint[c.key] && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{checkHint[c.key]}</p>
                    )}
                    <div className="mt-1.5 flex gap-2">
                      {(
                        [
                          [true, "Ya"],
                          [false, "Tidak"],
                        ] as const
                      ).map(([val, lbl]) => (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() => setChecks({ ...checks, [c.key]: val })}
                          className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                            checks[c.key] === val
                              ? val
                                ? "border-warn bg-warn/10 text-warn"
                                : "border-ok bg-ok/10 text-ok"
                              : "border-border bg-surface-2 text-muted-foreground"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-5 flex items-center justify-between">
                <h3 className="text-xs uppercase tracking-wider text-muted-foreground">
                  Keputusan
                </h3>
                {assessment && (
                  <button
                    type="button"
                    onClick={applyAssessmentDraft}
                    className="text-[11px] text-primary underline-offset-4 hover:underline"
                  >
                    Pakai draft penilaian
                  </button>
                )}
              </div>
              <div className="mt-2 grid gap-2">
                {DECISIONS.map((d) => {
                  const recommended = assessment?.recommendation === (d.value as Decision);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => setDecision(d.value)}
                      className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                        decision === d.value
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-surface-2"
                      }`}
                    >
                      {d.label}
                      {recommended && (
                        <span className="rounded-full bg-ok/20 px-2 py-0.5 text-[10px] uppercase text-ok">
                          direkomendasikan
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <h3 className="mt-5 text-xs uppercase tracking-wider text-muted-foreground">
                Catatan (min. 50 karakter)
              </h3>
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
                  <span className="text-warn">
                    Cooldown wajib — resume tersedia dalam <span className="tabular">{cd}</span>
                  </span>
                ) : (
                  <span className="text-ok">Cooldown selesai</span>
                )}
              </div>

              <Button className="mt-4 h-12 w-full" disabled={!ready || busy} onClick={submit}>
                Simpan review & lanjutkan
              </Button>
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}
