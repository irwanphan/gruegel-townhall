import { supabase } from "@/integrations/supabase/client";

// Bukti + penilaian otomatis untuk Review Mode. Semua dari data yang sudah ada
// (trades_public, events, bot_state) — tidak butuh perubahan bot.

export type Decision = "resume_normal" | "resume_half_size" | "stay_paused";

export type TradeRow = {
  id: string | number;
  pair: string;
  side: string;
  entry_at: string;
  exit_at: string | null;
  r_multiple: number | null;
  exit_reason: string | null;
};

export type EventRow = { level: string; message: string; created_at: string };

export type ReviewEvidence = {
  losingTrades: TradeRow[];
  errors: EventRow[]; // semua ERROR di jendela (untuk ditampilkan)
  feedErrors: EventRow[]; // subset: fetch candle / timeout / 503
  bugErrors: EventRow[]; // subset: error selain feed & selain notifikasi trip
  dataWarnCount: number;
  dd_daily_pct: number;
  dd_weekly_pct: number;
};

export type Assessment = {
  severity: "routine" | "anomali";
  recommendation: Decision;
  reasons: string[];
};

const H = 3_600_000;
const FEED_RE = /candles |503|service unavailable|timeout|disconnect|reset/i;
const DATA_WARN_RE = /tidak sehat|not sane|anomal/i;
// Event ERROR yang memang wajar muncul saat trip — bukan bug.
const EXPECTED_RE = /risk guard tripped|guard tripped/i;

export async function fetchReviewEvidence(
  instanceId: string,
  trippedAt: string,
): Promise<ReviewEvidence> {
  const trip = new Date(trippedAt).getTime();
  const tradesFrom = new Date(trip - 48 * H).toISOString();
  const eventsFrom = new Date(trip - 24 * H).toISOString();
  // sedikit longgar ke depan supaya trade/exit tepat di momen trip ikut terambil
  const until = new Date(trip + 2 * H).toISOString();

  const [tradesRes, eventsRes, stateRes] = await Promise.all([
    supabase
      .from("trades_public")
      .select("id,pair,side,entry_at,exit_at,r_multiple,exit_reason")
      .eq("instance_id", instanceId)
      .gte("exit_at", tradesFrom)
      .lte("exit_at", until)
      .order("exit_at", { ascending: false }),
    supabase
      .from("events")
      .select("level,message,created_at")
      .eq("instance_id", instanceId)
      .gte("created_at", eventsFrom)
      .lte("created_at", until)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("bot_state")
      .select("dd_daily_pct,dd_weekly_pct")
      .eq("instance_id", instanceId)
      .maybeSingle(),
  ]);

  if (tradesRes.error) throw tradesRes.error;
  if (eventsRes.error) throw eventsRes.error;

  const trades = (tradesRes.data ?? []) as TradeRow[];
  const events = (eventsRes.data ?? []) as EventRow[];
  const isError = (e: EventRow) => e.level?.toUpperCase() === "ERROR";

  const errors = events.filter(isError);
  const feedErrors = errors.filter((e) => FEED_RE.test(e.message));
  return {
    losingTrades: trades.filter((t) => (t.r_multiple ?? 0) < 0),
    errors,
    feedErrors,
    bugErrors: errors.filter((e) => !feedErrors.includes(e) && !EXPECTED_RE.test(e.message)),
    dataWarnCount: events.filter(
      (e) => DATA_WARN_RE.test(e.message) || (!isError(e) && /(^|\s)data /i.test(e.message)),
    ).length,
    dd_daily_pct: Number(stateRes.data?.dd_daily_pct ?? 0),
    dd_weekly_pct: Number(stateRes.data?.dd_weekly_pct ?? 0),
  };
}

const truncate = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function assessTrip(ev: ReviewEvidence): Assessment {
  const reasons: string[] = [];
  let severity: "routine" | "anomali" = "routine";
  let rec: Decision = "resume_normal";
  const bump = (to: Decision) => {
    const rank: Record<Decision, number> = {
      resume_normal: 0,
      resume_half_size: 1,
      stay_paused: 2,
    };
    if (rank[to] > rank[rec]) rec = to;
  };

  const losing = ev.losingTrades ?? [];
  const feedErrors = ev.feedErrors ?? [];
  const oversized = losing.filter((t) => (t.r_multiple ?? 0) < -1.5);
  const nonStopLoss = losing.filter((t) => t.exit_reason && t.exit_reason !== "stop_loss");
  const nonFeedErrors = ev.bugErrors ?? [];
  const dataWarnCount = ev.dataWarnCount ?? 0;

  const worst = oversized[0];
  if (worst) {
    severity = "anomali";
    bump("stay_paused");
    reasons.push(
      `${oversized.length} rugi lebih besar dari -1.5R (mis. ${worst.pair} ${(worst.r_multiple ?? 0).toFixed(2)}R) — stop tidak jalan sesuai rencana, periksa dulu.`,
    );
  }
  if (nonStopLoss.length > 0) {
    severity = "anomali";
    bump("resume_half_size");
    reasons.push(
      `${nonStopLoss.length} rugi keluar bukan lewat stop_loss (${nonStopLoss.map((t) => t.exit_reason).join(", ")}).`,
    );
  }
  if (feedErrors.length > 0) {
    severity = "anomali";
    bump("resume_half_size");
    reasons.push(
      `Feed candle bermasalah — ${feedErrors.length} error fetch/timeout dalam 24 jam. Data entry diragukan.`,
    );
  }
  if (dataWarnCount >= 12) {
    severity = "anomali";
    bump("resume_half_size");
    reasons.push(
      `${dataWarnCount}× candle ditolak "tidak sehat" dalam 24 jam — kualitas data feed rendah.`,
    );
  }
  const firstNonFeed = nonFeedErrors[0];
  if (firstNonFeed) {
    if (severity === "routine") severity = "anomali";
    bump("resume_half_size");
    reasons.push(
      `${nonFeedErrors.length} error lain di log (mis. "${truncate(firstNonFeed.message)}").`,
    );
  }

  if (severity === "routine") {
    const allNormal =
      losing.length > 0 &&
      losing.every((t) => t.exit_reason === "stop_loss" && (t.r_multiple ?? 0) >= -1.3);
    reasons.push(
      allNormal
        ? `${losing.length} rugi, semua stop_loss ≈ -1R, tidak ada error — konsisten dengan variance normal strategi.`
        : `${losing.length} trade rugi. Tidak ada error di log & feed data sehat.`,
    );
  }

  return { severity, recommendation: rec, reasons };
}

export const DECISION_LABEL: Record<Decision, string> = {
  resume_normal: "Resume normal",
  resume_half_size: "Resume half size",
  stay_paused: "Tetap paused",
};
