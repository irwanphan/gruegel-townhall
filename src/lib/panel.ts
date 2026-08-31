import { supabase } from "@/integrations/supabase/client";

export type Market = "forex" | "crypto";
export type EngineStatus = "RUNNING" | "PAUSED" | "STOPPED" | "OFFLINE";
export type CommandType = "PAUSE" | "RESUME" | "CLOSE_ALL" | "KILL";
export type CommandStatus = "pending" | "acknowledged" | "executed" | "failed";

export type BotInstance = {
  id: string;
  name: string;
  market: Market;
  status: "RUNNING" | "PAUSED" | "STOPPED";
  last_heartbeat: string | null;
  broker_connected: boolean;
};

export type BotState = {
  instance_id: string;
  risk_status: "OK" | "TRIPPED";
  trip_reason: string | null;
  consecutive_losses: number;
  trades_today: number;
  open_positions_count: number;
  dd_daily_pct: number;
  dd_weekly_pct: number;
  updated_at: string;
};

// Key HARUS sama persis dengan field bot RiskParams (bot/config.py) — jsonb
// `risk_config.params` dibaca langsung oleh bot saat start session.
export type RiskParams = {
  max_consecutive_losses: number;
  max_daily_dd_pct: number;
  max_weekly_dd_pct: number;
  max_trades_per_day: number;
  risk_per_trade_pct: number;
  pair_cooldown_hours: number;
  resume_cooldown_hours: number;
};

export const RISK_PARAM_LABELS: Record<keyof RiskParams, string> = {
  max_consecutive_losses: "Max consecutive losses",
  max_daily_dd_pct: "Max daily drawdown (%)",
  max_weekly_dd_pct: "Max weekly drawdown (%)",
  max_trades_per_day: "Max trades / hari",
  risk_per_trade_pct: "Risk per trade (% equity)",
  pair_cooldown_hours: "Cooldown per pair (jam)",
  resume_cooldown_hours: "Cooldown resume (jam)",
};

/** Naikkan angka = melonggarkan limit, kecuali cooldown (naik = memperketat). */
export function isLoosening(key: keyof RiskParams, oldValue: number, newValue: number) {
  if (key === "pair_cooldown_hours" || key === "resume_cooldown_hours") {
    return newValue < oldValue;
  }
  return newValue > oldValue;
}

export const HEARTBEAT_TIMEOUT_MS = 2 * 60 * 1000;
export const COMMAND_ACK_TIMEOUT_MS = 60 * 1000;

export function engineStatus(bot: BotInstance): EngineStatus {
  if (!bot.last_heartbeat) return "OFFLINE";
  if (Date.now() - new Date(bot.last_heartbeat).getTime() > HEARTBEAT_TIMEOUT_MS) return "OFFLINE";
  return bot.status;
}

export async function fetchInstances() {
  const { data, error } = await supabase
    .from("bot_instances")
    .select("id,name,market,status,last_heartbeat,broker_connected")
    .order("name");
  if (error) throw error;
  return (data ?? []) as BotInstance[];
}

export async function fetchStates() {
  const { data, error } = await supabase.from("bot_state").select("*");
  if (error) throw error;
  return (data ?? []) as BotState[];
}

export async function fetchCommands(limit = 25) {
  const { data, error } = await supabase
    .from("commands")
    .select("*")
    .order("issued_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function issueCommand(instanceId: string, type: CommandType) {
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase.from("commands").insert({
    instance_id: instanceId,
    type,
    issued_by: auth.user?.id ?? null,
    payload: {},
  });
  if (error) throw error;
}

export async function fetchOpenReview(instanceId: string) {
  const { data, error } = await supabase
    .from("reviews")
    .select("*")
    .eq("instance_id", instanceId)
    .is("resolved_at", null)
    .order("tripped_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}
