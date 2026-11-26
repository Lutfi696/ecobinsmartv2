(() => {
  "use strict";

  const SENSOR_URL = "https://ecobinsmart-default-rtdb.asia-southeast1.firebasedatabase.app/tong.json";
  const POLL_INTERVAL_MS = 3000;
  const ONLINE_WINDOW_MS = 10000;
  let latestData = null;
  let failedRequest = false;
  let requestBusy = false;

  function notifyApp() {
    const age = latestData ? Date.now() - latestData.ts : Infinity;
    const online = Boolean(age >= 0 && age < ONLINE_WINDOW_MS && !failedRequest);
    if (typeof window.onFirebaseSensorUpdate === "function") {
      window.onFirebaseSensorUpdate({
        online,
        data: latestData,
        error: failedRequest ? "Gagal mengambil data Firebase." : ""
      });
    }
  }

  async function pollSensor() {
    if (requestBusy) return;
    if (!navigator.onLine) {
      failedRequest = true;
      notifyApp();
      return;
    }

    requestBusy = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(SENSOR_URL, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();

      // Nilai null berarti belum ada data baru; pertahankan sampel valid terakhir.
      if (data !== null) {
        if (!data || typeof data !== "object" ||
            !Number.isFinite(Number(data.cm)) ||
            !Number.isFinite(Number(data.persen)) ||
            !Number.isFinite(Number(data.ts)) ||
            Number(data.cm) < 2 || Number(data.cm) > 400 ||
            Number(data.persen) < 0 || Number(data.persen) > 100 ||
            Number(data.ts) <= 1000000000000 ||
            (data.penuh !== true && data.penuh !== false)) {
          throw new Error("Format data sensor tidak valid.");
        }
        latestData = {
          cm: Number(data.cm),
          persen: Number(data.persen),
          penuh: data.penuh,
          ts: Number(data.ts)
        };
      }
      failedRequest = !latestData || data === null;
    } catch (error) {
      if (!failedRequest) console.warn("Pembacaan Firebase gagal:", error.message);
      failedRequest = true;
    } finally {
      window.clearTimeout(timeout);
      requestBusy = false;
    }
    notifyApp();
  }

  window.EcoFirebase = { pollSensor };
  window.addEventListener("online", pollSensor);
  window.addEventListener("offline", () => {
    failedRequest = true;
    notifyApp();
  });
  pollSensor();
  window.setInterval(pollSensor, POLL_INTERVAL_MS);
})();
