const Dashboard = {
  render() {
    const state = EcoStorage.load();
    const tasks = Piket.getDailyTasks(state);
    const done = tasks.filter(task => task.status === "Selesai").length;
    const working = tasks.filter(task => ["Sedang Dikerjakan", "Menunggu ACC"].includes(task.status)).length;
    const trash = state.trash;
    const capacityInfo = TrashMonitor.getCapacityInfo(trash.fillPercentage);
    const activities = [...state.activities].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 6);

    document.getElementById("page-dashboard").innerHTML = `
      <div class="stats-grid">
        ${this.statCard("Isi Tempat Sampah", trash.fillPercentage + "%", capacityInfo.label, "♻", capacityInfo.className)}
        ${this.statCard("Tugas Piket Hari Ini", tasks.length, `${done} telah selesai`, "☑", "status-green")}
        ${this.statCard("Sedang Berjalan", working, `${tasks.length - done - working} masih tersedia`, "◷", "status-yellow")}
        ${this.statCard("ESP32-C3", state.settings.mode === "simulation" ? "Simulasi" : TrashMonitor.getDeviceLabel(trash.deviceStatus), state.settings.mode === "simulation" ? "Mode demo aktif" : "Status koneksi sensor", "⌁", state.settings.mode === "simulation" ? "status-green" : (trash.deviceStatus === "online" ? "status-green" : "status-gray"))}
      </div>

      <div class="dashboard-grid">
        <section class="card">
          <div class="card-header"><h2>Ringkasan Tempat Sampah</h2><button class="btn btn-outline btn-small" data-go="trash">Lihat Detail</button></div>
          <div class="card-body trash-summary">
            ${TrashMonitor.gaugeMarkup(trash.fillPercentage)}
            <div class="trash-info">
              <div class="status-pill ${capacityInfo.className}">${capacityInfo.icon} ${capacityInfo.status}</div>
              <div class="metric-row"><span>Jarak sensor</span><strong>${Number(trash.distance).toFixed(1)} cm</strong></div>
              <div class="metric-row"><span>Status koneksi</span><strong>${state.settings.mode === "simulation" ? "MODE SIMULASI" : TrashMonitor.getDeviceLabel(trash.deviceStatus)}</strong></div>
              <div class="metric-row"><span>Update terakhir</span><strong>${trash.lastUpdate ? formatDateTime(trash.lastUpdate) : "Belum ada data"}</strong></div>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-header"><h3>Aktivitas Terbaru</h3><button class="btn btn-outline btn-small" data-go="history">Semua</button></div>
          <div class="card-body activity-list">
            ${activities.length ? activities.map(a => `
              <div class="activity-item">
                <div class="activity-dot">${this.activityIcon(a.category)}</div>
                <div><p>${this.escapeHtml(a.message)}</p><time>${formatDateTime(a.timestamp)}</time></div>
              </div>`).join("") : `<div class="empty-state">Belum ada aktivitas</div>`}
          </div>
        </section>
      </div>
    `;

    document.querySelectorAll("[data-go]").forEach(button => {
      button.addEventListener("click", () => App.navigate(button.dataset.go));
    });
  },

  statCard(label, value, note, icon, colorClass) {
    return `<article class="card stat-card">
      <div class="stat-top"><span class="stat-label">${label}</span><span class="stat-icon">${icon}</span></div>
      <div class="stat-value">${value}</div>
      <div class="stat-note"><span class="status-pill ${colorClass}">${note}</span></div>
    </article>`;
  },

  activityIcon(category) {
    const icons = { trash: "♻", task: "☑", proof: "▣", approval: "✓", deadline: "⌛", history: "↺" };
    return icons[category] || "•";
  },

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }
};
