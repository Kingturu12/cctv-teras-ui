(function () {
  "use strict";

  // ==========================
  // KONFIGURASI UTAMA
  // ==========================
  const USE_MOCK = true; // Ganti ke false saat STB Armbian + FastAPI sudah siap
  const API_BASE = "";   // Kosong = same-origin (rekomendasi saat disajikan dari FastAPI STB)

  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  const state = {
    activeTab: "live",
    streamPlaying: false,
    streamState: "paused", // paused | loading | live | offline
    galleryRange: "today",
    galleryDate: "",
    galleryTrigger: "all",
    galleryLimit: 20,
    selectedPhotoId: null,
    audioLogTab: "out",
    snoozeUntil: null,
    status: JSON.parse(JSON.stringify(window.MOCK_DATA.status)),
    settings: JSON.parse(JSON.stringify(window.MOCK_DATA.settings)),
    snapshots: JSON.parse(JSON.stringify(window.MOCK_DATA.snapshots)),
    phrases: JSON.parse(JSON.stringify(window.MOCK_DATA.phrases)),
    audioLogs: JSON.parse(JSON.stringify(window.MOCK_DATA.audioLogs)),
    agendas: JSON.parse(JSON.stringify(window.MOCK_DATA.agendas)),
    mediaRecorder: null,
    recordedChunks: [],
    recordedBlob: null,
    recordTimerId: null,
    recordSeconds: 0,
    mockStreamTimer: null,
    clockTimerId: null,
    toastTimerId: null,
    openModalId: null
  };

  const $ = (id) => document.getElementById(id);
  const DAY_LABELS = { 0: "Min", 1: "Sen", 2: "Sel", 3: "Rab", 4: "Kam", 5: "Jum", 6: "Sab" };
  const MODE_LABELS = { normal: "Normal", away: "Pergi", night: "Malam" };

  // ==========================
  // UTILITAS & TELEGRAM SDK
  // ==========================
  function haptic(type = "light") {
    if (tg && tg.HapticFeedback) {
      if (type === "success" || type === "error" || type === "warning") {
        tg.HapticFeedback.notificationOccurred(type);
      } else {
        tg.HapticFeedback.impactOccurred(type);
      }
    }
  }

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(state.toastTimerId);
    state.toastTimerId = setTimeout(() => el.classList.add("hidden"), 2400);
  }

  function getTodayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function getYesterdayISO() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function nowTimeHM() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  async function apiFetch(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (tg && tg.initData) {
      headers["X-Telegram-Init-Data"] = tg.initData;
    }
    const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    if (res.status === 401 || res.status === 403) {
      $("auth-blocker").classList.remove("hidden");
      throw new Error("Akses ditolak");
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
  }

  function initTelegram() {
    if (!tg) return;
    tg.ready();
    tg.expand();
    if (tg.BackButton) {
      tg.BackButton.onClick(() => {
        if (state.openModalId) {
          closeModal(state.openModalId);
        }
      });
    }
  }

  function updateBackButton() {
    if (!tg || !tg.BackButton) return;
    if (state.openModalId) tg.BackButton.show();
    else tg.BackButton.hide();
  }

  // ==========================
  // MODAL HELPERS
  // ==========================
  function openModal(id) {
    $(id).classList.remove("hidden");
    state.openModalId = id;
    updateBackButton();
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
    if (state.openModalId === id) {
      state.openModalId = null;
      updateBackButton();
    }
    if (id === "modal-photo-viewer") {
      $("photo-delete-confirm").classList.add("hidden");
      state.selectedPhotoId = null;
    }
  }

  // ==========================
  // HEADER & STATUS
  // ==========================
  function renderHeader() {
    $("device-name").textContent = state.status.deviceName;
    const badge = $("conn-badge");
    badge.classList.toggle("online", state.status.online);
    badge.classList.toggle("offline", !state.status.online);
    badge.querySelector(".pill-text").textContent = state.status.online ? "Online" : "Offline";

    const modeBadge = $("mode-badge");
    modeBadge.textContent = MODE_LABELS[state.status.mode] || "Normal";
    modeBadge.className = `mode-pill ${state.status.mode}`;

    $("last-motion-text").textContent = state.status.lastMotion;
    $("live-res-badge").textContent = state.settings.resolution.replace("x", "×");
  }

  function startClock() {
    const tick = () => {
      const d = new Date();
      $("live-clock").textContent =
        `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
    };
    tick();
    state.clockTimerId = setInterval(tick, 1000);
  }

  // ==========================
  // NAVIGASI TAB
  // ==========================
  function switchTab(tab) {
    if (state.activeTab === tab) return;
    if (state.activeTab === "live" && state.streamPlaying) {
      stopStream(); // Auto-pause hemat Tailscale Funnel
    }
    state.activeTab = tab;
    document.querySelectorAll(".nav-item").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tab}`);
    });
    haptic("light");
  }

  // ==========================
  // TAB 1: LIVE KAMERA
  // ==========================
  function setStreamUI(mode) {
    state.streamState = mode;
    $("live-paused").classList.toggle("hidden", mode !== "paused");
    $("live-loading").classList.toggle("hidden", mode !== "loading");
    $("live-offline").classList.toggle("hidden", mode !== "offline");

    const badge = $("live-status-pill");
    badge.className = `cam-badge ${mode}`;
    const labelMap = { paused: "TERJEDA", loading: "MEMUAT", live: "LIVE", offline: "OFFLINE" };
    badge.querySelector(".cam-badge-text").textContent = labelMap[mode] || "TERJEDA";

    const btnLabel = $("toggle-stream-label");
    btnLabel.textContent = mode === "live" || mode === "loading" ? "Jeda" : "Putar";
  }

  function startStream() {
    state.streamPlaying = true;
    setStreamUI("loading");

    if (USE_MOCK) {
      clearTimeout(state.mockStreamTimer);
      state.mockStreamTimer = setTimeout(() => {
        if (!state.streamPlaying) return;
        const mockCanvas = $("live-mock-canvas");
        mockCanvas.classList.remove("hidden");
        mockCanvas.innerHTML = `<span class="cam-chip">Simulasi Stream • ${state.settings.resolution.replace("x", "×")}</span>`;
        $("live-stream-img").classList.add("hidden");
        setStreamUI("live");
      }, 450);
      return;
    }

    const img = $("live-stream-img");
    $("live-mock-canvas").classList.add("hidden");
    img.classList.remove("hidden");
    img.onload = () => setStreamUI("live");
    img.onerror = () => {
      state.streamPlaying = false;
      img.src = "";
      setStreamUI("offline");
    };
    img.src = `${API_BASE}/api/stream?res=${encodeURIComponent(state.settings.resolution)}&t=${Date.now()}`;
  }

  function stopStream() {
    state.streamPlaying = false;
    clearTimeout(state.mockStreamTimer);
    const img = $("live-stream-img");
    img.onload = null;
    img.onerror = null;
    img.removeAttribute("src");
    img.classList.add("hidden");
    $("live-mock-canvas").classList.add("hidden");
    setStreamUI("paused");
  }

  async function takeManualSnapshot() {
    haptic("medium");
    if (USE_MOCK) {
      const today = getTodayISO();
      const hm = nowTimeHM();
      const newSnap = {
        id: `snap-${Date.now()}`,
        date: today,
        time: hm,
        trigger: "manual",
        pinned: false,
        note: "Snapshot manual dari tab Live.",
        url: state.snapshots[1]?.url || state.snapshots[0]?.url
      };
      state.snapshots.unshift(newSnap);
      renderGallery();
      showToast("Snapshot tersimpan ke Galeri");
      return;
    }

    try {
      await apiFetch("/api/snapshots/manual", { method: "POST" });
      haptic("success");
      showToast("Snapshot tersimpan ke Galeri");
      await loadSnapshotsFromAPI();
    } catch {
      haptic("error");
      showToast("Gagal mengambil snapshot");
    }
  }

  function openFullscreenLive() {
    const fsImg = $("fullscreen-img");
    if (USE_MOCK) {
      fsImg.src = state.snapshots[0]?.url || "";
    } else {
      fsImg.src = $("live-stream-img").src || `${API_BASE}/api/stream?t=${Date.now()}`;
    }
    openModal("modal-live-fullscreen");
  }

  // ==========================
  // TAB 2: GALERI FOTO
  // ==========================
  function renderStorage() {
    const used = Number(state.status.storageUsedGb || 0);
    const total = Number(state.status.storageTotalGb || 16);
    const pct = Math.min(100, Math.round((used / total) * 100));
    $("storage-percent").textContent = `${pct}%`;
    $("storage-text").textContent = `Terpakai ${used.toFixed(1)} GB dari ${total.toFixed(0)} GB`;

    const fill = $("storage-bar-fill");
    fill.style.width = `${pct}%`;
    fill.classList.toggle("warn", pct >= 70 && pct < 90);
    fill.classList.toggle("danger", pct >= 90);
  }

  function getFilteredSnapshots() {
    const today = getTodayISO();
    const yesterday = getYesterdayISO();
    return state.snapshots.filter((s) => {
      if (state.galleryRange === "today" && s.date !== today) return false;
      if (state.galleryRange === "yesterday" && s.date !== yesterday) return false;
      if (state.galleryRange === "date" && state.galleryDate && s.date !== state.galleryDate) return false;
      if (state.galleryTrigger === "pir" && s.trigger !== "pir") return false;
      if (state.galleryTrigger === "manual" && s.trigger !== "manual") return false;
      if (state.galleryTrigger === "pinned" && !s.pinned) return false;
      return true;
    });
  }

  function renderGallery() {
    renderStorage();
    const grid = $("gallery-grid");
    const items = getFilteredSnapshots();
    const visible = items.slice(0, state.galleryLimit);

    grid.innerHTML = "";
    $("gallery-empty").classList.toggle("hidden", items.length > 0);
    $("btn-load-more").classList.toggle("hidden", items.length <= state.galleryLimit);

    visible.forEach((snap) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "photo-tile";
      const trigLabel = snap.trigger === "pir" ? "PIR" : "Manual";
      btn.innerHTML = `
        <img src="${snap.url}" loading="lazy" alt="Foto ${snap.time}" />
        ${snap.pinned ? `<span class="photo-pin-badge" title="Di-pin">★</span>` : ""}
        <div class="photo-meta">
          <span class="mono">${snap.time}</span>
          <span>${trigLabel}</span>
        </div>
      `;
      btn.addEventListener("click", () => openPhotoViewer(snap.id));
      grid.appendChild(btn);
    });
  }

  function openPhotoViewer(id) {
    const snap = state.snapshots.find((s) => s.id === id);
    if (!snap) return;
    state.selectedPhotoId = id;
    $("viewer-img").src = snap.url;
    $("viewer-time").textContent = `${snap.date} • ${snap.time}`;
    $("viewer-trigger").textContent = snap.trigger === "pir" ? "Pemicu: Sensor PIR (HC-SR501)" : "Pemicu: Snapshot Manual";
    $("viewer-note").textContent = snap.note || "";
    $("btn-photo-pin").textContent = snap.pinned ? "Lepas Pin" : "Pin";
    $("photo-delete-confirm").classList.add("hidden");
    openModal("modal-photo-viewer");
  }

  // ==========================
  // TAB 3: SUARA & SPEAKER
  // ==========================
  function renderPhrases() {
    const list = $("quick-phrases-list");
    list.innerHTML = "";
    state.phrases.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "phrase-btn";
      btn.textContent = p.text;
      btn.addEventListener("click", () => sendTTS(p.text));
      list.appendChild(btn);
    });

    const manage = $("phrase-manage-list");
    manage.innerHTML = "";
    state.phrases.forEach((p) => {
      const row = document.createElement("div");
      row.className = "manage-item";
      row.innerHTML = `<span>${p.text}</span>`;
      const del = document.createElement("button");
      del.type = "button";
      del.className = "text-btn";
      del.style.color = "var(--danger)";
      del.textContent = "Hapus";
      del.addEventListener("click", () => {
        state.phrases = state.phrases.filter((x) => x.id !== p.id);
        renderPhrases();
      });
      row.appendChild(del);
      manage.appendChild(row);
    });
  }

  function setTtsStatus(text, kind) {
    const tag = $("tts-status");
    tag.textContent = text;
    tag.className = `status-tag ${kind}`;
    tag.classList.remove("hidden");
  }

  async function sendTTS(text) {
    const clean = (text || "").trim();
    if (!clean) {
      showToast("Tulis pesan terlebih dahulu");
      return;
    }
    haptic("medium");
    setTtsStatus("Memproses…", "processing");

    if (USE_MOCK) {
      setTimeout(() => {
        state.audioLogs.unshift({
          id: `a-${Date.now()}`,
          dir: "out",
          type: "TTS",
          text: clean,
          time: `${getTodayISO()} ${nowTimeHM()}`,
          status: state.status.mode === "night" ? "Ditahan (Malam)" : "Diputar"
        });
        renderAudioLogs();
        setTtsStatus("Diputar", "done");
        haptic("success");
        showToast("Pesan dikirim ke speaker teras");
      }, 450);
      return;
    }

    try {
      await apiFetch("/api/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "tts", text: clean })
      });
      setTtsStatus("Diputar", "done");
      haptic("success");
      showToast("Pesan diputar di teras");
    } catch {
      setTtsStatus("Gagal", "error");
      haptic("error");
      showToast("Gagal mengirim pesan suara");
    }
  }

  function renderAudioLogs() {
    const list = $("audio-logs-list");
    const items = state.audioLogs.filter((l) => l.dir === state.audioLogTab);
    list.innerHTML = "";
    if (items.length === 0) {
      list.innerHTML = `<p class="muted-text">Belum ada riwayat audio.</p>`;
      return;
    }
    items.forEach((l) => {
      const div = document.createElement("div");
      div.className = "log-item";
      div.innerHTML = `
        <div class="log-main">
          <p class="log-text">${l.text}</p>
          <p class="log-meta">${l.type} • ${l.time}</p>
        </div>
        <span class="agenda-badge">${l.status}</span>
      `;
      list.appendChild(div);
    });
  }

  async function toggleRecord() {
    const btn = $("btn-record");
    if (state.mediaRecorder && state.mediaRecorder.state === "recording") {
      state.mediaRecorder.stop();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("Browser tidak mendukung perekaman audio");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.recordedChunks = [];
      state.recordedBlob = null;
      state.recordSeconds = 0;

      const mr = new MediaRecorder(stream);
      state.mediaRecorder = mr;

      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) state.recordedChunks.push(e.data);
      };
      mr.onstop = () => {
        clearInterval(state.recordTimerId);
        stream.getTracks().forEach((t) => t.stop());
        btn.classList.remove("recording");
        $("record-hint").textContent = "Ketuk untuk mulai merekam (maks. 15 detik)";
        if (state.recordedChunks.length > 0) {
          state.recordedBlob = new Blob(state.recordedChunks, { type: mr.mimeType || "audio/webm" });
          $("audio-preview").src = URL.createObjectURL(state.recordedBlob);
          $("audio-preview-box").classList.remove("hidden");
        }
      };

      mr.start();
      haptic("medium");
      btn.classList.add("recording");
      $("record-hint").textContent = "Merekam… ketuk lagi untuk berhenti";
      $("audio-preview-box").classList.add("hidden");
      $("record-timer").textContent = "00:00 / 00:15";

      state.recordTimerId = setInterval(() => {
        state.recordSeconds += 1;
        $("record-timer").textContent = `00:${String(state.recordSeconds).padStart(2, "0")} / 00:15`;
        if (state.recordSeconds >= 15 && mr.state === "recording") {
          mr.stop();
        }
      }, 1000);
    } catch {
      showToast("Izin mikrofon ditolak");
    }
  }

  // ==========================
  // TAB 4: AGENDA & MODE RUMAH
  // ==========================
  function renderModes() {
    document.querySelectorAll(".mode-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === state.status.mode);
    });
    const banner = $("snooze-banner");
    if (state.snoozeUntil && state.snoozeUntil > Date.now()) {
      const d = new Date(state.snoozeUntil);
      $("snooze-text").textContent = `Notifikasi PIR dijeda hingga ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      banner.classList.remove("hidden");
    } else {
      state.snoozeUntil = null;
      banner.classList.add("hidden");
    }
  }

  function formatRepeat(ag) {
    if (ag.repeat === "daily") return "Harian";
    if (ag.repeat === "once") return ag.date || "Sekali";
    if (ag.repeat === "custom") {
      return (ag.days || []).map((d) => DAY_LABELS[d]).join(", ") || "Kustom";
    }
    return "Harian";
  }

  function formatAction(ag) {
    if (ag.action === "telegram") return "Telegram";
    if (ag.action === "speaker") return "Speaker Teras";
    if (ag.action === "both") return "Telegram & Speaker";
    if (ag.action === "mode") return `Ubah ke Mode ${MODE_LABELS[ag.targetMode] || "Normal"}`;
    return ag.action;
  }

  function renderAgendas() {
    const list = $("agenda-list");
    list.innerHTML = "";
    $("agenda-empty").classList.toggle("hidden", state.agendas.length > 0);

    state.agendas.forEach((ag) => {
      const card = document.createElement("div");
      card.className = `agenda-card ${ag.active ? "" : "inactive"}`;

      const info = document.createElement("button");
      info.type = "button";
      info.className = "agenda-info";
      info.innerHTML = `
        <div class="agenda-time-row">
          <span class="agenda-time mono">${ag.time}</span>
          <span class="agenda-badge">${formatRepeat(ag)}</span>
        </div>
        <p class="agenda-title">${ag.title}</p>
        <p class="agenda-meta">${formatAction(ag)}${ag.message ? ` • ${ag.message}` : ""}</p>
      `;
      info.addEventListener("click", () => openAgendaModal(ag));

      const sw = document.createElement("input");
      sw.type = "checkbox";
      sw.className = "switch-input";
      sw.checked = Boolean(ag.active);
      sw.addEventListener("change", () => {
        ag.active = sw.checked;
        card.classList.toggle("inactive", !ag.active);
        haptic("light");
        showToast(ag.active ? "Agenda diaktifkan" : "Agenda dinonaktifkan");
      });

      card.appendChild(info);
      card.appendChild(sw);
      list.appendChild(card);
    });
  }

  function syncAgendaFormFields() {
    const rep = $("agenda-repeat").value;
    $("agenda-date-group").classList.toggle("hidden", rep !== "once");
    $("agenda-days-group").classList.toggle("hidden", rep !== "custom");

    const act = $("agenda-action").value;
    $("agenda-mode-group").classList.toggle("hidden", act !== "mode");
  }

  function openAgendaModal(ag = null) {
    $("agenda-modal-title").textContent = ag ? "Edit Agenda" : "Tambah Agenda";
    $("agenda-id").value = ag ? ag.id : "";
    $("agenda-title").value = ag ? ag.title : "";
    $("agenda-time").value = ag ? ag.time : "07:00";
    $("agenda-repeat").value = ag ? ag.repeat : "daily";
    $("agenda-date").value = ag && ag.date ? ag.date : getTodayISO();
    $("agenda-action").value = ag ? ag.action : "telegram";
    $("agenda-target-mode").value = ag && ag.targetMode ? ag.targetMode : "normal";
    $("agenda-message").value = ag && ag.message ? ag.message : "";

    const activeDays = new Set(ag && ag.days ? ag.days : []);
    document.querySelectorAll(".day-chip").forEach((c) => {
      c.classList.toggle("active", activeDays.has(Number(c.dataset.day)));
    });

    $("btn-delete-agenda").classList.toggle("hidden", !ag);
    syncAgendaFormFields();
    openModal("modal-agenda");
  }

  // ==========================
  // PENGATURAN
  // ==========================
  function renderSettings() {
    $("set-resolution").value = state.settings.resolution;
    $("set-autostart").checked = state.settings.autostart;
    $("set-cooldown").value = String(state.settings.cooldown);
    $("set-retention").value = String(state.settings.retention);
    $("set-show-lcd").checked = state.settings.showLcd;

    $("speaker-volume").value = state.settings.volume;
    $("speaker-volume-val").textContent = `${state.settings.volume}%`;
    $("lcd-expression-section").classList.toggle("hidden", !state.settings.showLcd);

    document.querySelectorAll(".expr-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.expr === state.settings.expression);
    });

    $("info-stb-ram").textContent = state.status.stbRam;
    $("info-stb-storage").textContent = `${(state.status.storageTotalGb - state.status.storageUsedGb).toFixed(1)} GB`;
    $("info-stb-uptime").textContent = state.status.stbUptime;
    $("info-esp-last").textContent = state.status.espLastSeen;
    $("info-data-mode").textContent = USE_MOCK ? "Simulasi (MOCK)" : "Live API STB";

    const fl = $("family-list");
    fl.innerHTML = "";
    state.status.familyUsers.forEach((u) => {
      const li = document.createElement("li");
      li.innerHTML = `<span>${u.name}</span><span class="muted-text">${u.role}</span>`;
      fl.appendChild(li);
    });
  }

  // ==========================
  // API LIVE LOADER (saat USE_MOCK = false)
  // ==========================
  async function loadSnapshotsFromAPI() {
    const data = await apiFetch("/api/snapshots");
    state.snapshots = data.items || [];
    renderGallery();
  }

  // ==========================
  // EVENT BINDINGS
  // ==========================
  function bindEvents() {
    // Bottom nav
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Tutup modal dari backdrop / tombol X
    document.querySelectorAll("[data-close-modal]").forEach((el) => {
      el.addEventListener("click", () => closeModal(el.dataset.closeModal));
    });

    // Header Settings
    $("btn-open-settings").addEventListener("click", () => {
      renderSettings();
      openModal("modal-settings");
    });

    // Auto-pause saat Telegram di-minimize atau pindah aplikasi
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && state.streamPlaying) {
        stopStream();
      }
    });

    // Live Controls
    $("btn-play-overlay").addEventListener("click", startStream);
    $("btn-retry-stream").addEventListener("click", startStream);
    $("btn-toggle-stream").addEventListener("click", () => {
      if (state.streamPlaying) stopStream();
      else startStream();
    });
    $("btn-snapshot").addEventListener("click", takeManualSnapshot);
    $("btn-fullscreen").addEventListener("click", openFullscreenLive);
    $("btn-close-fullscreen").addEventListener("click", () => closeModal("modal-live-fullscreen"));
    $("btn-quick-talk").addEventListener("click", () => switchTab("audio"));

    // Galeri Filters
    document.querySelectorAll("[data-range]").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll("[data-range]").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        state.galleryRange = chip.dataset.range;
        state.galleryDate = "";
        $("gallery-date-picker").value = "";
        state.galleryLimit = 20;
        renderGallery();
      });
    });

    $("gallery-date-picker").addEventListener("change", (e) => {
      const val = e.target.value;
      if (!val) return;
      document.querySelectorAll("[data-range]").forEach((c) => c.classList.remove("active"));
      state.galleryRange = "date";
      state.galleryDate = val;
      renderGallery();
    });

    document.querySelectorAll("[data-trigger]").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll("[data-trigger]").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        state.galleryTrigger = chip.dataset.trigger;
        state.galleryLimit = 20;
        renderGallery();
      });
    });

    $("btn-load-more").addEventListener("click", () => {
      state.galleryLimit += 20;
      renderGallery();
    });

    // Photo Viewer Actions
    $("btn-photo-send").addEventListener("click", () => {
      haptic("success");
      showToast("Foto diteruskan ke chat Telegram");
    });

    $("btn-photo-pin").addEventListener("click", () => {
      const snap = state.snapshots.find((s) => s.id === state.selectedPhotoId);
      if (!snap) return;
      snap.pinned = !snap.pinned;
      $("btn-photo-pin").textContent = snap.pinned ? "Lepas Pin" : "Pin";
      haptic("light");
      renderGallery();
      showToast(snap.pinned ? "Foto di-pin (aman dari auto-delete)" : "Pin dilepas");
    });

    $("btn-photo-delete").addEventListener("click", () => {
      $("photo-delete-confirm").classList.remove("hidden");
    });
    $("btn-cancel-delete").addEventListener("click", () => {
      $("photo-delete-confirm").classList.add("hidden");
    });
    $("btn-confirm-delete").addEventListener("click", () => {
      state.snapshots = state.snapshots.filter((s) => s.id !== state.selectedPhotoId);
      closeModal("modal-photo-viewer");
      renderGallery();
      haptic("warning");
      showToast("Foto dihapus");
    });

    // Audio Tab
    $("tts-input").addEventListener("input", (e) => {
      $("tts-counter").textContent = `${e.target.value.length} / 200`;
    });
    $("btn-tts-send").addEventListener("click", () => {
      sendTTS($("tts-input").value);
      $("tts-input").value = "";
      $("tts-counter").textContent = "0 / 200";
    });

    $("btn-open-phrase-modal").addEventListener("click", () => openModal("modal-phrase"));
    $("phrase-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const val = $("phrase-text").value.trim();
      if (!val) return;
      state.phrases.push({ id: `p-${Date.now()}`, text: val });
      $("phrase-text").value = "";
      renderPhrases();
      showToast("Pesan cepat ditambahkan");
    });

    $("btn-record").addEventListener("click", toggleRecord);
    $("btn-voice-discard").addEventListener("click", () => {
      state.recordedBlob = null;
      $("audio-preview-box").classList.add("hidden");
      $("record-timer").textContent = "00:00 / 00:15";
    });
    $("btn-voice-send").addEventListener("click", () => {
      if (!state.recordedBlob) return;
      haptic("success");
      state.audioLogs.unshift({
        id: `a-${Date.now()}`,
        dir: "out",
        type: "Voice Note",
        text: `Pesan suara (${Math.max(1, state.recordSeconds)} detik)`,
        time: `${getTodayISO()} ${nowTimeHM()}`,
        status: state.status.mode === "night" ? "Ditahan (Malam)" : "Diputar"
      });
      $("audio-preview-box").classList.add("hidden");
      state.recordedBlob = null;
      renderAudioLogs();
      showToast("Pesan suara dikirim ke speaker teras");
    });

    $("speaker-volume").addEventListener("input", (e) => {
      state.settings.volume = Number(e.target.value);
      $("speaker-volume-val").textContent = `${state.settings.volume}%`;
    });

    document.querySelectorAll(".expr-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.settings.expression = btn.dataset.expr;
        document.querySelectorAll(".expr-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        haptic("light");
        showToast(`Ekspresi LCD diubah ke ${btn.textContent}`);
      });
    });

    document.querySelectorAll("[data-log-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-log-tab]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.audioLogTab = btn.dataset.logTab;
        renderAudioLogs();
      });
    });

    // Mode Rumah & Snooze
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.status.mode = btn.dataset.mode;
        renderHeader();
        renderModes();
        haptic("medium");
        showToast(`Mode rumah: ${MODE_LABELS[state.status.mode]}`);
      });
    });

    document.querySelectorAll(".snooze-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const min = Number(btn.dataset.min);
        state.snoozeUntil = Date.now() + min * 60 * 1000;
        renderModes();
        haptic("light");
        showToast(`Notifikasi PIR dijeda ${min} menit`);
      });
    });

    $("btn-cancel-snooze").addEventListener("click", () => {
      state.snoozeUntil = null;
      renderModes();
      showToast("Notifikasi PIR aktif kembali");
    });

    // Agenda Modal
    $("btn-open-agenda-modal").addEventListener("click", () => openAgendaModal(null));
    $("agenda-repeat").addEventListener("change", syncAgendaFormFields);
    $("agenda-action").addEventListener("change", syncAgendaFormFields);

    document.querySelectorAll(".day-chip").forEach((chip) => {
      chip.addEventListener("click", () => chip.classList.toggle("active"));
    });

    $("agenda-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const id = $("agenda-id").value;
      const days = Array.from(document.querySelectorAll(".day-chip.active")).map((c) => Number(c.dataset.day));
      const item = {
        id: id || `ag-${Date.now()}`,
        title: $("agenda-title").value.trim(),
        time: $("agenda-time").value,
        repeat: $("agenda-repeat").value,
        date: $("agenda-date").value,
        days,
        action: $("agenda-action").value,
        targetMode: $("agenda-target-mode").value,
        message: $("agenda-message").value.trim(),
        active: true
      };
      if (!item.title) return;

      if (id) {
        const idx = state.agendas.findIndex((a) => a.id === id);
        if (idx >= 0) state.agendas[idx] = { ...state.agendas[idx], ...item };
      } else {
        state.agendas.push(item);
      }
      closeModal("modal-agenda");
      renderAgendas();
      haptic("success");
      showToast(id ? "Agenda diperbarui" : "Agenda ditambahkan");
    });

    $("btn-delete-agenda").addEventListener("click", () => {
      const id = $("agenda-id").value;
      state.agendas = state.agendas.filter((a) => a.id !== id);
      closeModal("modal-agenda");
      renderAgendas();
      haptic("warning");
      showToast("Agenda dihapus");
    });

    // Settings Inputs
    $("set-resolution").addEventListener("change", (e) => {
      state.settings.resolution = e.target.value;
      renderHeader();
      showToast("Resolusi default diperbarui");
    });
    $("set-autostart").addEventListener("change", (e) => {
      state.settings.autostart = e.target.checked;
    });
    $("set-cooldown").addEventListener("change", (e) => {
      state.settings.cooldown = Number(e.target.value);
      showToast(`Cooldown PIR: ${state.settings.cooldown} detik`);
    });
    $("set-retention").addEventListener("change", (e) => {
      state.settings.retention = Number(e.target.value);
      showToast(`Retensi foto: ${state.settings.retention} hari`);
    });
    $("set-show-lcd").addEventListener("change", (e) => {
      state.settings.showLcd = e.target.checked;
      $("lcd-expression-section").classList.toggle("hidden", !state.settings.showLcd);
    });
  }

  // ==========================
  // INIT
  // ==========================
  function init() {
    initTelegram();
    bindEvents();
    startClock();
    renderHeader();
    renderGallery();
    renderPhrases();
    renderAudioLogs();
    renderModes();
    renderAgendas();
    renderSettings();
    setStreamUI("paused");

    if (state.settings.autostart) {
      startStream();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();