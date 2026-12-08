"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

async function requireSuperAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthenticated");

  const { data: profile } = await supabase
    .from("users")
    .select("access_role")
    .eq("id", user.id)
    .single();

  if (profile?.access_role !== "super_admin") throw new Error("Forbidden");
}

export async function createCompany(data: {
  name:                string;
  ghl_sub_account_id?: string;
  stripe_customer_id?: string;
  timezone?:           string;
}) {
  await requireSuperAdmin();
  const admin = createAdminClient();

  const { error } = await admin.from("companies").insert({
    name:                data.name.trim(),
    ghl_sub_account_id: data.ghl_sub_account_id?.trim() || null,
    stripe_customer_id: data.stripe_customer_id?.trim() || null,
    timezone:            data.timezone?.trim() || 'America/New_York',
  });

  if (error) throw new Error(error.message);
  revalidatePath("/super-admin/companies");
}

export async function deleteCompany(id: string) {
  await requireSuperAdmin();
  const admin = createAdminClient();

  const { error } = await admin.from("companies").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/super-admin/companies");
}

export async function updateCompanyAdmin(id: string, data: {
  name:                string;
  ghl_sub_account_id?: string;
  stripe_customer_id?: string;
  timezone?:           string;
  logo_url?:           string | null;
}) {
  await requireSuperAdmin();
  const admin = createAdminClient();

  const { error } = await admin.from("companies").update({
    name:                data.name.trim(),
    ghl_sub_account_id: data.ghl_sub_account_id?.trim() || null,
    stripe_customer_id: data.stripe_customer_id?.trim() || null,
    timezone:            data.timezone?.trim() || 'America/New_York',
    ...(data.logo_url !== undefined ? { logo_url: data.logo_url } : {}),
  }).eq("id", id);

  if (error) throw new Error(error.message);
  revalidatePath("/super-admin/companies");
}

export async function addWalletCredits(
  companyId: string,
  amountUsd: number,
  note?: string,
): Promise<{ newBalance: number }> {
  await requireSuperAdmin();
  if (amountUsd <= 0) throw new Error("Amount must be greater than 0");

  const admin = createAdminClient();
  const description = note?.trim() || "Manual top-up by super admin";

  const { data, error } = await admin.rpc("add_wallet_balance", {
    p_company_id:  companyId,
    p_amount_usd:  amountUsd,
    p_description: description,
  });

  if (error) throw new Error(error.message);
  console.log(`[super-admin] wallet top-up: company=${companyId} amount=$${amountUsd} note="${description}" newBalance=$${Number(data)}`);
  revalidatePath("/super-admin/companies");
  return { newBalance: Number(data) };
}

export async function setCompanyReportsEnabled(id: string, enabled: boolean) {
  await requireSuperAdmin();
  const admin = createAdminClient();
  const { error } = await admin.from("companies").update({ reports_enabled: enabled }).eq("id", id);
  if (error) throw new Error(error.message);
}
