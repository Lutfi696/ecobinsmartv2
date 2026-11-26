const Piket = {
  defaultTasks: [
    "Sapu area depan",
    "Sapu area belakang",
    "Ngepel lantai",
    "Naikkan bangku bagian kiri",
    "Naikkan bangku bagian kanan",
    "Hapus papan tulis",
    "Rapikan meja dan kursi",
    "Buang sampah sesuai kategorinya"
  ],

  getDailyTasks(state) {
    if (state.tasks && state.tasks.length) return state.tasks;
    const today = this.todayKey();
    state.tasks = this.defaultTasks.map((title, index) => ({
      id: today + "-" + index,
      title,
      date: today,
      status: "Tersedia",
      student: "",
      proof: "",
      rejectionReason: "",
      approvedAt: "",
      rescheduled: false
    }));
    EcoStorage.save(state);
    return state.tasks;
  },

  todayKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  },

  render() {
    const state = EcoStorage.load();
    const tasks = this.getDailyTasks(state);
    const waiting = tasks.filter(task => task.status === "Menunggu ACC");
    const studentOptions = state.settings.students.map(name => `<option value="${this.escape(name)}">${this.escape(name)}</option>`).join("");

    document.getElementById("page-piket").innerHTML = `
      <div class="task-layout">
        <section class="card">
          <div class="card-header">
            <h2>Daftar Tugas Piket</h2>
            <button class="btn btn-secondary btn-small" id="deadline-check-button">Simulasikan Pemeriksaan Batas Waktu</button>
          </div>
          <div class="card-body">
            <div class="task-toolbar" style="margin-bottom:14px">
              <div class="field" style="width:220px">
                <label for="student-select">Nama siswa</label>
                <select id="student-select"><option value="">Pilih nama</option>${studentOptions}</select>
              </div>
              <div class="field" style="flex:1">
                <label for="student-name">Atau isi nama</label>
                <input id="student-name" placeholder="Nama siswa">
              </div>
            </div>
            <div id="deadline-results"></div>
            <div class="task-grid">
              ${tasks.map(task => this.taskCard(task)).join("")}
            </div>
          </div>
        </section>

        <aside class="card pj-panel">
          <div class="card-header"><h3>Validasi PJ Piket</h3></div>
          <div class="card-body">
            ${waiting.length ? waiting.map(task => `
              <div class="pj-item">
                <strong>${this.escape(task.title)}</strong>
                <span>${this.escape(task.student)}</span>
                ${task.proof ? `<img class="proof-thumb" alt="Bukti ${this.escape(task.title)}" src="${task.proof}">` : ""}
                <div class="task-actions" style="margin-top:8px">
                  <button class="btn btn-primary btn-small" data-approve="${task.id}">Setujui</button>
                  <button class="btn btn-danger btn-small" data-reject="${task.id}">Tolak</button>
                </div>
              </div>`).join("") : `<div class="empty-state">Tidak ada bukti yang menunggu ACC</div>`}
          </div>
        </aside>
      </div>
    `;

    this.bindEvents();
  },

  taskCard(task) {
    const statusClass = task.status === "Selesai" ? "status-green" :
      task.status === "Menunggu ACC" ? "status-yellow" :
      task.status === "Sedang Dikerjakan" ? "status-yellow" :
      task.status === "Belum Selesai" ? "status-red" : "status-gray";
    let actions = "";
    if (task.status === "Tersedia") actions = `<button class="btn btn-primary btn-small" data-claim="${task.id}">Klaim Tugas</button>`;
    if (task.status === "Sedang Dikerjakan") actions = `
      <button class="btn btn-primary btn-small" data-camera="${task.id}">Ambil Foto</button>
      <button class="btn btn-secondary btn-small" data-cancel="${task.id}">Batalkan Klaim</button>`;
    if (task.status === "Menunggu ACC") actions = `<button class="btn btn-secondary btn-small" data-view-proof="${task.id}">Lihat Bukti</button>`;
    if (task.status === "Belum Selesai") actions = `<button class="btn btn-outline btn-small" data-reschedule="${task.id}">Jadwalkan Ulang</button>`;

    return `<article class="task-card">
      <div class="task-card-head"><h3>${this.escape(task.title)}</h3><span class="status-pill ${statusClass}">${task.status === "Belum Selesai" ? "UTANG PIKET" : task.status}</span></div>
      <p>${task.student ? "Ditangani oleh " + this.escape(task.student) : "Belum ada siswa yang mengklaim"}</p>
      ${task.rejectionReason ? `<p>Alasan tolak: ${this.escape(task.rejectionReason)}</p>` : ""}
      <div class="task-actions">${actions}</div>
    </article>`;
  },

  bindEvents() {
    document.querySelectorAll("[data-claim]").forEach(button => button.addEventListener("click", () => this.claim(button.dataset.claim)));
    document.querySelectorAll("[data-cancel]").forEach(button => button.addEventListener("click", () => {
      App.confirm("Batalkan klaim tugas ini?", () => this.cancelClaim(button.dataset.cancel));
    }));
    document.querySelectorAll("[data-camera]").forEach(button => button.addEventListener("click", () => this.openCamera(button.dataset.camera)));
    document.querySelectorAll("[data-view-proof]").forEach(button => button.addEventListener("click", () => this.viewProof(button.dataset.viewProof)));
    document.querySelectorAll("[data-approve]").forEach(button => button.addEventListener("click", () => this.approve(button.dataset.approve)));
    document.querySelectorAll("[data-reject]").forEach(button => button.addEventListener("click", () => this.reject(button.dataset.reject)));
    document.querySelectorAll("[data-reschedule]").forEach(button => button.addEventListener("click", () => this.reschedule(button.dataset.reschedule)));
    document.getElementById("deadline-check-button")?.addEventListener("click", () => this.checkDeadline());
  },

  selectedStudent() {
    const select = document.getElementById("student-select");
    const input = document.getElementById("student-name");
    const name = (input?.value || "").trim() || (select?.value || "").trim();
    return name;
  },

  claim(taskId) {
    const student = this.selectedStudent();
    if (!student) return App.toast("Pilih atau masukkan nama siswa terlebih dahulu.");
    const state = EcoStorage.load();
    const task = state.tasks.find(item => item.id === taskId);
    if (!task || task.status !== "Tersedia") return;
    task.status = "Sedang Dikerjakan";
    task.student = student;
    task.rejectionReason = "";
    EcoStorage.save(state);
    this.addActivity("task", `${student} mengklaim tugas "${task.title}".`);
    App.toast("Tugas berhasil diklaim.");
    this.render();
  },

  cancelClaim(taskId) {
    const state = EcoStorage.load();
    const task = state.tasks.find(item => item.id === taskId);
    if (!task) return;
    const student = task.student;
    task.status = "Tersedia";
    task.student = "";
    task.proof = "";
    task.rejectionReason = "";
    EcoStorage.save(state);
    this.addActivity("task", `${student} membatalkan klaim tugas "${task.title}".`);
    App.toast("Klaim tugas dibatalkan.");
    this.render();
  },

  openCamera(taskId) {
    const state = EcoStorage.load();
    const task = state.tasks.find(item => item.id === taskId);
    if (!task) return;
    App.openModal(`
      <h2 id="modal-title">Ambil Bukti Tugas</h2>
      <video id="camera-video" autoplay playsinline></video>
      <canvas id="camera-canvas"></canvas>
      <img id="camera-preview" class="camera-preview" hidden alt="Preview bukti">
      <div class="camera-actions">
        <button class="btn btn-primary" id="camera-capture">Ambil Foto</button>
        <button class="btn btn-primary" id="camera-send" hidden>Kirim Bukti</button>
        <button class="btn btn-secondary" id="camera-close">Tutup Kamera</button>
      </div>
    `, null, "camera-modal");

    let stream = null;
    let photoData = "";
    const video = document.getElementById("camera-video");
    const canvas = document.getElementById("camera-canvas");
    const preview = document.getElementById("camera-preview");
    const captureButton = document.getElementById("camera-capture");
    const sendButton = document.getElementById("camera-send");
    const closeButton = document.getElementById("camera-close");

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        App.toast("Kamera tidak didukung browser ini.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false
        });
        video.srcObject = stream;
      } catch (error) {
        App.toast("Izin kamera ditolak atau kamera tidak tersedia.");
      }
    }

    captureButton.addEventListener("click", () => {
      if (!video.videoWidth) return App.toast("Kamera belum siap.");
      const ctx = canvas.getContext("2d");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const now = new Date();
      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      ctx.fillRect(0, canvas.height - 118, canvas.width, 118);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 22px Segoe UI";
      ctx.fillText(task.student, 18, canvas.height - 82);
      ctx.font = "18px Segoe UI";
      ctx.fillText(task.title, 18, canvas.height - 56);
      ctx.fillText(formatDateTime(now.toISOString()) + " • ECOBINSMART • " + EcoStorage.load().settings.className, 18, canvas.height - 30);

      photoData = canvas.toDataURL("image/jpeg", 0.82);
      preview.src = photoData;
      preview.hidden = false;
      video.hidden = true;
      captureButton.hidden = true;
      sendButton.hidden = false;
    });

    sendButton.addEventListener("click", () => {
      const latest = EcoStorage.load();
      const latestTask = latest.tasks.find(item => item.id === taskId);
      latestTask.proof = photoData;
      latestTask.status = "Menunggu ACC";
      EcoStorage.save(latest);
      this.addActivity("proof", `${latestTask.student} mengirim bukti tugas "${latestTask.title}".`);
      this.closeCamera(stream);
      App.toast("Bukti dikirim dan menunggu ACC.");
      this.render();
    });

    closeButton.addEventListener("click", () => this.closeCamera(stream));
    startCamera();
  },

  closeCamera(stream) {
    if (stream) stream.getTracks().forEach(track => track.stop());
    App.closeModal();
  },

  viewProof(taskId) {
    const state = EcoStorage.load();
    const task = state.tasks.find(item => item.id === taskId);
    if (!task) return;
    App.openModal(`
      <h2 id="modal-title">${this.escape(task.title)}</h2>
      ${task.proof ? `<img class="camera-preview" src="${task.proof}" alt="Bukti tugas">` : '<p>Belum ada foto bukti.</p>'}
      <div class="modal-actions"><button class="btn btn-secondary" id="camera-close">Tutup</button></div>
    `);
  },

  approve(taskId) {
    const state = EcoStorage.load();
    const task = state.tasks.find(item => item.id === taskId);
    if (!task) return;
    task.status = "Selesai";
    task.approvedAt = new Date().toISOString();
    EcoStorage.save(state);
    this.addActivity("approval", `PJ Piket menyetujui tugas "${task.title}" milik ${task.student}.`);
    App.toast("Tugas disetujui dan selesai.");
    this.render();
  },

  reject(taskId) {
    App.openModal(`
      <h2 id="modal-title">Tolak Bukti Tugas</h2>
      <div class="field"><label for="reject-reason">Alasan penolakan</label><textarea id="reject-reason" placeholder="Tuliskan alasan singkat"></textarea></div>
      <div class="modal-actions"><button class="btn btn-secondary" id="reject-cancel">Batal</button><button class="btn btn-danger" id="reject-confirm">Tolak</button></div>
    `);
    document.getElementById("reject-cancel").addEventListener("click", () => App.closeModal());
    document.getElementById("reject-confirm").addEventListener("click", () => {
      const reason = document.getElementById("reject-reason").value.trim();
      if (!reason) return App.toast("Alasan penolakan wajib diisi.");
      const state = EcoStorage.load();
      const task = state.tasks.find(item => item.id === taskId);
      task.status = "Sedang Dikerjakan";
      task.rejectionReason = reason;
      EcoStorage.save(state);
      this.addActivity("approval", `Bukti tugas "${task.title}" ditolak. Alasan: ${reason}`);
      App.closeModal();
      App.toast("Bukti ditolak dan dapat diperbaiki.");
      this.render();
    });
  },

  checkDeadline() {
    const state = EcoStorage.load();
    const unfinished = state.tasks.filter(task => !["Selesai"].includes(task.status));
    unfinished.forEach(task => {
      if (!["Selesai", "Belum Selesai"].includes(task.status)) task.status = "Belum Selesai";
    });
    state.deadlineCheck = new Date().toISOString();
    EcoStorage.save(state);

    unfinished.forEach(task => this.addActivity("deadline", `Tugas "${task.title}" belum selesai dan diberi status UTANG PIKET.`));
    const pending = unfinished.map(task => `<div class="deadline-item"><span>${this.escape(task.title)}${task.student ? " — " + this.escape(task.student) : ""}</span><strong>UTANG PIKET</strong></div>`).join("");
    this.render();
    document.getElementById("deadline-results").innerHTML = `
      <div class="card" style="margin-bottom:14px;border-color:#fecaca">
        <div class="card-body"><strong>${pending ? unfinished.length + " tugas tertunda" : "Tidak ada tugas tertunda"}</strong><div class="deadline-list" style="margin-top:8px">${pending || '<div class="empty-state">Semua tugas sudah selesai</div>'}</div></div>
      </div>`;
    App.toast("Pemeriksaan batas waktu piket selesai.");
  },

  reschedule(taskId) {
    const state = EcoStorage.load();
    const task = state.tasks.find(item => item.id === taskId);
    if (!task) return;
    task.rescheduled = true;
    task.status = "Tersedia";
    task.student = "";
    task.proof = "";
    EcoStorage.save(state);
    this.addActivity("deadline", `Tugas "${task.title}" dijadwalkan ulang untuk hari berikutnya.`);
    App.toast("Tugas dijadwalkan ulang.");
    this.render();
  },

  addActivity(category, message) {
    const state = EcoStorage.load();
    state.activities.unshift({ id: Date.now().toString(), category, message, timestamp: new Date().toISOString() });
    EcoStorage.save(state);
  },

  escape(text) {
    const div = document.createElement("div");
    div.textContent = text || "";
    return div.innerHTML;
  }
};
