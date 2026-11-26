const EcoStorage = {
  prefix: "ecobinsmart:",

  defaults() {
    return {
      settings: {
        className: "Kelas X SMK",
        students: ["Alya", "Bima", "Citra", "Dafa", "Eka", "Fajar"],
        pjName: "Ketua / PJ Piket",
        fullThreshold: 80,
        emptyThreshold: 15,
        deadlineTime: "15:30",
        mode: "simulation",
        apiEndpoint: "",
        emptyDistance: 30,
        fullDistance: 5
      },
      trash: {
        fillPercentage: 42,
        distance: 17.2,
        deviceStatus: "offline",
        lastUpdate: null,
        previousPercentage: 42
      },
      tasks: [],
      activities: [],
      deadlineCheck: null
    };
  },

  load() {
    const defaults = this.defaults();
    try {
      const saved = JSON.parse(localStorage.getItem(this.prefix + "state"));
      return saved ? this.merge(defaults, saved) : defaults;
    } catch (error) {
      console.warn("LocalStorage tidak dapat dibaca, menggunakan data awal.", error);
      return defaults;
    }
  },

  merge(base, saved) {
    return {
      settings: { ...base.settings, ...(saved.settings || {}) },
      trash: { ...base.trash, ...(saved.trash || {}) },
      tasks: Array.isArray(saved.tasks) ? saved.tasks : base.tasks,
      activities: Array.isArray(saved.activities) ? saved.activities : base.activities,
      deadlineCheck: saved.deadlineCheck || null
    };
  },

  save(state) {
    localStorage.setItem(this.prefix + "state", JSON.stringify(state));
  },

  resetActivity() {
    const state = this.load();
    state.activities = [];
    this.save(state);
  }
};

function formatDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  }).format(date);
}

function formatTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(date);
}
