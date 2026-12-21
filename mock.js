// Data dummy untuk uji tampilan sebelum backend STB Armbian aktif.
// Ubah USE_MOCK menjadi false di app.js saat sudah terhubung ke FastAPI.

function makeMockThumb(label, timeStr, bgA, bgB, accent) {
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgA}"/>
        <stop offset="100%" stop-color="${bgB}"/>
      </linearGradient>
    </defs>
    <rect width="320" height="240" fill="url(#g)"/>
    <rect x="0" y="168" width="320" height="72" fill="rgba(0,0,0,0.28)"/>
    <circle cx="160" cy="108" r="30" fill="${accent}" opacity="0.22"/>
    <circle cx="160" cy="96" r="14" fill="rgba(255,255,255,0.65)"/>
    <path d="M134 148c0-15 12-26 26-26s26 11 26 26" fill="rgba(255,255,255,0.55)"/>
    <text x="14" y="26" fill="rgba(255,255,255,0.9)" font-family="sans-serif" font-size="13" font-weight="700">TERAS DEPAN</text>
    <text x="14" y="206" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="700">${label}</text>
    <text x="14" y="226" fill="rgba(255,255,255,0.8)" font-family="monospace" font-size="12">${timeStr}</text>
  </svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.trim());
}

function getDateOffsetISO(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const TODAY_ISO = getDateOffsetISO(0);
const YESTERDAY_ISO = getDateOffsetISO(1);
const TWODAYS_ISO = getDateOffsetISO(2);

window.MOCK_DATA = {
  status: {
    deviceName: "Teras Depan",
    online: true,
    mode: "normal", // normal | away | night
    lastMotion: `${TODAY_ISO} 14:23`,
    stbRam: "712 MB / 2 GB",
    storageUsedGb: 3.4,
    storageTotalGb: 16.0,
    stbUptime: "4 hari 11 jam",
    espLastSeen: "Baru saja",
    familyUsers: [
      { name: "Kamu (Admin)", role: "Owner" },
      { name: "Rumah Utama", role: "Keluarga" },
      { name: "HP Cadangan", role: "Keluarga" }
    ]
  },

  settings: {
    resolution: "640x480",
    autostart: false,
    cooldown: 30,
    retention: 14,
    showLcd: true,
    volume: 80,
    expression: "normal"
  },

  snapshots: [
    {
      id: "snap-101",
      date: TODAY_ISO,
      time: "14:23",
      trigger: "pir",
      pinned: true,
      note: "Kurir paket meletakkan kardus di teras.",
      url: makeMockThumb("Gerakan PIR Terdeteksi", `${TODAY_ISO} 14:23`, "#1e3a8a", "#0f172a", "#60a5fa")
    },
    {
      id: "snap-102",
      date: TODAY_ISO,
      time: "11:05",
      trigger: "manual",
      pinned: false,
      note: "Snapshot manual dari tab Live.",
      url: makeMockThumb("Snapshot Manual", `${TODAY_ISO} 11:05`, "#065f46", "#111827", "#34d399")
    },
    {
      id: "snap-103",
      date: TODAY_ISO,
      time: "08:41",
      trigger: "pir",
      pinned: false,
      note: "Pergerakan di area pintu pagar.",
      url: makeMockThumb("Gerakan PIR Terdeteksi", `${TODAY_ISO} 08:41`, "#374151", "#111827", "#fbbf24")
    },
    {
      id: "snap-104",
      date: YESTERDAY_ISO,
      time: "19:18",
      trigger: "pir",
      pinned: true,
      note: "Tamu mengetuk pintu saat malam.",
      url: makeMockThumb("Tamu Malam Hari", `${YESTERDAY_ISO} 19:18`, "#312e81", "#09090b", "#a78bfa")
    },
    {
      id: "snap-105",
      date: YESTERDAY_ISO,
      time: "16:02",
      trigger: "pir",
      pinned: false,
      note: "Gerakan singkat di depan teras.",
      url: makeMockThumb("Gerakan PIR Terdeteksi", `${YESTERDAY_ISO} 16:02`, "#7c2d12", "#1c1917", "#fb923c")
    },
    {
      id: "snap-106",
      date: TWODAYS_ISO,
      time: "09:12",
      trigger: "manual",
      pinned: false,
      note: "Cek sudut kamera pagi hari.",
      url: makeMockThumb("Snapshot Manual", `${TWODAYS_ISO} 09:12`, "#164e63", "#0f172a", "#22d3ee")
    }
  ],

  phrases: [
    { id: "p-1", text: "Sebentar ya, tunggu dulu." },
    { id: "p-2", text: "Paket taruh di teras saja." },
    { id: "p-3", text: "Terima kasih!" },
    { id: "p-4", text: "Sedang tidak di rumah." }
  ],

  audioLogs: [
    { id: "a-1", dir: "out", type: "TTS", text: "Paket taruh di teras saja.", time: `${TODAY_ISO} 14:24`, status: "Diputar" },
    { id: "a-2", dir: "out", type: "Voice Note", text: "Pesan suara (6 detik)", time: `${TODAY_ISO} 11:08`, status: "Diputar" },
    { id: "a-3", dir: "in", type: "Mic Tamu", text: "Rekaman suara depan pintu (8 detik)", time: `${TODAY_ISO} 14:23`, status: "Tersimpan" },
    { id: "a-4", dir: "in", type: "Mic Tamu", text: "Rekaman suara depan pintu (5 detik)", time: `${YESTERDAY_ISO} 19:18`, status: "Tersimpan" }
  ],

  agendas: [
    {
      id: "ag-1",
      title: "Aktifkan Mode Malam",
      time: "22:00",
      repeat: "daily",
      date: "",
      days: [],
      action: "mode",
      targetMode: "night",
      message: "Speaker teras dibisukan otomatis.",
      active: true
    },
    {
      id: "ag-2",
      title: "Kembali ke Mode Normal",
      time: "06:00",
      repeat: "daily",
      date: "",
      days: [],
      action: "mode",
      targetMode: "normal",
      message: "Mode normal aktif kembali.",
      active: true
    },
    {
      id: "ag-3",
      title: "Pengingat Keluarkan Sampah",
      time: "07:00",
      repeat: "custom",
      date: "",
      days: [1, 4],
      action: "both",
      targetMode: "normal",
      message: "Jangan lupa keluarkan sampah pagi ini.",
      active: true
    }
  ]
};