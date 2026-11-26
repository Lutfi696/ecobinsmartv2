"use strict";

(() => {
  const CLASS_ID = "c0000000-0000-4000-8000-000000000003";
  const BUCKET = "piket-photos";
  const QR_LIFETIME_MS = 40000;
  const DAYS = [
    { key: 1, name: "Senin" },
    { key: 2, name: "Selasa" },
    { key: 3, name: "Rabu" },
    { key: 4, name: "Kamis" },
    { key: 5, name: "Jumat" }
  ];
  const state = {
    active: false,
    busy: false,
    loaded: false,
    profile: null,
    roster: [],
    schedule: [],
    substitutions: [],
    templates: [],
    checklistItems: [],
    tasks: [],
    debts: [],
    submissions: [],
    approvals: [],
    auditLogs: [],
    profiles: [],
    juriTaskPage: 0,
    juriAuditPage: 0,
    qr: null,
    qrTimer: null,
    qrRotateTimer: null,
    qrCreating: false,
    scanner: null,
    error: "",
    channel: null,
    poll: null
  };
  const supabase = () => window.EcoSupabase && window.EcoSupabase.client;
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const todayJakarta = () => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date()).reduce((result, part) => {
      result[part.type] = part.value;
      return result;
    }, {});
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const weekdayJakarta = () => ({
    Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5
  })[new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta", weekday: "short"
  }).format(new Date())] || 0;

  async function fetchRows(queryFactory, paginate) {
    const rows = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      let query = queryFactory();
      if (paginate) query = query.range(offset, offset + pageSize - 1);
      const { data, error } = await query;
      if (error) throw error;
      rows.push(...(data || []));
      if (!paginate || !data || data.length < pageSize) return rows;
    }
  }

  function notify(message) {
    const region = document.querySelector("#toast-region");
    if (!region) return;
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    region.appendChild(toast);
    setTimeout(() => {
      toast.classList.add("is-leaving");
      setTimeout(() => toast.remove(), 180);
    }, 4000);
  }

  function todayInfo() {
    const key = weekdayJakarta();
    const day = DAYS.find(item => item.key === key);
    return day ? { day, weekend: false } : { day: DAYS[0], weekend: true };
  }

  async function load() {
    if (!state.active || state.busy || !supabase()) return;
    state.busy = true;
    state.error = "";
    try {
      const db = supabase();
      const isJuri = state.profile.role === "juri";
      const rosterQuery = () => {
        let query = db.from("roster_members").select("id,class_id,display_name");
        if (!isJuri) query = query.eq("class_id", CLASS_ID);
        return query.order("display_name");
      };
      const scheduleQuery = () => {
        let query = db.from("weekly_duty_schedule").select("class_id,weekday,roster_member_id");
        if (!isJuri) query = query.eq("class_id", CLASS_ID);
        return query.order("weekday");
      };
      const templateQuery = () => db.from("piket_task_templates")
        .select("id,class_id,title,description").eq("class_id", CLASS_ID).eq("active", true).order("title");
      const tasksQuery = () => {
        let query = db.from("piket_tasks")
          .select("id,class_id,duty_date,title,description,status,claimed_by,claimed_at,updated_at");
        if (!isJuri) query = query.eq("class_id", CLASS_ID).eq("duty_date", todayJakarta());
        return query.order("duty_date", { ascending: false }).order("created_at");
      };
      const substitutionsQuery = () => {
        let query = db.from("duty_substitutions")
          .select("class_id,duty_date,substitute_roster_id,status");
        if (!isJuri) query = query.eq("class_id", CLASS_ID).eq("duty_date", todayJakarta()).eq("status", "APPROVED");
        return query;
      };
      const checklistQuery = () => db.from("piket_checklist_templates")
        .select("class_id,item_key,label,sort_order").eq("class_id", CLASS_ID)
        .eq("active", true).order("sort_order");
      const [rosterRows, scheduleRows, templateRows, taskRows, substituteRows, checklistRows] = await Promise.all([
        fetchRows(rosterQuery, isJuri),
        fetchRows(scheduleQuery, isJuri),
        fetchRows(templateQuery, false),
        fetchRows(tasksQuery, isJuri),
        fetchRows(substitutionsQuery, isJuri),
        fetchRows(checklistQuery, false)
      ]);
      state.roster = rosterRows;
      const rosterOrder = new Map(state.roster.map(person => [person.id, person.display_name]));
      state.schedule = scheduleRows;
      state.schedule.sort((a, b) => {
        if (a.weekday !== b.weekday) return a.weekday - b.weekday;
        return (rosterOrder.get(a.roster_member_id) || "").localeCompare(rosterOrder.get(b.roster_member_id) || "");
      });
      state.templates = templateRows;
      state.tasks = taskRows;
      state.substitutions = substituteRows;
      state.checklistItems = checklistRows;

      const userIds = [...new Set(state.tasks.map(task => task.claimed_by).filter(Boolean))];
      state.profiles = [];
      state.submissions = [];
      state.debts = [];
      state.approvals = [];
      state.auditLogs = [];
      const taskIds = state.tasks.map(task => task.id);
      if (isJuri || userIds.length) {
        const profileQuery = () => {
          let query = db.from("profiles").select("id,display_name,role,status,roster_member_id,created_at");
          return isJuri ? query.order("created_at") : query.in("id", userIds);
        };
        const submissionQuery = () => {
          let query = db.from("piket_submissions")
            .select("id,task_id,submitted_by,revision,duty_date,before_photo_path,after_photo_path,checklist_keys,submitted_at");
          if (!isJuri) query = query.in("task_id", taskIds);
          return query.order("submitted_at", { ascending: false });
        };
        const debtQuery = () => {
          let query = db.from("piket_debts")
            .select("id,task_id,responsible_user_id,original_date,status,settled_at");
          if (!isJuri) query = query.in("task_id", taskIds);
          return query;
        };
        const approvalQuery = () => {
          let query = db.from("piket_approvals")
            .select("id,task_id,reviewer_id,decision,note,created_at");
          if (!isJuri) query = query.in("task_id", taskIds);
          return query.order("created_at", { ascending: false });
        };
        const [profileRows, submissionRows, debtRows, approvalRows] = await Promise.all([
          fetchRows(profileQuery, isJuri),
          fetchRows(submissionQuery, isJuri),
          fetchRows(debtQuery, isJuri),
          fetchRows(approvalQuery, isJuri)
        ]);
        state.profiles = profileRows;
        state.submissions = submissionRows;
        state.debts = debtRows;
        state.approvals = approvalRows;
      }
      if (isJuri || state.profile.role === "admin") {
        const auditQuery = () => db.from("audit_logs")
          .select("id,actor_id,action,object_type,object_id,changes,created_at")
          .order("created_at", { ascending: false });
        state.auditLogs = isJuri
          ? await fetchRows(auditQuery, true)
          : await fetchRows(() => auditQuery().limit(500), false);
      }
      if (state.profile.role === "admin") await loadAdminProfiles();
      if (["admin", "pj"].includes(state.profile.role)) {
        const { error } = await db.rpc("sweep_piket_overdue", { target_class_id: CLASS_ID });
        if (error) throw error;
      }
      state.error = "";
    } catch (error) {
      state.error = error.message || "Data E-Piket tidak dapat dimuat.";
      state.roster = [];
      state.schedule = [];
      state.substitutions = [];
      state.templates = [];
      state.tasks = [];
      state.submissions = [];
      state.debts = [];
      state.approvals = [];
      state.auditLogs = [];
      state.profiles = [];
      console.warn("[ECOBINSMART E-Piket] Gagal memuat data:", state.error);
    } finally {
      state.busy = false;
      state.loaded = true;
      if (state.active) render();
      window.dispatchEvent(new CustomEvent("ecobinsmart-piket-updated"));
    }
  }

  async function loadAdminProfiles() {
    const { data, error } = await supabase().from("profiles")
      .select("id,display_name,role,status,roster_member_id,created_at")
      .order("created_at", { ascending: true });
    if (error) throw error;
    state.profiles = data || [];
  }

  function scheduleMarkup(info) {
    return DAYS.map(day => {
      const names = state.schedule
        .filter(row => row.weekday === day.key)
        .map(row => state.roster.find(person => person.id === row.roster_member_id)?.display_name)
        .filter(Boolean);
      const highlighted = day.key === info.day.key;
      const label = highlighted ? (info.weekend ? "Piket berikutnya" : "Hari ini") : "";
      return `<article class="piket-day${highlighted ? " is-today" : ""}${info.weekend && highlighted ? " next-duty" : ""}">
        <div class="piket-day-heading"><h3>${day.name}</h3>${label ? `<span>${label}</span>` : ""}</div>
        <ol>${names.length ? names.map(name => `<li>${esc(name)}</li>`).join("") : '<li class="piket-muted">Jadwal belum dimuat</li>'}</ol>
        <small>${names.length} petugas</small>
      </article>`;
    }).join("");
  }

  function isEligibleToday() {
    if (["admin", "pj"].includes(state.profile.role)) return true;
    if (state.profile.role !== "siswa" || !state.profile.roster_member_id) return false;
    const key = weekdayJakarta();
    return state.schedule.some(row => row.weekday === key && row.roster_member_id === state.profile.roster_member_id)
      || state.substitutions.some(row => row.substitute_roster_id === state.profile.roster_member_id);
  }

  function taskStatus(status) {
    const labels = {
      AVAILABLE: ["Tersedia", "safe"],
      CLAIMED: ["Dikerjakan", "medium"],
      IN_PROGRESS: ["Dikerjakan", "medium"],
      WAITING_APPROVAL: ["Menunggu verifikasi", "near"],
      REVISION_REQUIRED: ["Perlu revisi", "near"],
      APPROVED: ["Disetujui", "safe"],
      OVERDUE: ["Terlambat", "full"]
    };
    return labels[status] || ["Status tidak dikenal", "disconnected"];
  }

  function canClaim(task) {
    return state.profile.role === "siswa" && task.status === "AVAILABLE" && isEligibleToday();
  }

  function taskMarkup(task) {
    const owner = state.profiles.find(profile => profile.id === task.claimed_by);
    const ownTask = task.claimed_by === state.profile.id;
    const [label, css] = taskStatus(task.status);
    const latest = state.submissions.find(item => item.task_id === task.id);
    const evidence = latest && (ownTask || ["admin", "pj", "juri"].includes(state.profile.role))
      ? `<div class="evidence-link" data-submission="${esc(latest.id)}">
          <button class="text-button" type="button" data-open-evidence="${esc(latest.id)}">Lihat foto bukti · revisi ${latest.revision}</button>
        </div>` : "";
    const claim = canClaim(task)
      ? `<button class="button button-primary" type="button" data-claim="${esc(task.id)}">Ambil tugas</button>` : "";
    const evidenceForm = ownTask && ["CLAIMED", "IN_PROGRESS", "REVISION_REQUIRED"].includes(task.status)
      ? `<form class="evidence-form" data-submit-task="${esc(task.id)}" data-duty-date="${esc(task.duty_date)}">
          <fieldset class="checklist-fieldset"><legend>Checklist wajib diselesaikan</legend>
            ${state.checklistItems.map(item => `<label class="check-row"><input type="checkbox" data-check-item="${esc(item.item_key)}"><span>${esc(item.label)}</span></label>`).join("")}
          </fieldset>
          <label class="field"><span>Foto SEBELUM · kamera</span><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" data-photo="before" required></label>
          <label class="field"><span>Foto SESUDAH · kamera</span><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" data-photo="after" required></label>
          <div class="qr-scan-row"><button class="button button-outline" type="button" data-scan-qr="${esc(task.id)}">Scan QR PJ</button><span data-qr-scan-status="${esc(task.id)}">QR belum dipindai</span></div>
          <button class="button button-primary" type="submit" disabled>Kirim piket</button>
          <small>JPG/PNG/WebP, maks. 12 MB sebelum kompresi. Foto JPEG terkompresi disimpan privat.</small>
        </form>` : "";
    const review = task.status === "WAITING_APPROVAL" && ["admin", "pj"].includes(state.profile.role) && !ownTask
      ? `<div class="review-controls"><label class="field"><span>Catatan pemeriksaan</span><input type="text" maxlength="500" data-review-note="${esc(task.id)}" placeholder="Wajib diisi jika minta revisi"></label>
          <button class="button button-primary" type="button" data-review="APPROVED" data-task-id="${esc(task.id)}">Setujui</button>
          <button class="button button-outline" type="button" data-review="REVISION_REQUIRED" data-task-id="${esc(task.id)}">Minta revisi</button>
        </div>` : "";
    const debt = state.debts.find(item => item.task_id === task.id);
    const settle = task.status === "OVERDUE" && debt?.status === "OPEN" && ["admin", "pj"].includes(state.profile.role)
      ? `<button class="button button-outline" type="button" data-settle="${esc(task.id)}">Tandai utang piket selesai</button>` : "";
    const debtStatus = task.status === "OVERDUE" && debt?.status === "SETTLED"
      ? '<small class="piket-debt-settled">Utang piket telah diselesaikan</small>' : "";
    return `<article class="piket-task-card">
      <div class="piket-task-head"><div><h3>${esc(task.title)}</h3><p>${esc(task.description || "Tidak ada catatan tambahan")}</p></div><span class="status-tag ${css}">${label}</span></div>
      <div class="piket-task-meta"><span>Petugas: <b>${esc(owner ? owner.display_name : "Belum diambil")}</b></span>
        <span>${task.claimed_at ? "Diambil " + esc(new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" }).format(new Date(task.claimed_at))) : "Belum ada klaim"}</span>
      </div>
      ${claim}${evidence}${evidenceForm}${review}${settle}${debtStatus}
    </article>`;
  }

  function adminMarkup() {
    if (state.profile.role !== "admin") return "";
    const pending = state.profiles.filter(profile => profile.status === "pending");
    const members = state.profiles.filter(profile => profile.status === "active" && profile.role !== "admin");
    const disabled = state.profiles.filter(profile => profile.status === "disabled");
    const activeCount = state.profiles.filter(profile => profile.status === "active").length;
    const waitingReview = state.tasks.filter(task => task.status === "WAITING_APPROVAL").length;
    return `<section class="card section-gap"><div class="card-title"><h2>Dashboard administrator E-Piket</h2><small>Ringkasan kelas · seluruh perubahan dicatat di audit log</small></div><div class="card-body">
      <div class="grid juri-metrics">
        <div><b>${activeCount}</b><span>akun aktif</span></div>
        <div><b>${pending.length}</b><span>menunggu persetujuan</span></div>
        <div><b>${state.tasks.length}</b><span>tugas hari ini</span></div>
        <div><b>${waitingReview}</b><span>menunggu pemeriksaan</span></div>
      </div>
      <h3 class="piket-subheading section-gap">Kelola akun kelas</h3>
      <h3 class="piket-subheading">Persetujuan akun siswa</h3>
      ${pending.length ? pending.map(profile => `<div class="admin-profile-row">
        <div><b>${esc(profile.display_name)}</b><small>${esc(profile.id)}</small></div>
        <select aria-label="Pilih nama roster" data-roster-for="${esc(profile.id)}">
          <option value="">Pilih nama roster</option>${state.roster.map(person => `<option value="${esc(person.id)}" ${profile.roster_member_id === person.id ? "selected" : ""}>${esc(person.display_name)}</option>`).join("")}
        </select>
        <button class="button button-primary" data-approve-profile="${esc(profile.id)}">Aktifkan sebagai siswa</button>
      </div>`).join("") : '<div class="empty-state">Tidak ada akun yang menunggu persetujuan.</div>'}
      <h3 class="piket-subheading section-gap">Peran anggota aktif</h3>
      ${members.length ? members.map(profile => `<div class="admin-profile-row">
        <div><b>${esc(profile.display_name)}</b><small>${esc(profile.role)}</small></div>
        <select aria-label="Peran anggota" data-role-for="${esc(profile.id)}">
          ${["siswa", "pj", "admin", "juri"].map(role => `<option value="${role}" ${profile.role === role ? "selected" : ""}>${role}</option>`).join("")}
        </select>
        <div><button class="button button-outline" data-save-role="${esc(profile.id)}">Simpan peran</button>
          <button class="button button-outline" data-disable-profile="${esc(profile.id)}">Nonaktifkan</button></div>
      </div>`).join("") : ""}
      <h3 class="piket-subheading section-gap">Akun nonaktif</h3>
      ${disabled.length ? disabled.map(profile => `<div class="admin-profile-row">
        <div><b>${esc(profile.display_name)}</b><small>${esc(profile.role)} · nonaktif</small></div>
        <span>${esc(profile.id)}</span>
        <button class="button button-outline" data-enable-profile="${esc(profile.id)}">Aktifkan kembali</button>
      </div>`).join("") : '<div class="empty-state">Tidak ada akun nonaktif.</div>'}
      <h3 class="piket-subheading section-gap">Jadwal mingguan</h3>
      <div class="admin-schedule-list">${DAYS.map(day => `<section><b>${day.name}</b>${state.roster.map(person => {
        const checked = state.schedule.some(row => row.weekday === day.key && row.roster_member_id === person.id);
        return `<label><input type="checkbox" data-schedule-weekday="${day.key}" data-schedule-roster="${esc(person.id)}" ${checked ? "checked" : ""}>${esc(person.display_name)}</label>`;
      }).join("")}</section>`).join("")}</div>
    </div></section>`;
  }

  function juriMarkup() {
    if (state.profile.role !== "juri") return "";
    const completed = state.tasks.filter(task => task.status === "APPROVED").length;
    const pageSize = 50;
    const taskPages = Math.max(1, Math.ceil(state.tasks.length / pageSize));
    const auditPages = Math.max(1, Math.ceil(state.auditLogs.length / pageSize));
    state.juriTaskPage = Math.min(state.juriTaskPage, taskPages - 1);
    state.juriAuditPage = Math.min(state.juriAuditPage, auditPages - 1);
    const tasksPage = state.tasks.slice(state.juriTaskPage * pageSize, (state.juriTaskPage + 1) * pageSize);
    const logsPage = state.auditLogs.slice(state.juriAuditPage * pageSize, (state.juriAuditPage + 1) * pageSize);
    return `<section class="juri-panel section-gap">
      <div class="juri-panel-heading"><span>MODE JURI · READ-ONLY</span><small>Akun ini hanya dapat membaca; seluruh perubahan ditolak RLS.</small></div>
      <div class="grid juri-metrics">
        <div><b>${state.tasks.length}</b><span>tugas tersimpan</span></div>
        <div><b>${completed}</b><span>disetujui</span></div>
        <div><b>${state.submissions.length}</b><span>set bukti foto</span></div>
        <div><b>${state.auditLogs.length}</b><span>log terbaru</span></div>
      </div>
      <h3>Riwayat seluruh kelas</h3>
      ${state.tasks.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Tanggal</th><th>Tugas</th><th>Petugas</th><th>Status</th><th>Bukti</th></tr></thead><tbody>
        ${tasksPage.map(task => {
          const owner = state.profiles.find(profile => profile.id === task.claimed_by);
          const submission = state.submissions.find(item => item.task_id === task.id);
          return `<tr><td>${esc(task.duty_date)}</td><td>${esc(task.title)}</td><td>${esc(owner ? owner.display_name : "Belum diambil")}</td><td>${esc(taskStatus(task.status)[0])}</td><td>${submission ? `<button class="text-button" type="button" data-open-evidence="${esc(submission.id)}">Lihat foto</button>` : "—"}</td></tr>`;
        }).join("")}
      </tbody></table></div>${pageButtons("tasks", state.juriTaskPage, taskPages)}` : '<div class="empty-state">Belum ada data piket tersimpan.</div>'}
      <h3 class="section-gap">Audit log</h3>
      ${state.auditLogs.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Waktu server</th><th>Aktor</th><th>Aksi</th><th>Objek</th></tr></thead><tbody>
        ${logsPage.map(log => `<tr><td>${esc(new Date(log.created_at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }))}</td><td>${esc(state.profiles.find(profile => profile.id === log.actor_id)?.display_name || "Sistem")}</td><td>${esc(log.action)}</td><td>${esc(log.object_type)} · ${esc(log.object_id || "")}</td></tr>`).join("")}
      </tbody></table></div>${pageButtons("audit", state.juriAuditPage, auditPages)}` : '<div class="empty-state">Belum ada audit log.</div>'}
    </section>`;
  }

  function pageButtons(scope, page, totalPages) {
    return `<div class="juri-page-controls"><button class="button button-outline" data-juri-page="${scope}:-1" ${page === 0 ? "disabled" : ""}>Sebelumnya</button>
      <small>Halaman ${page + 1} dari ${totalPages}</small>
      <button class="button button-outline" data-juri-page="${scope}:1" ${page + 1 >= totalPages ? "disabled" : ""}>Berikutnya</button></div>`;
  }

  function getDashboardSummary() {
    const approved = state.tasks.filter(task => task.status === "APPROVED").length;
    return {
      loaded: state.loaded,
      error: state.error,
      total: state.tasks.length,
      approved,
      recent: state.tasks.slice(0, 3).map(task => ({
        title: task.title,
        status: task.status
      }))
    };
  }

  function render() {
    if (!state.active) return;
    const view = document.querySelector("#view-piket");
    if (!view) return;
    const info = todayInfo();
    const eligible = isEligibleToday();
    const assignedName = state.roster.find(person => person.id === state.profile.roster_member_id)?.display_name;
    const adminTools = ["admin", "pj"].includes(state.profile.role);
    const canIssueQr = ["admin", "pj"].includes(state.profile.role);
    const assignedDays = DAYS
      .filter(day => state.schedule.some(row =>
        Number(row.weekday) === day.key && row.roster_member_id === state.profile.roster_member_id
      ))
      .map(day => day.name);
    const personalDutyMessage = !state.profile.roster_member_id
      ? "Nama akun ini belum dipasangkan ke roster kelas."
      : state.error
        ? "Jadwal belum dapat dimuat. Coba muat ulang data E-Piket."
        : assignedDays.length
          ? `Kamu piket hari ${assignedDays.join(" dan ")}.`
          : "Belum ada hari piket yang terjadwal untuk akun ini.";
    const tasks = state.profile.role === "juri" ? "" : state.tasks.length
      ? `<div class="piket-task-list">${state.tasks.map(taskMarkup).join("")}</div>`
      : '<div class="empty-state">Belum ada tugas untuk hari ini.</div>';
    view.innerHTML = `
      <div class="page-intro"><div><h2>E-Piket kolaboratif</h2><p>Jadwal dan status tugas dibagikan antarperangkat melalui Supabase. Tanggal mengikuti Asia/Jakarta.</p></div><span class="source-label real">SUPABASE · ${esc(state.profile.role.toUpperCase())}</span></div>
      ${state.profile.role === "juri" ? '<div class="juri-readonly-banner">MODE JURI · READ-ONLY — seluruh kelas, foto, jadwal, analitik, dan audit log dapat dilihat. Tidak ada kontrol perubahan.</div>' : ""}
      ${state.error ? `<div class="offline-alert"><span>!</span><div><b>Data E-Piket belum tersedia</b><small>${esc(state.error)}</small></div><button class="text-button" data-refresh-piket>Muat ulang</button></div>` : ""}
      ${canIssueQr ? `<section class="card qr-panel section-gap"><div class="card-title"><h2>QR validasi submit</h2><small>Token server sekali pakai · berganti otomatis tiap 40 detik</small></div><div class="card-body">
        <p class="field-note"><strong>CHECKOUT PULANG BELUM SIAP DEMO.</strong> QR ini hanya mengesahkan satu submit bukti; sistem belum memeriksa apakah semua tugas siswa sudah disetujui.</p>
        <button class="button button-primary" data-create-qr>Buat QR baru</button>
        <div id="piket-qr-output">${state.qr ? '<div id="piket-qr-code" aria-label="QR validasi submit piket"></div><p id="piket-qr-expiry"></p>' : '<p class="field-note">QR belum dibuat. Tampilkan hanya untuk validasi submit di lokasi.</p>'}</div>
      </div></section>` : ""}
      <section class="card piket-schedule-card">
        <div class="card-title"><h2>Jadwal Piket Kelas X PPLG-3</h2><small>${info.weekend ? "Akhir pekan — jadwal piket berikutnya: Senin" : `Hari ini: ${info.day.name}`}</small></div>
        <div class="card-body">
          <div class="my-duty-summary"><strong>Hari piket akun ini</strong><span>${esc(personalDutyMessage)}</span></div>
          <div class="piket-schedule-grid">${scheduleMarkup(info)}</div>
        </div>
      </section>
      <div class="grid piket-summary-grid">
        <section class="card"><div class="card-title"><h2>Status petugas</h2></div><div class="card-body">
          <div class="metric-line"><span>Akun</span><b>${esc(state.profile.display_name)}</b></div>
          <div class="metric-line"><span>Nama roster</span><b>${esc(assignedName || "Belum dipasangkan admin")}</b></div>
          <div class="metric-line"><span>Jadwal hari ini</span><b>${eligible ? "Dapat mengambil tugas" : "Hanya dapat melihat"}</b></div>
        </div></section>
        <section class="card"><div class="card-title"><h2>Progress piket hari ini</h2><small>${state.tasks.filter(task => task.status === "APPROVED").length}/${state.tasks.length} disetujui</small></div><div class="card-body">
          <div class="progress-track"><span style="width:${state.tasks.length ? Math.round(state.tasks.filter(task => task.status === "APPROVED").length / state.tasks.length * 100) : 0}%"></span></div>
          <p class="field-note">Tugas baru dianggap selesai setelah PJ/admin memeriksa bukti foto sebelum dan sesudah.</p>
        </div></section>
      </div>
      ${state.profile.role !== "juri" ? `<section class="card section-gap"><div class="card-title"><h2>Tugas hari ini</h2><small>${state.tasks.length} tugas · kunci klaim atomik</small></div><div class="card-body">
        ${adminTools ? `<div class="toolbar piket-admin-actions"><button class="button button-primary" data-init-day>Buat tugas dari template</button></div>
          <form class="piket-create-form" id="create-piket-task"><input name="title" maxlength="120" placeholder="Nama tugas tambahan" aria-label="Nama tugas tambahan" required>
            <input name="description" maxlength="500" placeholder="Catatan (opsional)" aria-label="Catatan tugas">
            <button class="button button-outline" type="submit">Tambah tugas</button></form>` : ""}
        ${!eligible && state.profile.role === "siswa" ? '<p class="field-note">Akun ini tidak terjadwal hari ini dan tidak dapat mengklaim tugas.</p>' : ""}
        ${tasks}
      </div></section>` : ""}
      ${adminMarkup()}
      ${juriMarkup()}
      <div class="piket-action-footer"><small>Offline cache tidak menyimpan foto atau status akun. Dibutuhkan koneksi ke project Supabase.</small><button class="button button-outline" data-refresh-piket>Muat ulang data</button></div>`;
    renderQrCode();
    if (view.classList.contains("active") && canIssueQr && !state.qr && !state.qrCreating) {
      createQrToken(true).catch(error => {
        notify("QR gagal dibuat: " + friendlyError(error));
        scheduleQrRetry();
      });
    }
  }

  async function claimTask(taskId) {
    const { error } = await supabase().rpc("claim_piket_task", { task_id: taskId });
    if (error) throw error;
    notify("Tugas berhasil diambil. Klaim disimpan secara atomik.");
    await load();
  }

  function renderQrCode() {
    if (!state.qr || typeof window.qrcode !== "function") return;
    const target = document.querySelector("#piket-qr-code");
    if (!target) return;
    const qr = window.qrcode(0, "M");
    qr.addData(state.qr.payload, "Byte");
    qr.make();
    target.innerHTML = qr.createSvgTag(5, 4);
    updateQrExpiry();
  }

  function updateQrExpiry() {
    const output = document.querySelector("#piket-qr-expiry");
    if (!state.qr || !output) return;
    const remaining = Math.max(0, Math.ceil((Date.parse(state.qr.expiresAt) - Date.now()) / 1000));
    output.textContent = remaining
      ? `Berlaku ${remaining} detik lagi. QR akan ditolak server setelah kedaluwarsa.`
      : "QR kedaluwarsa. Menunggu token baru atau minta PJ memuat ulang.";
    output.classList.toggle("qr-expired", remaining === 0);
    output.classList.toggle("qr-expiring", remaining > 0 && remaining <= 5);
    if (!remaining) {
      const code = document.querySelector("#piket-qr-code");
      if (code) code.hidden = true;
      state.qr = null;
      window.clearInterval(state.qrTimer);
      state.qrTimer = null;
    }
  }

  function scheduleQrRetry() {
    if (state.qrRotateTimer) window.clearTimeout(state.qrRotateTimer);
    if (!state.active || !state.profile || !["admin", "pj"].includes(state.profile.role)) return;
    state.qrRotateTimer = window.setTimeout(() => {
      state.qrRotateTimer = null;
      createQrToken(true).catch(() => scheduleQrRetry());
    }, 5000);
  }

  function scheduleQrRotation(delay = QR_LIFETIME_MS) {
    if (state.qrRotateTimer) window.clearTimeout(state.qrRotateTimer);
    if (!state.active || !state.profile || !["admin", "pj"].includes(state.profile.role)) return;
    state.qrRotateTimer = window.setTimeout(() => {
      state.qrRotateTimer = null;
      createQrToken(true).catch(error => {
        notify("QR gagal diperbarui: " + friendlyError(error));
        scheduleQrRetry();
      });
    }, delay);
  }

  async function createQrToken(silent = false) {
    if (!state.active || !state.profile || !["admin", "pj"].includes(state.profile.role)) {
      throw new Error("QR hanya dapat dibuat oleh PJ atau admin yang sudah masuk.");
    }
    if (state.qrCreating) return;
    state.qrCreating = true;
    try {
      const { data, error } = await supabase().rpc("create_piket_qr_token", {
        target_class_id: CLASS_ID
      });
      if (error) throw error;
      if (!state.active || !state.profile || !["admin", "pj"].includes(state.profile.role)) return;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row || !row.token || !row.expires_at) throw new Error("Server tidak mengembalikan token QR.");
      if (state.qrTimer) window.clearInterval(state.qrTimer);
      state.qr = { payload: `ECOBINSMART-PIKET:${row.token}`, expiresAt: row.expires_at };
      render();
      state.qrTimer = window.setInterval(updateQrExpiry, 1000);
      scheduleQrRotation();
      if (!silent) notify("QR validasi baru dibuat. Tampilkan hanya kepada siswa di lokasi.");
    } finally {
      state.qrCreating = false;
    }
  }

  function onVisibilityChange() {
    if (document.hidden || !state.active || !state.profile || !["admin", "pj"].includes(state.profile.role)) return;
    const remaining = state.qr ? Date.parse(state.qr.expiresAt) - Date.now() : 0;
    if (remaining <= 5000) {
      createQrToken(true).catch(error => {
        notify("QR gagal diperbarui: " + friendlyError(error));
        scheduleQrRetry();
      });
    } else {
      scheduleQrRotation(Math.min(QR_LIFETIME_MS, remaining));
    }
  }

  function closeScanner() {
    if (state.scanner) {
      state.scanner.stop();
      state.scanner.destroy();
      state.scanner = null;
    }
    const modal = document.querySelector("#modal-layer");
    if (modal) modal.hidden = true;
  }

  async function openQrScanner(button) {
    if (!window.QrScanner) throw new Error("Library pemindai QR lokal tidak tersedia.");
    const form = button.closest("[data-submit-task]");
    if (!form) throw new Error("Formulir piket tidak ditemukan. Muat ulang halaman.");
    closeScanner();
    const modal = document.querySelector("#modal-layer");
    document.querySelector("#modal-heading").textContent = "Scan QR PJ";
    document.querySelector("#modal-copy").innerHTML =
      '<video id="piket-qr-video" playsinline muted></video><p id="piket-qr-camera-status">Meminta izin kamera…</p>';
    document.querySelector("#modal-ok").textContent = "Tutup";
    document.querySelector("#modal-cancel").textContent = "Tutup";
    document.querySelector("#modal-cancel").hidden = false;
    document.querySelector("#modal-ok").onclick = closeScanner;
    document.querySelector("#modal-cancel").onclick = closeScanner;
    modal.hidden = false;

    const video = document.querySelector("#piket-qr-video");
    const status = document.querySelector("#piket-qr-camera-status");
    state.scanner = new window.QrScanner(video, result => {
      const value = typeof result === "string" ? result : result.data;
      const match = /^ECOBINSMART-PIKET:([0-9a-f]{64})$/.exec(value || "");
      if (!match) {
        status.textContent = "QR bukan token piket yang valid. Arahkan kamera ke QR PJ.";
        return;
      }
      form.dataset.qrToken = match[1];
      const scanStatus = form.querySelector(`[data-qr-scan-status="${CSS.escape(form.dataset.submitTask)}"]`);
      if (scanStatus) scanStatus.textContent = "QR berhasil dipindai; token akan divalidasi server saat submit.";
      updateSubmitState(form);
      closeScanner();
      notify("QR terbaca. Token belum dipakai hingga server menyetujui submit.");
    }, {
      returnDetailedScanResult: true,
      preferredCamera: "environment",
      highlightScanRegion: true,
      highlightCodeOutline: true,
      maxScansPerSecond: 8
    });
    try {
      await state.scanner.start();
      status.textContent = "Arahkan kamera ke QR aktif milik PJ.";
    } catch (error) {
      closeScanner();
      if (error && error.name === "NotAllowedError") {
        throw new Error("Izin kamera ditolak. Aktifkan kamera untuk situs HTTPS lalu coba lagi.");
      }
      if (error && error.name === "NotFoundError") {
        throw new Error("Kamera tidak ditemukan pada perangkat ini.");
      }
      throw new Error("Kamera tidak dapat dibuka. Pastikan browser mengizinkan kamera dan situs memakai HTTPS.");
    }
  }

  function updateSubmitState(form) {
    const checklist = Array.from(form.querySelectorAll("[data-check-item]"));
    const photos = ["before", "after"].every(kind => {
      const input = form.querySelector(`[data-photo="${kind}"]`);
      return input && input.files && input.files.length === 1;
    });
    const complete = checklist.length > 0 && checklist.every(item => item.checked) &&
      photos && Boolean(form.dataset.qrToken);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = !complete;
  }

  function onChange(event) {
    const form = event.target.closest("[data-submit-task]");
    if (form) updateSubmitState(form);
    if (!event.target.matches("[data-schedule-weekday]")) return;
    Promise.resolve(updateSchedule(event.target))
      .catch(error => notify("Jadwal gagal diperbarui: " + friendlyError(error)));
  }

  async function updateSchedule(input) {
    input.disabled = true;
    const { error } = await supabase().rpc("admin_set_weekly_duty", {
      target_class_id: CLASS_ID,
      target_weekday: Number(input.dataset.scheduleWeekday),
      target_roster_id: input.dataset.scheduleRoster,
      enabled: input.checked
    });
    if (error) {
      input.checked = !input.checked;
      throw error;
    }
    notify("Jadwal piket diperbarui dan dicatat di audit log.");
    await load();
  }

  async function setProfileStatus(profileId, status) {
    const { error } = await supabase().rpc("admin_set_profile_status", {
      target_user_id: profileId,
      target_status: status
    });
    if (error) throw error;
    notify(status === "disabled" ? "Akun dinonaktifkan." : "Akun diaktifkan kembali.");
    await load();
  }

  async function initializeDay() {
    const { data, error } = await supabase().rpc("initialize_piket_day", { target_class_id: CLASS_ID });
    if (error) throw error;
    notify(`${data} tugas baru dibuat dari template.`);
    await load();
  }

  async function createTask(form) {
    const title = form.elements.title.value.trim();
    const description = form.elements.description.value.trim();
    const { error } = await supabase().rpc("create_piket_task", {
      p_class_id: CLASS_ID,
      p_task_title: title,
      p_task_description: description
    });
    if (error) throw error;
    form.reset();
    notify("Tugas tambahan ditambahkan.");
    await load();
  }

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
      if (!file || !allowedTypes.includes(file.type)) {
        reject(new Error("Format foto harus JPG, PNG, atau WebP."));
        return;
      }
      if (file.size > 12 * 1024 * 1024) {
        reject(new Error("Ukuran setiap foto maksimal 12 MB sebelum kompresi."));
        return;
      }
      createImageBitmap(file).then(bitmap => {
        if (bitmap.width * bitmap.height > 40000000) {
          bitmap.close();
          reject(new Error("Resolusi foto terlalu besar untuk diproses dengan aman."));
          return;
        }
        const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d", { alpha: false });
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        const encode = quality => canvas.toBlob(blob => {
          if (!blob) {
            reject(new Error("Foto tidak dapat dikompresi."));
          } else if (blob.size <= 145 * 1024) {
            resolve(blob);
          } else if (quality <= 0.42) {
            reject(new Error("Foto tidak dapat dikompresi hingga batas 145 KB."));
          } else {
            encode(Math.max(0.42, quality - 0.08));
          }
        }, "image/jpeg", quality);
        encode(0.82);
      }).catch(reject);
    });
  }

  function uniqueId() {
    if (!window.crypto || !window.crypto.getRandomValues) {
      throw new Error("Browser tidak menyediakan generator acak aman. Gunakan browser modern melalui HTTPS.");
    }
    if (window.crypto.randomUUID) return window.crypto.randomUUID().replace(/-/g, "");
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  }

  async function uploadWithRetry(taskId, dutyDate, beforeBlob, afterBlob) {
    const storage = supabase().storage.from(BUCKET);
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const prefix = `${state.profile.id}/${dutyDate}/${taskId}/${uniqueId()}`;
      const paths = [`${prefix}-before.jpg`, `${prefix}-after.jpg`];
      const uploaded = [];
      try {
        for (const [index, path] of paths.entries()) {
          const blob = index === 0 ? beforeBlob : afterBlob;
          const { error } = await storage.upload(path, blob, {
            contentType: "image/jpeg",
            upsert: false
          });
          if (error) throw error;
          uploaded.push(path);
        }
        return { paths, uploaded };
      } catch (error) {
        lastError = error;
        if (uploaded.length) {
          const { error: cleanupError } = await storage.remove(uploaded);
          if (cleanupError) console.warn("[ECOBINSMART E-Piket] Upload sementara belum terhapus:", cleanupError.message);
        }
        if (attempt === 2) break;
        await new Promise(resolve => window.setTimeout(resolve, 600 * (attempt + 1)));
      }
    }
    throw new Error(`Upload foto gagal setelah 3 percobaan: ${friendlyError(lastError)}`);
  }

  async function submitEvidence(form) {
    const taskId = form.dataset.submitTask;
    const task = state.tasks.find(item => item.id === taskId);
    if (!task) throw new Error("Tugas tidak ditemukan. Muat ulang data sebelum mengirim.");
    const beforeFile = form.querySelector('[data-photo="before"]').files[0];
    const afterFile = form.querySelector('[data-photo="after"]').files[0];
    if (!beforeFile || !afterFile) throw new Error("Foto sebelum dan sesudah wajib diambil.");
    const checklistItemKeys = Array.from(form.querySelectorAll("[data-check-item]:checked"))
      .map(input => input.dataset.checkItem);
    if (checklistItemKeys.length !== state.checklistItems.length || !checklistItemKeys.length) {
      throw new Error("Semua tugas checklist harus dicentang sebelum submit.");
    }
    const qrToken = form.dataset.qrToken;
    if (!qrToken) throw new Error("Scan QR PJ terlebih dahulu.");
    const [beforeBlob, afterBlob] = await Promise.all([compressImage(beforeFile), compressImage(afterFile)]);
    const { paths, uploaded } = await uploadWithRetry(taskId, task.duty_date, beforeBlob, afterBlob);
    const { error } = await supabase().rpc("submit_piket_task", {
      target_task_id: taskId,
      before_path: paths[0],
      after_path: paths[1],
      qr_token: qrToken,
      checklist_item_keys: checklistItemKeys
    });
    if (error) {
      if (error.code) {
        const { error: cleanupError } = await supabase().storage.from(BUCKET).remove(uploaded);
        if (cleanupError) console.warn("[ECOBINSMART E-Piket] Foto bukti sementara belum terhapus:", cleanupError.message);
      }
      throw error;
    }
    notify("Bukti foto berhasil dikirim untuk diperiksa.");
    await load();
  }

  function friendlyError(error) {
    const message = String(error && (error.message || error) || "");
    if (!navigator.onLine || /failed to fetch|network|fetch error/i.test(message)) {
      return "Tidak ada koneksi. Periksa internet lalu coba lagi.";
    }
    if (/JWT expired|invalid jwt|session.*expired/i.test(message)) {
      return "Sesi habis. Masuk kembali sebelum melanjutkan.";
    }
    if (message.includes("QR_EXPIRED")) return "QR kedaluwarsa. Minta PJ membuat QR baru.";
    if (message.includes("QR_ALREADY_USED")) return "QR sudah pernah dipakai. Minta PJ membuat QR baru.";
    if (message.includes("QR_INVALID")) return "QR tidak valid atau bukan untuk kelas ini.";
    if (message.includes("DAILY_SUBMISSION_ALREADY_EXISTS")) return "Anda sudah submit piket untuk jadwal hari ini.";
    if (message.includes("CHECKLIST_INCOMPLETE")) return "Checklist belum lengkap.";
    if (message.includes("EVIDENCE_NOT_UPLOADED")) return "Upload foto belum lengkap atau format file tidak didukung.";
    if (message.includes("TASK_NOT_SUBMITTABLE")) return "Tugas tidak lagi dapat dikirim. Muat ulang status tugas.";
    return message || "Operasi gagal. Coba lagi.";
  }

  async function reviewTask(taskId, decision) {
    const note = document.querySelector(`[data-review-note="${CSS.escape(taskId)}"]`)?.value.trim() || "";
    const { error } = await supabase().rpc("review_piket_task", {
      target_task_id: taskId,
      decision,
      review_note: note
    });
    if (error) throw error;
    notify(decision === "APPROVED" ? "Tugas disetujui." : "Permintaan revisi dikirim.");
    await load();
  }

  async function openEvidence(submissionId) {
    const submission = state.submissions.find(item => item.id === submissionId);
    if (!submission) throw new Error("Bukti tidak ditemukan. Muat ulang data.");
    const storage = supabase().storage.from(BUCKET);
    const [beforeResult, afterResult] = await Promise.all([
      storage.createSignedUrl(submission.before_photo_path, 300),
      storage.createSignedUrl(submission.after_photo_path, 300)
    ]);
    if (beforeResult.error) throw beforeResult.error;
    if (afterResult.error) throw afterResult.error;
    const task = state.tasks.find(item => item.id === submission.task_id);
    const markup = `<div class="evidence-preview">
      <h3>${esc(task ? task.title : "Bukti piket")} · revisi ${submission.revision}</h3>
      <figure><img src="${esc(beforeResult.data.signedUrl)}" alt="Foto sebelum piket"><figcaption>Sebelum</figcaption></figure>
      <figure><img src="${esc(afterResult.data.signedUrl)}" alt="Foto sesudah piket"><figcaption>Sesudah</figcaption></figure>
    </div>`;
    const modal = document.querySelector("#modal-layer");
    document.querySelector("#modal-heading").textContent = "Bukti foto E-Piket";
    document.querySelector("#modal-copy").innerHTML = markup;
    document.querySelector("#modal-ok").textContent = "Tutup";
    document.querySelector("#modal-ok").onclick = () => {
      modal.hidden = true;
    };
    document.querySelector("#modal-cancel").textContent = "Tutup";
    document.querySelector("#modal-cancel").hidden = false;
    modal.hidden = false;
  }

  async function approveProfile(profileId) {
    const select = document.querySelector(`[data-roster-for="${CSS.escape(profileId)}"]`);
    if (!select || !select.value) throw new Error("Pilih satu nama roster terlebih dahulu.");
    const { error } = await supabase().rpc("approve_class_student", {
      target_user_id: profileId,
      target_roster_id: select.value
    });
    if (error) throw error;
    notify("Akun siswa diaktifkan dan dipasangkan ke roster.");
    await load();
  }

  async function saveRole(profileId) {
    const select = document.querySelector(`[data-role-for="${CSS.escape(profileId)}"]`);
    const { error } = await supabase().rpc("admin_set_member_role", {
      target_user_id: profileId,
      target_class_id: CLASS_ID,
      target_role: select.value
    });
    if (error) throw error;
    notify("Peran anggota diperbarui.");
    await load();
  }

  async function settleTask(taskId) {
    const { error } = await supabase().rpc("settle_piket_task", {
      target_task_id: taskId,
      settlement_note: "Diselesaikan melalui halaman E-Piket"
    });
    if (error) throw error;
    notify("Utang piket ditandai selesai.");
    await load();
  }

  function onClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.juriPage) {
      const [scope, direction] = button.dataset.juriPage.split(":");
      const key = scope === "tasks" ? "juriTaskPage" : "juriAuditPage";
      state[key] = Math.max(0, state[key] + Number(direction));
      render();
      return;
    }
    const actions = [
      ["data-claim", claimTask],
      ["data-review", reviewTask],
      ["data-approve-profile", approveProfile],
      ["data-save-role", saveRole],
      ["data-disable-profile", value => setProfileStatus(value, "disabled")],
      ["data-enable-profile", value => setProfileStatus(value, "active")],
      ["data-settle", settleTask],
      ["data-open-evidence", openEvidence],
      ["data-create-qr", createQrToken],
      ["data-scan-qr", () => openQrScanner(button)]
    ];
    for (const [attribute, action] of actions) {
      if (!button.hasAttribute(attribute)) continue;
      button.disabled = true;
      const value = button.getAttribute(attribute);
      const result = attribute === "data-review"
        ? action(button.dataset.taskId, value)
        : attribute === "data-scan-qr" || attribute === "data-create-qr"
          ? action()
          : action(value);
      Promise.resolve(result).catch(error => notify("Aksi gagal: " + friendlyError(error)))
        .finally(() => { if (button.isConnected) button.disabled = false; });
      return;
    }
    if (button.hasAttribute("data-init-day") || button.hasAttribute("data-refresh-piket")) {
      button.disabled = true;
      Promise.resolve(button.hasAttribute("data-init-day") ? initializeDay() : load())
        .catch(error => notify("Aksi gagal: " + error.message))
        .finally(() => { if (button.isConnected) button.disabled = false; });
    }
  }

  function onSubmit(event) {
    const form = event.target;
    if (form.id === "create-piket-task") {
      event.preventDefault();
      Promise.resolve(createTask(form)).catch(error => notify("Tugas gagal dibuat: " + friendlyError(error)));
    } else if (form.matches("[data-submit-task]")) {
      event.preventDefault();
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      Promise.resolve(submitEvidence(form)).catch(error => notify("Pengiriman bukti gagal: " + friendlyError(error)))
        .finally(() => { if (submit.isConnected) updateSubmitState(form); });
    }
  }

  function start(profile) {
    if (!profile || profile.status !== "active" || !supabase()) return;
    if (state.active && state.profile && state.profile.id === profile.id) return;
    stop();
    state.active = true;
    state.loaded = false;
    state.profile = profile;
    const view = document.querySelector("#view-piket");
    view.addEventListener("click", onClick);
    view.addEventListener("submit", onSubmit);
    view.addEventListener("change", onChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const taskChanges = { event: "*", schema: "public", table: "piket_tasks" };
    if (profile.role !== "juri") taskChanges.filter = `class_id=eq.${CLASS_ID}`;
    state.channel = supabase().channel("ecobinsmart-piket-tasks")
      .on("postgres_changes", taskChanges, () => load())
      .subscribe(status => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("[ECOBINSMART E-Piket] Realtime tidak tersedia; polling cadangan tetap aktif.");
        }
      });
    state.poll = setInterval(() => {
      if (!document.hidden) load();
    }, 15000);
    load();
  }

  function stop() {
    if (state.poll) clearInterval(state.poll);
    state.poll = null;
    if (state.channel && supabase()) supabase().removeChannel(state.channel);
    state.channel = null;
    closeScanner();
    if (state.qrTimer) window.clearInterval(state.qrTimer);
    state.qrTimer = null;
    if (state.qrRotateTimer) window.clearTimeout(state.qrRotateTimer);
    state.qrRotateTimer = null;
    state.qr = null;
    if (state.active) {
      const view = document.querySelector("#view-piket");
      view?.removeEventListener("click", onClick);
      view?.removeEventListener("submit", onSubmit);
      view?.removeEventListener("change", onChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    state.active = false;
    state.loaded = false;
    state.profile = null;
    state.roster = [];
    state.schedule = [];
    state.substitutions = [];
    state.templates = [];
    state.tasks = [];
    state.debts = [];
    state.submissions = [];
    state.approvals = [];
    state.auditLogs = [];
    state.checklistItems = [];
    state.profiles = [];
    state.qr = null;
    state.qrCreating = false;
    state.error = "";
  }

  window.EcoPiket = { active: false, start, stop, render, closeScanner, getDashboardSummary };
  Object.defineProperty(window.EcoPiket, "active", { get: () => state.active });
})();
