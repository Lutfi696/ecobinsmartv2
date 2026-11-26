#!/usr/bin/env node

const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const adminNis = (process.env.ADMIN_NIS || "262710389").trim();
const password = process.env.ADMIN_PASSWORD || "";

if (!supabaseUrl.startsWith("https://")) {
  throw new Error("SUPABASE_URL wajib berupa URL HTTPS.");
}
if (serviceRoleKey.length < 30 || /sb_publishable_|anon/i.test(serviceRoleKey)) {
  throw new Error("SUPABASE_SERVICE_ROLE_KEY belum diatur sebagai secret server.");
}
if (!/^\d{6,20}$/.test(adminNis)) {
  throw new Error("ADMIN_NIS tidak valid.");
}
if (password.length < 10 || password.length > 128) {
  throw new Error("ADMIN_PASSWORD harus terdiri dari 10 sampai 128 karakter.");
}

const headers = {
  apikey: serviceRoleKey,
  Authorization: `Bearer ${serviceRoleKey}`,
  "Content-Type": "application/json"
};
const internalEmail = `nis-${adminNis}@login.ecobinsmart.invalid`;

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }
  if (!response.ok) {
    const detail = typeof data === "object"
      ? data.message || data.msg || data.error_description || data.error || JSON.stringify(data)
      : String(data || response.statusText);
    throw new Error(`Supabase HTTP ${response.status}: ${detail}`);
  }
  return data;
}

const users = await request(`${supabaseUrl}/auth/v1/admin/users?page=1&per_page=1000`);
const userList = Array.isArray(users?.users) ? users.users : Array.isArray(users) ? users : [];
const admin = userList.find(user =>
  String(user.email || "").toLowerCase() === internalEmail.toLowerCase()
);
if (!admin?.id) {
  throw new Error(`Akun admin NIS ${adminNis} belum diprovision. Jalankan tools/provision-students.mjs terlebih dahulu.`);
}

await request(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(admin.id)}`, {
  method: "PUT",
  body: JSON.stringify({ password, email_confirm: true })
});

await request(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(admin.id)}`, {
  method: "PATCH",
  body: JSON.stringify({
    role: "admin",
    status: "active",
    must_change_password: false,
    updated_at: new Date().toISOString()
  }),
  headers: { Prefer: "return=minimal" }
});

console.log(`Password akun admin NIS ${adminNis} berhasil diperbarui.`);
