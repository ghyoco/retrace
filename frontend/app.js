/*
  Retrace frontend

  Menyambungkan ke model:
  Isi API_URL dengan endpoint backend. Frontend mengirim POST multipart/form-data
  dengan field "image" (file gambar), lalu mengharapkan JSON:

    {
      "mask": "data:image/png;base64,...",   // atau URL ke PNG mask
      "accuracy": 0.9612                     // 0–1 atau 0–100
    }

  Selama API_URL kosong, halaman berjalan dalam mode demo: peta pembuluh
  darah dibuat dengan filter gambar sederhana di browser (bukan model), dan
  accuracy tidak ditampilkan.
*/
const API_URL = "";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];

const $ = (id) => document.getElementById(id);

const els = {
  fileInput: $("file-input"),
  dropzone: $("dropzone"),
  inputImage: $("input-image"),
  inputMeta: $("input-meta"),
  replaceBtn: $("replace-btn"),
  resultStage: $("result-stage"),
  resultImage: $("result-image"),
  resultMeta: $("result-meta"),
  errorText: $("error-text"),
  downloadBtn: $("download-btn"),
  runBtn: $("run-btn"),
  runHint: $("run-hint"),
  accuracyValue: $("accuracy-value"),
  accuracyFill: $("accuracy-fill"),
  accuracyNote: $("accuracy-note"),
  modelStatus: $("model-status"),
  modelStatusText: $("model-status-text"),
};

const isLive = API_URL.trim() !== "";

let currentFile = null;
let currentObjectUrl = null;
let runToken = 0;

/* ---------- Status model ---------- */

els.modelStatus.dataset.mode = isLive ? "live" : "demo";
els.modelStatusText.textContent = isLive ? "Model terhubung" : "Mode demo";

/* ---------- Input ---------- */

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function setInputError(message) {
  els.inputMeta.textContent = message;
  els.inputMeta.classList.add("is-error");
}

function handleFile(file) {
  if (!file) return;

  if (!ACCEPTED_TYPES.includes(file.type)) {
    setInputError("Format tidak didukung. Pakai PNG, JPG, atau WebP.");
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    setInputError(`File terlalu besar (${formatBytes(file.size)}). Maksimal 20 MB.`);
    return;
  }

  const url = URL.createObjectURL(file);
  const probe = new Image();
  probe.onload = () => {
    if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = url;
    currentFile = file;

    els.inputImage.src = url;
    els.inputImage.alt = `Foto fundus yang diunggah: ${file.name}`;
    els.inputImage.hidden = false;
    els.dropzone.dataset.state = "filled";
    els.replaceBtn.hidden = false;

    els.inputMeta.classList.remove("is-error");
    els.inputMeta.textContent = `${file.name} · ${probe.naturalWidth}×${probe.naturalHeight} px · ${formatBytes(file.size)}`;

    resetResult();
    els.runBtn.disabled = false;
    els.runHint.textContent = "Siap diproses.";
  };
  probe.onerror = () => {
    URL.revokeObjectURL(url);
    setInputError("Gambar tidak bisa dibaca. Coba file lain.");
  };
  probe.src = url;
}

els.fileInput.addEventListener("change", () => {
  handleFile(els.fileInput.files[0]);
  els.fileInput.value = "";
});

els.replaceBtn.addEventListener("click", () => els.fileInput.click());

// Klik pada gambar yang sudah diunggah juga membuka pemilih file.
els.inputImage.addEventListener("click", () => els.fileInput.click());
els.inputImage.style.cursor = "pointer";

let dragDepth = 0;

els.dropzone.addEventListener("dragenter", (event) => {
  event.preventDefault();
  dragDepth += 1;
  els.dropzone.classList.add("is-dragging");
});

els.dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});

els.dropzone.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) els.dropzone.classList.remove("is-dragging");
});

els.dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dragDepth = 0;
  els.dropzone.classList.remove("is-dragging");
  handleFile(event.dataTransfer.files[0]);
});

// File yang dilepas di luar dropzone jangan sampai membuka tab baru.
window.addEventListener("dragover", (event) => event.preventDefault());
window.addEventListener("drop", (event) => event.preventDefault());

/* ---------- Hasil ---------- */

function setResultState(state) {
  els.resultStage.dataset.state = state;
  els.resultStage.setAttribute("aria-busy", state === "loading" ? "true" : "false");
}

function setAccuracy(value, note) {
  if (value == null) {
    els.accuracyValue.textContent = "—";
    els.accuracyFill.style.transform = "scaleX(0)";
  } else {
    els.accuracyValue.textContent = `${value.toFixed(2)}%`;
    els.accuracyFill.style.transform = `scaleX(${value / 100})`;
  }
  els.accuracyNote.textContent = note;
}

function resetResult() {
  runToken += 1;
  setResultState("empty");
  els.resultImage.hidden = true;
  els.resultImage.removeAttribute("src");
  els.downloadBtn.hidden = true;
  els.downloadBtn.removeAttribute("href");
  els.resultMeta.textContent = "Menunggu input";
  setAccuracy(null, "Belum ada hasil");
  setBusy(false);
}

function setBusy(busy) {
  els.runBtn.classList.toggle("is-busy", busy);
  els.runBtn.querySelector(".btn-label").textContent = busy ? "Memproses…" : "Retrace";
  els.runBtn.disabled = busy || !currentFile;
}

function normalizeAccuracy(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  const percent = value <= 1 ? value * 100 : value;
  return Math.min(100, Math.max(0, percent));
}

async function predictWithApi(file) {
  const body = new FormData();
  body.append("image", file);

  const response = await fetch(API_URL, { method: "POST", body });
  if (!response.ok) {
    throw new Error(`Server membalas ${response.status}.`);
  }
  const data = await response.json();
  if (!data.mask) throw new Error("Respons server tidak berisi mask.");
  return { mask: data.mask, accuracy: normalizeAccuracy(data.accuracy) };
}

async function runRetrace() {
  if (!currentFile) return;

  const token = ++runToken;
  const started = performance.now();
  setBusy(true);
  setResultState("loading");
  els.resultImage.hidden = true;
  els.downloadBtn.hidden = true;
  els.resultMeta.textContent = "Memproses…";
  setAccuracy(null, "Menghitung…");
  els.runHint.textContent = "Model sedang bekerja.";

  try {
    const result = isLive
      ? await predictWithApi(currentFile)
      : await demoSegment(els.inputImage);

    // Jaga agar animasi loading sempat terlihat dan tidak berkedip.
    const elapsed = performance.now() - started;
    if (elapsed < 700) await new Promise((r) => setTimeout(r, 700 - elapsed));
    if (token !== runToken) return;

    els.resultImage.src = await tintMask(result.mask);
    await els.resultImage.decode().catch(() => {});
    if (token !== runToken) return;

    els.resultImage.hidden = false;
    els.resultImage.classList.remove("is-revealed");
    void els.resultImage.offsetWidth;
    els.resultImage.classList.add("is-revealed");
    setResultState("done");

    els.downloadBtn.href = result.mask;
    els.downloadBtn.download = `${currentFile.name.replace(/\.[^.]+$/, "")}-mask.png`;
    els.downloadBtn.hidden = false;

    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    els.resultMeta.textContent = isLive
      ? `Selesai dalam ${seconds} dtk`
      : `Pratinjau demo · filter browser, bukan model · ${seconds} dtk`;

    if (result.accuracy != null) {
      setAccuracy(result.accuracy, "Piksel yang diklasifikasikan dengan benar");
    } else {
      setAccuracy(null, isLive
        ? "Server tidak mengirim nilai accuracy"
        : "Mode demo · muncul setelah model tersambung");
    }
    els.runHint.textContent = "Selesai. Unggah foto lain untuk mencoba lagi.";
  } catch (error) {
    if (token !== runToken) return;
    console.error(error);
    els.errorText.textContent = error.message || "Coba lagi sebentar lagi.";
    setResultState("error");
    els.resultMeta.textContent = "Gagal";
    setAccuracy(null, "Tidak ada hasil");
    els.runHint.textContent = "Terjadi kesalahan. Coba tekan Retrace lagi.";
  } finally {
    if (token === runToken) setBusy(false);
  }
}

els.runBtn.addEventListener("click", runRetrace);

/* ---------- Pewarnaan mask ---------- */

function parseHexColor(hex) {
  const value = hex.trim().replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/*
  Mask dari model berupa putih (pembuluh) di atas hitam. Untuk tampilan,
  terang tiap piksel dipakai sebagai kekuatan warna --vessel di atas latar gelap.
  Kalau gambar tidak bisa dibaca (mis. URL lintas domain tanpa CORS),
  mask asli ditampilkan apa adanya.
*/
function tintMask(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const px = data.data;

        const css = getComputedStyle(document.documentElement);
        const [vr, vg, vb] = parseHexColor(css.getPropertyValue("--vessel") || "#34d3c4");
        const [br, bg, bb] = [8, 11, 13];

        for (let i = 0; i < px.length; i += 4) {
          const t = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) / 255;
          px[i] = br + (vr - br) * t;
          px[i + 1] = bg + (vg - bg) * t;
          px[i + 2] = bb + (vb - bb) * t;
          px[i + 3] = 255;
        }
        ctx.putImageData(data, 0, 0);
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

/* ---------- Mode demo ---------- */

/*
  Perkiraan kasar pembuluh darah: pembuluh lebih gelap dari sekitarnya di
  kanal hijau. Ambil selisih rata-rata lokal dengan piksel, lalu ambil
  persentil atas di dalam area retina. Hanya untuk mencoba alur UI.
*/
function demoSegment(img) {
  return new Promise((resolve, reject) => {
    // Beri kesempatan browser menggambar state loading dulu.
    requestAnimationFrame(() => setTimeout(() => {
      try {
        resolve({ mask: segmentInBrowser(img), accuracy: null });
      } catch (error) {
        reject(error);
      }
    }, 30));
  });
}

function segmentInBrowser(img) {
  const maxSide = 1024;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  const src = pixels.data;

  const n = w * h;
  const green = new Float32Array(n);
  const fov = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const r = src[i * 4];
    const g = src[i * 4 + 1];
    const b = src[i * 4 + 2];
    green[i] = g;
    fov[i] = (r + g + b) / 3 > 18 ? 1 : 0;
  }

  // Integral image untuk rata-rata lokal yang cepat, hanya menghitung piksel retina.
  const W = w + 1;
  const sumG = new Float64Array(W * (h + 1));
  const sumF = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y += 1) {
    let rowG = 0;
    let rowF = 0;
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      rowG += fov[i] ? green[i] : 0;
      rowF += fov[i];
      sumG[(y + 1) * W + x + 1] = sumG[y * W + x + 1] + rowG;
      sumF[(y + 1) * W + x + 1] = sumF[y * W + x + 1] + rowF;
    }
  }

  const radius = Math.max(3, Math.round(Math.max(w, h) / 70));
  const diff = new Float32Array(n);
  const inside = [];
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!fov[i]) continue;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w, x + radius + 1);
      const area = (y1 - y0) * (x1 - x0);
      const count = sumF[y1 * W + x1] - sumF[y0 * W + x1] - sumF[y1 * W + x0] + sumF[y0 * W + x0];
      // Abaikan tepi lingkaran retina agar tidak muncul cincin palsu.
      if (count < area * 0.85) continue;
      const total = sumG[y1 * W + x1] - sumG[y0 * W + x1] - sumG[y1 * W + x0] + sumG[y0 * W + x0];
      diff[i] = total / count - green[i];
      inside.push(i);
    }
  }

  const out = ctx.createImageData(w, h);
  const dst = out.data;
  for (let i = 0; i < n; i += 1) {
    dst[i * 4] = 8;
    dst[i * 4 + 1] = 10;
    dst[i * 4 + 2] = 12;
    dst[i * 4 + 3] = 255;
  }

  if (inside.length) {
    const values = inside.map((i) => diff[i]).sort((a, b) => a - b);
    const threshold = Math.max(2, values[Math.floor(values.length * 0.88)]);
    for (const i of inside) {
      if (diff[i] > threshold) {
        dst[i * 4] = 255;
        dst[i * 4 + 1] = 255;
        dst[i * 4 + 2] = 255;
      }
    }
  }

  ctx.putImageData(out, 0, 0);
  return canvas.toDataURL("image/png");
}
