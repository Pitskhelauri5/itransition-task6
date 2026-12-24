const PALETTES = {
  "amber-teal": ["#0f172a", "#f59e0b", "#14b8a6"],
  "crimson-slate": ["#18181b", "#ef4444", "#64748b"],
  "emerald-noir": ["#090d16", "#10b981", "#38bdf8"],
  "gold-cobalt": ["#111827", "#eab308", "#3b82f6"],
  "violet-steel": ["#120f24", "#a855f7", "#94a3b8"]
};

const state = {
  locale: "en-US",
  seed: 589334230001,
  likes: 3.5,
  reviews: 2.5,
  mode: "table",
  page: 1,
  loading: false,
  activePlayer: null
};

const els = {
  localeSelect: document.getElementById("localeSelect"),
  seedInput: document.getElementById("seedInput"),
  randomSeedBtn: document.getElementById("randomSeedBtn"),
  likesInput: document.getElementById("likesInput"),
  reviewsInput: document.getElementById("reviewsInput"),
  btnTableMode: document.getElementById("btnTableMode"),
  btnGalleryMode: document.getElementById("btnGalleryMode"),
  tableSection: document.getElementById("tableSection"),
  gallerySection: document.getElementById("gallerySection"),
  moviesTbody: document.getElementById("moviesTbody"),
  pageIndicator: document.getElementById("pageIndicator"),
  prevPageBtn: document.getElementById("prevPageBtn"),
  nextPageBtn: document.getElementById("nextPageBtn"),
  galleryGrid: document.getElementById("galleryGrid"),
  gallerySentinel: document.getElementById("gallerySentinel")
};

function random48BitSeed() {
  const min = 281474976710656;
  const max = 9007199254740991;
  return Math.floor(min + Math.random() * (max - min));
}

async function initLocales() {
  const res = await fetch("/api/locales");
  const locales = await res.json();
  els.localeSelect.innerHTML = locales
    .map(l => `<option value="${l.code}">${l.label}</option>`)
    .join("");
  els.localeSelect.value = state.locale;
}

async function fetchMovies(page) {
  const params = new URLSearchParams({
    locale: state.locale,
    seed: String(state.seed),
    page: String(page),
    pageSize: state.mode === "table" ? "15" : "12",
    likes: String(state.likes),
    reviews: String(state.reviews),
    mode: state.mode
  });
  const res = await fetch(`/api/movies?${params.toString()}`);
  return res.json();
}

function stopActiveTrailer() {
  if (state.activePlayer) {
    state.activePlayer.stop();
    state.activePlayer = null;
  }
}

function getTrailerSpec(movie) {
  const t = movie?.trailer || {};
  return {
    durationSec: t.durationSec ?? t.DurationSec ?? 7,
    palette: t.palette ?? t.Palette ?? "amber-teal",
    tagline: t.tagline ?? t.Tagline ?? "THIS FALL",
    tempoBpm: t.tempoBpm ?? t.TempoBpm ?? 108,
    rootMidi: t.rootMidi ?? t.RootMidi ?? 48,
    scenes: Array.isArray(t.scenes ?? t.Scenes) && (t.scenes ?? t.Scenes).length
      ? (t.scenes ?? t.Scenes).map((s, i) => ({
          sceneIndex: s.sceneIndex ?? s.SceneIndex ?? i,
          zoomStart: s.zoomStart ?? s.ZoomStart ?? 1.0,
          zoomEnd: s.zoomEnd ?? s.ZoomEnd ?? 1.25,
          speed: s.speed ?? s.Speed ?? 1.0,
          hueShift: s.hueShift ?? s.HueShift ?? 0,
          contrast: s.contrast ?? s.Contrast ?? 1.1,
          transition: s.transition ?? s.Transition ?? "crossfade",
          caption: s.caption ?? s.Caption ?? movie.title
        }))
      : [
          { sceneIndex: 0, zoomStart: 1.0, zoomEnd: 1.2, speed: 1.0, hueShift: 0, contrast: 1.1, transition: "crossfade", caption: movie.title }
        ]
  };
}

function drawFreezeFrame(canvas, movie) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const trailer = getTrailerSpec(movie);
  const [bg, accent, secondary] = PALETTES[trailer.palette] || PALETTES["amber-teal"];
  const w = (canvas.width = 640);
  const h = (canvas.height = 360);

  ctx.save();
  ctx.filter = "none";
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, bg);
  grad.addColorStop(0.55, secondary);
  grad.addColorStop(1, "#05070c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "rgba(255,255,255,0.06)";
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(36 + i * 96, h - 70 - ((i * 29) % 90), 54, 150);
  }

  ctx.fillStyle = accent;
  ctx.fillRect(36, 46, 120, 5);

  ctx.fillStyle = "#ffffff";
  ctx.font = "800 34px system-ui, -apple-system, sans-serif";
  ctx.fillText(movie.title || "Untitled", 36, 112, w - 72);

  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.font = "600 18px system-ui, -apple-system, sans-serif";
  ctx.fillText(`${trailer.tagline}  •  ${movie.year}  •  ${movie.genre}`, 36, 152, w - 72);

  ctx.fillStyle = accent;
  ctx.font = "700 14px system-ui, -apple-system, sans-serif";
  ctx.fillText("TRAILER PREVIEW", 36, h - 34);
  ctx.restore();
}

function startSoftScore(trailer) {
  let audioCtx = null;
  let timer = null;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return { stop: () => {} };

    audioCtx = new AudioCtx();
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    const master = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 620;
    filter.Q.value = 0.7;

    master.gain.value = 0.14;
    filter.connect(master);
    master.connect(audioCtx.destination);

    // Warm low drone pad
    const drone = audioCtx.createOscillator();
    const droneGain = audioCtx.createGain();
    const rootFreq = 440 * Math.pow(2, ((trailer.rootMidi || 48) - 24 - 69) / 12);
    drone.type = "sine";
    drone.frequency.value = rootFreq;
    droneGain.gain.value = 0.35;
    drone.connect(droneGain).connect(filter);
    drone.start();

    const chords = [
      [0, 3, 7],
      [-2, 2, 5],
      [-4, 0, 3],
      [-5, -2, 2]
    ];
    let step = 0;
    const stepMs = Math.max(240, Math.round(60000 / (trailer.tempoBpm || 108) / 1.5));

    const playChordPulse = () => {
      if (!audioCtx || audioCtx.state === "closed") return;
      const now = audioCtx.currentTime;
      const chord = chords[Math.floor(step / 2) % chords.length];
      const note = chord[step % chord.length];
      const freq = 440 * Math.pow(2, ((trailer.rootMidi || 48) + note - 69) / 12);

      const osc = audioCtx.createOscillator();
      const env = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.28, now + 0.04);
      env.gain.exponentialRampToValueAtTime(0.001, now + (stepMs / 1000) * 1.35);

      osc.connect(env).connect(filter);
      osc.start(now);
      osc.stop(now + (stepMs / 1000) * 1.4);
      step++;
    };

    playChordPulse();
    timer = setInterval(playChordPulse, stepMs);

    return {
      stop: () => {
        if (timer) clearInterval(timer);
        try { drone.stop(); } catch {}
        if (audioCtx && audioCtx.state !== "closed") {
          audioCtx.close().catch(() => {});
        }
      }
    };
  } catch {
    return { stop: () => {} };
  }
}

function playTrailer(canvas, movie, onEnded) {
  stopActiveTrailer();
  const trailer = getTrailerSpec(movie);
  const [bg, accent, secondary] = PALETTES[trailer.palette] || PALETTES["amber-teal"];
  const ctx = canvas.getContext("2d");
  const w = (canvas.width = 640);
  const h = (canvas.height = 360);

  const audio = startSoftScore(trailer);
  const totalMs = Math.max(4000, trailer.durationSec * 1000);
  const startTime = performance.now();
  let rafId = 0;
  let finished = false;

  const stop = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(rafId);
    audio.stop();
    if (onEnded) onEnded();
  };

  const render = (now) => {
    if (finished) return;
    const elapsed = now - startTime;
    const progress = Math.min(1, elapsed / totalMs);
    const scenes = trailer.scenes;
    const sceneIdx = Math.min(scenes.length - 1, Math.floor(progress * scenes.length));
    const scene = scenes[sceneIdx];
    const localT = Math.min(1, Math.max(0, progress * scenes.length - sceneIdx));

    try {
      ctx.save();
      ctx.filter = "none";

      const zoom = scene.zoomStart + (scene.zoomEnd - scene.zoomStart) * localT;
      ctx.translate(w / 2, h / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-w / 2, -h / 2);

      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, bg);
      g.addColorStop(0.55, secondary);
      g.addColorStop(1, "#05070c");
      ctx.fillStyle = g;
      ctx.fillRect(-40, -40, w + 80, h + 80);

      for (let k = 0; k < 8; k++) {
        const x = ((k * 110 + elapsed * 0.06 * (scene.speed || 1)) % (w + 160)) - 80;
        const barH = 50 + ((k * 37 + sceneIdx * 29) % 165);
        ctx.fillStyle = k % 2 === 0 ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.3)";
        ctx.fillRect(x, h - barH, 64, barH + 40);
      }
      ctx.restore();

      // Letterbox bars + progress bar
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(0, 0, w, 34);
      ctx.fillRect(0, h - 34, w, 34);

      ctx.fillStyle = accent;
      ctx.fillRect(0, h - 4, Math.max(12, progress * w), 4);

      const slideOffset = (1 - Math.min(1, localT * 3)) * 28;
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 32px system-ui, -apple-system, sans-serif";
      ctx.fillText(movie.title || "Untitled", 36, h * 0.46 + slideOffset, w - 72);

      ctx.fillStyle = accent;
      ctx.font = "700 20px system-ui, -apple-system, sans-serif";
      ctx.fillText(scene.caption || trailer.tagline, 36, h * 0.62, w - 72);
    } catch {
      drawFreezeFrame(canvas, movie);
      stop();
      return;
    }

    if (progress < 1) {
      rafId = requestAnimationFrame(render);
    } else {
      drawFreezeFrame(canvas, movie);
      stop();
    }
  };

  state.activePlayer = { stop };
  rafId = requestAnimationFrame(render);
}

function renderDetailsBlock(movie) {
  const trailer = getTrailerSpec(movie);
  const wrap = document.createElement("div");
  wrap.className = "p-3 bg-light border rounded";

  const row = document.createElement("div");
  row.className = "row g-3";

  const left = document.createElement("div");
  left.className = "col-md-7";
  const box = document.createElement("div");
  box.className = "trailer-box";
  const canvas = document.createElement("canvas");
  canvas.className = "trailer-canvas";
  drawFreezeFrame(canvas, movie);
  box.appendChild(canvas);
  left.appendChild(box);

  const controls = document.createElement("div");
  controls.className = "d-flex gap-2 align-items-center mt-2";
  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "btn btn-sm btn-primary";
  playBtn.textContent = "Play Trailer";
  const meta = document.createElement("span");
  meta.className = "small text-muted";
  meta.textContent = `Director: ${movie.director} • ${trailer.durationSec}s`;
  playBtn.onclick = (e) => {
    e.stopPropagation();
    playBtn.disabled = true;
    playBtn.textContent = "Playing...";
    playTrailer(canvas, movie, () => {
      playBtn.disabled = false;
      playBtn.textContent = "Play Trailer";
    });
  };
  controls.append(playBtn, meta);
  left.appendChild(controls);

  const right = document.createElement("div");
  right.className = "col-md-5";
  right.innerHTML = `<div class="fw-semibold mb-2">Reviews (${movie.reviewCount}) • Likes (${movie.likes})</div>`;
  const list = document.createElement("div");
  list.className = "vstack gap-2";
  if (!movie.reviews.length) {
    list.innerHTML = `<div class="small text-muted">No reviews for current average.</div>`;
  } else {
    movie.reviews.forEach(r => {
      const card = document.createElement("div");
      card.className = "bg-white border rounded p-2 small";
      card.innerHTML = `<div class="fw-semibold">${r.author} <span class="text-muted">(${r.rating}/5)</span></div><div>${r.comment}</div>`;
      list.appendChild(card);
    });
  }
  right.appendChild(list);

  row.append(left, right);
  wrap.appendChild(row);
  return wrap;
}

function renderTable(data) {
  stopActiveTrailer();
  els.moviesTbody.innerHTML = "";

  data.items.forEach(movie => {
    const tr = document.createElement("tr");
    tr.className = "movie-row";
    tr.innerHTML = `
      <td>${movie.index}</td>
      <td class="fw-semibold">${movie.title}</td>
      <td>${movie.cast.join(", ")}</td>
      <td>${movie.year}</td>
      <td><span class="badge text-bg-secondary">${movie.genre}</span></td>
      <td class="small text-muted">♥ ${movie.likes} • ★ ${movie.reviewCount}</td>
    `;

    const detailTr = document.createElement("tr");
    detailTr.className = "d-none";
    const detailTd = document.createElement("td");
    detailTd.colSpan = 6;
    detailTd.appendChild(renderDetailsBlock(movie));
    detailTr.appendChild(detailTd);

    tr.onclick = () => {
      const isOpen = !detailTr.classList.contains("d-none");
      stopActiveTrailer();
      detailTr.classList.toggle("d-none", isOpen);
    };

    els.moviesTbody.append(tr, detailTr);
  });

  els.pageIndicator.textContent = `Page ${state.page}`;
  els.prevPageBtn.disabled = state.page <= 1;
}

function appendGallery(items) {
  items.forEach(movie => {
    const col = document.createElement("div");
    col.className = "col-12 col-md-6 col-xl-4";

    const card = document.createElement("div");
    card.className = "card gallery-card shadow-sm";

    const canvas = document.createElement("canvas");
    canvas.className = "trailer-canvas card-img-top";
    drawFreezeFrame(canvas, movie);

    const body = document.createElement("div");
    body.className = "card-body d-flex flex-column";
    body.innerHTML = `
      <div class="d-flex justify-content-between small text-muted mb-1">
        <span>#${movie.index} • ${movie.year}</span>
        <span>${movie.genre}</span>
      </div>
      <h6 class="card-title mb-1">${movie.title}</h6>
      <div class="small text-muted mb-2">${movie.cast.join(", ")}</div>
    `;

    const details = document.createElement("div");
    details.className = "collapse mt-2";
    details.innerHTML = movie.reviews.length
      ? movie.reviews.map(r => `<div class="border-top pt-1 small"><strong>${r.author}:</strong> ${r.comment}</div>`).join("")
      : `<div class="border-top pt-1 small text-muted">No reviews.</div>`;

    const footer = document.createElement("div");
    footer.className = "mt-auto pt-2 d-flex justify-content-between align-items-center";

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "btn btn-sm btn-dark";
    playBtn.textContent = "Play";
    playBtn.onclick = () => {
      playBtn.disabled = true;
      playBtn.textContent = "Playing...";
      playTrailer(canvas, movie, () => {
        playBtn.disabled = false;
        playBtn.textContent = "Play";
      });
    };

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "btn btn-sm btn-outline-secondary";
    toggleBtn.textContent = `♥ ${movie.likes} / ★ ${movie.reviewCount}`;
    toggleBtn.onclick = () => details.classList.toggle("show");

    footer.append(playBtn, toggleBtn);
    body.append(footer, details);
    card.append(canvas, body);
    col.appendChild(card);
    els.galleryGrid.appendChild(col);
  });
}

async function resetAndLoad() {
  state.page = 1;
  stopActiveTrailer();
  if (state.mode === "table") {
    const data = await fetchMovies(1);
    renderTable(data);
  } else {
    els.galleryGrid.innerHTML = "";
    window.scrollTo({ top: 0, behavior: "instant" });
    const data = await fetchMovies(1);
    appendGallery(data.items);
  }
}

function wireEvents() {
  els.seedInput.value = state.seed;

  const onParamChange = () => {
    state.locale = els.localeSelect.value;
    const parsedSeed = Number(els.seedInput.value);
    if (Number.isFinite(parsedSeed) && parsedSeed >= 0) state.seed = parsedSeed;
    state.likes = Math.min(10, Math.max(0, Number(els.likesInput.value) || 0));
    state.reviews = Math.min(10, Math.max(0, Number(els.reviewsInput.value) || 0));
    resetAndLoad();
  };

  els.localeSelect.addEventListener("change", onParamChange);
  els.seedInput.addEventListener("input", onParamChange);
  els.likesInput.addEventListener("input", onParamChange);
  els.reviewsInput.addEventListener("input", onParamChange);

  els.randomSeedBtn.addEventListener("click", () => {
    state.seed = random48BitSeed();
    els.seedInput.value = state.seed;
    resetAndLoad();
  });

  els.btnTableMode.addEventListener("click", () => {
    state.mode = "table";
    els.btnTableMode.classList.add("active", "btn-dark");
    els.btnTableMode.classList.remove("btn-outline-dark");
    els.btnGalleryMode.classList.remove("active", "btn-dark");
    els.btnGalleryMode.classList.add("btn-outline-dark");
    els.tableSection.classList.remove("d-none");
    els.gallerySection.classList.add("d-none");
    resetAndLoad();
  });

  els.btnGalleryMode.addEventListener("click", () => {
    state.mode = "gallery";
    els.btnGalleryMode.classList.add("active", "btn-dark");
    els.btnGalleryMode.classList.remove("btn-outline-dark");
    els.btnTableMode.classList.remove("active", "btn-dark");
    els.btnTableMode.classList.add("btn-outline-dark");
    els.gallerySection.classList.remove("d-none");
    els.tableSection.classList.add("d-none");
    resetAndLoad();
  });

  els.prevPageBtn.addEventListener("click", async () => {
    if (state.page <= 1) return;
    state.page--;
    renderTable(await fetchMovies(state.page));
  });

  els.nextPageBtn.addEventListener("click", async () => {
    state.page++;
    renderTable(await fetchMovies(state.page));
  });

  const observer = new IntersectionObserver(async (entries) => {
    if (state.mode !== "gallery" || state.loading) return;
    if (entries.some(e => e.isIntersecting)) {
      state.loading = true;
      state.page++;
      const data = await fetchMovies(state.page);
      appendGallery(data.items);
      state.loading = false;
    }
  }, { rootMargin: "300px" });

  observer.observe(els.gallerySentinel);
}

(async () => {
  await initLocales();
  wireEvents();
  await resetAndLoad();
})();
