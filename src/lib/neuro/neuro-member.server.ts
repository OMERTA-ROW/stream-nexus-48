import type { SupabaseClient } from "@supabase/supabase-js";

/** Anyone with a confirmed account on this website may use its API. */
export async function isMember(db: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error) throw error;
  return Boolean(data.user?.email_confirmed_at);
}
