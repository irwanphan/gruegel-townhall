import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  fetchInstances,
  fetchStates,
  issueCommand,
  type CommandType,
} from "@/lib/panel";

type Props = { instanceId?: string };

export function EmergencyControls({ instanceId }: Props) {
  const qc = useQueryClient();
  const { data: instances = [] } = useQuery({ queryKey: ["instances"], queryFn: fetchInstances });
  const { data: states = [] } = useQuery({ queryKey: ["states"], queryFn: fetchStates });
  const [selected, setSelected] = useState<string | undefined>(instanceId);
  const target = instanceId ?? selected ?? instances[0]?.id;
  const state = states.find((s) => s.instance_id === target);
  const tripped = state?.risk_status === "TRIPPED";

  const [confirming, setConfirming] = useState<CommandType | null>(null);
  const [typed, setTyped] = useState("");

  const send = useMutation({
    mutationFn: (type: CommandType) => issueCommand(target!, type),
    onSuccess: (_d, type) => {
      toast.success(`Command ${type} terkirim`, { description: "Menunggu acknowledgment bot." });
      qc.invalidateQueries({ queryKey: ["commands"] });
      setConfirming(null);
      setTyped("");
    },
    onError: (e: Error) => toast.error("Gagal mengirim command", { description: e.message }),
  });

  const phrase = confirming === "CLOSE_ALL" ? "CLOSE ALL" : "KILL";

  return (
    <div className="border-t border-border bg-sidebar/95 backdrop-blur px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {!instanceId && instances.length > 1 && (
        <Select value={target ?? ""} onValueChange={setSelected}>
          <SelectTrigger className="mb-2 h-9 w-full text-xs">
            <SelectValue placeholder="Pilih instance" />
          </SelectTrigger>
          <SelectContent>
            {instances.map((i) => (
              <SelectItem key={i.id} value={i.id}>
                {i.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <div className="grid grid-cols-4 gap-2">
        <Button
          variant="secondary"
          className="h-14 text-base"
          disabled={!target || send.isPending}
          onClick={() => send.mutate("PAUSE")}
        >
          Pause
        </Button>
        <Button
          variant="secondary"
          className="h-14 text-base"
          disabled={!target || tripped || send.isPending}
          onClick={() => send.mutate("RESUME")}
          title={tripped ? "Risk guard TRIPPED — selesaikan Review Mode" : undefined}
        >
          Resume
        </Button>
        <Button
          variant="outline"
          className="h-14 border-warn/50 text-base text-warn hover:bg-warn/10"
          disabled={!target}
          onClick={() => setConfirming("CLOSE_ALL")}
        >
          Close all
        </Button>
        <Button
          variant="outline"
          className="h-14 border-danger/50 text-base text-danger hover:bg-danger/10"
          disabled={!target}
          onClick={() => setConfirming("KILL")}
        >
          Kill
        </Button>
      </div>
      {tripped && (
        <p className="mt-2 text-center text-[11px] text-muted-foreground">
          Resume terkunci: risk guard TRIPPED. Selesaikan Review Mode.
        </p>
      )}

      <Dialog
        open={confirming !== null}
        onOpenChange={(o) => {
          if (!o) {
            setConfirming(null);
            setTyped("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Konfirmasi {confirming}</DialogTitle>
            <DialogDescription>
              {confirming === "CLOSE_ALL"
                ? "Semua posisi terbuka akan ditutup di market."
                : "Close all + pause. Resume hanya bisa dilakukan manual dari server."}{" "}
              Ketik <span className="font-mono text-foreground">{phrase}</span> untuk melanjutkan.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={phrase}
            className="font-mono"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(null)}>
              Batal
            </Button>
            <Button
              variant="destructive"
              disabled={typed.trim() !== phrase || send.isPending}
              onClick={() => confirming && send.mutate(confirming)}
            >
              Kirim {confirming}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
