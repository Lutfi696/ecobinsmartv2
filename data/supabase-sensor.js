"use strict";

(() => {
  const STALE_AFTER_MS = 10000;
  const POLL_INTERVAL_MS = 5000;
  const HISTORY_SIZE = 60;
  const history = [];
  let latest = null;
  let channel = null;
  let requestBusy = false;
  let lastError = "";

  function publish() {
    const fresh = latest && Date.now() - latest.timestamp < STALE_AFTER_MS;
    if (typeof window.onSupabaseSensorUpdate === "function") {
      window.onSupabaseSensorUpdate({
        online: Boolean(fresh && !lastError),
        data: latest ? {
          cm: latest.distance,
          persen: latest.fillPercentage,
          penuh: latest.full,
          ts: latest.timestamp
        } : null,
        error: lastError
      });
    }
  }

  function accept(row) {
    if (!row || !Number.isFinite(Number(row.distance_cm)) ||
        !Number.isFinite(Number(row.fill_percent)) || !row.created_at) {
      throw new Error("Format telemetry sensor Supabase tidak valid.");
    }
    const timestamp = new Date(row.created_at).getTime();
    const distance = Number(row.distance_cm);
    const fillPercentage = Number(row.fill_percent);
    if (!Number.isFinite(timestamp) || distance < 2 || distance > 400 ||
        fillPercentage < 0 || fillPercentage > 100) {
      throw new Error("Nilai telemetry sensor di luar rentang.");
    }
    const reading = {
      distance,
      fillPercentage,
      full: row.is_full === true,
      timestamp
    };
    if (!latest || reading.timestamp >= latest.timestamp) latest = reading;
    if (!history.length || history[history.length - 1].timestamp !== timestamp) {
      history.push({
        timestamp,
        distance,
        fillPercentage,
        full: reading.full
      });
      if (history.length > HISTORY_SIZE) history.shift();
    }
    lastError = "";
    publish();
  }

  async function loadRecent() {
    const db = window.EcoSupabase && window.EcoSupabase.client;
    if (!db) return;
    try {
      const { data, error } = await db.from("sensor_readings")
        .select("distance_cm,fill_percent,is_full,created_at")
        .order("id", { ascending: false })
        .limit(HISTORY_SIZE);
      if (error) throw error;
      (data || []).reverse().forEach(accept);
    } catch (error) {
      lastError = error.message || "Riwayat telemetry tidak dapat dimuat.";
      publish();
      console.warn("[ECOBINSMART sensor] Riwayat Supabase gagal:", lastError);
    }
  }

  async function pollSensor() {
    const db = window.EcoSupabase && window.EcoSupabase.client;
    if (!db || requestBusy || !navigator.onLine) {
      if (!navigator.onLine) {
        lastError = "Tidak ada koneksi internet.";
        publish();
      }
      return;
    }
    requestBusy = true;
    try {
      const { data, error } = await db.from("sensor_readings")
        .select("distance_cm,fill_percent,is_full,created_at")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (data) accept(data);
      else {
        lastError = "Belum ada data sensor dari ESP32.";
        publish();
      }
    } catch (error) {
      lastError = error.message || "Telemetry sensor Supabase tidak dapat dimuat.";
      publish();
      console.warn("[ECOBINSMART sensor] Polling Supabase gagal:", lastError);
    } finally {
      requestBusy = false;
    }
  }

  const db = window.EcoSupabase && window.EcoSupabase.client;
  if (db) {
    channel = db.channel("ecobinsmart-public-sensor")
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "sensor_readings"
      }, event => {
        try {
          accept(event.new);
        } catch (error) {
          lastError = error.message;
          publish();
        }
      })
      .subscribe(status => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("[ECOBINSMART sensor] Realtime belum tersedia; polling tetap aktif.");
        }
      });
  } else {
    lastError = "Supabase belum dikonfigurasi untuk monitor sensor.";
  }

  window.EcoSensor = { pollSensor, getHistory: () => history.slice() };
  window.addEventListener("online", pollSensor);
  window.addEventListener("offline", () => {
    lastError = "Tidak ada koneksi internet.";
    publish();
  });
  loadRecent().then(pollSensor);
  window.setInterval(() => {
    pollSensor();
    publish();
  }, POLL_INTERVAL_MS);
})();
