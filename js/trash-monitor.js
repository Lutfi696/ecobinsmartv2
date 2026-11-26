const TrashMonitor = {
  pollTimer: null,

  getCapacityInfo(percent) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    if (value >= 80) return { status: "PENUH! PERLU PENGOSONGAN", label: "Penuh", className: "status-red", icon: "!" };
    if (value >= 60) return { status: "MULAI PENUH", label: "Mulai penuh", className: "status-yellow", icon: "!" };
    return { status: "AMAN / TERSEDIA", label: "Aman", className: "status-green", icon: "✓" };
  },

  gaugeMarkup(percent) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    const info = this.getCapacityInfo(value);
    const color = value >= 80 ? "#ef4444" : value >= 60 ? "#f59e0b" : "#10b981";
    return `<div class="gauge" style="--gauge-value:${value}%;--gauge-color:${color}">
      <div class="gauge-value"><strong>${value}%</strong><small>Kapasitas</small></div>
    </div>`;
  },

  getDeviceLabel(status) {
    return status === "online" ? "TERHUBUNG" : "OFFLINE";
  },

  render() {
    const state = EcoStorage.load();
    const percent = state.trash.fillPercentage;
    const info = this.getCapacityInfo(percent);
    const mode = state.settings.mode;

    document.getElementById("page-trash").innerHTML = `
      ${percent >= 80 ? `<div class="alert-banner show"><strong>⚠ Peringatan:</strong><span>Tempat sampah penuh! Segera hubungi petugas kebersihan untuk dikosongkan.</span></div>` : ""}
      <div class="trash-layout">
        <section class="card big-monitor">
          ${this.gaugeMarkup(percent)}
          <span class="status-pill ${info.className}">${info.icon} ${info.status}</span>
        </section>
        <section class="card">
          <div class="card-header"><h2>Data Sensor</h2><span class="status-pill ${mode === "simulation" ? "status-yellow" : (state.trash.deviceStatus === "online" ? "status-green" : "status-gray")}">${mode === "simulation" ? "MODE SIMULASI" : "MODE SENSOR REAL-TIME"}</span></div>
          <div class="card-body monitor-controls">
            <div class="mode-toggle">
              <button id="mode-simulation" class="${mode === "simulation" ? "active" : ""}">Simulasi</button>
              <button id="mode-real" class="${mode !== "simulation" ? "active" : ""}">Sensor Real-Time</button>
            </div>
            <div class="field">
              <label for="capacity-slider">Simulasikan kapasitas: <strong id="slider-value">${percent}%</strong></label>
              <input id="capacity-slider" type="range" min="0" max="100" value="${percent}" ${mode !== "simulation" ? "disabled" : ""}>
            </div>
            <div class="metric-row"><span>Jarak sensor ke permukaan sampah</span><strong id="distance-value">${Number(state.trash.distance).toFixed(1)} cm</strong></div>
            <div class="metric-row"><span>ESP32-C3</span><strong id="device-status">${mode === "simulation" ? "Dapat disimulasikan" : this.getDeviceLabel(state.trash.deviceStatus)}</strong></div>
            <div class="metric-row"><span>Update terakhir</span><strong id="last-update">${state.trash.lastUpdate ? formatDateTime(state.trash.lastUpdate) : "Belum ada data"}</strong></div>
            <button class="btn btn-primary full-width" id="empty-bin-button">Simulasikan Pengosongan</button>
          </div>
        </section>
      </div>
      <section class="card" style="margin-top:16px">
        <div class="card-header"><h3>Riwayat Pengosongan</h3></div>
        <div class="card-body table-wrap">
          <table class="data-table"><thead><tr><th>Tanggal & Jam</th><th>Kapasitas Sebelum</th><th>Keterangan</th></tr></thead>
          <tbody id="empty-log"></tbody></table>
        </div>
      </section>
    `;

    this.bindEvents();
    this.renderEmptyLog();
  },

  bindEvents() {
    const slider = document.getElementById("capacity-slider");
    slider?.addEventListener("input", () => {
      document.getElementById("slider-value").textContent = slider.value + "%";
      this.setCapacity(Number(slider.value), "distance");
    });

    document.getElementById("mode-simulation")?.addEventListener("click", () => this.setMode("simulation"));
    document.getElementById("mode-real")?.addEventListener("click", () => this.setMode("real"));
    document.getElementById("empty-bin-button")?.addEventListener("click", () => this.emptyBin(true));
  },

  setMode(mode) {
    const state = EcoStorage.load();
    state.settings.mode = mode;
    if (mode === "simulation") state.trash.deviceStatus = "offline";
    EcoStorage.save(state);
    this.addActivity("trash", mode === "simulation" ? "Mode SIMULASI tempat sampah diaktifkan." : "Mode SENSOR REAL-TIME dipilih.");
    this.stopPolling();
    if (mode === "real") this.startPolling();
    this.render();
    App.refreshStats();
  },

  setCapacity(percent, source) {
    const state = EcoStorage.load();
    const previous = state.trash.fillPercentage;
    const settings = state.settings;
    const empty = Number(settings.emptyDistance) || 30;
    const full = Number(settings.fullDistance) || 5;
    const distance = empty - ((Math.max(0, Math.min(100, percent)) / 100) * (empty - full));

    state.trash.previousPercentage = previous;
    state.trash.fillPercentage = Math.round(percent);
    state.trash.distance = distance;
    state.trash.lastUpdate = new Date().toISOString();
    if (state.settings.mode === "simulation") state.trash.deviceStatus = "offline";

    EcoStorage.save(state);
    if (previous < 80 && percent >= 80) {
      this.addActivity("trash", "Peringatan tempat sampah penuh aktif.");
    }
    if (previous > settings.emptyThreshold && percent <= 15) {
      this.addActivity("trash", "Tempat sampah terdeteksi telah dikosongkan.");
    }
    const monitor = document.querySelector("#page-trash .big-monitor");
    if (monitor) {
      monitor.innerHTML = this.gaugeMarkup(Math.round(percent)) +
        `<span class="status-pill ${this.getCapacityInfo(percent).className}">${this.getCapacityInfo(percent).icon} ${this.getCapacityInfo(percent).status}</span>`;
    }
    const distanceValue = document.getElementById("distance-value");
    if (distanceValue) distanceValue.textContent = distance.toFixed(1) + " cm";
    const lastUpdate = document.getElementById("last-update");
    if (lastUpdate) lastUpdate.textContent = formatDateTime(state.trash.lastUpdate);
    const alert = document.querySelector("#page-trash .alert-banner");
    if (percent >= 80 && !alert) this.render();
    if (percent < 80 && alert) this.render();
  },

  emptyBin(isManual) {
    const state = EcoStorage.load();
    const before = state.trash.fillPercentage;
    state.trash.previousPercentage = before;
    state.trash.fillPercentage = 10;
    state.trash.distance = Number(state.settings.emptyDistance) - (10 / 100) * (Number(state.settings.emptyDistance) - Number(state.settings.fullDistance));
    state.trash.lastUpdate = new Date().toISOString();
    EcoStorage.save(state);
    this.addActivity("trash", `Pengosongan tempat sampah dicatat${isManual ? " melalui simulasi" : ""}. Kapasitas sebelumnya ${before}%.`);
    App.refreshStats();
    this.render();
  },

  addActivity(category, message) {
    const state = EcoStorage.load();
    state.activities.unshift({ id: Date.now().toString(), category, message, timestamp: new Date().toISOString() });
    EcoStorage.save(state);
  },

  renderEmptyLog() {
    const state = EcoStorage.load();
    const rows = state.activities.filter(a => a.category === "trash" && a.message.toLowerCase().includes("pengosongan"));
    const tbody = document.getElementById("empty-log");
    if (!tbody) return;
    tbody.innerHTML = rows.length ? rows.map(row => {
      const match = row.message.match(/([\d]+)%/);
      return `<tr><td>${formatDateTime(row.timestamp)}</td><td>${match ? match[1] + "%" : "-"}</td><td>Pengosongan dicatat</td></tr>`;
    }).join("") : `<tr><td colspan="3" class="empty-state">Belum ada riwayat pengosongan</td></tr>`;
  },

  startPolling() {
    const state = EcoStorage.load();
    const endpoint = state.settings.apiEndpoint;
    if (!endpoint) {
      App.toast("Endpoint ESP32 belum diatur. Tetap berada dalam mode simulasi untuk demo.");
      state.trash.deviceStatus = "offline";
      EcoStorage.save(state);
      this.render();
      return;
    }
    const poll = async () => {
      try {
        const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const data = await response.json();
        const current = EcoStorage.load();
        current.trash.distance = Number(data.distance) || 0;
        current.trash.fillPercentage = Math.max(0, Math.min(100, Math.round(Number(data.fillPercentage) || 0)));
        current.trash.deviceStatus = data.deviceStatus === "online" ? "online" : "offline";
        current.trash.lastUpdate = data.timestamp || new Date().toISOString();
        EcoStorage.save(current);
        this.render();
      } catch (error) {
        const current = EcoStorage.load();
        current.trash.deviceStatus = "offline";
        EcoStorage.save(current);
        this.render();
      }
    };
    poll();
    this.pollTimer = setInterval(poll, 10000);
  },

  stopPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  },

  calculatePercentage(emptyDistance, fullDistance, measuredDistance) {
    if (emptyDistance === fullDistance) return 0;
    const value = ((emptyDistance - measuredDistance) / (emptyDistance - fullDistance)) * 100;
    return Math.round(Math.max(0, Math.min(100, value)));
  }
};
