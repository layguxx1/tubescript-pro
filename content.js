/* =====================================================
   Universal Sub & Audio Transcriber Pro v2.2.0 — content.js
   In-Page 1-Click Transcript Downloader, Native DOM Extractor
   & Direct Video-to-Whisper AI Audio Transcriber
   Supports: YouTube, TikTok, Instagram, Twitter/X, Facebook
   v2.2 FIX: botão do YouTube injetado com retry (bug de timing)
   v2.2 FIX: novos caminhos de legendas do TikTok (subtitleInfos)
   ===================================================== */

(function () {
  "use strict";

  // v3.0 FIX: Singleton guard — impede injeção duplicada de listeners/intervalos na mesma aba
  if (window.__subtrans_v3_loaded) return;
  window.__subtrans_v3_loaded = true;

  let lastUrl = window.location.href;
  let activeModal = null;
  let cachedSubData = null;
  let cachedUrl = null;

  // 1. Detect if current page is a video page
  function isVideoPage() {
    const url = window.location.href.toLowerCase();
    const host = window.location.hostname.toLowerCase();

    if (host.includes("youtube.com")) {
      return url.includes("/watch") || url.includes("/shorts/") || url.includes("/embed/") || url.includes("/live/");
    }
    if (host.includes("tiktok.com")) {
      return url.includes("/video/") || url.includes("/@") || url.includes("/embed/") || !!document.querySelector("video");
    }
    if (host.includes("instagram.com")) {
      return url.includes("/reel/") || url.includes("/reels/") || url.includes("/p/") || url.includes("/tv/") || !!document.querySelector("video");
    }
    if (host.includes("twitter.com") || host.includes("x.com")) {
      return url.includes("/status/") || !!document.querySelector("video");
    }
    if (host.includes("facebook.com") || host.includes("fb.watch")) {
      return url.includes("/watch") || url.includes("/reel") || url.includes("/videos/") || url.includes("/share/") || !!document.querySelector("video");
    }
    return !!document.querySelector("video");
  }

  // Extract media URL directly from network performance entries (works in real-time while video plays)
  function getMediaUrlFromPerformance() {
    try {
      const entries = performance.getEntriesByType("resource");
      // Pass 1: Prioritize pure AUDIO stream (mime_type=audio_mp4, /m368/, .m4a, .mp3)
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i].name || "";
        if (
          (name.includes("mime_type=audio_mp4") || name.includes("/m368/") || name.includes(".m4a") || name.includes(".mp3")) &&
          (name.includes("fbcdn.net") || name.includes("cdninstagram.com") || name.includes("tiktokcdn.com"))
        ) {
          return name;
        }
      }

      // Pass 2: Progressive full MP4 with audio track (clean URL without byte ranges)
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i].name || "";
        if (
          (name.includes("/t50.") || name.includes("/t51.") || (name.includes(".mp4") && !name.includes("bytestart="))) &&
          (name.includes("fbcdn.net") || name.includes("cdninstagram.com"))
        ) {
          return name;
        }
      }
    } catch (_) {}
    return null;
  }

  // Scan inline <script> tags for direct CDN MP4 streams
  function getMediaUrlFromPageScripts() {
    try {
      const scripts = Array.from(document.querySelectorAll("script"));
      for (let i = scripts.length - 1; i >= 0; i--) {
        const text = scripts[i].textContent || "";
        if (!text || text.length < 50) continue;
        if (text.includes(".mp4") && (text.includes("fbcdn.net") || text.includes("cdninstagram.com"))) {
          const m =
            text.match(/https:\\\/\\\/[^"'<>\s]+\.fbcdn\.net\\\/[^"'<>\s]+\.mp4[^"'<>\s]*/i) ||
            text.match(/https:\/\/[^"'<>\s]+\.fbcdn\.net\/[^"'<>\s]+\.mp4[^"'<>\s]*/i) ||
            text.match(/https:\\\/\\\/[^"'<>\s]+\.cdninstagram\.com\\\/[^"'<>\s]+\.mp4[^"'<>\s]*/i) ||
            text.match(/https:\/\/[^"'<>\s]+\.cdninstagram\.com\/[^"'<>\s]+\.mp4[^"'<>\s]*/i);
          if (m) {
            return m[0].replace(/\\u0026/g, "&").replace(/\\\//g, "/");
          }
        }
      }
    } catch (_) {}
    return null;
  }

  function isGenericTitle(t) {
    if (!t || typeof t !== "string") return true;
    const norm = t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (!norm) return true;
    if (norm.includes("video transcricao")) return true;
    return /^(youtube|youtube video|youtube shorts|youtube shorts video|video|web video|tiktok|tiktok video|instagram|instagram reels|facebook|twitter|x|transcricao|transcricao de video|sem titulo|untitled|download|transferir)$/i.test(
      norm
    );
  }

  function getLiveYouTubeTitle() {
    const selectors = [
      "ytd-watch-metadata #title h1 yt-formatted-string",
      "ytd-watch-metadata h1 yt-formatted-string",
      "#above-the-fold #title h1",
      "h1.ytd-watch-metadata",
      "ytd-reel-video-renderer[is-active] h2.title",
      "yt-shorts-video-title-view-model .yt-core-attributed-string",
      "yt-shorts-video-title-view-model",
      "ytd-video-primary-info-renderer h1.title",
      "#movie_player .ytp-title-link"
    ];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").replace(/\s+/g, " ").trim();
      if (txt && !isGenericTitle(txt)) return txt;
    }
    const docClean = (document.title || "")
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s*[-|•]\s*YouTube.*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
    return !isGenericTitle(docClean) ? docClean : "";
  }

  function sanitizeTitlePart(raw, maxLen = 95) {
    let clean = String(raw || "")
      .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\x00-\x1f\x7f]/g, "")
      .replace(/[<>:"/\\|?*]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .substring(0, maxLen)
      .replace(/^[. ]+|[. ]+$/g, "")
      .trim();
    if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(clean)) {
      clean = `${clean}_video`;
    }
    return clean;
  }

  function buildSafeTranscriptFilename(title, langLabel, format) {
    const safeTitle = sanitizeTitlePart(title, 95) || "transcricao";
    const safeLang = sanitizeTitlePart(langLabel, 35);
    const ext = String(format || "txt").replace(/[^a-z0-9]/gi, "").toLowerCase() || "txt";
    return safeLang ? `${safeTitle} (${safeLang}).${ext}` : `${safeTitle}.${ext}`;
  }

  async function triggerBrowserDownload(content, filename, format) {
    const ext = String(format || filename.split(".").pop() || "txt").toLowerCase();
    const mimeMap = {
      srt: "application/x-subrip;charset=utf-8",
      vtt: "text/vtt;charset=utf-8",
      txt: "text/plain;charset=utf-8"
    };
    const mime = mimeMap[ext] || "text/plain;charset=utf-8";
    const payload = ["txt", "srt", "vtt"].includes(ext) && !content.startsWith("\uFEFF") ? `\uFEFF${content}` : content;

    try {
      const blob = new Blob([payload], { type: mime });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      a.style.display = "none";
      (document.body || document.documentElement).appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch (_) {}
      }, 60000);
      return { success: true, method: "blob" };
    } catch (_) {
      return await sendRuntimeMessage({
        action: "downloadFile",
        content: payload,
        filename,
        mimeType: mime
      });
    }
  }

  // 2. Extract Rich Video Context directly from the Host Page DOM / React Fiber / Hydration JSON
  function extractPageVideoContext() {
    const host = window.location.hostname.toLowerCase();
    const context = {
      url: window.location.href,
      title: "",
      thumbnail: "",
      duration: "",
      mediaStreamUrl: "",
      nativeSubtitles: [],
      ytPlayerResponse: null
    };

    try {
      // Meta title & og:image (on YouTube SPA, always prefer live DOM title over potentially stale og:title)
      if (!host.includes("youtube.com")) {
        const ogTitle = document.querySelector('meta[property="og:title"]')?.content || "";
        const ogDesc = document.querySelector('meta[property="og:description"]')?.content || "";
        context.title = (ogTitle || document.title || ogDesc || "").replace(/\s*[-|•]\s*(YouTube|Instagram|TikTok|X|Facebook).*$/i, "").trim();
      }
      const ogImage = document.querySelector('meta[property="og:image"]')?.content || "";
      context.thumbnail = ogImage;

      // Active <video> element inspection
      const videos = Array.from(document.querySelectorAll("video"));
      // Pick the largest or currently playing video
      const mainVideo =
        videos.find((v) => !v.paused && v.readyState >= 2) ||
        videos.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0];

      if (mainVideo) {
        if (mainVideo.poster && !context.thumbnail) {
          context.thumbnail = mainVideo.poster;
        }
        if (mainVideo.duration && isFinite(mainVideo.duration) && mainVideo.duration > 0) {
          const d = Math.round(mainVideo.duration);
          const mins = String(Math.floor(d / 60)).padStart(2, "0");
          const secs = String(d % 60).padStart(2, "0");
          context.duration = `${mins}:${secs}`;
        }
        const src = mainVideo.currentSrc || mainVideo.src || mainVideo.querySelector("source")?.src || "";
        if (src && src.startsWith("http") && !src.startsWith("blob:")) {
          context.mediaStreamUrl = src;
        }

        // Check native <track> elements inside <video>
        const tracks = Array.from(mainVideo.querySelectorAll("track"));
        for (const tr of tracks) {
          if (tr.src && tr.src.startsWith("http")) {
            context.nativeSubtitles.push({
              name: tr.label || tr.srclang || "Legenda Nativa",
              code: tr.srclang || "nat",
              url: `direct:${tr.src}`,
              isAuto: false,
              type: "standard"
            });
          }
        }
      }

      // Platform-specific Deep Extraction:
      // A. INSTAGRAM: Multi-layer detection (React Fiber with Gecko Xray support, Script SSR, Audio Streams)
      if (host.includes("instagram.com")) {
        // Layer 1: Walk React Fiber on mainVideo or article (extracts direct progressive MP4 with audio)
        const targets = [
          mainVideo,
          mainVideo?.wrappedJSObject,
          mainVideo?.closest("article"),
          mainVideo?.closest("article")?.wrappedJSObject,
          mainVideo?.parentElement?.parentElement,
          mainVideo?.parentElement?.parentElement?.wrappedJSObject,
          document.querySelector("article"),
          document.querySelector("article")?.wrappedJSObject,
          document.querySelector("main"),
          document.querySelector("main")?.wrappedJSObject
        ].filter(Boolean);

        for (const el of targets) {
          if (context.mediaStreamUrl) break;
          const targetObj = el.wrappedJSObject || el;
          let fiberKey;
          try {
            fiberKey = Object.keys(targetObj).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
          } catch (_) {}
          if (!fiberKey) continue;
          let curr = targetObj[fiberKey];
          const visited = new Set();
          let depth = 0;
          while (curr && depth < 45 && !visited.has(curr)) {
            visited.add(curr);
            const props = curr.memoizedProps || curr.pendingProps;
            if (props && typeof props === "object") {
              const foundUrl = findMediaUrlInObject(props, 0);
              if (foundUrl) {
                context.mediaStreamUrl = foundUrl;
                break;
              }
            }
            curr = curr.return;
            depth++;
          }
        }

        // Layer 2: Scan page scripts & JSON
        if (!context.mediaStreamUrl) {
          const scriptUrl = getMediaUrlFromPageScripts();
          if (scriptUrl) context.mediaStreamUrl = scriptUrl;
        }

        // Layer 3: Performance API audio resource scan
        if (!context.mediaStreamUrl) {
          const perfUrl = getMediaUrlFromPerformance();
          if (perfUrl) context.mediaStreamUrl = perfUrl;
        }

        // Layer 4: Instagram Title & Caption refinement
        const article = mainVideo?.closest("article") || document.querySelector("article");
        if (article) {
          const captionEl = article.querySelector('h1, span[dir="auto"], div[data-testid="post-comment-root"]');
          if (captionEl && captionEl.textContent) {
            context.title = captionEl.textContent.slice(0, 90).trim();
          }
        }
      }

      // B. TIKTOK: Parse #__UNIVERSAL_DATA_FOR_REHYDRATION__ for native captions & direct playAddr
      // v2.2: procura o itemStruct em QUALQUER escopo (o TikTok muda o nome do escopo)
      // e lê legendas tanto de claInfo.captionInfos quanto de video.subtitleInfos
      if (host.includes("tiktok.com")) {
        const scriptEl = document.getElementById("__UNIVERSAL_DATA_FOR_REHYDRATION__");
        if (scriptEl && scriptEl.textContent) {
          const json = JSON.parse(scriptEl.textContent);
          const scopes = json?.__DEFAULT_SCOPE__ || {};
          let itemStruct = scopes["webapp.video-detail"]?.itemInfo?.itemStruct || null;
          if (!itemStruct) {
            for (const key of Object.keys(scopes)) {
              const candidate = scopes[key]?.itemInfo?.itemStruct;
              if (candidate && candidate.video) {
                itemStruct = candidate;
                break;
              }
            }
          }
          if (itemStruct) {
            if (itemStruct.desc) context.title = itemStruct.desc;
            const vid = itemStruct.video;
            if (vid) {
              if (vid.cover && !context.thumbnail) context.thumbnail = vid.cover;
              const playUrl = vid.playAddr || vid.downloadAddr || "";
              if (playUrl && playUrl.startsWith("http") && !context.mediaStreamUrl) {
                context.mediaStreamUrl = playUrl;
              }
              const captionInfos = [
                ...(Array.isArray(vid.claInfo?.captionInfos) ? vid.claInfo.captionInfos : []),
                ...(Array.isArray(vid.subtitleInfos) ? vid.subtitleInfos : [])
              ];
              const seenCapUrls = new Set();
              for (const cap of captionInfos) {
                const capUrl = cap.url || cap.Url || (Array.isArray(cap.urlList) ? cap.urlList[0] : "") || (Array.isArray(cap.UrlList) ? cap.UrlList[0] : "");
                if (capUrl && !seenCapUrls.has(capUrl)) {
                  seenCapUrls.add(capUrl);
                  context.nativeSubtitles.push({
                    name: `${cap.language || cap.lang || cap.Language || "Original"} (TikTok CC)`,
                    code: cap.languageCode || cap.lang || cap.LanguageCode || "tt",
                    url: `direct:${capUrl}`,
                    isAuto: Boolean(cap.isAutoGenerated || cap.IsAutoGenerated),
                    type: "standard"
                  });
                }
              }
            }
          }
        }
      }

      // C. YOUTUBE: Live SPA-safe metadata extraction (NEVER trust stale og:title on YouTube SPA!)
      if (host.includes("youtube.com")) {
        context.title = getLiveYouTubeTitle() || "";
        const vMatch = window.location.href.match(/(?:v=|shorts\/|live\/)([a-zA-Z0-9_-]{11})/);
        if (vMatch && vMatch[1]) {
          context.thumbnail = `https://i.ytimg.com/vi/${vMatch[1]}/hqdefault.jpg`;
        }
      }
    } catch (e) {
      console.warn("[SubTranscriber v2] Context extraction warn:", e.message);
    }

    return context;
  }

  function findMediaUrlInObject(obj, depth = 0) {
    if (!obj || typeof obj !== "object" || depth > 5) return null;
    if (Array.isArray(obj.video_versions) && obj.video_versions[0]?.url) {
      return obj.video_versions[0].url;
    }
    if (typeof obj.video_url === "string" && obj.video_url.startsWith("http")) {
      return obj.video_url;
    }
    if (typeof obj.videoSrc === "string" && obj.videoSrc.startsWith("http")) {
      return obj.videoSrc;
    }
    for (const key of Object.keys(obj)) {
      if (key.startsWith("_") || key === "children" || key === "return" || key === "stateNode") continue;
      const val = obj[key];
      if (val && typeof val === "object") {
        const res = findMediaUrlInObject(val, depth + 1);
        if (res) return res;
      }
    }
    return null;
  }

  function extractBalancedJson(str, jsonStart) {
    try {
      let braceCount = 0;
      let inString = false;
      let escaped = false;
      for (let i = jsonStart; i < Math.min(str.length, jsonStart + 700000); i++) {
        const ch = str[i];
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === "\\") {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inString = !inString;
          continue;
        }
        if (!inString) {
          if (ch === "{") braceCount++;
          else if (ch === "}") {
            braceCount--;
            if (braceCount === 0) {
              return JSON.parse(str.slice(jsonStart, i + 1));
            }
          }
        }
      }
    } catch (_) {}
    return null;
  }

  // Listen for background/popup requests for page video context
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === "extractPageVideoContext") {
      sendResponse({ success: true, context: extractPageVideoContext() });
      return true;
    }
  });

  // 3. Inject or update Floating Quick Button
  function ensureFloatingButton() {
    const existing = document.getElementById("subtrans-floating-trigger");

    if (!isVideoPage()) {
      if (existing) existing.style.display = "none";
      return;
    }

    if (existing) {
      existing.style.display = "flex";
      return;
    }

    const btn = document.createElement("div");
    btn.id = "subtrans-floating-trigger";
    btn.className = "subtrans-floating-btn";
    btn.title = "Baixar Transcrição / Legenda ou Transcrever com IA (v2.2)";
    btn.innerHTML = `
      <span class="subtrans-icon">📝</span>
      <span class="subtrans-text">Transcrição</span>
    `;

    btn.addEventListener("click", () => openTranscriptModal());
    document.body.appendChild(btn);
  }

  // 4. YouTube native button injection
  // v2.2: seletores ampliados (novo layout do YouTube) e chamada contínua
  // via intervalo — antes o botão só era injetado na troca de URL, e o
  // container dos botões do YouTube renderiza DEPOIS, então ele sumia.
  function ensureYouTubeButton() {
    if (!window.location.hostname.includes("youtube.com")) return;
    const isWatch = window.location.pathname.includes("/watch");
    const isShorts = window.location.pathname.includes("/shorts/");
    if (!isWatch && !isShorts) return;

    if (document.getElementById("subtrans-yt-btn")) return;

    const targetContainer =
      document.querySelector("#actions #top-level-buttons-computed") ||
      document.querySelector("#actions-inner #top-level-buttons-computed") ||
      document.querySelector("#top-level-buttons-computed") ||
      document.querySelector("ytd-watch-metadata #actions") ||
      document.querySelector("#actions.ytd-watch-metadata") ||
      (isShorts ? document.querySelector("ytd-reel-video-renderer #actions, #shorts-container #actions") : null);

    if (!targetContainer) return;

    const ytBtn = document.createElement("button");
    ytBtn.id = "subtrans-yt-btn";
    ytBtn.className = "subtrans-yt-inline-btn";
    ytBtn.innerHTML = `<span>📝</span> Transcrição`;
    ytBtn.title = "Universal Sub & Audio Transcriber Pro v2.2";

    ytBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openTranscriptModal();
    });

    targetContainer.appendChild(ytBtn);
  }

  // 4b. Instagram native button injection
  function ensureInstagramButton() {
    if (!window.location.hostname.includes("instagram.com")) return;
    if (document.getElementById("subtrans-ig-btn")) return;

    const targetContainer =
      document.querySelector('article section div[role="button"]')?.parentElement ||
      document.querySelector('article section') ||
      document.querySelector('div[role="dialog"] article section') ||
      document.querySelector('main article section');

    if (!targetContainer) return;

    const igBtn = document.createElement("button");
    igBtn.id = "subtrans-ig-btn";
    igBtn.className = "subtrans-ig-inline-btn";
    igBtn.innerHTML = `<span>📝</span> Transcrição`;
    igBtn.title = "Universal Sub & Audio Transcriber Pro";

    igBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openTranscriptModal();
    });

    targetContainer.appendChild(igBtn);
  }

  // Inline Groq API key configuration prompt
  function showInlineApiKeyPrompt(bannerEl, onSaveCallback) {
    let existing = bannerEl.querySelector(".subtrans-inline-key-prompt");
    if (existing) {
      existing.querySelector("input")?.focus();
      return;
    }

    const box = document.createElement("div");
    box.className = "subtrans-inline-key-prompt";
    box.innerHTML = `
      <div style="font-weight:600; color:#f59e0b; font-size:13px; margin-bottom:4px;">
        🔑 Insira sua Chave Gratuita da Groq (Whisper AI)
      </div>
      <div style="font-size:12px; color:#cbd5e1; margin-bottom:8px; line-height:1.4;">
        Para transcrever o áudio deste vídeo em 3 segundos com Whisper AI Turbo, insira sua chave gratuita:
      </div>
      <div style="display:flex; gap:6px; margin-bottom:8px;">
        <input type="password" id="subtrans-inline-key-input" placeholder="Cole sua chave aqui (gsk_...)" style="flex:1; background:#1e293b; border:1px solid #475569; border-radius:6px; color:#fff; padding:6px 10px; font-size:12px;" />
        <button id="subtrans-inline-key-save" style="background:#6366f1; color:#fff; border:none; border-radius:6px; padding:6px 14px; font-size:12px; font-weight:600; cursor:pointer;">Salvar e Transcrever</button>
      </div>
      <a href="https://console.groq.com/keys" target="_blank" style="color:#818cf8; font-size:11px; text-decoration:underline;">
        👉 Clique aqui para criar sua chave grátis na Groq em 15 segundos (console.groq.com/keys)
      </a>
    `;

    bannerEl.appendChild(box);
    const input = box.querySelector("#subtrans-inline-key-input");
    const btnSave = box.querySelector("#subtrans-inline-key-save");
    input.focus();

    btnSave.addEventListener("click", () => {
      const val = (input.value || "").trim();
      if (!val) {
        input.style.borderColor = "#ef4444";
        return;
      }
      box.remove();
      onSaveCallback(val);
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") btnSave.click();
    });
  }

  // Direct live player audio recording (bulletproof fallback)
  function recordLivePlayerAudio(videoEl, maxSec = 45) {
    return new Promise((resolve, reject) => {
      try {
        const stream = (videoEl.mozCaptureStream && videoEl.mozCaptureStream()) ||
                       (videoEl.captureStream && videoEl.captureStream());
        if (!stream) {
          throw new Error("Navegador não suporta captura direta do player.");
        }
        const audioTracks = stream.getAudioTracks();
        if (!audioTracks.length) {
          throw new Error("O vídeo no player está mudo ou sem faixa de áudio.");
        }

        const audioStream = new MediaStream(audioTracks);
        const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")
          ? "audio/ogg;codecs=opus"
          : "";
        const recorder = new MediaRecorder(audioStream, mimeType ? { mimeType } : undefined);
        const chunks = [];

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };

        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          resolve(blob);
        };

        videoEl.currentTime = 0;
        if (videoEl.paused) videoEl.play().catch(() => {});
        recorder.start(250);

        const dur = Math.min(Math.max(videoEl.duration || 15, 3), maxSec);
        const timer = setTimeout(() => {
          if (recorder.state === "recording") recorder.stop();
        }, (dur + 0.5) * 1000);

        const onEnd = () => {
          clearTimeout(timer);
          if (recorder.state === "recording") recorder.stop();
          videoEl.removeEventListener("ended", onEnd);
        };
        videoEl.addEventListener("ended", onEnd);
      } catch (e) {
        reject(e);
      }
    });
  }

  // 5. Open Transcript Modal Dialog
  async function openTranscriptModal() {
    if (activeModal) closeModal();

    const currentUrl = window.location.href;
    const pageContext = extractPageVideoContext();

    // Create backdrop & card
    const backdrop = document.createElement("div");
    backdrop.className = "subtrans-modal-backdrop";
    activeModal = backdrop;

    const card = document.createElement("div");
    card.className = "subtrans-modal-card";

    // Header
    const header = document.createElement("div");
    header.className = "subtrans-modal-header";
    header.innerHTML = `
      <div class="subtrans-header-title">
        <span class="subtrans-header-badge">v4.1</span>
        <h3>TubeScript Pro</h3>
      </div>
      <button class="subtrans-btn-close" id="subtrans-btn-close-modal" title="Fechar">✕</button>
    `;

    // Body
    const body = document.createElement("div");
    body.className = "subtrans-modal-body";
    body.innerHTML = `
      <div class="subtrans-loading" id="subtrans-state-loading">
        <div class="subtrans-spinner"></div>
        <span>Buscando legendas nativas e servidores DownSub...</span>
      </div>
    `;

    card.appendChild(header);
    card.appendChild(body);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);

    // Close events
    header.querySelector("#subtrans-btn-close-modal").addEventListener("click", closeModal);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal();
    });

    const escListener = (e) => {
      if (e.key === "Escape") {
        closeModal();
        window.removeEventListener("keydown", escListener);
      }
    };
    window.addEventListener("keydown", escListener);

    // Fetch subtitles
    try {
      let data = null;
      if (cachedUrl === currentUrl && cachedSubData) {
        data = cachedSubData;
      } else {
        const res = await sendRuntimeMessage({
          action: "fetchSubtitles",
          url: currentUrl,
          pageContext
        });
        if (!res?.success) throw new Error(res?.error || "Nenhuma legenda encontrada.");
        data = res.data;
        cachedUrl = currentUrl;
        cachedSubData = data;
      }

      renderModalData(body, data, pageContext);
    } catch (err) {
      renderModalError(body, err.message || "Erro ao carregar legendas.", pageContext);
    }
  }

  // 6. Render Modal Data
  function renderModalData(container, data, pageContext) {
    container.innerHTML = "";

    // Video summary
    const videoCard = document.createElement("div");
    videoCard.className = "subtrans-video-card";
    videoCard.innerHTML = `
      ${data.thumbnail ? `<img class="subtrans-video-thumb" src="${escapeHtml(data.thumbnail)}" alt="Thumbnail">` : ""}
      <div class="subtrans-video-details">
        <h4 class="subtrans-video-title">${escapeHtml(data.title || "Vídeo")}</h4>
        <div class="subtrans-video-meta">
          <span>${escapeHtml(data.platform || "Web")}</span>
          ${data.duration ? `<span>• ⏱ ${escapeHtml(data.duration)}</span>` : ""}
          <span>• 📜 ${data.totalSubtitles} legendas</span>
        </div>
      </div>
    `;
    container.appendChild(videoCard);

    // Whisper AI banner apenas quando o vídeo não tem legenda pronta (evita poluição visual)
    const hasSubs = data.totalSubtitles > 0;
    const aiBanner = document.createElement("div");
    aiBanner.className = "subtrans-ai-banner";
    aiBanner.style.display = hasSubs ? "none" : "flex";
    aiBanner.innerHTML = `
      <div class="subtrans-ai-info">
        <strong>🎙️ ${hasSubs ? "Quer transcrever o áudio direto com IA?" : "Vídeo sem legenda oculta (CC) pronta!"}</strong>
        <span>${
          hasSubs
            ? "Gere uma transcrição 100% revisada com pontuação perfeita via Whisper AI Turbo."
            : "Clique ao lado para extrair o áudio deste vídeo e gerar a transcrição (.TXT e .SRT) em 3 segundos com Whisper AI!"
        }</span>
      </div>
      <button class="subtrans-btn-whisper" id="subtrans-btn-whisper">
        ⚡ Transcrever Áudio com IA
      </button>
    `;
    container.appendChild(aiBanner);

    const btnWhisper = aiBanner.querySelector("#subtrans-btn-whisper");
    btnWhisper.addEventListener("click", async () => {
      // 1. Verify Groq API key first
      const storage = await new Promise((r) => chrome.storage.local.get(["groqApiKey"], r));
      let apiKey = (storage?.groqApiKey || "").trim();

      if (!apiKey) {
        showInlineApiKeyPrompt(aiBanner, async (enteredKey) => {
          await chrome.storage.local.set({ groqApiKey: enteredKey });
          btnWhisper.click();
        });
        return;
      }

      btnWhisper.disabled = true;
      btnWhisper.textContent = "⏳ Transcrevendo com Whisper AI Turbo...";
      try {
        // If video on page is paused, start playback briefly to ensure CDN media stream is loaded
        const liveVideo = document.querySelector("video");
        if (liveVideo && liveVideo.paused) {
          try {
            await liveVideo.play();
          } catch (_) {}
        }

        let streamUrl = data.mediaStreamUrl || pageContext?.mediaStreamUrl || "";
        if (!streamUrl) {
          const freshCtx = extractPageVideoContext();
          if (freshCtx.mediaStreamUrl) {
            streamUrl = freshCtx.mediaStreamUrl;
            data.mediaStreamUrl = streamUrl;
          }
        }

        const res = await sendRuntimeMessage({
          action: "transcribeVideoUrlWithWhisper",
          pageUrl: window.location.href,
          mediaStreamUrl: streamUrl,
          apiKey
        });
        if (!res?.success) {
          throw new Error(res?.error || "Falha ao transcrever áudio com Whisper AI.");
        }

        const aiSub = {
          name: "🎙️ Transcrição Whisper AI (Completa)",
          code: "whisper-ai",
          url: `raw:${res.srt}`,
          isAuto: false,
          type: "standard"
        };
        data.subtitles.unshift(aiSub);
        data.totalSubtitles = data.subtitles.length + (data.translatedSubtitles?.length || 0);
        showToast("✓ Transcrição gerada com sucesso pelo Whisper AI!");
        renderModalData(container, data, pageContext);
        toggleInlineViewer(container, aiSub);
      } catch (err) {
        console.warn("[SubTranscriber] Stream URL failed, attempting direct player capture:", err.message);

        // Fallback: Direct player audio capture
        const liveVideo = document.querySelector("video");
        if (liveVideo && (liveVideo.mozCaptureStream || liveVideo.captureStream)) {
          btnWhisper.textContent = "🎙️ Gravando áudio do player...";
          showToast("Tentando captura direta de áudio do player...");
          try {
            const audioBlob = await recordLivePlayerAudio(liveVideo);
            btnWhisper.textContent = "⏳ Enviando ao Whisper AI...";

            const formData = new FormData();
            formData.append("file", audioBlob, "player_audio.webm");
            formData.append("model", "whisper-large-v3-turbo");
            formData.append("response_format", "verbose_json");
            formData.append("language", "pt");

            const groqRes = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
              method: "POST",
              headers: { Authorization: `Bearer ${apiKey}` },
              body: formData
            });

            if (!groqRes.ok) {
              const errBody = await groqRes.json().catch(() => ({}));
              throw new Error(errBody?.error?.message || `Erro HTTP ${groqRes.status}`);
            }

            const groqData = await groqRes.json();
            const segments = Array.isArray(groqData.segments) ? groqData.segments : [];
            let srtContent = "";
            if (segments.length) {
              srtContent = segments.map((s, idx) => {
                const pad = (n, len = 2) => String(Math.floor(n)).padStart(len, "0");
                const fmt = (t) => {
                  const h = pad(t / 3600);
                  const m = pad((t % 3600) / 60);
                  const sec = pad(t % 60);
                  const ms = pad((t % 1) * 1000, 3);
                  return `${h}:${m}:${sec},${ms}`;
                };
                return `${idx + 1}\n${fmt(s.start)} --> ${fmt(s.end)}\n${s.text.trim()}\n`;
              }).join("\n");
            } else {
              srtContent = `1\n00:00:00,000 --> 00:00:10,000\n${groqData.text || "Áudio transcrito"}\n`;
            }

            const aiSub = {
              name: "🎙️ Transcrição Whisper AI (Player Direto)",
              code: "whisper-ai",
              url: `raw:${srtContent}`,
              isAuto: false,
              type: "standard"
            };
            data.subtitles.unshift(aiSub);
            data.totalSubtitles = data.subtitles.length + (data.translatedSubtitles?.length || 0);
            showToast("✓ Transcrição gerada com sucesso via Player Direto!");
            renderModalData(container, data, pageContext);
            toggleInlineViewer(container, aiSub);
            return;
          } catch (playerErr) {
            console.error("[SubTranscriber] Player capture failed:", playerErr.message);
          }
        }

        btnWhisper.disabled = false;
        btnWhisper.textContent = "⚡ Transcrever Áudio com IA";
        showToast(`⚠️ ${err.message}`);
      }
    });

    const allSubs = [...(data.subtitles || []), ...(data.translatedSubtitles || [])];
    if (!allSubs.length) {
      return;
    }

    // Subtitle section header + Search input
    const headerRow = document.createElement("div");
    headerRow.className = "subtrans-list-header";
    headerRow.innerHTML = `
      <div class="subtrans-section-title">Legendas Disponíveis (${allSubs.length}):</div>
      ${
        allSubs.length > 5
          ? `<input type="text" class="subtrans-search-input" id="subtrans-search-lang" placeholder="🔍 Filtrar idioma (ex: Português)...">`
          : ""
      }
    `;
    container.appendChild(headerRow);

    // List
    const list = document.createElement("div");
    list.className = "subtrans-list";
    container.appendChild(list);

    const renderListItems = (filterQuery = "") => {
      list.innerHTML = "";
      const q = filterQuery.trim().toLowerCase();
      const filtered = q ? allSubs.filter((s) => (s.name || "").toLowerCase().includes(q) || (s.code || "").toLowerCase().includes(q)) : allSubs;

      if (!filtered.length) {
        list.innerHTML = `<div class="subtrans-empty">Nenhum idioma encontrado para "${escapeHtml(filterQuery)}".</div>`;
        return;
      }

      filtered.forEach((sub) => {
        const item = document.createElement("div");
        item.className = "subtrans-item";

        const left = document.createElement("div");
        left.className = "subtrans-item-left";
        left.innerHTML = `
          <span class="subtrans-lang-name" title="${escapeHtml(sub.name)}">${escapeHtml(sub.name)}</span>
          ${sub.isAuto ? `<span class="subtrans-badge-auto">Auto</span>` : ""}
        `;

        const actions = document.createElement("div");
        actions.className = "subtrans-actions";

        // 1. Download TXT button
        const btnTxt = document.createElement("button");
        btnTxt.className = "subtrans-btn-action subtrans-btn-txt";
        btnTxt.textContent = "📝 TXT";
        btnTxt.title = "Baixar texto limpo (.txt)";
        btnTxt.addEventListener("click", (e) => downloadSubFile(data, sub, "txt", e.currentTarget));

        // 2. Download SRT button
        const btnSrt = document.createElement("button");
        btnSrt.className = "subtrans-btn-action subtrans-btn-srt";
        btnSrt.textContent = "📄 SRT";
        btnSrt.title = "Baixar com tempo sincronizado (.srt)";
        btnSrt.addEventListener("click", (e) => downloadSubFile(data, sub, "srt", e.currentTarget));

        // 3. Copy button
        const btnCopy = document.createElement("button");
        btnCopy.className = "subtrans-btn-action subtrans-btn-copy";
        btnCopy.textContent = "📋";
        btnCopy.title = "Copiar texto para Área de Transferência";
        btnCopy.addEventListener("click", () => copySubText(sub));

        // 4. View button
        const btnView = document.createElement("button");
        btnView.className = "subtrans-btn-action subtrans-btn-copy";
        btnView.textContent = "👁️";
        btnView.title = "Ver texto nesta janela";
        btnView.addEventListener("click", () => toggleInlineViewer(container, sub));

        actions.appendChild(btnTxt);
        actions.appendChild(btnSrt);
        actions.appendChild(btnCopy);
        actions.appendChild(btnView);

        item.appendChild(left);
        item.appendChild(actions);
        list.appendChild(item);
      });
    };

    renderListItems();

    const searchInput = headerRow.querySelector("#subtrans-search-lang");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => renderListItems(e.target.value));
    }
  }

  // 7. Inline text viewer in modal with Timestamp Toggle
  async function toggleInlineViewer(container, sub) {
    let viewerWrap = container.querySelector("#subtrans-inline-viewer-wrap");
    if (viewerWrap) {
      viewerWrap.remove();
    }

    viewerWrap = document.createElement("div");
    viewerWrap.id = "subtrans-inline-viewer-wrap";
    viewerWrap.className = "subtrans-viewer-wrap";
    viewerWrap.innerHTML = `
      <div class="subtrans-viewer-toolbar">
        <span class="subtrans-viewer-label">👁️ ${escapeHtml(sub.name)}</span>
        <div class="subtrans-viewer-controls">
          <button class="subtrans-btn-action subtrans-btn-copy" id="subtrans-toggle-ts">⏱️ Mostrar Tempo</button>
          <button class="subtrans-btn-action subtrans-btn-txt" id="subtrans-copy-viewer">📋 Copiar Tudo</button>
        </div>
      </div>
      <div class="subtrans-viewer-box" id="subtrans-inline-viewer">Carregando texto da transcrição...</div>
    `;
    container.appendChild(viewerWrap);
    viewerWrap.scrollIntoView({ behavior: "smooth" });

    const viewerBox = viewerWrap.querySelector("#subtrans-inline-viewer");
    const btnToggleTs = viewerWrap.querySelector("#subtrans-toggle-ts");
    const btnCopyViewer = viewerWrap.querySelector("#subtrans-copy-viewer");

    let rawSrtData = "";
    let showTimestamps = false;

    const updateViewerText = async () => {
      if (!rawSrtData) return;
      const cleanRes = await sendRuntimeMessage({
        action: "cleanSubtitleToText",
        subText: rawSrtData,
        options: { cleanTags: true, includeTimestamps: showTimestamps }
      });
      viewerBox.textContent = (cleanRes?.success ? cleanRes.data : rawSrtData) || "Legenda vazia.";
    };

    btnToggleTs.addEventListener("click", () => {
      showTimestamps = !showTimestamps;
      btnToggleTs.textContent = showTimestamps ? "📝 Texto Corrido" : "⏱️ Mostrar Tempo";
      updateViewerText();
    });

    btnCopyViewer.addEventListener("click", async () => {
      await navigator.clipboard.writeText(viewerBox.textContent);
      btnCopyViewer.textContent = "✓ Copiado!";
      setTimeout(() => (btnCopyViewer.textContent = "📋 Copiar Tudo"), 2000);
    });

    try {
      const res = await sendRuntimeMessage({ action: "downloadSubtitle", token: sub.url, format: "srt" });
      if (!res?.success) throw new Error(res?.error || "Falha ao baixar.");
      rawSrtData = res.data;
      await updateViewerText();
    } catch (err) {
      viewerBox.textContent = `Erro ao carregar prévia: ${err.message}`;
    }
  }

  // 8. Download subtitle file via background service worker
  async function downloadSubFile(videoData, sub, format, btn = null) {
    const origText = btn ? btn.textContent : format.toUpperCase();
    if (btn) {
      btn.disabled = true;
      btn.textContent = "⏳...";
    }
    try {
      showToast(`Baixando legenda (${format.toUpperCase()})...`);
      const res = await sendRuntimeMessage({ action: "downloadSubtitle", token: sub.url, format });
      if (!res?.success || !res?.data) throw new Error(res?.error || "Falha ao obter conteúdo da legenda.");

      let content = res.data;
      if (format === "txt") {
        const cleanRes = await sendRuntimeMessage({
          action: "cleanSubtitleToText",
          subText: res.data,
          options: { cleanTags: true }
        });
        if (cleanRes?.success && cleanRes.data) content = cleanRes.data;
      }

      if (!content || !content.trim()) {
        throw new Error("A legenda retornou vazia para este idioma.");
      }

      const isYouTube = window.location.hostname.toLowerCase().includes("youtube.com");
      const liveYtTitle = isYouTube ? getLiveYouTubeTitle() : "";
      const liveDocFallback = (document.title || "")
        .replace(/^\(\d+\)\s*/, "")
        .replace(/\s*[-|•]\s*(YouTube|Instagram|TikTok|X|Facebook).*$/i, "")
        .trim();
      const ytIdMatch = window.location.href.match(/(?:v=|shorts\/|live\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      const rawTitle =
        (!isGenericTitle(videoData?.title) ? videoData.title : "") ||
        liveYtTitle ||
        (!isGenericTitle(liveDocFallback) ? liveDocFallback : "") ||
        (ytIdMatch ? `youtube_${ytIdMatch[1]}` : "transcricao");

      const filename = buildSafeTranscriptFilename(rawTitle, sub.name, format);
      const dlRes = await triggerBrowserDownload(content, filename, format);

      if (!dlRes?.success) {
        throw new Error(dlRes?.error || "Falha ao salvar arquivo no navegador.");
      }

      if (btn) {
        btn.textContent = "✓ Salvo!";
        setTimeout(() => {
          btn.disabled = false;
          btn.textContent = origText;
        }, 2200);
      }
      showToast(`✓ Salvo: ${filename}`);
    } catch (err) {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "⚠️";
        setTimeout(() => { btn.textContent = origText; }, 2500);
      }
      showToast(`⚠️ Erro: ${err.message}`);
    }
  }

  // 9. Copy transcript text to clipboard
  async function copySubText(sub) {
    try {
      showToast("Carregando transcrição...");
      const res = await sendRuntimeMessage({ action: "downloadSubtitle", token: sub.url, format: "srt" });
      if (!res?.success) throw new Error(res?.error || "Falha ao baixar.");

      const cleanRes = await sendRuntimeMessage({
        action: "cleanSubtitleToText",
        subText: res.data,
        options: { cleanTags: true }
      });
      const cleanText = cleanRes?.success ? cleanRes.data : res.data;

      await navigator.clipboard.writeText(cleanText);
      showToast("✓ Transcrição copiada para a Área de Transferência!");
    } catch (err) {
      showToast(`⚠️ Erro ao copiar: ${err.message}`);
    }
  }

  // 10. Error state with Whisper AI Fallback
  function renderModalError(container, message, pageContext) {
    container.innerHTML = `
      <div class="subtrans-error">
        <span style="font-size:32px; margin-bottom:8px;">⚠️</span>
        <strong style="color:#ef4444; margin-bottom:4px;">Nenhuma legenda oculta (CC) pronta</strong>
        <p style="font-size:13px; color:#9ca3af; margin:0 0 16px 0;">${escapeHtml(message)}</p>
        <button class="subtrans-btn-whisper" id="subtrans-error-whisper-btn">
          🎙️ Transcrever Áudio deste Vídeo com Whisper AI
        </button>
      </div>
    `;
    const btn = container.querySelector("#subtrans-error-whisper-btn");
    if (btn) {
      btn.addEventListener("click", () => {
        renderModalData(
          container,
          {
            title: (!isGenericTitle(pageContext?.title) ? pageContext.title : "") || getLiveYouTubeTitle() || document.title || "Vídeo",
            thumbnail: pageContext?.thumbnail || "",
            duration: pageContext?.duration || "",
            platform: window.location.hostname,
            mediaStreamUrl: pageContext?.mediaStreamUrl || "",
            subtitles: [],
            translatedSubtitles: [],
            totalSubtitles: 0
          },
          pageContext
        );
        const trigger = container.querySelector("#subtrans-btn-whisper");
        if (trigger) trigger.click();
      });
    }
  }

  // 11. Close Modal
  function closeModal() {
    if (activeModal) {
      activeModal.remove();
      activeModal = null;
    }
  }

  // 12. Toast message
  function showToast(text) {
    const existing = document.querySelector(".subtrans-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.className = "subtrans-toast";
    toast.textContent = text;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.transition = "opacity 0.3s ease";
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 300);
    }, 3200);
  }

  // 13. Helper: Send chrome message as Promise (with timeout + graceful reconnection check)
  function sendRuntimeMessage(payload, timeoutMs = 25000) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (res) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(res);
        }
      };
      const timer = setTimeout(() => {
        done({
          success: false,
          error: "Tempo esgotado aguardando resposta da extensão. Tente novamente ou atualize a página (F5)."
        });
      }, timeoutMs);

      try {
        if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.id) {
          done({
            success: false,
            error: "A extensão foi recarregada. Por favor, atualize esta página (F5) para reconectar!"
          });
          return;
        }

        const p = chrome.runtime.sendMessage(payload, (res) => {
          if (chrome.runtime.lastError) {
            const err = chrome.runtime.lastError.message || "";
            if (err.includes("Receiving end does not exist") || err.includes("Extension context invalidated")) {
              done({
                success: false,
                error: "Extensão recarregada! Pressione F5 nesta página para sincronizar e transcrever."
              });
            } else {
              done({ success: false, error: err });
            }
          } else {
            done(res);
          }
        });

        if (p && typeof p.catch === "function") {
          p.catch((err) => {
            const msg = err?.message || String(err);
            if (msg.includes("Receiving end does not exist") || msg.includes("Extension context invalidated")) {
              done({
                success: false,
                error: "Extensão recarregada! Pressione F5 nesta página para sincronizar e transcrever."
              });
            } else {
              done({ success: false, error: msg });
            }
          });
        }
      } catch (e) {
        done({
          success: false,
          error: "Conexão reiniciada. Por favor, dê F5 nesta página para continuar!"
        });
      }
    });
  }

  // 14. Escape HTML
  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // 15. Initialize & SPA URL Watcher
  function init() {
    for (const sel of ["#subtrans-floating-trigger", "#subtrans-yt-btn", "#subtrans-ig-btn", ".subtrans-modal-backdrop"]) {
      document.querySelectorAll(sel).forEach((el) => el.remove());
    }
    ensureFloatingButton();
    ensureYouTubeButton();
    ensureInstagramButton();

    window.addEventListener("yt-navigate-finish", () => {
      cachedSubData = null;
      cachedUrl = null;
      ensureFloatingButton();
      ensureYouTubeButton();
      ensureInstagramButton();
    });

    setInterval(() => {
      const currentUrl = window.location.href;
      if (currentUrl !== lastUrl) {
        lastUrl = currentUrl;
        cachedSubData = null;
        cachedUrl = null;
      }
      ensureFloatingButton();
      ensureYouTubeButton();
      ensureInstagramButton();
    }, 1200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
