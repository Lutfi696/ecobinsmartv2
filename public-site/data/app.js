(() => {
  "use strict";

  const API_BASE = "";
  const STORAGE_KEY = "ecobinsmart.local-preferences.v2";
  const pageNames = {
    dashboard: ["SMART CLASSROOM WASTE MANAGEMENT", "Beranda"],
    analytics: ["WASTE ANALYTICS", "Smart Trash Monitor"],
    piket: ["CLASSROOM ROUTINE", "E-Piket"],
    education: ["LEARN · REDUCE · REUSE", "Informasi"],
    notifications: ["SYSTEM ACTIVITY", "Notifikasi"],
    settings: ["DEVICE CONFIGURATION", "Pengaturan"]
  };
  const CLASS_PICKET_SCHEDULE = {
    Senin: ["Excel", "M. Albarik", "Hamilton", "Gabriel", "Redian", "Rifan Rizky", "Resya", "Pena Andini"],
    Selasa: ["Syadam", "M. Jibril", "Deridwan", "Risman", "Ilyas", "M. Fajar", "Naqiyaa", "Dinda"],
    Rabu: ["Nizar", "Naufal Arifin", "M. Fadhil", "Chaerul", "Moch. Tristan", "Elfan", "Ladysha", "Nazwa"],
    Kamis: ["Aditya", "Noval Satya", "M. Fahreza", "Nauval Nabil", "M. Fayadh", "Zanki", "Ayumi"],
    Jumat: ["Dyas", "Dziqra", "Manda", "Daffa", "M. Adillah", "Mureino", "M. Adila"]
  };
  const WEEKDAYS = Object.keys(CLASS_PICKET_SCHEDULE);
  const state = {
    connected: false,
    sensor: null,
    firebaseOnline: false,
    firebaseSensor: null,
    firebaseHistory: [],
    history: [],
    collections: [],
    tasks: [],
    notifications: [],
    announcements: [],
    piketNote: "",
    storageStatus: "—",
    settings: {
      emptyDistance: 30,
      fullDistance: 5,
      nearThreshold: 80,
      fullThreshold: 95,
      alarmEnabled: true,
      alarmPattern: "intermittent",
      alarmCooldown: 30
    },
    demo: false,
    demoModeChosen: false,
    demoPercent: 18,
    guestMode: false,
    liveOnlyMode: false,
    userRole: null,
    accountProfile: null,
    page: "dashboard",
    error: "",
    loading: true,
    pollBusy: false
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const dateTime = value => {
    if (typeof value === "number" && Number.isFinite(value) && value < 100000000000) {
      const totalSeconds = Math.floor(value / 1000);
      return `Uptime ${Math.floor(totalSeconds / 3600)}j ${Math.floor((totalSeconds % 3600) / 60)}m`;
    }
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime())
      ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(date)
      : "—";
  };
  const safeNumber = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value))
    ? null
    : Number(value);
  const clamp = value => Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const statusOf = percent => percent >= 95
    ? { label: "PENUH", css: "full" }
    : percent >= 80
      ? { label: "HAMPIR PENUH", css: "near" }
      : percent >= 50
        ? { label: "SEDANG", css: "medium" }
        : { label: "AMAN", css: "safe" };
  const currentPercent = () => state.demo
    ? state.demoPercent
    : state.firebaseOnline
      ? safeNumber(state.firebaseSensor && state.firebaseSensor.fillPercentage)
      : null;
  const isGuestDemo = () => state.guestMode && state.demo;
  const isReadOnly = () => state.guestMode || state.userRole === "juri";
  const currentSensorLabel = () => state.demo
    ? "DEMO MODE"
    : state.firebaseOnline ? "SENSOR ASLI" : "SENSOR OFFLINE";

  window.onFirebaseSensorUpdate = ({ online, data, error }) => {
    state.firebaseOnline = Boolean(online);
    if (data) {
      state.firebaseSensor = {
        distance: data.cm,
        fillPercentage: Math.max(0, Math.min(100, Math.round(data.persen))),
        full: data.penuh === true,
        sensorConnected: true,
        timestamp: data.ts
      };
      const last = state.firebaseHistory[state.firebaseHistory.length - 1];
      if (!last || last.timestamp !== data.ts) {
        state.firebaseHistory.push({ timestamp: data.ts, fillPercentage: data.persen });
        if (state.firebaseHistory.length > 60) state.firebaseHistory.shift();
      }
    }
    if (!state.demoModeChosen && !state.userRole) state.demo = !state.liveOnlyMode && !state.firebaseOnline;
    state.firebaseError = error || "";
    connectionHeader();
    if (state.page === "dashboard" || state.page === "analytics" || state.page === "settings") {
      const activeElement = document.activeElement;
      const editingSettings = state.page === "settings" &&
        activeElement && activeElement.matches("input:not([type=checkbox]), textarea, select");
      if (activeElement && activeElement.id === "demo-slider") {
        const lastUpdate = $("#last-update");
        if (lastUpdate && state.firebaseSensor) lastUpdate.textContent = secondsAgo(state.firebaseSensor.timestamp);
      } else if (editingSettings) {
        return;
      } else {
        if (state.page === "analytics") renderAnalytics();
        else if (state.page === "settings") renderSettings();
        else renderDashboard();
      }
    }
  };

  function loadPreferences() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      state.demoModeChosen = Object.prototype.hasOwnProperty.call(saved, "demo");
      state.demo = state.demoModeChosen && Boolean(saved.demo);
      if (Object.prototype.hasOwnProperty.call(saved, "demoPercent")) {
        state.demoPercent = clamp(saved.demoPercent);
      }
    } catch (error) {
      console.warn("Preferensi lokal tidak dapat dibaca.", error);
    }
  }

  function applySavedTheme() {
    try {
      const theme = localStorage.getItem("ecobinsmart.theme");
      document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
    } catch (error) {
      document.documentElement.dataset.theme = "dark";
    }
  }

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("ecobinsmart.theme", next); } catch (error) {}
  }

  function savePreferences() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        demo: state.demo,
        demoPercent: state.demoPercent
      }));
    } catch (error) {
      toast("Preferensi browser tidak dapat disimpan: " + error.message);
    }
  }

  async function api(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(API_BASE + path, {
        method: options.method || "GET",
        headers: options.body ? { "Content-Type": "application/json" } : {},
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async function refreshDevice() {
    // Live hosting uses Supabase; the REST API is available only on the ESP32 AP.
    if (location.hostname !== "192.168.4.1") {
      state.connected = false;
      state.loading = false;
      connectionHeader();
      return;
    }
    if (state.pollBusy) return;
    state.pollBusy = true;
    try {
      const [status, sensor, history, tasks, notifications, settings] = await Promise.all([
        api("/api/status"),
        api("/api/sensor"),
        api("/api/history"),
        api("/api/piket"),
        api("/api/notifications"),
        api("/api/settings")
      ]);
      state.connected = status.deviceStatus === "online";
      state.storageStatus = status.storageStatus || "—";
      state.sensor = state.connected && sensor.sensorConnected ? sensor : null;
      state.history = Array.isArray(history.samples) ? history.samples : [];
      state.collections = Array.isArray(history.collections) ? history.collections : [];
      state.tasks = Array.isArray(tasks.tasks) ? tasks.tasks : [];
      state.piketNote = typeof tasks.note === "string" ? tasks.note : "";
      state.notifications = Array.isArray(notifications.items) ? notifications.items : [];
      if (settings.settings) state.settings = { ...state.settings, ...settings.settings };
      state.error = sensor.error || "";
    } catch (error) {
      state.connected = false;
      state.sensor = null;
      state.error = error.name === "AbortError"
        ? "Perangkat tidak merespons."
        : "API perangkat tidak dapat dijangkau: " + error.message;
    } finally {
      state.pollBusy = false;
      state.loading = false;
      connectionHeader();
      const active = document.activeElement;
      const editing = active && active.matches("input:not([type=checkbox]), textarea, select");
      if (!editing && state.page !== "piket") render();
    }
  }

  function toast(message) {
    const region = $("#toast-region");
    const item = document.createElement("div");
    item.className = "toast";
    item.textContent = message;
    region.appendChild(item);
    setTimeout(() => item.remove(), 3800);
  }

  function confirmDialog(title, copy, action, confirmText = "Lanjutkan") {
    $("#modal-heading").textContent = title;
    $("#modal-copy").textContent = copy;
    $("#modal-ok").textContent = confirmText;
    $("#modal-cancel").textContent = "Batal";
    $("#modal-cancel").hidden = false;
    $("#modal-layer").hidden = false;
    $("#modal-ok").onclick = async () => {
      $("#modal-layer").hidden = true;
      await action();
    };
  }

  function setPage(page) {
    if (!pageNames[page]) return;
    state.page = page;
    $$(".view").forEach(view => view.classList.toggle("active", view.id === "view-" + page));
    $$(".nav-link,.bottom-nav [data-page]").forEach(button => button.classList.toggle("active", button.dataset.page === page));
    $("#page-kicker").textContent = pageNames[page][0];
    $("#page-title").textContent = pageNames[page][1];
    $("#sidebar").classList.remove("open");
    render();
    window.EcoMotion?.enterPage(document.querySelector("#view-" + page));
    location.hash = page;
  }

  function connectionHeader() {
    const online = state.firebaseOnline;
    ["#top-dot", "#sidebar-dot"].forEach(selector => $(selector).classList.toggle("online", online));
    ["#top-dot", "#sidebar-dot"].forEach(selector => $(selector).classList.toggle("offline", !online));
    $("#top-device-label").textContent = online ? "ESP32 connected" : "SENSOR OFFLINE";
    $("#sidebar-device").textContent = online ? "ESP32 connected" : "SENSOR OFFLINE";
    $("#sidebar-ip").textContent = online
      ? "Firebase · live"
      : state.demo ? "Menampilkan mode demo" : "Menunggu sensor";
    $("#offline-alert").hidden = online || state.demo;
    $("#loading-skeleton").hidden = !state.loading;
    $("#offline-alert-copy").textContent = !state.demo
      ? "Belum ada pembacaan sensor terbaru. Mode Live tidak menggantinya dengan data simulasi."
      : "Sensor tidak tersedia. Aktifkan Live untuk menunggu pembacaan asli.";
    $("#demo-banner").hidden = !state.demo;
    $("#notification-badge").textContent = state.notifications.filter(item => !item.read).length || "";
    const juriAccount = state.userRole === "juri" && !state.guestMode;
    $("#guest-banner").hidden = !state.guestMode && !juriAccount;
    $("#guest-banner-label").textContent = juriAccount
      ? "JURI · READ-ONLY"
      : state.demo ? "DEMO PUBLIK · READ-ONLY" : "MONITOR LIVE · READ-ONLY";
    $("#guest-banner-copy").textContent = juriAccount
      ? "Akun juri dapat melihat data lintas kelas, foto, jadwal, analitik, dan audit log. Perubahan ditolak oleh RLS Supabase."
      : state.demo
      ? "Data simulasi ditandai DEMO dan hanya mengubah tampilan. Pembacaan asli tersedia kembali saat memilih Live."
      : state.liveOnlyMode
      ? "Kapasitas hanya berasal dari pembacaan Firebase terbaru. E-Piket dan data privat memerlukan akun."
      : state.guestMode
      ? "Mode Live publik hanya membaca telemetry sensor. Dashboard tetap offline bila tidak ada pembacaan terbaru."
      : "Data contoh berlabel DEMO. Pembacaan sensor tetap asli bila perangkat online; tidak ada perubahan yang disimpan.";
    const exitGuestButton = $("#exit-guest-demo");
    exitGuestButton.hidden = !state.guestMode && !state.liveOnlyMode;
    exitGuestButton.textContent = state.liveOnlyMode ? "Masuk E-Piket" : "Keluar demo";
    const demoToggle = $("#demo-toggle");
    demoToggle.textContent = state.demo ? "Ke Mode Live" : "Ke Mode Demo";
    demoToggle.setAttribute("aria-label", state.demo ? "Beralih ke mode Live" : "Beralih ke mode Demo");
    demoToggle.setAttribute("aria-pressed", String(state.demo));
    demoToggle.disabled = false;
    demoToggle.hidden = false;
    $("#account-logout").hidden = !state.userRole || state.guestMode;
    $("#sidebar-logout").hidden = !state.userRole || state.guestMode;
  }

  function render() {
    connectionHeader();
    if (state.page === "piket" && window.EcoPiket && window.EcoPiket.active) {
      window.EcoPiket.render();
      return;
    }
    const renderers = {
      dashboard: renderDashboard,
      analytics: renderAnalytics,
      piket: renderPiket,
      education: renderEducation,
      notifications: renderNotifications,
      settings: renderSettings
    };
    renderers[state.page]();
    if (state.page === "analytics") insertCollectionButton();
    if (state.page === "notifications") $("#read-all-notifications")?.addEventListener("click", markAllRead);
  }

  function renderDashboard() {
    const percent = currentPercent();
    const sensor = state.firebaseOnline && !state.demo ? state.firebaseSensor : null;
    const status = percent == null ? { label: "TIDAK TERSEDIA", css: "disconnected" }
      : sensor && sensor.full ? { label: "PENUH", css: "full" } : statusOf(percent);
    const tasksDone = state.tasks.filter(task => task.done).length;
    const alertCount = state.notifications.filter(item => !item.read).length;
    const ringPercent = percent == null ? 0 : percent;
    $("#view-dashboard").innerHTML = `
      <section class="v3-home-hero">
        <div class="v3-home-copy">
          <span class="v3-eyebrow">SMART MONITORING · CLEANER CLASSROOM</span>
          <h2>Kelas lebih bersih, keputusan lebih cerdas.</h2>
          <p>ECOBINSMART memantau tempat sampah secara langsung dan mengatur piket kelas dalam satu sistem.</p>
          <div class="v3-home-actions">
            <button class="button button-primary" data-goto="analytics">Lihat tempat sampah</button>
            <button class="button button-outline" data-goto="piket">Buka E-Piket</button>
          </div>
        </div>
        <div class="v3-trash-visual" aria-label="Ilustrasi tempat sampah pintar">
          <div class="v3-orbit v3-orbit-one"></div>
          <div class="v3-orbit v3-orbit-two"></div>
          <div class="v3-bin-lid"></div>
          <div class="v3-bin-body"><span>${percent == null ? "OFFLINE" : percent + "%"}</span><small>${percent == null ? "Menunggu sensor" : "isi tempat sampah"}</small></div>
          <span class="v3-leaf v3-leaf-one">◆</span><span class="v3-leaf v3-leaf-two">◆</span>
        </div>
      </section>
      ${state.announcements?.length ? `<section class="card v3-announcement-board"><div class="card-title"><h2>Papan pengumuman</h2><small>Terbaru</small></div><div class="card-body">${state.announcements.slice(0,3).map(item => `<article class="v3-announcement"><div><b>${esc(item.title)}</b><p>${esc(item.body)}</p></div><span>${esc(item.category || "Pengumuman")}</span></article>`).join("")}</div></section>` : ""}
      <div class="page-intro"><div><h2>Ringkasan kondisi kelas</h2><p>Pantau kapasitas sampah, kondisi perangkat, dan checklist piket hari ini.</p></div><span class="source-label ${state.demo || isGuestDemo() ? "demo" : state.connected || state.firebaseOnline ? "real" : ""}">${currentSensorLabel()}</span></div>
      ${state.demo ? `<section class="card demo-controls"><div class="card-body"><div class="field"><label for="demo-slider">DEMO MODE · Simulasikan kapasitas: <b id="demo-value">${state.demoPercent}%</b></label><input id="demo-slider" type="range" min="0" max="100" value="${state.demoPercent}"><small>Slider hanya memengaruhi visualisasi demo lokal; tidak mengirim data ke ESP32.</small></div></div></section>` : ""}
      <div class="grid stats-grid">
        ${statCard("KAPASITAS SAMPAH", percent == null ? "—" : percent + "%", percent == null ? "Belum ada data sensor" : status.label, "◉", "dashboard-capacity")}
        ${statCard("JARAK HC-SR04", sensor && sensor.distance != null ? Number(sensor.distance).toFixed(1) + " cm" : "—", sensor ? "Pembacaan sensor" : "Tidak ada pembacaan asli", "↕", "dashboard-distance")}
        ${statCard("PERINGATAN AKTIF", state.connected ? alertCount : state.guestMode && !state.liveOnlyMode ? alertCount : "—", state.connected ? "Belum dibaca · buffer perangkat" : isGuestDemo() ? "Contoh notifikasi · DEMO" : "Data perangkat tidak tersedia", "!")}
        ${statCard("PIKET SELESAI", state.tasks.length ? `${tasksDone}/${state.tasks.length}` : "—", state.tasks.length ? state.guestMode ? "Contoh checklist · DEMO" : "Checklist perangkat" : "Belum ada data checklist", "✓")}
      </div>
      <div class="grid main-grid">
        <section class="card">
          <div class="card-title"><h2>Live Waste Monitor</h2><span class="source-label ${state.demo ? "demo" : state.connected ? "real" : ""}">${currentSensorLabel()}</span></div>
          <div class="card-body capacity-layout">
            <div><div class="ring" style="--percent:${ringPercent};--ring-color:${percent == null ? "var(--text-muted)" : statusColor(status.css)}"><div class="ring-center"><strong>${percent == null ? "—" : percent + "%"}</strong><small>FILL LEVEL</small></div></div><div class="ring-caption">Estimasi tinggi sampah</div></div>
            <div class="capacity-meta">
              <span class="status-tag ${status.css}">${status.label}</span>
              <div class="metric-line"><span>Koneksi ESP32</span><b id="dashboard-esp-status">${state.firebaseOnline ? "ESP32 connected" : "SENSOR OFFLINE"}</b></div>
              <div class="metric-line"><span>Status HC-SR04</span><b>${sensor && sensor.sensorConnected ? "AKTIF" : "TIDAK TERDETEKSI"}</b></div>
              <div class="metric-line"><span>Terakhir diterima</span><b id="last-update">${state.firebaseSensor ? secondsAgo(state.firebaseSensor.timestamp) : "Belum ada data sensor"}</b></div>
              <div class="metric-line"><span>Status kapasitas</span><b>${status.label}</b></div>
              ${state.error ? `<p class="field-note">${esc(state.error)}</p>` : ""}
            </div>
          </div>
        </section>
        <section class="card">
          <div class="card-title"><h2>Kapasitas dari waktu ke waktu</h2><small>${state.demo ? "Simulasi lokal · DEMO" : state.firebaseOnline ? "Sampel sensor · Firebase" : isGuestDemo() ? "Contoh presentasi · DEMO" : "Menunggu data asli"}</small></div>
          <div class="card-body"><div class="chart-wrap"><canvas id="dashboard-chart" aria-label="Grafik historis kapasitas"></canvas><div class="chart-empty" id="dashboard-chart-empty" hidden><span class="empty-icon" aria-hidden="true">⌁</span><strong>${isGuestDemo() ? "Belum ada data demo" : "Belum ada data sensor"}</strong><small>Grafik akan tampil setelah pembacaan diterima.</small></div></div></div>
        </section>
      </div>
      <div class="grid split-grid">
        <section class="card"><div class="card-title"><h2>Ringkasan E-Piket</h2><button class="button button-outline" data-goto="piket">Buka checklist</button></div><div class="card-body">${renderTaskSummary()}</div></section>
        <section class="card"><div class="card-title"><h2>Eco Score</h2><small>${isGuestDemo() ? "Contoh DEMO" : state.liveOnlyMode ? "Data perangkat tidak tersedia di situs publik" : "Indikator internal proyek"}</small></div><div class="card-body">${ecoScoreMarkup()}</div></section>
      </div>`;
    drawChart($("#dashboard-chart"), chartSamples(), $("#dashboard-chart-empty"));
  }

  function statCard(label, value, note, icon, id = "") {
    return `<article class="card stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value"${id ? ` id="${id}"` : ""}>${esc(value)}</div><div class="stat-foot">${esc(note)}</div></article>`;
  }

  function statusColor(css) {
    const palette = getComputedStyle(document.documentElement);
    const variable = ({ safe: "--accent", medium: "--warning", near: "--warning", full: "--danger" })[css];
    return variable ? palette.getPropertyValue(variable).trim() : palette.getPropertyValue("--text-muted").trim();
  }

  function chartSamples() {
    if (state.demo) return state.guestMode ? state.history.slice(-24) : [];
    if (state.firebaseOnline) return state.firebaseHistory.slice(-24);
    if (state.guestMode) return state.history.slice(-24);
    if (!state.connected) return [];
    return state.history.filter(sample => Number.isFinite(Number(sample.fillPercentage))).slice(-24);
  }

  function secondsAgo(timestamp) {
    const elapsed = Math.max(0, Math.floor((Date.now() - Number(timestamp)) / 1000));
    return `${elapsed} detik lalu`;
  }

  function drawChart(canvas, samples, empty) {
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    context.scale(ratio, ratio);
    context.clearRect(0, 0, width, height);
    if (!samples.length || width < 10 || height < 10) {
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;
    const pad = { left: 28, right: 7, top: 11, bottom: 23 };
    const chartWidth = width - pad.left - pad.right;
    const chartHeight = height - pad.top - pad.bottom;
    const palette = getComputedStyle(document.documentElement);
    const borderColor = palette.getPropertyValue("--border").trim() || "#243230";
    const mutedColor = palette.getPropertyValue("--text-muted").trim() || "#8FA39E";
    const accentColor = palette.getPropertyValue("--accent").trim() || "#4FA88A";
    context.font = "10px Segoe UI";
    [0, 50, 100].forEach(value => {
      const y = pad.top + chartHeight * (1 - value / 100);
      context.strokeStyle = borderColor;
      context.beginPath(); context.moveTo(pad.left, y); context.lineTo(width - pad.right, y); context.stroke();
      context.fillStyle = mutedColor; context.fillText(value + "%", 0, y + 3);
    });
    const points = samples.map((sample, index) => ({
      x: pad.left + chartWidth * (samples.length === 1 ? .5 : index / (samples.length - 1)),
      y: pad.top + chartHeight * (1 - clamp(sample.fillPercentage) / 100)
    }));
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    points.forEach(point => context.lineTo(point.x, point.y));
    context.strokeStyle = accentColor; context.lineWidth = 2; context.stroke();
    points.forEach((point, index) => {
      context.beginPath(); context.arc(point.x, point.y, index === points.length - 1 ? 3 : 2, 0, Math.PI * 2);
      context.fillStyle = accentColor; context.fill();
    });
    [0, Math.floor((samples.length - 1) / 2), samples.length - 1].forEach(index => {
      const sample = samples[index];
      const x = points[index].x;
      const label = shortTime(sample.timestamp);
      context.fillStyle = mutedColor; context.fillText(label, Math.max(pad.left, Math.min(width - 39, x - 15)), height - 5);
    });
  }

  function shortTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
  }

  function renderTaskSummary() {
    if (state.userRole && window.EcoPiket && window.EcoPiket.active) {
      const summary = window.EcoPiket.getDashboardSummary();
      if (!summary.loaded) return `<div class="empty-state">Memuat ringkasan E-Piket dari Supabase.</div>`;
      if (summary.error) return `<div class="empty-state">Ringkasan E-Piket belum tersedia: ${esc(summary.error)}</div>`;
      if (!summary.total) return `<div class="empty-state">Belum ada data tugas E-Piket.</div>`;
      const progress = Math.round(summary.approved / summary.total * 100);
      const statusLabels = {
        AVAILABLE: "Tersedia",
        CLAIMED: "Dikerjakan",
        IN_PROGRESS: "Dikerjakan",
        WAITING_APPROVAL: "Menunggu verifikasi",
        REVISION_REQUIRED: "Perlu revisi",
        APPROVED: "Disetujui",
        OVERDUE: "Terlambat"
      };
      return `<div class="metric-line"><span>Tugas disetujui</span><b>${summary.approved}/${summary.total}</b></div><div class="progress-track section-gap"><span style="width:${progress}%"></span></div><div class="activity-list section-gap">${summary.recent.map(task => `<div class="activity-row"><span class="activity-glyph">${task.status === "APPROVED" ? "✓" : "○"}</span><div><p>${esc(task.title)}</p><time>${esc(statusLabels[task.status] || "Status tidak diketahui")}</time></div></div>`).join("")}</div>`;
    }
    if (!state.tasks.length) return `<div class="empty-state">Belum menerima data piket dari ESP32.</div>`;
    const done = state.tasks.filter(task => task.done).length;
    return `<div class="metric-line"><span>Progress checklist</span><b>${done}/${state.tasks.length} selesai</b></div><div class="progress-track section-gap"><span style="width:${Math.round(done / state.tasks.length * 100)}%"></span></div><div class="activity-list section-gap">${state.tasks.slice(0, 3).map(task => `<div class="activity-row"><span class="activity-glyph">${task.done ? "✓" : "○"}</span><div><p>${esc(task.title)}</p><time>${task.done ? "Selesai" : "Belum selesai"}</time></div></div>`).join("")}</div>`;
  }

  function ecoScore() {
    const checklist = state.tasks.length ? state.tasks.filter(task => task.done).length / state.tasks.length * 100 : null;
    const percent = state.demo
      ? clamp(state.demoPercent)
      : state.firebaseOnline && state.firebaseSensor
        ? clamp(state.firebaseSensor.fillPercentage)
        : state.connected && state.sensor
      ? clamp(state.sensor.fillPercentage)
        : null;
    const collection = state.collections.length ? Math.min(100, state.collections.length * 20) : 0;
    if (checklist == null || percent == null) return { score: null, checklist, percent, collection };
    return { score: Math.round(checklist * .5 + (100 - percent) * .3 + collection * .2), checklist, percent, collection };
  }

  function ecoScoreMarkup() {
    const score = ecoScore();
    if (score.score == null) return `<div class="score-row"><div class="score-circle">—</div><p>Belum cukup data perangkat. Skor dihitung setelah sensor tersambung dan checklist tersedia.<br><b>Bukan ukuran ilmiah kebersihan.</b></p></div>`;
    return `<div class="score-row"><div class="score-circle">${score.score}</div><p><b>${state.demo ? "ECO SCORE · CONTOH DEMO." : "Perhitungan transparan:"}</b> checklist selesai 50% (${Math.round(score.checklist)}), kondisi kapasitas 30% (${100 - score.percent}), dan pencatatan pengosongan 20% (${score.collection}).<br>Indikator internal proyek, bukan ukuran ilmiah kebersihan.</p></div>`;
  }

  function renderAnalytics() {
    const samples = chartSamples();
    const guestDemo = isGuestDemo();
    const demoMode = state.demo;
    const values = samples.map(item => Number(item.fillPercentage)).filter(Number.isFinite);
    const avg = values.length ? Math.round(values.reduce((sum, item) => sum + item, 0) / values.length) : null;
    const max = values.length ? Math.max(...values) : null;
    const hasSamples = values.length > 0;
    const nearCount = samples.reduce((count, sample, index, samples) => {
      const current = clamp(sample.fillPercentage);
      const previous = index ? clamp(samples[index - 1].fillPercentage) : 0;
      return count + (current >= 80 && current < 95 && previous < 80 ? 1 : 0);
    }, 0);
    $("#view-analytics").innerHTML = `
      <div class="page-intro"><div><h2>Analitik kapasitas & pengosongan</h2><p>Grafik hanya berisi sampel sensor yang diterima browser selama sesi ini.</p></div><span class="source-label ${demoMode ? "demo" : hasSamples ? state.firebaseOnline ? "SENSOR ASLI · FIREBASE" : "SENSOR ASLI · ESP32" : "DATA SENSOR TIDAK TERSEDIA"}</span></div>
      <div class="grid stats-grid">
        ${statCard("RATA-RATA", avg == null ? "—" : avg + "%", values.length ? `${values.length} ${guestDemo ? "sampel DEMO" : "sampel sensor"}` : "Belum ada data sensor", "∿")}
        ${statCard("KAPASITAS TERTINGGI", max == null ? "—" : max + "%", guestDemo ? "Contoh DEMO" : "Dari sampel yang diterima", "↑")}
        ${statCard("KEJADIAN HAMPIR PENUH", hasSamples ? nearCount : "—", "Transisi data masuk ke rentang 80–94%", "!")}
        ${statCard("PENGOSONGAN", state.connected || state.guestMode && !state.liveOnlyMode ? state.collections.length : "—", guestDemo ? "Contoh DEMO" : state.liveOnlyMode ? "Tidak tersedia dari situs publik" : "Log pada perangkat", "♲")}
      </div>
      <section class="card"><div class="card-title"><h2>Grafik kapasitas</h2><span class="source-label ${demoMode ? "demo" : hasSamples ? "real" : ""}">${demoMode ? "DEMO MODE" : hasSamples ? "SENSOR ASLI" : "TIDAK ADA DATA SENSOR"}</span></div><div class="card-body"><div class="chart-wrap" style="height:260px"><canvas id="analytics-chart" aria-label="Grafik historis kapasitas"></canvas><div class="chart-empty" id="analytics-chart-empty" hidden><span class="empty-icon" aria-hidden="true">⌁</span><strong>${demoMode ? "Belum ada riwayat DEMO" : "Belum ada data sensor"}</strong><small>Riwayat akan tampil setelah pembacaan diterima.</small></div></div></div></section>
      <div class="grid split-grid section-gap">
        <section class="card"><div class="card-title"><h2>Perubahan kapasitas</h2><button class="button button-outline" data-export="history">Ekspor CSV</button></div>${historyTable()}</section>
        <section class="card"><div class="card-title"><h2>Riwayat pengosongan</h2><button class="button button-outline" data-export="collections">Ekspor CSV</button></div>${collectionTable()}</section>
      </div>
      <div class="toolbar section-gap"><button class="button button-outline" data-export="all">Ekspor semua data (CSV)</button></div>`;
    drawChart($("#analytics-chart"), chartSamples(), $("#analytics-chart-empty"));
  }

  function historyTable() {
    if (!chartSamples().length) return `<div class="empty-state">Riwayat sensor kosong. Data hanya muncul setelah sensor mengirim pembacaan.</div>`;
    const isDemo = isGuestDemo();
    const source = isDemo ? "CONTOH · DEMO" : state.firebaseOnline ? "FIREBASE · SENSOR" : "ESP32 · SENSOR";
    return `<div class="table-wrap"><table class="table"><thead><tr><th>Waktu</th><th>Jarak</th><th>Kapasitas</th><th>Sumber</th></tr></thead><tbody>${chartSamples().slice(-40).reverse().map(item => `<tr><td>${dateTime(item.timestamp)}</td><td>${numOrDash(item.distance, " cm")}</td><td>${clamp(item.fillPercentage)}%</td><td><span class="source-label ${isDemo ? "demo" : "real"}">${source}</span></td></tr>`).join("")}</tbody></table></div>`;
  }

  function collectionTable() {
    if (!state.collections.length) return `<div class="empty-state">Belum ada catatan pengosongan.</div>`;
    return `<div class="table-wrap"><table class="table"><thead><tr><th>Waktu</th><th>Sebelum</th><th>Sesudah sensor</th><th>Verifikasi</th></tr></thead><tbody>${state.collections.slice().reverse().map(item => `<tr><td>${dateTime(item.timestamp)}</td><td>${clamp(item.before)}%</td><td>${item.after == null ? "Menunggu sensor" : clamp(item.after) + "%"}</td><td>${state.guestMode ? "Contoh · DEMO" : item.verified ? "Terverifikasi sensor" : "Menunggu verifikasi"}</td></tr>`).join("")}</tbody></table></div>`;
  }

  function renderPiket() {
    const done = state.tasks.filter(task => task.done).length;
    const progress = state.tasks.length ? Math.round(done / state.tasks.length * 100) : 0;
    const todayInfo = jakartaPiketDay();
    const scheduleCards = WEEKDAYS.map(day => {
      const isToday = todayInfo.day === day;
      const isNext = todayInfo.weekend && day === "Senin";
      const badge = isToday ? "Hari ini" : isNext ? "Piket berikutnya" : "";
      return `<article class="piket-day${isToday ? " is-today" : ""}${isNext ? " next-duty" : ""}">
        <div class="piket-day-heading"><h3>${day}</h3>${badge ? `<span>${badge}</span>` : ""}</div>
        <ol>${CLASS_PICKET_SCHEDULE[day].map(name => `<li>${esc(name)}</li>`).join("")}</ol>
        <small>${CLASS_PICKET_SCHEDULE[day].length} petugas</small>
      </article>`;
    }).join("");
    $("#view-piket").innerHTML = `
      <div class="page-intro"><div><h2>Checklist kebersihan kelas</h2><p>${state.guestMode ? "Data tugas adalah contoh presentasi; seluruh kontrol perubahan dinonaktifkan." : "Status disimpan di ESP32 agar dapat dibaca perangkat yang terhubung ke access point yang sama."}</p></div><span class="source-label ${state.guestMode ? "demo" : state.connected ? "real" : ""}">${state.guestMode ? "CONTOH · DEMO" : state.connected ? "TERSINKRON DENGAN ESP32" : "ESP32 OFFLINE"}</span></div>
      <section class="card piket-schedule-card">
        <div class="card-title"><h2>Jadwal Piket Kelas X PPLG-3</h2><small>${todayInfo.weekend ? "Akhir pekan — jadwal piket berikutnya: Senin" : `Hari ini: ${todayInfo.day}`}</small></div>
        <div class="card-body"><div class="piket-schedule-grid">${scheduleCards}</div></div>
      </section>
      <section class="card"><div class="card-title"><h2>Tugas hari ini</h2><small>${state.tasks.length ? `${done} dari ${state.tasks.length} selesai${state.guestMode ? " · DEMO" : ""}` : "Checklist belum tersedia"}</small></div><div class="card-body">
        ${state.tasks.length ? `<div class="progress-track"><span style="width:${progress}%"></span></div><div class="checklist section-gap">${state.tasks.map(task => `<label class="check-row"><input type="checkbox" data-task="${esc(task.id)}" ${task.done ? "checked" : ""} ${!state.connected || state.guestMode ? "disabled" : ""}><span>${esc(task.title)}</span><small>${task.done ? "SELESAI" : "BELUM"}</small></label>`).join("")}</div>
          <div class="field section-gap"><label for="piket-note">Catatan kegiatan (tidak memuat data pribadi)</label><textarea id="piket-note" placeholder="Contoh: lantai sudah dipel, sampah organik dipisahkan…" ${state.guestMode ? "readonly" : ""}>${esc(state.piketNote)}</textarea></div>
          <div class="settings-actions"><button class="button button-primary" id="save-piket-note" ${!state.connected || state.guestMode ? "disabled" : ""}>Simpan catatan</button><button class="button button-outline" data-export="piket">Ekspor checklist</button></div>`
          : `<div class="empty-state">Checklist perangkat belum tersedia. Sambungkan ke SSID ECOBINSMART untuk memuat data bersama.</div>`}
      </div></section>
      <div class="grid split-grid section-gap"><section class="card"><div class="card-title"><h2>Aktivitas checklist</h2><small>${state.guestMode ? "CONTOH · DEMO" : "Data ESP32"}</small></div><div class="card-body">${state.tasks.length ? `<div class="activity-list">${state.tasks.filter(task => task.updatedAt).slice().reverse().map(task => `<div class="activity-row"><span class="activity-glyph">${task.done ? "✓" : "↻"}</span><div><p>${esc(task.title)} — ${task.done ? "selesai" : "belum selesai"}</p><time>${dateTime(task.updatedAt)}${state.guestMode ? " · DEMO" : ""}</time></div></div>`).join("") || '<div class="empty-state">Belum ada perubahan checklist.</div>'}</div>` : '<div class="empty-state">Tidak ada aktivitas perangkat.</div>'}</div></section><section class="card"><div class="card-title"><h2>Skor kondisi kelas</h2></div><div class="card-body">${ecoScoreMarkup()}</div></section></div>`;
  }

  function jakartaPiketDay() {
    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jakarta",
      weekday: "long"
    }).format(new Date());
    const dayMap = {
      Monday: "Senin",
      Tuesday: "Selasa",
      Wednesday: "Rabu",
      Thursday: "Kamis",
      Friday: "Jumat"
    };
    if (dayMap[weekday]) return { day: dayMap[weekday], weekend: false };
    return { day: "Senin", weekend: true };
  }

  function renderEducation() {
    const entries = [
      ["♻", "Sampah organik", "Sisa makanan, daun, dan bahan alami dapat diolah menjadi kompos.", ["Pisahkan dari sampah kering.", "Kurangi sisa makanan.", "Gunakan wadah kompos bila tersedia."]],
      ["▤", "Sampah anorganik", "Bahan seperti plastik, logam, dan kaca perlu dipilah sesuai kebijakan setempat.", ["Bersihkan wadah sebelum didaur ulang.", "Pilah berdasarkan jenis material.", "Hindari membakar sampah."]],
      ["↻", "Dapat didaur ulang", "Kertas bersih, kardus, botol, dan kaleng tertentu dapat masuk jalur daur ulang.", ["Jaga tetap kering dan bersih.", "Lepas bagian yang berbeda bahannya.", "Ikuti petunjuk bank sampah sekolah."]],
      ["↓", "Kurangi plastik", "Kebiasaan pakai ulang mengurangi sampah sekali pakai.", ["Bawa botol minum isi ulang.", "Gunakan kotak makan.", "Tolak sedotan dan kantong yang tidak diperlukan."]],
      ["✦", "Kelas bersih", "Rutinitas kecil membuat ruang belajar nyaman bagi seluruh kelas.", ["Selesaikan checklist bersama.", "Kembalikan alat kebersihan.", "Laporkan kondisi tempat sampah."]],
      ["0", "Zero Waste", "Utamakan menolak, mengurangi, menggunakan kembali, dan mendaur ulang.", ["Pikirkan kebutuhan sebelum membeli.", "Pilih barang tahan lama.", "Gunakan kembali sebelum membuang."]]
    ];
    $("#view-education").innerHTML = `
      <div class="page-intro"><div><h2>Belajar langkah sederhana berdampak baik</h2><p>Materi dan informasi akun tersedia di sini.</p></div></div>
      ${renderAccountCenter()}
      <div class="grid education-grid section-gap">${entries.map(([icon,title,copy,tips]) => `<article class="card edu-card"><span class="edu-icon">${icon}</span><h3>${title}</h3><p>${copy}</p><ul>${tips.map(tip => `<li>${tip}</li>`).join("")}</ul></article>`).join("")}</div>`;
  }

  function renderAccountCenter() {
    const profile = state.accountProfile;
    if (!profile) {
      return `<section class="card account-center-card section-gap" aria-labelledby="account-center-title">
        <div class="card-title"><h2 id="account-center-title">Pusat akun</h2><span class="account-status">Belum masuk</span></div>
        <div class="card-body account-empty">
          <div><strong>Informasi akun belum tersedia</strong><p>Masuk untuk melihat status akun dan membuka jadwal piket personal.</p></div>
          <button class="button button-primary" type="button" data-account-login>Masuk ke akun</button>
        </div>
      </section>`;
    }
    const roleLabels = {
      siswa: "Siswa",
      pj: "Penanggung jawab kelas",
      admin: "Administrator",
      juri: "Juri · hanya lihat"
    };
    return `<section class="card account-center-card section-gap" aria-labelledby="account-center-title">
      <div class="card-title"><h2 id="account-center-title">Pusat akun</h2><span class="account-status is-active">Akun aktif</span></div>
      <div class="card-body">
        <div class="account-details">
          <div><small>Nama akun</small><strong>${esc(profile.display_name || "Nama belum tersedia")}</strong></div>
          <div><small>Peran</small><strong>${esc(roleLabels[profile.role] || "Pengguna")}</strong></div>
          <div><small>Akses E-Piket</small><strong>${profile.roster_member_id ? "Nama roster terhubung" : "Belum dipasangkan ke roster"}</strong></div>
        </div>
        <div class="toolbar account-actions">
          <button class="button button-primary" type="button" data-goto="piket">Buka jadwal piket</button>
          <button class="button button-outline" type="button" data-account-logout>Keluar akun</button>
        </div>
      </div>
    </section>`;
  }

  function renderNotifications() {
    const items = state.notifications.slice().reverse();
    $("#view-notifications").innerHTML = `    <div class="page-intro"><div><h2>Pusat notifikasi</h2><p>${state.guestMode ? "Contoh notifikasi untuk demonstrasi; tidak berasal dari kejadian sensor nyata." : "Pemberitahuan E-Piket dan sistem ditampilkan berdasarkan aktivitas akun."}</p></div><button class="button button-outline" id="read-all-notifications" ${state.guestMode ? "disabled" : ""}>Tandai semua dibaca</button></div><section class="card">${items.length ? items.map(item => `<div class="notice-row ${item.read ? "" : "unread"}"><div><b>${esc(item.title && item.title !== item.type ? item.title : notificationTitle(item.type))}</b><p>${esc(item.message || "")}</p><time>${dateTime(item.timestamp)}${item.source === "supabase" ? " · AKTIVITAS AKUN" : state.guestMode ? " · DEMO" : ""}</time></div><button class="button button-outline" data-read="${esc(item.id)}" ${item.read || state.guestMode ? "disabled" : ""}>${item.read ? "Dibaca" : "Tandai dibaca"}</button></div>`).join("") : `<div class="empty-state">Belum ada pemberitahuan.</div>`}</section>`;
  }

  function notificationTitle(type) {
    return ({ near_full: "Tempat sampah hampir penuh", full: "Tempat sampah penuh", sensor_error: "Sensor tidak terdeteksi", disconnected: "ESP32 terputus", collection: "Pengosongan tercatat", piket: "Tugas piket berubah" })[type] || "Aktivitas ECOBINSMART";
  }

  function renderSettings() {
    const settings = state.settings;
    const sensor = state.sensor || state.firebaseSensor;
    const deviceWritable = state.connected && !isReadOnly();
    $("#view-settings").innerHTML = `
      <div class="page-intro"><div><h2>Konfigurasi dan diagnostik perangkat</h2><p>${isReadOnly() ? "Akun ini hanya dapat melihat; kontrol perubahan sengaja dinonaktifkan." : "Pengaturan sensor/alarm disimpan pada ESP32. Preferensi demo hanya disimpan pada browser ini."}</p></div><span class="source-label ${isReadOnly() ? "demo" : state.connected ? "real" : ""}">${isReadOnly() ? "READ-ONLY" : state.connected ? "KONFIGURASI ESP32" : "HANYA TAMPILAN"}</span></div>
      <div class="grid settings-columns">
        <section class="card"><div class="card-title"><h2>Kalibrasi HC-SR04</h2><small>Sensor: cm</small></div><div class="card-body">
          <div class="settings-form">
            <div class="inline-fields"><div class="field"><label for="empty-distance">Jarak saat kosong (cm)</label><input id="empty-distance" type="number" min="2" max="400" step="0.1" value="${esc(settings.emptyDistance)}" ${!deviceWritable ? "disabled" : ""}></div><div class="field"><label for="full-distance">Jarak batas maksimal (cm)</label><input id="full-distance" type="number" min="2" max="400" step="0.1" value="${esc(settings.fullDistance)}" ${!deviceWritable ? "disabled" : ""}></div></div>
            <div class="field"><label for="preview-distance">Preview jarak (cm)</label><input id="preview-distance" type="number" min="0" max="400" step="0.1" placeholder="Masukkan jarak untuk preview"></div>
            <div class="metric-line"><span>Persentase perkiraan</span><b id="calibration-preview">—</b></div>
            <button class="button button-primary" id="save-calibration" ${!deviceWritable ? "disabled" : ""}>Simpan kalibrasi ke ESP32</button>
          </div>
        </div></section>
        <section class="card"><div class="card-title"><h2>Smart Audio Alert</h2><small>Buzzer dikendalikan ESP32</small></div><div class="card-body settings-form">
          <label class="check-row"><input type="checkbox" id="alarm-enabled" ${settings.alarmEnabled ? "checked" : ""} ${!deviceWritable ? "disabled" : ""}><span>Alarm aktif</span><small>${settings.alarmEnabled ? "ENABLED" : "DISABLED"}</small></label>
          <div class="inline-fields"><div class="field"><label for="near-threshold">Batas hampir penuh (%)</label><input id="near-threshold" type="number" min="50" max="94" value="${esc(settings.nearThreshold)}" ${!deviceWritable ? "disabled" : ""}></div><div class="field"><label for="full-threshold">Batas penuh (%)</label><input id="full-threshold" type="number" min="80" max="100" value="${esc(settings.fullThreshold)}" ${!deviceWritable ? "disabled" : ""}></div></div>
          <div class="inline-fields"><div class="field"><label for="alarm-pattern">Pola alarm</label><select id="alarm-pattern" ${!deviceWritable ? "disabled" : ""}><option value="intermittent" ${settings.alarmPattern === "intermittent" ? "selected" : ""}>Beep berkala</option><option value="double" ${settings.alarmPattern === "double" ? "selected" : ""}>Dua beep berkala</option></select></div><div class="field"><label for="alarm-cooldown">Cooldown (detik)</label><input id="alarm-cooldown" type="number" min="10" max="600" value="${esc(settings.alarmCooldown)}" ${!deviceWritable ? "disabled" : ""}></div></div>
          <div class="toolbar"><button class="button button-primary" id="save-alarm" ${!deviceWritable ? "disabled" : ""}>Simpan alarm</button><button class="button button-outline" id="test-buzzer" ${!deviceWritable ? "disabled" : ""}>Test buzzer</button></div>
        </div></section>
        <section class="card"><div class="card-title"><h2>Sensor Diagnostics</h2><small>Nilai aktual</small></div><div class="card-body"><div class="diagnostic-grid">
          ${diagnostic("Status ESP32", state.connected ? "CONNECTED · 192.168.4.1" : state.firebaseOnline ? "ONLINE · FIREBASE" : "SENSOR OFFLINE")}
          ${diagnostic("HC-SR04", sensor && sensor.sensorConnected ? "TERDETEKSI" : "TIDAK TERDETEKSI")}
          ${diagnostic("Jarak terbaru", sensor ? numOrDash(sensor.distance, " cm") : "—")}
          ${diagnostic("Pembacaan gagal", sensor ? String(sensor.failedReadings ?? "—") : "—")}
          ${diagnostic("Buzzer", state.connected ? (settings.alarmEnabled ? "SIAP" : "NONAKTIF") : "Tidak tersedia dari Firebase")}
          ${diagnostic("Waktu pembaruan", sensor ? dateTime(sensor.timestamp) : "—")}
        </div>${state.error && state.connected ? `<p class="error-copy">${esc(state.error)}</p>` : ""}</div></section>
        <section class="card"><div class="card-title"><h2>Perangkat & penyimpanan</h2></div><div class="card-body">
          <div class="metric-line"><span>Model</span><b>ESP32-C3 SuperMini</b></div><div class="metric-line"><span>Access point</span><b>ECOBINSMART</b></div><div class="metric-line"><span>Alamat dashboard</span><b>http://192.168.4.1</b></div><div class="metric-line"><span>Data histori</span><b>Buffer RAM ESP32</b></div><div class="metric-line"><span>Penyimpanan konfigurasi</span><b>${state.storageStatus === "littlefs" ? "LittleFS siap" : state.storageStatus === "volatile" ? "VOLATILE · LittleFS tidak tersedia" : "Tidak diketahui"}</b></div>
          <p class="field-note">Histori sensor sementara di RAM dapat hilang saat restart. LittleFS menyimpan konfigurasi dan log pengosongan terbatas. Flash ESP32-C3 terbatas; bukan database jangka panjang.</p>
          <button class="button button-danger section-gap" id="reset-settings" ${!deviceWritable ? "disabled" : ""}>Reset konfigurasi perangkat</button>
        </div></section>
      </div>
      <div class="toolbar section-gap"><button class="button button-outline" data-export="notifications">Ekspor notifikasi CSV</button><button class="button button-outline" data-export="piket">Ekspor aktivitas piket CSV</button></div>`;
    bindSettings();
  }

  function diagnostic(label, value) {
    return `<div class="diagnostic"><small>${esc(label)}</small><b>${esc(value)}</b></div>`;
  }

  function bindSettings() {
    const preview = () => {
      const distance = safeNumber($("#preview-distance").value);
      const empty = safeNumber($("#empty-distance").value || state.settings.emptyDistance);
      const full = safeNumber($("#full-distance").value || state.settings.fullDistance);
      const target = $("#calibration-preview");
      if (distance == null || empty == null || full == null || empty <= full) {
        target.textContent = distance == null ? "—" : "Kalibrasi tidak valid";
        return;
      }
      target.textContent = clamp((empty - distance) / (empty - full) * 100) + "% (estimasi)";
    };
    ["#preview-distance", "#empty-distance", "#full-distance"].forEach(selector => $(selector)?.addEventListener("input", preview));
    $("#save-calibration")?.addEventListener("click", async () => {
      const emptyDistance = safeNumber($("#empty-distance").value);
      const fullDistance = safeNumber($("#full-distance").value);
      if (emptyDistance == null || fullDistance == null || emptyDistance <= fullDistance) return toast("Jarak kosong harus lebih besar dari jarak penuh.");
      await postSettings({ emptyDistance, fullDistance });
    });
    $("#save-alarm")?.addEventListener("click", async () => {
      const nearThreshold = safeNumber($("#near-threshold").value);
      const fullThreshold = safeNumber($("#full-threshold").value);
      const alarmCooldown = safeNumber($("#alarm-cooldown").value);
      if (nearThreshold == null || fullThreshold == null || nearThreshold >= fullThreshold || alarmCooldown < 10) return toast("Batas kapasitas atau cooldown tidak valid.");
      await postSettings({
        alarmEnabled: $("#alarm-enabled").checked,
        nearThreshold, fullThreshold, alarmCooldown,
        alarmPattern: $("#alarm-pattern").value
      });
    });
    $("#alarm-enabled")?.addEventListener("change", async event => {
      if (!state.connected) return;
      try {
        await api("/api/alarm/enable", { method: "POST", body: { enabled: event.target.checked } });
        toast("Pengaturan alarm perangkat diperbarui.");
        await refreshDevice();
      } catch (error) { toast("Gagal mengubah alarm: " + error.message); }
    });
    $("#test-buzzer")?.addEventListener("click", async () => {
      try { await api("/api/alarm/test", { method: "POST", body: {} }); toast("Perintah test buzzer dikirim ke ESP32."); }
      catch (error) { toast("Test buzzer gagal: " + error.message); }
    });
    $("#reset-settings")?.addEventListener("click", () => confirmDialog("Reset konfigurasi perangkat?", "Kalibrasi dan pengaturan alarm akan dikembalikan ke nilai awal ESP32.", async () => {
      try { await api("/api/settings/reset", { method: "POST", body: {} }); toast("Konfigurasi ESP32 direset."); await refreshDevice(); }
      catch (error) { toast("Reset gagal: " + error.message); }
    }, "Reset"));
  }

  async function postSettings(settings) {
    try {
      await api("/api/settings", { method: "POST", body: settings });
      toast("Pengaturan berhasil disimpan ke ESP32.");
      await refreshDevice();
    } catch (error) {
      toast("Pengaturan gagal disimpan: " + error.message);
    }
  }

  function numOrDash(value, suffix = "") {
    const num = safeNumber(value);
    return num == null ? "—" : num.toFixed(1) + suffix;
  }

  function bindGlobalEvents() {
    $$(".nav-link,.bottom-nav [data-page]").forEach(button => button.addEventListener("click", () => setPage(button.dataset.page)));
    $("#theme-toggle")?.addEventListener("click", toggleTheme);
    $("#notification-shortcut").addEventListener("click", () => setPage("notifications"));
    $("#menu-button").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
    $("#retry-connection").addEventListener("click", () => {
      if (window.EcoSensor) window.EcoSensor.pollSensor();
      else refreshDevice();
    });
    $("#modal-cancel").addEventListener("click", () => { $("#modal-layer").hidden = true; });
    $("#modal-layer").addEventListener("click", event => { if (event.target === $("#modal-layer")) $("#modal-layer").hidden = true; });
    $("#demo-toggle").addEventListener("click", () => {
      state.demoModeChosen = true;
      state.demo = !state.demo;
      if (state.guestMode) {
        if (state.demo) loadGuestDemoData();
        else clearGuestDemoData();
      }
      toast(state.demo
        ? "DEMO MODE aktif. Nilai simulasi hanya berlaku di browser ini."
        : state.firebaseOnline
          ? "Mode Live aktif. Menampilkan sensor asli."
          : "Mode Live aktif. Menunggu data sensor asli.");
      savePreferences(); render();
    });
    const logout = async () => {
      try {
        const { error } = await window.EcoSupabase.signOut();
        if (error) throw error;
        window.EcoPiket?.stop();
        state.userRole = null;
        state.accountProfile = null;
        showAuthLogin();
        if (state.page === "education") renderEducation();
        connectionHeader();
      } catch (error) {
        toast("Gagal keluar: " + friendlyAuthError(error));
      }
    };
    $("#account-logout").addEventListener("click", logout);
    $("#sidebar-logout").addEventListener("click", logout);
    window.addEventListener("hashchange", () => {
      const page = location.hash.slice(1);
      if (pageNames[page] && state.page !== page) setPage(page);
    });
    document.addEventListener("click", event => {
      const goto = event.target.closest("[data-goto]");
      if (goto) setPage(goto.dataset.goto);
      if (event.target.closest("[data-account-login]")) {
        if (state.guestMode || state.liveOnlyMode) leaveGuestDemo();
        else showAuthLogin();
      }
      if (event.target.closest("[data-account-logout]")) logout();
      const exportButton = event.target.closest("[data-export]");
      if (exportButton) exportCsv(exportButton.dataset.export);
      const taskCheckbox = event.target.closest("[data-task]");
      if (taskCheckbox) updateTask(taskCheckbox.dataset.task, taskCheckbox.checked);
      const readButton = event.target.closest("[data-read]");
      if (readButton) markRead(readButton.dataset.read);
      if (event.target.id === "read-all-notifications") markAllRead();
    });
    document.addEventListener("input", event => {
      if (event.target.id !== "demo-slider") return;
      state.demoModeChosen = true;
      state.demoPercent = clamp(event.target.value);
      savePreferences();
      const currentValue = $("#demo-value");
      if (currentValue) currentValue.textContent = state.demoPercent + "%";
      const ring = $("#view-dashboard .ring");
      if (ring) {
        ring.style.setProperty("--percent", state.demoPercent);
        ring.style.setProperty("--ring-color", statusColor(statusOf(state.demoPercent).css));
      }
      const ringValue = $("#view-dashboard .ring-center strong");
      if (ringValue) ringValue.textContent = state.demoPercent + "%";
      const statValue = $$("#view-dashboard .stat-card .stat-value")[0];
      if (statValue) statValue.textContent = state.demoPercent + "%";
      const tag = $("#view-dashboard .capacity-meta .status-tag");
      if (tag) {
        const status = statusOf(state.demoPercent);
        tag.className = "status-tag " + status.css;
        tag.textContent = status.label;
        const statFoot = $$("#view-dashboard .stat-card .stat-foot")[0];
        if (statFoot) statFoot.textContent = status.label;
        const capacityLine = $$("#view-dashboard .capacity-meta .metric-line")[3];
        if (capacityLine) capacityLine.querySelector("b").textContent = status.label;
      }
    });
    document.addEventListener("focusout", () => {
      setTimeout(() => {
        const active = document.activeElement;
        if (!active || !active.matches("input:not([type=checkbox]), textarea, select")) render();
      }, 0);
    });
  }

  async function updateTask(id, done) {
    if (isReadOnly()) return toast("Mode read-only tidak dapat menyimpan perubahan.");
    const task = state.tasks.find(item => item.id === id);
    if (!task || !state.connected) return toast("Checklist hanya dapat disimpan saat ESP32 terhubung.");
    try {
      await api("/api/piket", { method: "POST", body: { id, done } });
      toast("Checklist diperbarui pada ESP32.");
      await refreshDevice();
    } catch (error) { toast("Checklist gagal diperbarui: " + error.message); }
  }

  async function savePiketNote() {
    if (isReadOnly()) return toast("Mode read-only tidak dapat menyimpan perubahan.");
    const note = $("#piket-note")?.value.trim();
    if (!note) return toast("Isi catatan kegiatan terlebih dahulu.");
    try {
      await api("/api/piket", { method: "POST", body: { note } });
      toast("Catatan piket disimpan di ESP32.");
      await refreshDevice();
    } catch (error) { toast("Catatan gagal disimpan: " + error.message); }
  }

  async function markRead(id) {
    if (isReadOnly()) return toast("Mode read-only tidak dapat menyimpan perubahan.");
    try {
      const supabaseItem = state.notifications.find(item => item.id === id && item.source === "supabase");
      if (supabaseItem && window.EcoSupabase?.client) {
        const { error } = await window.EcoSupabase.client
          .from("notifications")
          .update({ read_at: new Date().toISOString() })
          .eq("id", id);
        if (error) throw error;
        supabaseItem.read = true;
        connectionHeader();
        renderNotifications();
        return;
      }
      await api("/api/notifications/read", { method: "POST", body: { id: Number(id) } });
      await refreshDevice();
    } catch (error) { toast("Status notifikasi gagal diperbarui: " + error.message); }
  }

  async function markAllRead() {
    const unread = state.notifications.filter(notice => !notice.read);
    for (const item of unread) await markRead(item.id);
  }

  async function emptyCollection() {
    if (isReadOnly()) return toast("Mode read-only tidak dapat menyimpan perubahan.");
    confirmDialog("Konfirmasi pengosongan", "Catatan akan dikirim ke ESP32. Pengosongan hanya dianggap terverifikasi jika sensor mengukur kapasitas setelahnya di bawah batas.", async () => {
      try {
        const result = await api("/api/trash/empty", { method: "POST", body: {} });
        toast(result.message || "Catatan pengosongan diterima; menunggu verifikasi sensor.");
        await refreshDevice();
      } catch (error) { toast("Permintaan pengosongan ditolak: " + error.message); }
    }, "Catat pengosongan");
  }

  function exportCsv(kind) {
    let rows = [];
    const source = state.guestMode && !state.firebaseOnline ? "DEMO_SAMPLE" : state.firebaseOnline ? "FIREBASE_SENSOR" : "ESP32_SENSOR";
    if (kind === "history") rows = [["timestamp", "distance_cm", "fill_percentage", "source"], ...chartSamples().map(item => [item.timestamp, item.distance, item.fillPercentage, source])];
    else if (kind === "collections") rows = [["timestamp", "capacity_before", "capacity_after", "verified", "source"], ...state.collections.map(item => [item.timestamp, item.before, item.after, item.verified, state.guestMode ? "DEMO_SAMPLE" : "ESP32"])];
    else if (kind === "piket") rows = [["id", "task", "done", "updated_at", "note", "source"], ...state.tasks.map((task, index) => [task.id, task.title, task.done, task.updatedAt || "", index === 0 ? state.piketNote : "", state.guestMode ? "DEMO_SAMPLE" : "ESP32"])];
    else if (kind === "notifications") rows = [["timestamp", "type", "title", "message", "read", "source"], ...state.notifications.map(item => [item.timestamp, item.type, item.title || "", item.message || "", item.read, state.guestMode ? "DEMO_SAMPLE" : "ESP32"])];
    else rows = [
      ["dataset", "timestamp", "value_a", "value_b", "source"],
      ...chartSamples().map(item => ["sensor", item.timestamp, item.distance, item.fillPercentage, source]),
      ...state.collections.map(item => ["collection", item.timestamp, item.before, item.after, state.guestMode ? "DEMO_SAMPLE" : item.verified ? "VERIFIED" : "PENDING"]),
      ...state.tasks.map(task => ["piket", task.updatedAt || "", task.title, task.done, state.guestMode ? "DEMO_SAMPLE" : "ESP32"]),
      ...state.notifications.map(item => ["notification", item.timestamp, item.type, item.message, item.read, state.guestMode ? "DEMO_SAMPLE" : "ESP32"])
    ];
    if (rows.length === 1) return toast("Belum ada data untuk diekspor.");
    const csv = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = `ecobinsmart-${kind}-${new Date().toISOString().slice(0, 10)}.csv`; anchor.click();
    URL.revokeObjectURL(url);
  }

  function csvCell(value) {
    const text = String(value == null ? "" : value);
    return `"${text.replace(/"/g, '""')}"`;
  }

  function bindPageActions() {
    $("#view-piket").addEventListener("click", event => {
      if (event.target.id === "save-piket-note") savePiketNote();
    });
    $("#view-analytics").addEventListener("click", event => {
      if (event.target.id === "record-empty") emptyCollection();
    });
  }

  function insertCollectionButton() {
    const section = $("#view-analytics");
    if (!section || !section.classList.contains("active")) return;
    const title = $$(".card-title", section).find(element => element.textContent.includes("Riwayat pengosongan"));
    if (!title || $("#record-empty", title)) return;
    const button = document.createElement("button");
    button.id = "record-empty"; button.className = "button button-primary"; button.textContent = "Sampah Sudah Dikosongkan";
    button.disabled = !state.connected || isReadOnly();
    title.appendChild(button);
  }

  function loadGuestDemoData() {
    const now = Date.now();
    const fills = [24, 28, 31, 29, 34, 37, 42, 39, 45, 49, 53, 58, 61, 56, 63, 68];
    state.history = fills.map((fillPercentage, index) => ({
      timestamp: now - (fills.length - index - 1) * 15 * 60 * 1000,
      distance: Number((30 - fillPercentage * 0.25).toFixed(1)),
      fillPercentage
    }));
    state.collections = [
      { timestamp: now - 7 * 60 * 60 * 1000, before: 91, after: 12, verified: true },
      { timestamp: now - 24 * 60 * 60 * 1000, before: 86, after: 9, verified: true }
    ];
    state.tasks = [
      { id: "demo-sweep", title: "Menyapu lantai", done: true, updatedAt: now - 55 * 60 * 1000 },
      { id: "demo-mop", title: "Mengepel lantai", done: true, updatedAt: now - 45 * 60 * 1000 },
      { id: "demo-board", title: "Membersihkan papan tulis", done: true, updatedAt: now - 35 * 60 * 1000 },
      { id: "demo-desks", title: "Merapikan meja dan kursi", done: false, updatedAt: now - 20 * 60 * 1000 },
      { id: "demo-bin", title: "Mengosongkan tempat sampah", done: false, updatedAt: 0 }
    ];
    state.notifications = [
      { id: "demo-notice-1", type: "near_full", title: "Kapasitas mendekati batas", message: "Contoh notifikasi demonstrasi; bukan kejadian sensor nyata.", timestamp: now - 40 * 60 * 1000, read: false },
      { id: "demo-notice-2", type: "piket", title: "Checklist piket diperbarui", message: "Contoh aktivitas demonstrasi.", timestamp: now - 55 * 60 * 1000, read: false },
      { id: "demo-notice-3", type: "collection", title: "Pengosongan tercatat", message: "Contoh log; bukan catatan pengosongan perangkat.", timestamp: now - 7 * 60 * 60 * 1000, read: true }
    ];
    state.piketNote = "Contoh demo: meja sudah dirapikan.";
    state.demoPercent = fills[fills.length - 1];
  }

  function clearGuestDemoData() {
    state.history = [];
    state.collections = [];
    state.tasks = [];
    state.notifications = [];
    state.piketNote = "";
  }

  function enterGuestDemo() {
    window.EcoPiket?.stop();
    state.guestMode = true;
    state.liveOnlyMode = false;
    if (!state.demoModeChosen) state.demo = !state.firebaseOnline;
    state.connected = false;
    if (state.demo) loadGuestDemoData();
    else clearGuestDemoData();
    $("#auth-layer").hidden = true;
    $("#guest-banner").hidden = false;
    setPage("dashboard");
  }

  function enterGuestLive() {
    window.EcoPiket?.stop();
    state.guestMode = true;
    state.liveOnlyMode = true;
    state.connected = false;
    if (state.demo) loadGuestDemoData();
    else clearGuestDemoData();
    $("#auth-layer").hidden = true;
    setPage("dashboard");
  }

  function leaveGuestDemo() {
    state.guestMode = false;
    state.liveOnlyMode = false;
    state.tasks = [];
    state.notifications = [];
    state.history = [];
    state.collections = [];
    state.piketNote = "";
    $("#guest-banner").hidden = true;
    history.replaceState(null, "", location.pathname + location.hash);
    if (window.EcoSupabase && window.EcoSupabase.status === "ready") {
      window.location.reload();
      return;
    }
    if (!state.demoModeChosen) state.demo = !state.firebaseOnline;
    render();
  }

  async function initSupabaseAuthGuard() {
    if (!window.EcoSupabase || window.EcoSupabase.status !== "ready") {
      return;
    }
    const checkSession = async () => {
      try {
        const session = await window.EcoSupabase.getSession();
        if (!session) {
          window.EcoPiket?.stop();
          state.userRole = null;
          state.accountProfile = null;
          showAuthLogin();
          if (state.page === "education") renderEducation();
          connectionHeader();
          return;
        }
        const profile = await window.EcoSupabase.getProfile();
        if (!profile) {
          window.EcoPiket?.stop();
          state.userRole = null;
          state.accountProfile = null;
          showAuthStatus("Profil belum tersedia", "Jalankan migrasi Supabase dan profil akun agar akses dapat divalidasi.");
          if (state.page === "education") renderEducation();
          connectionHeader();
          return;
        }
        if (profile.status !== "active") {
          window.EcoPiket?.stop();
          state.userRole = null;
          state.accountProfile = null;
          showAuthStatus("Menunggu persetujuan admin", "Akun belum dapat mengakses data kelas sampai admin mengaktifkan akun dan memasangkan nama roster.");
          if (state.page === "education") renderEducation();
          connectionHeader();
          return;
        }
        if (profile.must_change_password) {
          window.EcoPiket?.stop();
          state.userRole = null;
          state.accountProfile = null;
          showAuthPasswordChange(profile.display_name);
          if (state.page === "education") renderEducation();
          connectionHeader();
          return;
        }
        hideAuth();
        state.userRole = profile.role;
        state.accountProfile = profile;
        state.demo = false;
        state.demoModeChosen = true;
        savePreferences();
        applyRoleVisibility(profile.role);
        connectionHeader();
        window.EcoPiket?.start(profile);
        loadSupabaseActivity(profile);
        if (state.page === "education") renderEducation();
      } catch (error) {
        window.EcoPiket?.stop();
        state.userRole = null;
        state.accountProfile = null;
        showAuthStatus("Autentikasi belum siap", "Migrasi atau koneksi Supabase belum berhasil. Jangan menganggap akses ini aktif.");
        if (state.page === "education") renderEducation();
        connectionHeader();
        console.warn("[ECOBINSMART V4] Pemeriksaan profil gagal:", error.message);
      }
    };

    await checkSession();
    window.addEventListener("ecobinsmart-auth", checkSession);
  }

  function showAuthLogin() {
    $("#auth-layer").hidden = false;
    $("#auth-login-view").hidden = false;
    $("#auth-signup-view").hidden = true;
    $("#auth-signup-success").hidden = true;
    $("#auth-password-change-view").hidden = true;
    $("#auth-status-view").hidden = true;
    $("#auth-error").hidden = true;
    $("#auth-signup-error").hidden = true;
    $("#auth-signup-password").value = "";
    $("#auth-signup-confirm").value = "";
  }

  function friendlyAuthError(error) {
    const message = String(error && error.message || error || "");
    if (!navigator.onLine || /failed to fetch|network request failed|fetch failed|load failed/i.test(message)) {
      return "Tidak ada koneksi. Periksa internet lalu coba lagi.";
    }
    if (/jwt expired|invalid refresh token|session.*expired/i.test(message)) {
      return "Sesi habis. Masuk kembali untuk melanjutkan.";
    }
    return message || "Permintaan gagal. Coba lagi.";
  }

  function showAuthSignup() {
    $("#auth-login-view").hidden = true;
    $("#auth-signup-view").hidden = false;
    $("#auth-signup-success").hidden = true;
    $("#auth-status-view").hidden = true;
    $("#auth-signup-error").hidden = true;
    $("#auth-signup-name").focus();
  }

  function showAuthSignupSuccess(copy) {
    $("#auth-login-view").hidden = true;
    $("#auth-signup-view").hidden = true;
    $("#auth-signup-success").hidden = false;
    $("#auth-status-view").hidden = true;
    $("#auth-signup-success-copy").textContent = copy;
    $("#auth-signup-password").value = "";
    $("#auth-signup-confirm").value = "";
  }

  function showAuthPasswordChange(displayName) {
    $("#auth-layer").hidden = false;
    $("#auth-login-view").hidden = true;
    $("#auth-signup-view").hidden = true;
    $("#auth-signup-success").hidden = true;
    $("#auth-password-change-view").hidden = false;
    $("#auth-status-view").hidden = true;
    $("#auth-password-change-copy").textContent =
      `${displayName ? `Halo, ${displayName}. ` : ""}Password awal dipakai bersama. Buat password pribadi minimal 10 karakter sebelum masuk.`;
    $("#auth-password-change-error").hidden = true;
    $("#auth-new-password").value = "";
    $("#auth-confirm-new-password").value = "";
    $("#auth-new-password").focus();
  }

  function showAuthStatus(title, copy) {
    $("#auth-layer").hidden = false;
    $("#auth-login-view").hidden = true;
    $("#auth-signup-view").hidden = true;
    $("#auth-signup-success").hidden = true;
    $("#auth-password-change-view").hidden = true;
    $("#auth-status-view").hidden = false;
    $("#auth-status-title").textContent = title;
    $("#auth-status-copy").textContent = copy;
    $("#auth-signup-password").value = "";
    $("#auth-signup-confirm").value = "";
  }

  function hideAuth() {
    $("#auth-layer").hidden = true;
  }

  async function loadSupabaseActivity(profile) {
    if (!window.EcoSupabase || window.EcoSupabase.status !== "ready") return;
    const db = window.EcoSupabase.client;
    try {
      const [notificationsResult, announcementsResult] = await Promise.all([
        db.from("notifications")
          .select("id,title,message,type,read_at,created_at")
          .eq("user_id", profile.id)
          .order("created_at", { ascending: false })
          .limit(100),
        db.from("school_announcements")
          .select("id,title,body,category,status,published_at")
          .eq("status", "active")
          .order("published_at", { ascending: false })
          .limit(20)
      ]);
      if (!notificationsResult.error) {
        const supabaseItems = (notificationsResult.data || []).map(item => ({
          id: item.id,
          type: item.type,
          title: item.title,
          message: item.message,
          timestamp: item.created_at,
          read: Boolean(item.read_at),
          source: "supabase"
        }));
        const localItems = state.notifications.filter(item => item.source !== "supabase");
        state.notifications = [...localItems, ...supabaseItems];
      }
      if (!announcementsResult.error) {
        state.announcements = announcementsResult.data || [];
      }
      connectionHeader();
      if (state.page === "dashboard") renderDashboard();
      if (state.page === "notifications") renderNotifications();
    } catch (error) {
      console.warn("[ECOBINSMART] Aktivitas akun tidak dapat dimuat:", error.message);
    }
  }

  function applyRoleVisibility(role) {
    const restricted = role === "siswa" ? ["analytics", "settings"] : [];
    $$(".nav-link,.bottom-nav [data-page]").forEach(button => {
      button.hidden = restricted.includes(button.dataset.page);
    });
    if (restricted.includes(state.page)) setPage("dashboard");
  }

  function bindSupabaseAuthEvents() {
    $$("[data-enter-demo]").forEach(button => button.addEventListener("click", enterGuestDemo));
    $("#exit-guest-demo")?.addEventListener("click", leaveGuestDemo);
    $("#auth-show-signup")?.addEventListener("click", showAuthSignup);
    $("#auth-back-to-login")?.addEventListener("click", () => {
      $("#auth-email").value = $("#auth-signup-email").value.trim();
      showAuthLogin();
      $("#auth-email").focus();
    });
    $("#auth-signup-done")?.addEventListener("click", () => {
      $("#auth-email").value = $("#auth-signup-email").value.trim();
      showAuthLogin();
      $("#auth-email").focus();
    });
    $("#auth-signup-form")?.addEventListener("submit", async event => {
      event.preventDefault();
      const name = $("#auth-signup-name").value.trim();
      const email = $("#auth-signup-email").value.trim();
      const password = $("#auth-signup-password").value;
      const confirmation = $("#auth-signup-confirm").value;
      const errorBox = $("#auth-signup-error");
      const submit = $("#auth-signup-submit");
      errorBox.hidden = true;
      if (password !== confirmation) {
        errorBox.textContent = "Konfirmasi password tidak sama.";
        errorBox.hidden = false;
        $("#auth-signup-confirm").focus();
        return;
      }
      if (!name || name.length > 80) {
        errorBox.textContent = "Nama wajib diisi dan maksimal 80 karakter.";
        errorBox.hidden = false;
        $("#auth-signup-name").focus();
        return;
      }
      submit.disabled = true;
      submit.textContent = "Membuat akun...";
      try {
        const { data, error } = await window.EcoSupabase.signUp(email, password, name);
        if (error) throw error;
        if (data.session) {
          showAuthStatus(
            "Akun dibuat, menunggu persetujuan",
            "Akun berhasil dibuat. Akses kelas tetap terkunci sampai admin menyetujui dan memasangkan nama roster."
          );
        } else {
          showAuthSignupSuccess(
            "Jika email dapat didaftarkan, tautan konfirmasi akan dikirim. Setelah konfirmasi, masuk kembali. Akun tetap menunggu persetujuan admin dan pemasangan nama roster."
          );
        }
      } catch (error) {
        const duplicate = /already registered|already been registered/i.test(error.message || "");
        const detail = friendlyAuthError(error);
        errorBox.textContent = duplicate
          ? "Jika email dapat didaftarkan, instruksi akan dikirim. Coba masuk atau gunakan fitur lupa password."
          : `Pendaftaran gagal: ${detail}`;
        errorBox.hidden = false;
      } finally {
        submit.disabled = false;
        submit.textContent = "Buat akun";
      }
    });
    $("#auth-login-form")?.addEventListener("submit", async event => {
      event.preventDefault();
      const nis = $("#auth-email").value.trim();
      const password = $("#auth-password").value;
      const errorBox = $("#auth-error");
      const submit = $("#auth-submit");
      errorBox.hidden = true;
      submit.disabled = true;
      submit.textContent = "Memeriksa...";
      try {
        const { error } = await window.EcoSupabase.signInNis(nis, password);
        if (error) throw error;
      } catch (error) {
        const detail = friendlyAuthError(error);
        errorBox.textContent = detail === "Tidak ada koneksi. Periksa internet lalu coba lagi."
          ? detail
          : /jwt expired|invalid refresh token|session.*expired/i.test(String(error && error.message || ""))
            ? detail
            : "NIS atau password salah";
        errorBox.hidden = false;
      } finally {
        submit.disabled = false;
        submit.textContent = "Masuk";
      }
    });
    $("#auth-reset-password")?.addEventListener("click", () => {
      toast("Untuk reset password, hubungi admin ECOBINSMART. Akun siswa menggunakan NIS, bukan email.");
    });
    $("#auth-password-change-form")?.addEventListener("submit", async event => {
      event.preventDefault();
      const password = $("#auth-new-password").value;
      const confirmation = $("#auth-confirm-new-password").value;
      const errorBox = $("#auth-password-change-error");
      const submit = $("#auth-password-change-submit");
      errorBox.hidden = true;
      if (password.length < 10) {
        errorBox.textContent = "Password baru minimal 10 karakter.";
        errorBox.hidden = false;
        return;
      }
      if (password !== confirmation) {
        errorBox.textContent = "Konfirmasi password tidak sama.";
        errorBox.hidden = false;
        $("#auth-confirm-new-password").focus();
        return;
      }
      submit.disabled = true;
      submit.textContent = "Menyimpan...";
      try {
        const { error } = await window.EcoSupabase.changePassword(password);
        if (error) throw error;
        $("#auth-password-change-form").reset();
        toast("Password berhasil diganti. Selamat datang di ECOBINSMART!");
      } catch (error) {
        errorBox.textContent = "Gagal mengganti password: " + friendlyAuthError(error);
        errorBox.hidden = false;
      } finally {
        submit.disabled = false;
        submit.textContent = "Simpan password baru";
      }
    });
    $("#auth-password-change-logout")?.addEventListener("click", async () => {
      const { error } = await window.EcoSupabase.signOut();
      if (error) toast("Gagal keluar: " + friendlyAuthError(error));
      else showAuthLogin();
    });
    $("#auth-logout")?.addEventListener("click", async () => {
      try {
        const { error } = await window.EcoSupabase.signOut();
        if (error) throw error;
        state.userRole = null;
        state.accountProfile = null;
        showAuthLogin();
      } catch (error) {
        toast("Gagal keluar: " + friendlyAuthError(error));
      }
    });
  }

  function start() {
    const mode = new URLSearchParams(location.search).get("mode");
    state.liveOnlyMode = mode === "live";
    loadPreferences();
    if (state.liveOnlyMode) {
      state.demo = false;
      state.demoModeChosen = true;
    }
    applySavedTheme();
    bindSupabaseAuthEvents();
    const guestLaunch = mode === "demo" || state.liveOnlyMode;
    if (guestLaunch && "serviceWorker" in navigator) {
      const appScope = new URL("./", location.href).href;
      navigator.serviceWorker.getRegistrations()
        .then(registrations => Promise.all(
          registrations.filter(registration => registration.scope === appScope)
            .map(registration => registration.unregister())
        ))
        .then(() => {
          if (navigator.serviceWorker.controller) window.location.reload();
        })
        .catch(error => console.warn("Service worker lama tidak dapat dilepas dari demo juri.", error));
    }
    if ("serviceWorker" in navigator && !guestLaunch) {
      navigator.serviceWorker.register("./sw.js").catch(error =>
        console.warn("Service worker ECOBINSMART tidak dapat aktif.", error)
      );
    }
    bindGlobalEvents();
    bindPageActions();
    window.addEventListener("ecobinsmart-piket-updated", () => {
      if (state.page === "dashboard" && state.userRole) renderDashboard();
    });
    const route = location.hash.slice(1);
    setPage(pageNames[route] ? route : "dashboard");
    if (state.liveOnlyMode) enterGuestLive();
    else if (guestLaunch) enterGuestDemo();
    else initSupabaseAuthGuard();
    refreshDevice();
    setInterval(refreshDevice, 2500);
    window.addEventListener("resize", () => {
      if (state.page === "dashboard") drawChart($("#dashboard-chart"), chartSamples(), $("#dashboard-chart-empty"));
      if (state.page === "analytics") drawChart($("#analytics-chart"), chartSamples(), $("#analytics-chart-empty"));
    });
  }

  start();
})();
