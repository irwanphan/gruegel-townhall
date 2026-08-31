import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

const REVEAL_SECONDS = 60;

async function fetchRevealCount(instanceId: string) {
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { count, error } = await supabase
    .from("reveal_log")
    .select("id", { count: "exact", head: true })
    .eq("instance_id", instanceId)
    .gte("accessed_at", weekAgo);
  if (error) throw error;
  return count ?? 0;
}

export function RevealPositions({ instanceId, openCount }: { instanceId: string; openCount: number }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [revealedUntil, setRevealedUntil] = useState<number | null>(null);
  const [, tick] = useState(0);

  const { data: weekCount = 0 } = useQuery({
    queryKey: ["reveal-count", instanceId],
    queryFn: () => fetchRevealCount(instanceId),
  });

  useEffect(() => {
    if (!revealedUntil) return;
    const t = setInterval(() => {
      tick((n) => n + 1);
      if (Date.now() > revealedUntil) setRevealedUntil(null);
    }, 1000);
    return () => clearInterval(t);
  }, [revealedUntil]);

  async function confirm() {
    if (reason.trim().length < 30) return;
    const { error } = await supabase.from("reveal_log").insert({ instance_id: instanceId, reason: reason.trim() });
    if (error) {
      toast.error("Gagal mencatat akses", { description: error.message });
      return;
    }
    qc.invalidateQueries({ queryKey: ["reveal-count", instanceId] });
    setRevealedUntil(Date.now() + REVEAL_SECONDS * 1000);
    setOpen(false);
    setReason("");
  }

  const remaining = revealedUntil ? Math.max(0, Math.ceil((revealedUntil - Date.now()) / 1000)) : 0;

  return (
    <div className="mt-3 border-t border-border pt-3">
      {revealedUntil ? (
        <div className="rounded-md border border-warn/30 bg-warn/5 p-3">
          <div className="flex items-center justify-between text-[11px] text-warn">
            <span>Posisi terbuka terlihat</span>
            <span className="tabular">tertutup dalam {remaining}s</span>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {openCount === 0
              ? "Tidak ada posisi terbuka."
              : `${openCount} posisi terbuka. Detail live dikirim bot ke panel saat tersedia.`}
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center justify-center gap-2 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <Eye className="size-3.5" />
          Reveal positions
          {weekCount > 0 && <span>· dibuka {weekCount}x minggu ini</span>}
        </button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buka detail posisi?</DialogTitle>
            <DialogDescription>
              Akses ini dicatat. Tulis alasan minimal 30 karakter. Data tampil {REVEAL_SECONDS} detik lalu tertutup
              otomatis.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            placeholder="Kenapa kamu perlu melihat ini sekarang?"
          />
          <p className="text-[11px] text-muted-foreground">{reason.trim().length}/30 karakter</p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button disabled={reason.trim().length < 30} onClick={confirm}>
              Buka 60 detik
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
