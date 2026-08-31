import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Trading Bot Control Panel" },
      {
        name: "description",
        content:
          "Panel kendali trading bot: status engine, risk guard, emergency controls, dan review terstruktur.",
      },
      { property: "og:title", content: "Trading Bot Control Panel" },
      {
        property: "og:description",
        content: "Pantau dan kendalikan trading bot tanpa terpancing PnL berjalan.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      navigate({ to: data.session ? "/dashboard" : "/auth", replace: true });
    });
  }, [navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Bot Control</p>
    </div>
  );
}
