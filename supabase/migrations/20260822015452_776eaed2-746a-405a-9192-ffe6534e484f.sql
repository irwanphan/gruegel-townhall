
CREATE TABLE public.bot_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  market text NOT NULL CHECK (market IN ('forex','crypto')),
  status text NOT NULL DEFAULT 'STOPPED' CHECK (status IN ('RUNNING','PAUSED','STOPPED')),
  last_heartbeat timestamptz,
  broker_connected boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.bot_state (
  instance_id uuid PRIMARY KEY REFERENCES public.bot_instances(id) ON DELETE CASCADE,
  risk_status text NOT NULL DEFAULT 'OK' CHECK (risk_status IN ('OK','TRIPPED')),
  trip_reason text,
  consecutive_losses int NOT NULL DEFAULT 0,
  trades_today int NOT NULL DEFAULT 0,
  open_positions_count int NOT NULL DEFAULT 0,
  dd_daily_pct numeric NOT NULL DEFAULT 0,
  dd_weekly_pct numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.commands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.bot_instances(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('PAUSE','RESUME','CLOSE_ALL','KILL')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','acknowledged','executed','failed')),
  issued_by uuid,
  issued_at timestamptz NOT NULL DEFAULT now(),
  acked_at timestamptz,
  executed_at timestamptz,
  result jsonb
);

CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.bot_instances(id) ON DELETE CASCADE,
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info','warning','error')),
  message text NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.bot_instances(id) ON DELETE CASCADE,
  pair text NOT NULL,
  side text NOT NULL CHECK (side IN ('long','short')),
  entry_at timestamptz NOT NULL,
  exit_at timestamptz,
  r_multiple numeric,
  pnl_nominal numeric,
  exit_reason text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.bot_instances(id) ON DELETE CASCADE,
  tripped_at timestamptz NOT NULL DEFAULT now(),
  trip_reason text,
  summary jsonb NOT NULL DEFAULT '[]'::jsonb,
  checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  decision text,
  notes text,
  resumable_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  resolved_at timestamptz
);

CREATE TABLE public.risk_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.bot_instances(id) ON DELETE CASCADE,
  version int NOT NULL DEFAULT 1,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_pending boolean NOT NULL DEFAULT false,
  effective_from timestamptz,
  changed_by uuid,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.reveal_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.bot_instances(id) ON DELETE CASCADE,
  reason text NOT NULL,
  accessed_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.bot_instances TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bot_state TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commands TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reviews TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.risk_config TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reveal_log TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.trades TO authenticated;
GRANT SELECT (id, instance_id, pair, side, entry_at, exit_at, r_multiple, exit_reason, meta) ON public.trades TO authenticated;
GRANT ALL ON public.bot_instances, public.bot_state, public.commands, public.events, public.trades, public.reviews, public.risk_config, public.reveal_log TO service_role;

ALTER TABLE public.bot_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bot_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.risk_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reveal_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "owner all" ON public.bot_instances FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner all" ON public.bot_state FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner all" ON public.commands FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner all" ON public.events FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner all" ON public.trades FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner all" ON public.reviews FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner all" ON public.risk_config FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "owner all" ON public.reveal_log FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.weekly_report(week_start date)
RETURNS TABLE (
  instance_id uuid,
  instance_name text,
  trades_count bigint,
  win_rate numeric,
  avg_r numeric,
  total_r numeric,
  pnl_nominal numeric,
  risk_trips bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id,
         b.name,
         count(t.id),
         COALESCE(round(100.0 * count(*) FILTER (WHERE t.r_multiple > 0) / NULLIF(count(t.id),0), 1), 0),
         COALESCE(round(avg(t.r_multiple)::numeric, 2), 0),
         COALESCE(round(sum(t.r_multiple)::numeric, 2), 0),
         COALESCE(sum(t.pnl_nominal), 0),
         (SELECT count(*) FROM reviews r WHERE r.instance_id = b.id
            AND r.tripped_at >= week_start AND r.tripped_at < week_start + 7)
  FROM bot_instances b
  LEFT JOIN trades t ON t.instance_id = b.id
    AND t.exit_at >= week_start AND t.exit_at < week_start + 7
  GROUP BY b.id, b.name
  ORDER BY b.name;
$$;

REVOKE ALL ON FUNCTION public.weekly_report(date) FROM public;
GRANT EXECUTE ON FUNCTION public.weekly_report(date) TO authenticated;

ALTER PUBLICATION supabase_realtime ADD TABLE public.bot_instances;
ALTER PUBLICATION supabase_realtime ADD TABLE public.bot_state;
ALTER PUBLICATION supabase_realtime ADD TABLE public.commands;
ALTER PUBLICATION supabase_realtime ADD TABLE public.events;

INSERT INTO public.bot_instances (id, name, market, status, last_heartbeat, broker_connected) VALUES
 ('11111111-1111-1111-1111-111111111111','FX Momentum','forex','RUNNING', now() - interval '12 seconds', true),
 ('22222222-2222-2222-2222-222222222222','Crypto Mean Reversion','crypto','PAUSED', now() - interval '40 seconds', true);

INSERT INTO public.bot_state (instance_id, risk_status, trip_reason, consecutive_losses, trades_today, open_positions_count, dd_daily_pct, dd_weekly_pct) VALUES
 ('11111111-1111-1111-1111-111111111111','OK', NULL, 1, 4, 2, 0.8, 1.9),
 ('22222222-2222-2222-2222-222222222222','TRIPPED','3 consecutive losses', 3, 6, 0, 2.4, 3.6);

INSERT INTO public.risk_config (instance_id, version, params, is_pending) VALUES
 ('11111111-1111-1111-1111-111111111111', 1, '{"max_consecutive_losses":3,"max_daily_dd_pct":3,"max_weekly_dd_pct":6,"max_trades_per_day":8,"cooldown_pair_minutes":60,"cooldown_resume_hours":24}'::jsonb, false),
 ('22222222-2222-2222-2222-222222222222', 1, '{"max_consecutive_losses":3,"max_daily_dd_pct":3,"max_weekly_dd_pct":6,"max_trades_per_day":10,"cooldown_pair_minutes":90,"cooldown_resume_hours":24}'::jsonb, false);

INSERT INTO public.trades (instance_id, pair, side, entry_at, exit_at, r_multiple, pnl_nominal, exit_reason) VALUES
 ('11111111-1111-1111-1111-111111111111','EURUSD','long', now() - interval '2 days', now() - interval '2 days' + interval '3 hours', 1.8, 214.50,'take_profit'),
 ('11111111-1111-1111-1111-111111111111','GBPUSD','short', now() - interval '1 day', now() - interval '1 day' + interval '90 minutes', -1.0, -120.00,'stop_loss'),
 ('11111111-1111-1111-1111-111111111111','USDJPY','long', now() - interval '20 hours', now() - interval '17 hours', 0.6, 71.20,'time_exit'),
 ('22222222-2222-2222-2222-222222222222','BTC/USDT','short', now() - interval '3 days', now() - interval '3 days' + interval '5 hours', -1.0, -95.00,'stop_loss'),
 ('22222222-2222-2222-2222-222222222222','ETH/USDT','long', now() - interval '2 days', now() - interval '2 days' + interval '2 hours', -1.0, -88.00,'stop_loss'),
 ('22222222-2222-2222-2222-222222222222','SOL/USDT','long', now() - interval '1 day', now() - interval '22 hours', -1.0, -102.00,'stop_loss');

INSERT INTO public.events (instance_id, level, message) VALUES
 ('11111111-1111-1111-1111-111111111111','info','Session started, adapter MT5 connected'),
 ('11111111-1111-1111-1111-111111111111','info','Order filled EURUSD long'),
 ('11111111-1111-1111-1111-111111111111','warning','Spread widened above threshold on GBPUSD'),
 ('22222222-2222-2222-2222-222222222222','error','Risk guard tripped: 3 consecutive losses'),
 ('22222222-2222-2222-2222-222222222222','info','All new entries blocked, engine paused');

INSERT INTO public.reviews (instance_id, tripped_at, trip_reason, summary, resumable_at) VALUES
 ('22222222-2222-2222-2222-222222222222', now() - interval '6 hours', '3 consecutive losses',
  '[{"pair":"BTC/USDT","side":"short","duration":"5h","r":"-1R","exit_reason":"stop_loss"},{"pair":"ETH/USDT","side":"long","duration":"2h","r":"-1R","exit_reason":"stop_loss"},{"pair":"SOL/USDT","side":"long","duration":"2h","r":"-1R","exit_reason":"stop_loss"}]'::jsonb,
  now() + interval '18 hours');
