// Installed by Neuro's site kit.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createProjectApi } from "./neuro-api.server";
import { neuroConfig } from "./neuro-config";
import { isMember } from "./neuro-member.server";
import { createNeuroSite, type NeuroBag, type NeuroStorage } from "./neuro-site.server";

// The Neuro tables are server-only, so they are not in the generated browser types.
const db = supabaseAdmin as unknown as SupabaseClient;

const storage: NeuroStorage = {
  async loadKey() {
    const { data, error } = await db.from("neuro_site_key").select("key").eq("id", 1).maybeSingle();
    if (error) throw error;
    return data?.key ?? null;
  },
  async createKey(key) {
    const { error } = await db
      .from("neuro_site_key")
      .upsert({ id: 1, key }, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw error;
  },
  async loadBag() {
    const { data, error } = await db
      .from("neuro_site_key")
      .select("bag, bag_opened_at")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw error;
    return data?.bag ? { bag: data.bag as NeuroBag, openedAt: data.bag_opened_at } : null;
  },
  async saveBag(bag) {
    const { error } = await db
      .from("neuro_site_key")
      .update({ bag, bag_opened_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) throw error;
  },
  async claimUpdate() {
    const { data, error } = await db
      .from("neuro_site_key")
      .update({ bag_tried_at: new Date().toISOString() })
      .eq("id", 1)
      .or(`bag_tried_at.is.null,bag_tried_at.lt.${new Date(Date.now() - 30_000).toISOString()}`)
      .select("id");
    if (error) throw error;
    return data.length === 1;
  },
};

export const neuroStorage = storage;
export const neuroSite = createNeuroSite({
  neuroUrl: neuroConfig.neuroUrl,
  projectId: neuroConfig.projectId,
  contracts: neuroConfig.contracts,
  storage,
});

export const projectApi = createProjectApi({
  prefix: neuroConfig.keyPrefix,
  scopes: neuroConfig.scopes,
  isMember: (userId) => isMember(db, userId),
  creditsPerMonth: neuroConfig.creditsPerMonth,
  async rpc(name, args) {
    const { data, error } = await db.rpc(name, args);
    if (error) throw error;
    return data;
  },
  async getUserId(request) {
    const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) return null;
    const { data, error } = await db.auth.getUser(token);
    return error ? null : (data.user?.id ?? null);
  },
});
