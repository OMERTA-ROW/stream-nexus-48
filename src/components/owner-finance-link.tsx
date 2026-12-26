import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isFinanceOwner } from "@/lib/finance.functions";

/** Opens the Financial Command Center. Nobody but the signed-in owner ever sees it. */
export function OwnerFinanceLink() {
  const [userId, setUserId] = useState<string | null>(null);
  const { pathname } = useLocation();
  const check = useServerFn(isFinanceOwner);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setUserId(session?.user.id ?? null),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  const owner = useQuery({
    queryKey: ["finance-owner", userId],
    queryFn: () => check(),
    enabled: userId !== null,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (!userId || owner.data !== true || pathname === "/finance") return null;
  return (
    <Link
      to="/finance"
      className="fixed bottom-24 left-3 z-40 rounded-full border border-border bg-card px-4 py-2 text-sm text-card-foreground shadow-lg lg:bottom-3"
    >
      Finance
    </Link>
  );
}
