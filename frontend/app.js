const MAX_FILE_BYTES = 20 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];
const SPACE_ORIGIN = "https://ghyoco-retrace-backend.hf.space";
const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const API_ORIGIN = isLocal ? location.origin : SPACE_ORIGIN;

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
  coverageValue: $("coverage-value"),
  coverageFill: $("coverage-fill"),
  coverageNote: $("coverage-note"),
  modelStatus: $("model-status"),
  modelStatusText: $("model-status-text"),
};

let currentFile = null;
let currentObjectUrl = null;
let runToken = 0;

/* ---------- Status model ---------- */

function showModel(model) {
  els.modelStatus.dataset.mode = model ? "live" : "offline";
  els.modelStatusText.textContent = model ? `Model ${model} terhubung` : "Model tidak terhubung";
}

async function checkModel() {
  try {
    const response = await fetch(`${API_ORIGIN}/api/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const health = await response.json();
    const ready = response.ok && health.ready && health.model === "E4";
    showModel(ready ? health.model : null);
    return ready ? (health.transport || "fastapi") : null;
  } catch {
    showModel(null);
    return null;
  }
}

const initialTransport = checkModel();

/* ---------- Input ---------- */

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function setInputError(message) {
  els.inputMeta.textContent = message;
  els.inputMeta.classList.add("is-error");
}

function clearInput() {
  if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
  currentObjectUrl = null;
  currentFile = null;
  els.inputImage.hidden = true;
  els.inputImage.removeAttribute("src");
  els.dropzone.dataset.state = "empty";
  els.replaceBtn.hidden = true;
  els.runHint.textContent = "Unggah foto fundus dulu.";
  resetResult();
}

function showInput(file, probe) {
  currentFile = file;
  currentObjectUrl = probe.src;
  els.inputImage.src = probe.src;
  els.inputImage.alt = `Foto fundus yang diunggah: ${file.name}`;
  els.inputImage.hidden = false;
  els.dropzone.dataset.state = "filled";
  els.replaceBtn.hidden = false;
  els.inputMeta.classList.remove("is-error");
  els.inputMeta.textContent = `${file.name} · ${probe.naturalWidth}×${probe.naturalHeight} px · ${formatBytes(file.size)}`;
  els.runBtn.disabled = false;
  els.runHint.textContent = isLocal
    ? "Foto diproses di server lokal."
    : "Saat kamu menekan Retrace, foto dikirim ke Hugging Face.";
}

async function handleFile(file) {
  if (!file) return;
  clearInput();
  const token = runToken;
  if (!ACCEPTED_TYPES.includes(file.type)) {
    return setInputError("Format tidak didukung. Pakai PNG, JPG, atau WebP.");
  }
  if (file.size > MAX_FILE_BYTES) {
    return setInputError(`File terlalu besar (${formatBytes(file.size)}). Maksimal 20 MB.`);
  }

  const probe = new Image();
  probe.src = URL.createObjectURL(file);
  try {
    await probe.decode();
    if (token !== runToken) return;
    if (probe.naturalWidth * probe.naturalHeight > 24_000_000) {
      return setInputError("Resolusi terlalu besar. Maksimal 24 megapiksel.");
    }
    showInput(file, probe);
  } catch {
    if (token === runToken) setInputError("Gambar tidak bisa dibaca. Coba file lain.");
  } finally {
    if (probe.src !== currentObjectUrl) URL.revokeObjectURL(probe.src);
  }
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

function setCoverage(value, note) {
  if (value == null) {
    els.coverageValue.textContent = "—";
    els.coverageFill.style.transform = "scaleX(0)";
  } else {
    els.coverageValue.textContent = `${(value * 100).toFixed(2)}%`;
    els.coverageFill.style.transform = `scaleX(${value})`;
  }
  els.coverageNote.textContent = note;
}

function resetResult() {
  runToken += 1;
  setResultState("empty");
  els.resultImage.hidden = true;
  els.resultImage.removeAttribute("src");
  els.downloadBtn.hidden = true;
  els.downloadBtn.removeAttribute("href");
  els.resultMeta.textContent = "Menunggu input";
  setCoverage(null, "Belum ada hasil");
  setBusy(false);
}

function setBusy(busy) {
  els.runBtn.classList.toggle("is-busy", busy);
  els.runBtn.querySelector(".btn-label").textContent = busy ? "Memproses…" : "Retrace";
  els.runBtn.disabled = busy || !currentFile;
}

async function predictLocal(file) {
  const body = new FormData();
  body.append("image", file);
  let response;
  try {
    response = await fetch(`${API_ORIGIN}/api/predict`, { method: "POST", body });
  } catch {
    showModel(null);
    throw new Error("Server tidak terhubung. Buka Retrace melalui server FastAPI.");
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    showModel(null);
    throw new Error("Server Retrace tidak tersedia.");
  }
  const data = await response.json();
  if (!response.ok) {
    const detail = typeof data.detail === "string" ? data.detail : "Gagal memproses gambar.";
    throw new Error(detail);
  }
  return data;
}

function encodeImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("Gambar tidak bisa dibaca."));
    reader.readAsDataURL(file);
  });
}

function waitForPrediction(url) {
  return new Promise((resolve, reject) => {
    const stream = new EventSource(url);
    const timeout = setTimeout(() => finish(), 180_000);

    function finish(event) {
      stream.close();
      clearTimeout(timeout);
      try {
        const data = event?.data && JSON.parse(event.data);
        if (event?.type === "complete" && data?.[0]) return resolve(data[0]);
        reject(new Error(data?.error || "Antrean terputus. Coba lagi sebentar."));
      } catch {
        reject(new Error("Hasil segmentasi tidak bisa dibaca."));
      }
    }

    stream.addEventListener("complete", finish);
    stream.onerror = finish;
  });
}

async function predictSpace(file) {
  const url = `${API_ORIGIN}/gradio_api/call/predict`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: [await encodeImage(file)] }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error("Gagal mengirim foto. Coba lagi sebentar.");
  const { event_id: id } = await response.json();
  if (!id) throw new Error("Server tidak mengirim nomor antrean.");
  return waitForPrediction(url + "/" + encodeURIComponent(id));
}

async function predictWithApi(file) {
  const transport = (await initialTransport) || (await checkModel());
  if (!transport) throw new Error("Server tidak terhubung. Coba lagi sebentar.");
  const data =
    transport === "gradio" ? await predictSpace(file) : await predictLocal(file);
  const coverage = data.vessel_coverage;
  if (!data.mask?.startsWith("data:image/png;base64,") ||
      !Number.isFinite(coverage) || coverage < 0 || coverage > 1 ||
      !Number.isFinite(data.inference_time)) {
    throw new Error("Hasil segmentasi tidak lengkap.");
  }
  showModel(data.model);
  return data;
}

function showPrediction(result) {
  els.resultImage.hidden = false;
  els.resultImage.classList.remove("is-revealed");
  void els.resultImage.offsetWidth;
  els.resultImage.classList.add("is-revealed");
  setResultState("done");

  els.downloadBtn.href = result.mask;
  els.downloadBtn.download = `${currentFile.name.replace(/\.[^.]+$/, "")}-mask.png`;
  els.downloadBtn.hidden = false;

  els.resultMeta.textContent = `${result.model} · Inferensi ${result.inference_time.toFixed(1)} dtk`;
  setCoverage(result.vessel_coverage, "Persentase area retina yang terdeteksi sebagai pembuluh darah.");
  els.runHint.textContent = "Selesai. Unggah foto lain untuk mencoba lagi.";
}

async function runRetrace() {
  if (!currentFile) return;
  const token = ++runToken;
  setBusy(true);
  setResultState("loading");
  els.resultImage.hidden = true;
  els.downloadBtn.hidden = true;
  els.resultMeta.textContent = "Memproses…";
  setCoverage(null, "Menghitung…");
  els.runHint.textContent = "Model sedang bekerja.";

  try {
    const result = await predictWithApi(currentFile);
    if (token !== runToken) return;
    const tinted = await tintMask(result.mask);
    if (token !== runToken) return;
    els.resultImage.src = tinted;
    await els.resultImage.decode();
    if (token === runToken) showPrediction(result);
  } catch (error) {
    if (token !== runToken) return;
    els.errorText.textContent = error.message || "Coba lagi sebentar lagi.";
    setResultState("error");
    els.resultMeta.textContent = "Gagal";
    setCoverage(null, "Tidak ada hasil");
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
