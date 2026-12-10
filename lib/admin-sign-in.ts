import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Administrators sign in without a link: typing their email on /login starts a
 * session straight away. Anyone listed here is made an administrator (and
 * verified) the first time they sign in; members already holding the admin or
 * super_admin role in the database sign in the same way.
 */
export const ADMIN_EMAILS: readonly string[] = [
  "ronan@ronanpatel.com",
  "dmehta24@wisc.edu",
  "dnmehta@wisc.edu",
  "kate.prehn@wisc.edu",
  "megan.nufer@smartersorting.com",
  "betsy.lundgren@wisc.edu",
];

const ADMIN_ROLES = "(admin,super_admin)";

/**
 * Signs `email` in directly when it belongs to an administrator. Returns false
 * (and does nothing) for everyone else, who gets the usual emailed link.
 */
export async function signInAdminDirectly(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  const admin = createAdminClient();
  const listed = ADMIN_EMAILS.includes(normalized);

  if (!listed) {
    const { data: member, error } = await admin
      .from("members")
      .select("user_id")
      .eq("email", normalized)
      .in("role", ["admin", "super_admin"])
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!member) return false;
  }

  // Create the account on first use (a link for an unknown email would be a
  // sign-up token, not a sign-in one), then mint a one-time sign-in token.
  const created = await admin.auth.admin.createUser({ email: normalized, email_confirm: true });
  if (created.error && created.error.code !== "email_exists") throw created.error;
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email: normalized });
  if (link.error) throw link.error;

  if (listed) {
    const { error } = await admin
      .from("members")
      .update({ role: "admin", verified_at: new Date().toISOString(), verification_method: "admin" })
      .eq("user_id", link.data.user.id)
      .not("role", "in", ADMIN_ROLES);
    if (error) throw error;
  }

  // Redeem the token here instead of emailing it: this sets the session cookies.
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
  if (error) throw error;
  return true;
}
