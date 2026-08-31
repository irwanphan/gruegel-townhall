import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { RISK_PARAM_LABELS, fetchInstances, isLoosening, type RiskParams } from "@/lib/panel";
import { wib } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/config")({
  head: () => ({
    meta: [
      { title: "Risk Config — Trading Bot Control Panel" },
      { name: "description", content: "Ubah parameter risk guard dengan friksi: berlaku sesi berikutnya, pelonggaran butuh alasan." },
      { property: "og:title", content: "Risk Config — Trading Bot Control Panel" },
      { property: "og:description", content: "Parameter risk guard dengan aturan perubahan yang disengaja lambat." },
    ],
  }),
  component: ConfigPage,
});

const KEYS = Object.keys(RISK_PARAM_LABELS) as (keyof RiskParams)[];

async function fetchConfigs() {
  const { data, error } = await supabase
    .from("risk_config")
    .select("*")
    .order("version", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

function InstanceConfig({ instanceId, name }: { instanceId: string; name: string }) {
  const qc = useQueryClient();
  const { data: configs = [] } = useQuery({ queryKey: ["risk_config"], queryFn: fetchConfigs });
  const rows = configs.filter((c) => c.instance_id === instanceId);
  const active = rows.find((c) => !c.is_pending);
  const pending = rows.find((c) => c.is_pending);
  const params = (active?.params ?? {}) as RiskParams;

  const [draft, setDraft] = useState<Partial<Record<keyof RiskParams, string>>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const merged = KEYS.reduce((acc, k) => {
    const raw = draft[k];
    acc[k] = raw === undefined || raw === "" ? Number(params[k] ?? 0) : Number(raw);
    return acc;
  }, {} as RiskParams);

  const changedKeys = KEYS.filter((k) => merged[k] !== Number(params[k] ?? 0));
  const looseningKeys = changedKeys.filter((k) => isLoosening(k, Number(params[k] ?? 0), merged[k]));
  const needsReason = looseningKeys.length > 0;
  const canSave = changedKeys.length > 0 && (!needsReason || reason.trim().length >= 20);

  async function save() {
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const nextSession = new Date();
      nextSession.setHours(nextSession.getHours() + 1, 0, 0, 0);
      const { error } = await supabase.from("risk_config").insert({
        instance_id: instanceId,
        version: Number(active?.version ?? 0) + 1,
        params: merged,
        is_pending: true,
        effective_from: nextSession.toISOString(),
        changed_by: auth.user?.id ?? null,
        reason: reason.trim() || null,
      });
      if (error) throw error;
      toast.success("Perubahan disimpan sebagai pending", {
        description: `Berlaku mulai sesi berikutnya: ${wib(nextSession)}`,
      });
      setDraft({});
      setReason("");
      qc.invalidateQueries({ queryKey: ["risk_config"] });
    } catch (e) {
      toast.error("Gagal menyimpan", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <h2 className="text-sm font-medium">{name}</h2>
      {pending && (
        <p className="mt-2 rounded-md bg-warn/10 px-3 py-2 text-[11px] text-warn">
          Ada perubahan pending v{String(pending.version)} — berlaku mulai {wib(pending.effective_from as string)}
        </p>
      )}

      <div className="mt-3 space-y-2">
        {KEYS.map((k) => (
          <div key={k} className="flex items-center justify-between gap-3">
            <label htmlFor={`${instanceId}-${k}`} className="text-xs text-muted-foreground">
              {RISK_PARAM_LABELS[k]}
            </label>
            <Input
              id={`${instanceId}-${k}`}
              type="number"
              inputMode="decimal"
              className="tabular h-9 w-24 text-right"
              value={draft[k] ?? String(params[k] ?? 0)}
              onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
            />
          </div>
        ))}
      </div>

      {needsReason && (
        <div className="mt-3">
          <p className="text-[11px] text-warn">
            Perubahan ini melonggarkan limit ({looseningKeys.map((k) => RISK_PARAM_LABELS[k]).join(", ")}). Wajib
            alasan min. 20 karakter.
          </p>
          <Textarea
            className="mt-2"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Alasan melonggarkan limit"
          />
        </div>
      )}

      <p className="mt-3 text-[11px] text-muted-foreground">
        Perubahan tidak berlaku mid-session — bot membaca config saat start session berikutnya.
      </p>
      <Button className="mt-3 h-11 w-full" disabled={!canSave || busy} onClick={save}>
        Simpan sebagai pending
      </Button>
    </section>
  );
}

function ConfigPage() {
  const { data: instances = [] } = useQuery({ queryKey: ["instances"], queryFn: fetchInstances });
  return (
    <AppShell title="Risk Config">
      <div className="space-y-3">
        {instances.map((i) => (
          <InstanceConfig key={i.id} instanceId={i.id} name={i.name} />
        ))}
      </div>
    </AppShell>
  );
}
