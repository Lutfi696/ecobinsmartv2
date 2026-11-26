#!/usr/bin/env node
/**
 * Provision ECOBINSMART student accounts from database/siswa.json.
 *
 * SECURITY:
 * - Requires a Supabase service-role key locally. Never commit or paste it into
 *   browser code, firmware, GitHub, or Vercel environment variables.
 * - Every newly-created account receives the same temporary password from
 *   INITIAL_STUDENT_PASSWORD and is flagged must_change_password=true.
 * - Passwords are never written to siswa.json or logged.
 *
 * Run from the project root:
 *   $env:SUPABASE_URL = "https://YOUR_PROJECT.supabase.co"
 *   $env:SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVICE_ROLE_KEY"
 *   $env:INITIAL_STUDENT_PASSWORD = "YOUR_TEMPORARY_PASSWORD"
 *   node .\tools\provision-students.mjs
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROSTER_FILE = path.join(ROOT, "database", "siswa.json");
const CLASS_ID = process.env.CLASS_ID || "c0000000-0000-4000-8000-000000000003";
const ADMIN_NIS = process.env.ADMIN_NIS || "262710389";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const INITIAL_PASSWORD = process.env.INITIAL_STUDENT_PASSWORD || "";
const INTERNAL_EMAIL_DOMAIN = "login.ecobinsmart.invalid";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(SUPABASE_URL.startsWith("https://"), "SUPABASE_URL harus berupa URL HTTPS project Supabase.");
assert(SERVICE_ROLE_KEY.length > 0, "SUPABASE_SERVICE_ROLE_KEY belum diatur di PowerShell ini.");
assert(SERVICE_ROLE_KEY.length > 30, "SUPABASE_SERVICE_ROLE_KEY terlalu pendek. Salin seluruh Secret key project (sb_secret_...) atau key lama service_role.");
assert(!/sb_publishable_|anon|^sbp_/i.test(SERVICE_ROLE_KEY), "Gunakan Secret key project (sb_secret_...) atau key lama service_role, bukan publishable key atau token CLI sbp_...");
assert(INITIAL_PASSWORD.length >= 10, "INITIAL_STUDENT_PASSWORD wajib minimal 10 karakter.");
assert(CLASS_ID, "CLASS_ID tidak valid.");

async function requestJson(url, { method = "GET", body, prefer } = {}, authAdmin = false) {
  const headers = {
    apikey: SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
    Accept: "application/json"
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;

  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }

  if (!response.ok) {
    const detail = typeof data === "object" && data
      ? data.message || data.msg || data.error_description || data.error || JSON.stringify(data)
      : String(data || response.statusText);
    throw new Error(`${authAdmin ? "Supabase Auth Admin" : "Supabase REST"} ${method} ${url}: HTTP ${response.status} — ${detail}`);
  }
  return data;
}

const rest = (table, query = "", options = {}) =>
  requestJson(`${SUPABASE_URL}/rest/v1/${table}${query ? `?${query}` : ""}`, options, false);

const authAdmin = (route, options = {}) =>
  requestJson(`${SUPABASE_URL}/auth/v1/admin/${route}`, options, true);

const authEmailForNis = (nis) => `nis-${nis}@${INTERNAL_EMAIL_DOMAIN}`;

function query(params) {
  return new URLSearchParams(params).toString();
}

async function loadRoster() {
  const parsed = JSON.parse(await readFile(ROSTER_FILE, "utf8"));
  assert(Array.isArray(parsed) && parsed.length > 0, "database/siswa.json harus berisi array siswa.");
  const seen = new Set();
  for (const [index, student] of parsed.entries()) {
    assert(/^\d{6,20}$/.test(String(student.nis || "")), `NIS baris ${index + 1} tidak valid.`);
    assert(String(student.nama || "").trim().length > 0, `Nama baris ${index + 1} kosong.`);
    assert(["L", "P"].includes(student.gender), `Gender baris ${index + 1} harus L/P.`);
    assert(!seen.has(student.nis), `NIS duplikat: ${student.nis}`);
    seen.add(student.nis);
  }
  assert(seen.has(ADMIN_NIS), `ADMIN_NIS ${ADMIN_NIS} tidak ditemukan di database/siswa.json.`);
  return parsed;
}

async function getAuthUsers() {
  const response = await authAdmin("users?page=1&per_page=1000");
  const users = Array.isArray(response?.users) ? response.users : Array.isArray(response) ? response : [];
  return new Map(users.filter(user => user.email).map(user => [user.email.toLowerCase(), user]));
}

async function ensureAuthUser(student, usersByEmail) {
  const email = authEmailForNis(student.nis);
  const existing = usersByEmail.get(email.toLowerCase());
  if (existing) return { user: existing, created: false };

  const created = await authAdmin("users", {
    method: "POST",
    body: {
      email,
      password: INITIAL_PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: student.nama }
    }
  });
  const user = created?.user || created;
  assert(user?.id, `Gagal mendapatkan UUID Auth untuk NIS ${student.nis}.`);
  usersByEmail.set(email.toLowerCase(), user);
  return { user, created: true };
}

async function ensureRosterMember(student) {
  const find = async (name) => {
    const params = query({
      class_id: `eq.${CLASS_ID}`,
      display_name: `eq.${name}`,
      select: "id,display_name"
    });
    const found = await rest("roster_members", params);
    return found?.[0] || null;
  };

  const full = await find(student.nama);
  const legacy = student.legacy_roster_name ? await find(student.legacy_roster_name) : null;

  if (full && legacy && full.id !== legacy.id) {
    // Preserve the existing weekly schedule/duty-substitution links when
    // an earlier short-name roster row and a full-name row both exist.
    const oldId = legacy.id;
    const newId = full.id;
    await rest("weekly_duty_schedule", query({ class_id: `eq.${CLASS_ID}`, roster_member_id: `eq.${oldId}` }), {
      method: "PATCH", body: { roster_member_id: newId }
    });
    await rest("duty_substitutions", query({ class_id: `eq.${CLASS_ID}`, original_roster_id: `eq.${oldId}` }), {
      method: "PATCH", body: { original_roster_id: newId }
    });
    await rest("duty_substitutions", query({ class_id: `eq.${CLASS_ID}`, substitute_roster_id: `eq.${oldId}` }), {
      method: "PATCH", body: { substitute_roster_id: newId }
    });
    await rest("profiles", query({ roster_member_id: `eq.${oldId}` }), {
      method: "PATCH", body: { roster_member_id: newId }
    });
    return full.id;
  }

  if (full) return full.id;

  if (legacy) {
    await rest("roster_members", query({ id: `eq.${legacy.id}` }), {
      method: "PATCH",
      body: { display_name: student.nama }
    });
    return legacy.id;
  }

  const inserted = await rest("roster_members", "", {
    method: "POST",
    body: { class_id: CLASS_ID, display_name: student.nama },
    prefer: "return=representation"
  });
  const roster = Array.isArray(inserted) ? inserted[0] : inserted;
  assert(roster?.id, `Gagal membuat roster untuk ${student.nama}. Pastikan migration 001-005 sudah dijalankan.`);
  console.warn(`PERHATIAN: ${student.nama} tidak menemukan legacy_roster_name. Jadwal lamanya perlu dicek admin.`);
  return roster.id;
}

async function ensureClass() {
  const rows = await rest("classes", query({ id: `eq.${CLASS_ID}`, select: "id,name" }));
  assert(rows?.length, `Kelas ${CLASS_ID} tidak ditemukan. Jalankan migration lama 001-005 terlebih dahulu.`);
}

async function provisionOne(student, usersByEmail) {
  const { user, created } = await ensureAuthUser(student, usersByEmail);
  const rosterId = await ensureRosterMember(student);
  const role = student.nis === ADMIN_NIS ? "admin" : "siswa";

  const profiles = await rest("profiles", query({ id: `eq.${user.id}`, select: "id" }));
  const profilePayload = {
    display_name: student.nama,
    role,
    status: "active",
    roster_member_id: rosterId,
    ...(created ? { must_change_password: true } : {})
  };

  if (profiles?.length) {
    await rest("profiles", query({ id: `eq.${user.id}` }), {
      method: "PATCH",
      body: profilePayload
    });
  } else {
    await rest("profiles", "", {
      method: "POST",
      body: { id: user.id, ...profilePayload },
      prefer: "return=representation"
    });
  }

  await rest("student_accounts", query({ on_conflict: "user_id" }), {
    method: "POST",
    body: {
      user_id: user.id,
      nis: student.nis,
      gender: student.gender,
      class_id: CLASS_ID
    },
    prefer: "resolution=merge-duplicates,return=minimal"
  });

  await rest("class_members", query({ on_conflict: "class_id,user_id" }), {
    method: "POST",
    body: { class_id: CLASS_ID, user_id: user.id, role },
    prefer: "resolution=merge-duplicates,return=minimal"
  });

  return { created, role };
}

async function main() {
  const roster = await loadRoster();
  await ensureClass();
  const usersByEmail = await getAuthUsers();

  console.log(`Memproses ${roster.length} akun siswa untuk kelas X PPLG-3.`);
  console.log(`Admin utama: NIS ${ADMIN_NIS}. Password awal sama untuk akun baru dan wajib diganti saat login pertama.`);
  let createdCount = 0;

  for (const student of roster) {
    const result = await provisionOne(student, usersByEmail);
    if (result.created) createdCount += 1;
    console.log(`${result.created ? "DIBUAT" : "SUDAH ADA"} | ${student.nis} | ${student.nama} | ${result.role}`);
  }

  console.log(`\nSelesai. Akun baru: ${createdCount}; total diproses: ${roster.length}.`);
  console.log("Script tidak mengirim email dan tidak menyimpan password ke file.");
  console.log("Periksa satu akun siswa dan akun admin sebelum membagikan password awal.");
}

main().catch(error => {
  console.error("\nPROVISIONING GAGAL:", error.message);
  process.exitCode = 1;
});
