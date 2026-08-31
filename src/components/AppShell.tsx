import { Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { LayoutDashboard, ClipboardCheck, SlidersHorizontal, ScrollText, FileBarChart, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { EmergencyControls } from "@/components/EmergencyControls";
import { CommandFeed } from "@/components/CommandFeed";
import { Button } from "@/components/ui/button";

const NAV = [
  { to: "/dashboard", label: "Status", icon: LayoutDashboard },
  { to: "/review", label: "Review", icon: ClipboardCheck },
  { to: "/config", label: "Risk", icon: SlidersHorizontal },
  { to: "/logs", label: "Log", icon: ScrollText },
  { to: "/report", label: "Mingguan", icon: FileBarChart },
] as const;

export function AppShell({ title, children }: { title: string; children: ReactNode }) {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-sidebar/95 px-4 py-3 backdrop-blur">
        <div>
          <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Bot Control</p>
          <h1 className="text-base font-medium tracking-tight">{title}</h1>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Keluar"
          onClick={async () => {
            await supabase.auth.signOut();
            navigate({ to: "/auth" });
          }}
        >
          <LogOut className="size-4" />
        </Button>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-4 pb-4">
        <CommandFeed />
        {children}
      </main>

      <div className="sticky bottom-0 z-20">
        <EmergencyControls />
        <nav className="flex border-t border-border bg-sidebar">
          {NAV.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex flex-1 flex-col items-center gap-1 py-2 text-[10px] text-muted-foreground transition-colors"
              activeProps={{ className: "text-primary" }}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
