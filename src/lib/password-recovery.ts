import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Remembers whose password-reset link opened this tab. The sign-in service announces it once, very
 * early, so this listens from the first import (see __root.tsx) instead of when the page appears.
 */
let recoveryUserId: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  if (next === recoveryUserId) return;
  recoveryUserId = next;
  listeners.forEach((notify) => notify());
}

if (typeof window !== "undefined") {
  try {
    supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id ?? null;
      if (event === "PASSWORD_RECOVERY") set(id);
      else if (event === "SIGNED_OUT") set(null);
      else if (event === "SIGNED_IN" && id !== recoveryUserId) set(null);
    });
  } catch (error) {
    // A missing backend setting must not stop the whole site from loading.
    console.error("Password reset is unavailable", error);
  }
}

export const clearRecovery = () => set(null);

export function useRecoveryUserId() {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => recoveryUserId,
    () => null,
  );
}
