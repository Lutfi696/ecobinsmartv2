const App = {
  confirmCallback: null,

  init() {
    this.seedHistory();
    this.bindNavigation();
    this.bindModal();
    this.navigate("dashboard");
    this.updateProfile();
    document.getElementById("side-date").textContent = formatDateTime(new Date().toISOString());
  },

  seedHistory() {
    const state = EcoStorage.load();
    if (state.activities.length === 0) {
      state.activities.push({
        id: "seed-1",
        category: "trash",
        message: "Aplikasi ECOBINSMART siap digunakan dalam mode demo.",
        timestamp: new Date().toISOString()
      });
      EcoStorage.save(state);
    }
  },

  bindNavigation() {
    document.querySelectorAll(".nav-item").forEach(button => {
      button.addEventListener("click", () => this.navigate(button.dataset.page));
    });
    document.querySelectorAll("[data-page]").forEach(button => {
      if (button.classList.contains("profile-chip")) button.addEventListener("click", () => this.navigate(button.dataset.page));
    });
    document.getElementById("menu-toggle")?.addEventListener("click", () => {
      document.getElementById("sidebar").classList.toggle("open");
    });
  },

  navigate(page) {
    const titles = {
      dashboard: ["Ringkasan Kelas", "Dashboard"],
      trash: ["Monitoring Sampah Pintar", "Smart Trash Monitor"],
      piket: ["Kelas & Tugas Kebersihan", "Manajemen Piket"],
      history: ["Catatan Aktivitas", "Riwayat Aktivitas"],
      settings: ["Konfigurasi Sistem", "Pengaturan"]
    };
    document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item.dataset.page === page));
    document.querySelectorAll(".page").forEach(section => section.classList.remove("active"));
    document.getElementById("page-" + page)?.classList.add("active");
    document.getElementById("page-eyebrow").textContent = titles[page][0];
    document.getElementById("page-title").textContent = titles[page][1];
    document.getElementById("sidebar").classList.remove("open");

    if (page === "dashboard") Dashboard.render();
    if (page === "trash") TrashMonitor.render();
    if (page === "piket") Piket.render();
    if (page === "history") this.renderHistory();
    if (page === "settings") this.renderSettings();
  },

  refreshStats() {
    if (document.getElementById("page-dashboard")?.classList.contains("active")) Dashboard.render();
  },

  updateProfile() {
    const state = EcoStorage.load();
    document.getElementById("profile-name").textContent = state.settings.pjName || "PJ Piket";
    document.getElementById("profile-class").textContent = state.settings.className || "Kelas";
    document.getElementById("profile-initial").textContent = (state.settings.pjName || "PJ").substring(0, 2).toUpper();
  },

  renderHistory() {
    const state = EcoStorage.load();
    const activities = [...state.activities].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    document.getElementById("page-history").innerHTML = `
      <div class="filter-bar">
        <div class="field"><label for="history-date">Tanggal</label><input id="history-date" type="date"></div>
        <div class="field"><label for="history-category">Kategori</label>
          <select id="history-category"><option value="">Semua kategori</option><option value="trash">Tempat sampah</option><option value="task">Klaim tugas</option><option value="proof">Bukti tugas</option><option value="approval">Persetujuan PJ</option><option value="deadline">Batas waktu</option></select>
        </div>
        <button class="btn btn-outline" id="clear-history">Hapus Riwayat</button>
      </div>
      <section class="card">
        <div class="card-header"><h2>Aktivitas</h2><span id="history-count" class="status-pill status-gray">${activities.length} catatan</span></div>
        <div class="card-body table-wrap">
          <table class="data-table"><thead><tr><th>Tanggal & Jam</th><th>Kategori</th><th>Kegiatan</th></tr></thead>
          <tbody id="history-body">${this.historyRows(activities)}</tbody></table>
        </div>
      </section>`;

    const filter = () => {
      const date = document.getElementById("history-date").value;
      const category = document.getElementById("history-category").value;
      const filtered = activities.filter(item => {
        const dateMatch = !date || item.timestamp.substring(0, 10) === date;
        const categoryMatch = !category || item.category === category;
        return dateMatch && categoryMatch;
      });
      document.getElementById("history-body").innerHTML = this.historyRows(filtered);
      document.getElementById("history-count").textContent = filtered.length + " catatan";
    };
    document.getElementById("history-date").addEventListener("change", filter);
    document.getElementById("history-category").addEventListener("change", filter);
    document.getElementById("clear-history").addEventListener("click", () => {
      this.confirm("Hapus seluruh riwayat aktivitas?", () => {
        EcoStorage.resetActivity();
        this.renderHistory();
        this.toast("Riwayat aktivitas dihapus.");
      });
    });
  },

  historyRows(items) {
    if (!items.length) return `<tr><td colspan="3" class="empty-state">Tidak ada aktivitas yang cocok</td></tr>`;
    const labels = { trash: "Tempat Sampah", task: "Piket", proof: "Bukti", approval: "Persetujuan", deadline: "Batas Waktu", history: "Sistem" };
    return items.map(item => `<tr><td>${formatDateTime(item.timestamp)}</td><td><span class="status-pill status-gray">${labels[item.category] || "Sistem"}</span></td><td>${this.escapeHtml(item.message)}</td></tr>`).join("");
  },

  renderSettings() {
    const state = EcoStorage.load();
    const s = state.settings;
    document.getElementById("page-settings").innerHTML = `
      <div class="settings-grid">
        <section class="card">
          <div class="card-header"><h2>Identitas & Jadwal</h2></div>
          <div class="card-body settings-form">
            <div class="field"><label for="setting-class">Nama kelas</label><input id="setting-class" value="${this.escapeHtml(s.className)}"></div>
            <div class="field"><label for="setting-pj">Nama petugas atau PJ Piket</label><input id="setting-pj" value="${this.escapeHtml(s.pjName)}"></div>
            <div class="field"><label for="setting-students">Daftar nama siswa (pisahkan dengan koma)</label><textarea id="setting-students">${this.escapeHtml(s.students.join(", "))}</textarea></div>
            <div class="field"><label for="setting-deadline">Batas waktu piket</label><input id="setting-deadline" type="time" value="${this.escapeHtml(s.deadlineTime)}"></div>
          </div>
        </section>
        <section class="card">
          <div class="card-header"><h2>Sensor & Koneksi</h2></div>
          <div class="card-body settings-form">
            <div class="field"><label for="setting-full">Batas kapasitas penuh (%)</label><input id="setting-full" type="number" min="1" max="100" value="${s.fullThreshold}"></div>
            <div class="field"><label for="setting-empty">Batas pengosongan (%)</label><input id="setting-empty" type="number" min="0" max="100" value="${s.emptyThreshold}"></div>
            <div class="field"><label for="setting-empty-distance">Jarak kosong (cm)</label><input id="setting-empty-distance" type="number" min="1" value="${s.emptyDistance}"></div>
            <div class="field"><label for="setting-full-distance">Jarak penuh (cm)</label><input id="setting-full-distance" type="number" min="1" value="${s.fullDistance}"></div>
            <div class="field"><label for="setting-mode">Mode operasi</label><select id="setting-mode"><option value="simulation" ${s.mode === "simulation" ? "selected" : ""}>Mode simulasi</option><option value="real" ${s.mode === "real" ? "selected" : ""}>Sensor real-time</option></select></div>
            <div class="field"><label for="setting-api">Endpoint API ESP32 / Google Apps Script</label><input id="setting-api" type="url" placeholder="https://..." value="${this.escapeHtml(s.apiEndpoint)}"></div>
          </div>
        </section>
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:16px;gap:8px">
        <button class="btn btn-secondary" id="reset-demo">Reset Data Demo</button>
        <button class="btn btn-primary" id="save-settings">Simpan Pengaturan</button>
      </div>`;

    document.getElementById("save-settings").addEventListener("click", () => this.saveSettings());
    document.getElementById("reset-demo").addEventListener("click", () => {
      this.confirm("Reset seluruh data demo ke kondisi awal?", () => {
        localStorage.removeItem(EcoStorage.prefix + "state");
        this.navigate("dashboard");
        this.updateProfile();
        this.toast("Data demo telah direset.");
      });
    });
  },

  saveSettings() {
    const state = EcoStorage.load();
    state.settings.className = document.getElementById("setting-class").value.trim() || "Kelas";
    state.settings.pjName = document.getElementById("setting-pj").value.trim() || "PJ Piket";
    state.settings.students = document.getElementById("setting-students").value.split(",").map(v => v.trim()).filter(Boolean);
    state.settings.deadlineTime = document.getElementById("setting-deadline").value || "15:30";
    state.settings.fullThreshold = Number(document.getElementById("setting-full").value) || 80;
    state.settings.emptyThreshold = Number(document.getElementById("setting-empty").value) || 15;
    state.settings.emptyDistance = Number(document.getElementById("setting-empty-distance").value) || 30;
    state.settings.fullDistance = Number(document.getElementById("setting-full-distance").value) || 5;
    state.settings.mode = document.getElementById("setting-mode").value;
    state.settings.apiEndpoint = document.getElementById("setting-api").value.trim();
    EcoStorage.save(state);
    this.updateProfile();
    this.addSystemActivity("Pengaturan ECOBINSMART diperbarui.");
    if (state.settings.mode === "simulation") TrashMonitor.stopPolling();
    else TrashMonitor.startPolling();
    this.toast("Pengaturan berhasil disimpan.");
  },

  addSystemActivity(message) {
    const state = EcoStorage.load();
    state.activities.unshift({ id: Date.now().toString(), category: "history", message, timestamp: new Date().toISOString() });
    EcoStorage.save(state);
  },

  bindModal() {
    document.getElementById("modal-cancel").addEventListener("click", () => this.closeModal());
    document.getElementById("modal-confirm").addEventListener("click", () => {
      if (this.confirmCallback) this.confirmCallback();
      this.closeModal();
    });
    document.getElementById("modal-backdrop").addEventListener("click", event => {
      if (event.target.id === "modal-backdrop") this.closeModal();
    });
  },

  confirm(message, callback) {
    const modal = document.getElementById("modal-backdrop");
    const modalTitle = document.getElementById("modal-title");
    const modalMessage = document.getElementById("modal-message");
    document.querySelector(".modal").classList.remove("camera-modal");
    modalTitle.textContent = "Konfirmasi";
    modalMessage.textContent = message;
    document.querySelector(".modal-actions").hidden = false;
    this.confirmCallback = callback;
    modal.hidden = false;
  },

  openModal(html, callback = null, modalClass = "") {
    const modal = document.getElementById("modal-backdrop");
    const container = modal.querySelector(".modal");
    container.className = "modal " + modalClass;
    container.innerHTML = html;
    container.querySelectorAll("[id='camera-close'], [id='reject-cancel']").forEach(button => {
      button.addEventListener("click", () => this.closeModal());
    });
    modal.hidden = false;
  },

  closeModal() {
    document.getElementById("modal-backdrop").hidden = true;
    this.confirmCallback = null;
  },

  toast(message) {
    const stack = document.getElementById("toast-stack");
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    stack.appendChild(toast);
    setTimeout(() => toast.remove(), 3500);
  },

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    return div.innerHTML;
  }
};

window.addEventListener("DOMContentLoaded", () => App.init());
