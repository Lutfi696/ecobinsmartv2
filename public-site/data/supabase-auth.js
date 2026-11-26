"use strict";

(() => {
  const config = window.ECOBINSMART_SUPABASE_CONFIG;
  if (!config || !config.url || !config.anonKey || config.url.includes("PROJECT_REF")) {
    window.EcoSupabase = { status: "not_configured" };
    console.warn("[ECOBINSMART V4] Supabase belum dikonfigurasi.");
    return;
  }

  if (!window.supabase) {
    window.EcoSupabase = { status: "sdk_missing" };
    console.warn("[ECOBINSMART V4] Supabase JS lokal belum tersedia.");
    return;
  }

  const supabase = window.supabase.createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });
  const authRedirectUrl = () => `${window.location.origin}${window.location.pathname}#dashboard`;

  window.EcoSupabase = {
    status: "ready",
    client: supabase,
    async getSession() {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      return data.session;
    },
    async getProfile() {
      const session = await this.getSession();
      if (!session) return null;
      const { data, error } = await supabase
        .from("profiles")
        .select("id,display_name,role,status,roster_member_id,must_change_password")
        .eq("id", session.user.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    async signIn(email, password) {
      return supabase.auth.signInWithPassword({ email, password });
    },
    async signInNis(nis, password) {
      const normalizedNis = String(nis || "").trim();
      if (!/^\d{6,20}$/.test(normalizedNis)) {
        return { data: null, error: new Error("NIS harus berupa 6–20 angka.") };
      }
      // Internal alias only; students still type their NIS in the login form.
      // It is never used as a real mailbox and email confirmation is disabled
      // by the trusted provisioning script.
      const email = `nis-${normalizedNis}@login.ecobinsmart.invalid`;
      return supabase.auth.signInWithPassword({ email, password });
    },
    async changePassword(password) {
      const { data, error } = await supabase.functions.invoke("change-initial-password", {
        body: { password }
      });
      if (error) return { data, error };
      window.dispatchEvent(new CustomEvent("ecobinsmart-auth", { detail: { session: true } }));
      return { data, error: null };
    },
    async signUp(email, password, displayName) {
      return supabase.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: displayName },
          emailRedirectTo: authRedirectUrl()
        }
      });
    },
    async signOut() {
      return supabase.auth.signOut();
    },
    async resetPassword(email) {
      return supabase.auth.resetPasswordForEmail(email, {
        redirectTo: authRedirectUrl()
      });
    }
  };

  supabase.auth.onAuthStateChange((_event, session) => {
    window.dispatchEvent(new CustomEvent("ecobinsmart-auth", {
      detail: { session }
    }));
  });
})();
