/* =====================================================
   Universal Sub & Audio Transcriber Pro v2.3.0 — popup.js
   Full Dashboard Controller, Multi-Tier Subtitle Broker,
   16kHz Audio Compressor & Whisper AI v3 Turbo Orchestrator
   ===================================================== */

document.addEventListener("DOMContentLoaded", async () => {
  // Check Studio Mode query param
  const urlParams = new URLSearchParams(window.location.search);
  const isStudioMode = urlParams.get("studio") === "1";
  const initialTab = urlParams.get("tab");

  // Elements: Header & Tabs
  const btnOpenStudio = document.getElementById("btn-open-studio");
  const navBtns = document.querySelectorAll(".nav-btn");
  const tabContents = document.querySelectorAll(".tab-content");

  if (isStudioMode) {
    document.body.classList.add("studio-mode");
    if (btnOpenStudio) btnOpenStudio.style.display = "none";
  }

  // Elements: Tab 1 (Video Link)
  const inputVideoUrl = document.getElementById("input-video-url");
  const btnPaste = document.getElementById("btn-paste");
  const btnDetectTab = document.getElementById("btn-detect-tab");
  const btnSearchSubs = document.getElementById("btn-search-subs");
  const linkLoading = document.getElementById("link-loading");
  const loadingMsg = document.getElementById("loading-msg");
  const linkError = document.getElementById("link-error");
  const errorMsg = document.getElementById("error-msg");
  const videoResult = document.getElementById("video-result");
  const resThumb = document.getElementById("res-thumb");
  const resPlatform = document.getElementById("res-platform");
  const resTitle = document.getElementById("res-title");
  const resDuration = document.getElementById("res-duration");
  const aiLinkTitle = document.getElementById("ai-link-title");
  const aiLinkDesc = document.getElementById("ai-link-desc");
  const btnTranscribeVideoAi = document.getElementById("btn-transcribe-video-ai");
  const subsCount = document.getElementById("subs-count");
  const subsSearchRow = document.getElementById("subs-search-row");
  const inputFilterSubs = document.getElementById("input-filter-subs");
  const subsList = document.getElementById("subs-list");
  const subFilterBtns = document.querySelectorAll(".sub-filter-btn");

  // Elements: Tab 2 (Audio/Video File)
  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");
  const btnBrowse = document.getElementById("btn-browse");
  const fileSelectedBox = document.getElementById("file-selected-box");
  const fileName = document.getElementById("file-name");
  const fileSize = document.getElementById("file-size");
  const btnRemoveFile = document.getElementById("btn-remove-file");
  const selectEngine = document.getElementById("select-engine");
  const selectAudioLang = document.getElementById("select-audio-lang");
  const btnStartTranscribe = document.getElementById("btn-start-transcribe");
  const transcribeProgressWrap = document.getElementById("transcribe-progress-wrap");
  const transcribeProgressFill = document.getElementById("transcribe-progress-fill");
  const transcribeStatus = document.getElementById("transcribe-status");
  const transcribeOutputBox = document.getElementById("transcribe-output-box");
  const transcriptionText = document.getElementById("transcription-text");
  const outputStats = document.getElementById("output-stats");
  const btnCopyTranscription = document.getElementById("btn-copy-transcription");
  const btnSaveTxt = document.getElementById("btn-save-txt");
  const btnSaveSrt = document.getElementById("btn-save-srt");
  const btnSaveVtt = document.getElementById("btn-save-vtt");

  // Elements: Tab 3 (Settings)
  const inputApiKey = document.getElementById("input-api-key");
  const btnToggleKey = document.getElementById("btn-toggle-key");
  const btnTestKey = document.getElementById("btn-test-key");
  const keyStatusMsg = document.getElementById("key-status-msg");
  const prefCleanTags = document.getElementById("pref-clean-tags");
  const prefIncludeTimestamps = document.getElementById("pref-include-timestamps");
  const prefSaveHistory = document.getElementById("pref-save-history");
  const historyList = document.getElementById("history-list");
  const btnClearHistory = document.getElementById("btn-clear-history");

  // Elements: Modal
  const previewModal = document.getElementById("preview-modal");
  const modalTitle = document.getElementById("modal-title");
  const modalContent = document.getElementById("modal-content");
  const btnCloseModal = document.getElementById("btn-close-modal");
  const modalBtnTs = document.getElementById("modal-btn-ts");
  const modalBtnCopy = document.getElementById("modal-btn-copy");
  const modalBtnTxt = document.getElementById("modal-btn-txt");
  const modalBtnSrt = document.getElementById("modal-btn-srt");

  // State
  let currentVideoData = null;
  let activeSubFilter = "all";
  let subSearchQuery = "";
  let selectedFile = null;
  let currentModalSub = null;
  let currentModalRawSrt = "";
  let modalShowTimestamps = false;
  let currentFileTranscriptionResult = null;

  // ══════════════════════════════════════════════════════
  //  1. NAVIGATION TABS & STUDIO WINDOW
  // ══════════════════════════════════════════════════════
  function switchTab(targetTabId) {
    navBtns.forEach((b) => b.classList.toggle("active", b.getAttribute("data-tab") === targetTabId));
    tabContents.forEach((c) => c.classList.toggle("active", c.id === targetTabId));
  }

  navBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.getAttribute("data-tab"));
    });
  });

  if (initialTab) {
    switchTab(initialTab);
  }

  let activeSearchSeq = 0;

  function sendRuntimeMessageWithTimeout(payload, timeoutMs = 12000) {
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
        done({ success: false, error: "Tempo esgotado aguardando resposta da extensão." });
      }, timeoutMs);
      try {
        chrome.runtime.sendMessage(payload, (r) => {
          if (chrome.runtime.lastError || !r) {
            done({
              success: false,
              error: chrome.runtime.lastError?.message || "Sem resposta do service worker"
            });
          } else {
            done(r);
          }
        });
      } catch (err) {
        done({ success: false, error: err?.message || String(err) });
      }
    });
  }

  if (btnOpenStudio) {
    btnOpenStudio.addEventListener("click", () => {
      const activeTabEl = document.querySelector(".nav-btn.active");
      const activeTabId = activeTabEl ? activeTabEl.getAttribute("data-tab") : "tab-audio";
      let closed = false;
      const fallbackTimer = setTimeout(() => {
        if (!closed) {
          const studioUrl = chrome.runtime.getURL(`popup.html?studio=1&tab=${encodeURIComponent(activeTabId)}`);
          window.open(studioUrl, "_blank", "width=500,height=700");
          window.close();
        }
      }, 1500);
      chrome.runtime.sendMessage({ action: "openStudioWindow", tab: activeTabId }, () => {
        closed = true;
        clearTimeout(fallbackTimer);
        window.close();
      });
    });
  }

  // ══════════════════════════════════════════════════════
  //  2. TAB 1: VIDEO LINK DOWNLOADER & WHISPER AI STREAM
  // ══════════════════════════════════════════════════════

  btnPaste.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        inputVideoUrl.value = text.trim();
        searchSubtitles(text.trim());
      }
    } catch (_) {
      inputVideoUrl.focus();
    }
  });

  btnDetectTab.addEventListener("click", async () => {
    const res = await sendRuntimeMessageWithTimeout({ action: "getActiveTabUrl" }, 4000);
    if (res?.success && res.url) {
      const u = res.url;
      if (u.startsWith("http")) {
        inputVideoUrl.value = u;
        searchSubtitles(u);
      } else {
        showLinkError("A aba atual não contém uma URL de vídeo válida.");
      }
    } else {
      showLinkError(res?.error || "Não foi possível detectar a aba ativa.");
    }
  });

  btnSearchSubs.addEventListener("click", () => {
    const url = inputVideoUrl.value.trim();
    if (!url) {
      showLinkError("Por favor, cole o link do vídeo.");
      return;
    }
    searchSubtitles(url);
  });

  inputVideoUrl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      btnSearchSubs.click();
    }
  });

  function isGenericTitle(t) {
    if (typeof DownsubClient !== "undefined" && typeof DownsubClient.isGenericTitle === "function") {
      return DownsubClient.isGenericTitle(t);
    }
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

  function cleanTabTitle(tabTitle) {
    return String(tabTitle || "")
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s*[-|•]\s*(YouTube|Instagram|TikTok|X|Facebook).*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  async function resolveVideoTitleFallback(sourceUrl, currentTitle, cachedTabTitle = "") {
    if (!isGenericTitle(currentTitle)) return currentTitle;
    if (cachedTabTitle && !isGenericTitle(cachedTabTitle)) return cachedTabTitle;

    const ytId =
      typeof DownsubClient !== "undefined" && sourceUrl ? DownsubClient.extractYouTubeId(sourceUrl) : "";

    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeTab = tabs && tabs[0];
      if (activeTab?.title) {
        const cleaned = cleanTabTitle(activeTab.title);
        const tabYtId =
          typeof DownsubClient !== "undefined" && activeTab.url
            ? DownsubClient.extractYouTubeId(activeTab.url)
            : "";
        const matchesUrl =
          !sourceUrl ||
          (ytId && tabYtId === ytId) ||
          (activeTab.url && activeTab.url.split("#")[0].split("?")[0] === sourceUrl.split("#")[0].split("?")[0]);
        if (matchesUrl && cleaned && !isGenericTitle(cleaned)) {
          return cleaned;
        }
      }
    } catch (_) {}

    if (ytId) {
      try {
        const oeRes = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}&format=json`
        );
        if (oeRes.ok) {
          const oe = await oeRes.json();
          if (oe?.title && !isGenericTitle(oe.title)) {
            return typeof DownsubClient !== "undefined" && DownsubClient.decodeHtmlEntities
              ? DownsubClient.decodeHtmlEntities(oe.title)
              : oe.title;
          }
        }
      } catch (_) {}
      return `youtube_${ytId}`;
    }

    return currentTitle || "transcricao";
  }

  async function triggerBlobDownload(content, filename, format) {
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
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch (_) {}
      }, 60000);
      return { success: true, method: "blob" };
    } catch (_) {
      return await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { action: "downloadFile", content: payload, filename, mimeType: mime },
          (r) => {
            if (chrome.runtime.lastError || !r) {
              resolve({ success: false, error: chrome.runtime.lastError?.message || "Falha ao salvar download" });
            } else {
              resolve(r);
            }
          }
        );
      });
    }
  }

  async function searchSubtitles(videoUrl) {
    const seq = ++activeSearchSeq;
    hideLinkError();
    videoResult.style.display = "none";
    linkLoading.style.display = "flex";
    loadingMsg.textContent = "Consultando motores de legendas e analisando mídia...";

    try {
      // Query background broker first (includes active tab DOM/React Fiber + YouTube live player context)
      const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
      const activeTab = activeTabs && activeTabs[0] ? activeTabs[0] : null;
      const activeTabId = activeTab ? activeTab.id : null;

      let matchedTabTitle = "";
      if (activeTab?.title) {
        const ytUrlId = typeof DownsubClient !== "undefined" ? DownsubClient.extractYouTubeId(videoUrl) : "";
        const ytTabId = typeof DownsubClient !== "undefined" ? DownsubClient.extractYouTubeId(activeTab.url || "") : "";
        if ((ytUrlId && ytTabId === ytUrlId) || (activeTab.url && activeTab.url.split("#")[0] === videoUrl.split("#")[0])) {
          const cleaned = cleanTabTitle(activeTab.title);
          if (!isGenericTitle(cleaned)) matchedTabTitle = cleaned;
        }
      }

      const bgRes = await sendRuntimeMessageWithTimeout(
        { action: "fetchSubtitles", url: videoUrl, tabId: activeTabId },
        20000
      );

      let data = null;
      if (bgRes?.success && bgRes.data) {
        data = bgRes.data;
      } else {
        data = await DownsubClient.fetchSubtitles(videoUrl, matchedTabTitle ? { title: matchedTabTitle } : null);
      }

      if (seq !== activeSearchSeq) return;

      if (data && isGenericTitle(data.title)) {
        data.title = await resolveVideoTitleFallback(videoUrl, data.title, matchedTabTitle);
      }

      if (seq !== activeSearchSeq) return;

      currentVideoData = data;
      renderVideoResult(data);
      saveToHistory(data);
    } catch (err) {
      if (seq === activeSearchSeq) {
        showLinkError(err.message || "Falha ao buscar legendas para este vídeo.");
      }
    } finally {
      if (seq === activeSearchSeq) {
        linkLoading.style.display = "none";
      }
    }
  }

  function renderVideoResult(data) {
    if (data.thumbnail) {
      resThumb.src = data.thumbnail;
      resThumb.style.display = "block";
    } else {
      resThumb.style.display = "none";
    }

    resPlatform.textContent = data.platform || "Vídeo";
    resTitle.textContent = data.title || "Transcrição de Vídeo";
    resTitle.title = data.title || "";
    resDuration.textContent = data.duration ? `⏱ ${data.duration}` : "";
    subsCount.textContent = data.totalSubtitles || 0;

    // Update AI Link Banner text depending on whether video has ready-made CC
    if (aiLinkTitle && aiLinkDesc) {
      if (data.totalSubtitles === 0) {
        aiLinkTitle.textContent = "🎙️ Vídeo sem legenda oculta (CC) pronta!";
        aiLinkDesc.textContent = "Use a aba 'Áudio / Vídeo Local' para transcrever com Whisper AI.";
      } else {
        aiLinkTitle.textContent = "🎙️ Transcrição Direta por IA (Whisper Turbo)";
        aiLinkDesc.textContent = "Ou gere uma transcrição revisada direto do áudio original com Whisper AI.";
      }
    }

    const total = (data.subtitles?.length || 0) + (data.translatedSubtitles?.length || 0);
    if (subsSearchRow) subsSearchRow.style.display = total > 5 ? "flex" : "none";

    renderSubtitlesList();
    videoResult.style.display = "flex";
  }

  // 1-Click Whisper AI Audio Transcription for Video Link
  if (btnTranscribeVideoAi) {
    btnTranscribeVideoAi.addEventListener("click", async () => {
    if (!currentVideoData) return;
    let apiKey = (inputApiKey.value || "").trim();
    if (!apiKey) {
      const storage = await chrome.storage.local.get(["groqApiKey"]);
      apiKey = (storage?.groqApiKey || "").trim();
    }
    if (!apiKey) {
      const entered = prompt("Cole sua chave gratuita da Groq (gsk_...) para transcrever com Whisper AI Turbo:\n(Gere uma chave grátis em 15s em https://console.groq.com/keys)");
      if (entered && entered.trim()) {
        apiKey = entered.trim();
        await chrome.storage.local.set({ groqApiKey: apiKey });
        if (inputApiKey) inputApiKey.value = apiKey;
      } else {
        switchTab("tab-settings");
        if (inputApiKey) inputApiKey.focus();
        return;
      }
    }

    btnTranscribeVideoAi.disabled = true;
    btnTranscribeVideoAi.textContent = "⏳ Transcrevendo...";

    try {
      const lang = selectAudioLang ? selectAudioLang.value : "auto";
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeTabId = tabs && tabs[0] ? tabs[0].id : null;

      const res = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            action: "transcribeVideoUrlWithWhisper",
            pageUrl: currentVideoData.sourceUrl,
            mediaStreamUrl: currentVideoData.mediaStreamUrl || "",
            apiKey,
            language: lang,
            tabId: activeTabId
          },
          (r) => resolve(r)
        );
      });

      if (!res?.success) {
        throw new Error(res?.error || "Não foi possível transcrever o stream deste vídeo.");
      }

      const aiSub = {
        name: "🎙️ Transcrição Whisper AI (Completa)",
        code: "whisper-ai",
        url: `raw:${res.srt}`,
        isAuto: false,
        type: "standard"
      };

      currentVideoData.subtitles = currentVideoData.subtitles || [];
      currentVideoData.subtitles.unshift(aiSub);
      currentVideoData.totalSubtitles =
        currentVideoData.subtitles.length + (currentVideoData.translatedSubtitles?.length || 0);

      subsCount.textContent = currentVideoData.totalSubtitles;
      renderSubtitlesList();
      handlePreviewSub(aiSub);
    } catch (err) {
      alert(err.message);
    } finally {
      btnTranscribeVideoAi.disabled = false;
      btnTranscribeVideoAi.textContent = "⚡ Transcrever Áudio";
    }
    });
  }

  if (inputFilterSubs) {
    inputFilterSubs.addEventListener("input", (e) => {
      subSearchQuery = e.target.value.trim().toLowerCase();
      renderSubtitlesList();
    });
  }

  function renderSubtitlesList() {
    if (!currentVideoData) return;
    subsList.innerHTML = "";

    let items = [];
    if (activeSubFilter === "all") {
      items = [...(currentVideoData.subtitles || []), ...(currentVideoData.translatedSubtitles || [])];
    } else if (activeSubFilter === "primary") {
      items = currentVideoData.subtitles || [];
    } else if (activeSubFilter === "translated") {
      items = currentVideoData.translatedSubtitles || [];
    }

    if (subSearchQuery) {
      items = items.filter(
        (s) =>
          (s.name || "").toLowerCase().includes(subSearchQuery) ||
          (s.code || "").toLowerCase().includes(subSearchQuery)
      );
    }

    if (!items.length) {
      subsList.innerHTML = `<p class="empty-history" style="text-align:center; padding:10px;">${
        currentVideoData.totalSubtitles === 0
          ? "Este vídeo não possui arquivo de legenda oculta (CC). Clique em '⚡ Transcrever Áudio' acima para gerar a transcrição com Whisper AI!"
          : "Nenhuma legenda encontrada neste filtro."
      }</p>`;
      return;
    }

    items.forEach((sub) => {
      const row = document.createElement("div");
      row.className = "sub-item";

      const left = document.createElement("div");
      left.className = "sub-name-wrap";
      left.innerHTML = `
        <span class="sub-name" title="${sub.name}">${sub.name}</span>
        ${sub.isAuto ? `<span class="sub-auto-tag">Auto</span>` : ""}
      `;

      const actions = document.createElement("div");
      actions.className = "sub-actions";

      // 1. SRT button
      const btnSrt = document.createElement("button");
      btnSrt.className = "btn-mini btn-mini-primary";
      btnSrt.textContent = "📄 SRT";
      btnSrt.title = "Baixar com marcação de tempo (.srt)";
      btnSrt.addEventListener("click", (e) => handleDownloadSub(sub, "srt", e.currentTarget));

      // 2. TXT button
      const btnTxt = document.createElement("button");
      btnTxt.className = "btn-mini";
      btnTxt.textContent = "📝 TXT";
      btnTxt.title = "Baixar texto limpo (.txt)";
      btnTxt.addEventListener("click", (e) => handleDownloadSub(sub, "txt", e.currentTarget));

      // 3. Preview button
      const btnPreview = document.createElement("button");
      btnPreview.className = "btn-mini";
      btnPreview.textContent = "👁️";
      btnPreview.title = "Pré-visualizar e copiar";
      btnPreview.addEventListener("click", () => handlePreviewSub(sub));

      actions.appendChild(btnSrt);
      actions.appendChild(btnTxt);
      actions.appendChild(btnPreview);

      row.appendChild(left);
      row.appendChild(actions);
      subsList.appendChild(row);
    });
  }

  subFilterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      subFilterBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeSubFilter = btn.getAttribute("data-filter");
      renderSubtitlesList();
    });
  });

  // Floating Toast Notification in Popup
  function showToast(text) {
    let toast = document.getElementById("popup-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "popup-toast";
      toast.className = "popup-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = text;
    toast.style.display = "block";
    toast.style.opacity = "1";
    if (window._popupToastTimer) clearTimeout(window._popupToastTimer);
    window._popupToastTimer = setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => { toast.style.display = "none"; }, 300);
    }, 3200);
  }

  async function handleDownloadSub(sub, format = "srt", btn = null) {
    const origText = btn ? btn.textContent : format.toUpperCase();
    if (btn) {
      btn.disabled = true;
      btn.textContent = "⏳...";
    }
    showToast(`Baixando ${format.toUpperCase()}...`);

    try {
      const fetchFmt = format === "txt" && !prefIncludeTimestamps?.checked ? "txt" : "srt";
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
      const tabId = tabs?.[0]?.id || null;
      let res = await sendRuntimeMessageWithTimeout(
        { action: "downloadSubtitle", token: sub.url, format: fetchFmt, tabId },
        35000
      );

      if ((!res?.success || !res?.data) && typeof DownsubClient !== "undefined") {
        try {
          const directData = await DownsubClient.downloadSubtitle(sub.url, fetchFmt);
          if (directData && directData.trim()) res = { success: true, data: directData };
        } catch (_) {}
      }

      if (!res?.success || !res?.data) {
        throw new Error(res?.error || "Falha ao obter conteúdo da transcrição.");
      }

      let finalContent = res.data;
      if (format === "txt" && fetchFmt !== "txt") {
        finalContent = DownsubClient.cleanSubtitleToText(res.data, {
          cleanTags: prefCleanTags?.checked !== false,
          includeTimestamps: prefIncludeTimestamps?.checked === true
        });
      }

      if (!finalContent || !finalContent.trim()) {
        throw new Error("A transcrição retornou vazia para este idioma.");
      }

      const sourceUrl = currentVideoData?.sourceUrl || inputVideoUrl?.value?.trim() || "";
      const resolvedTitle = await resolveVideoTitleFallback(sourceUrl, currentVideoData?.title || "");
      const filename = buildSafeTranscriptFilename(resolvedTitle, sub.name, format);

      const dlRes = await triggerBlobDownload(finalContent, filename, format);

      if (!dlRes?.success) {
        throw new Error(dlRes?.error || "Erro ao salvar arquivo em Downloads.");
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
        btn.textContent = "⚠️ Erro";
        setTimeout(() => { btn.textContent = origText; }, 2500);
      }
      showToast(`❌ ${err.message}`);
    }
  }

  async function handlePreviewSub(sub) {
    try {
      currentModalSub = sub;
      modalShowTimestamps = prefIncludeTimestamps.checked;
      modalBtnTs.textContent = modalShowTimestamps ? "📝 Sem Tempo" : "⏱️ Tempo";
      modalTitle.textContent = `${currentVideoData?.title || "Vídeo"} — ${sub.name}`;
      modalContent.textContent = "Carregando transcrição...";
      previewModal.style.display = "flex";

      const res = await sendRuntimeMessageWithTimeout(
        { action: "downloadSubtitle", token: sub.url, format: "srt" },
        12000
      );

      if (!res?.success || !res?.data) {
        throw new Error(res?.error || "Falha ao carregar legenda.");
      }

      currentModalRawSrt = res.data;
      updateModalPreviewText();
    } catch (err) {
      modalContent.textContent = `Erro ao carregar legenda: ${err.message}`;
    }
  }

  function updateModalPreviewText() {
    if (!currentModalRawSrt) return;
    const text = DownsubClient.cleanSubtitleToText(currentModalRawSrt, {
      cleanTags: prefCleanTags.checked,
      includeTimestamps: modalShowTimestamps
    });
    modalContent.textContent = text || currentModalRawSrt;
  }

  modalBtnTs.addEventListener("click", () => {
    modalShowTimestamps = !modalShowTimestamps;
    modalBtnTs.textContent = modalShowTimestamps ? "📝 Sem Tempo" : "⏱️ Tempo";
    updateModalPreviewText();
  });

  btnCloseModal.addEventListener("click", () => {
    previewModal.style.display = "none";
  });

  modalBtnCopy.addEventListener("click", async () => {
    await navigator.clipboard.writeText(modalContent.textContent);
    modalBtnCopy.textContent = "✓ Copiado!";
    setTimeout(() => (modalBtnCopy.textContent = "📋 Copiar"), 2000);
  });

  modalBtnTxt.addEventListener("click", (e) => {
    if (currentModalSub) handleDownloadSub(currentModalSub, "txt", e.currentTarget);
  });

  modalBtnSrt.addEventListener("click", (e) => {
    if (currentModalSub) handleDownloadSub(currentModalSub, "srt", e.currentTarget);
  });

  function showLinkError(msg) {
    errorMsg.textContent = msg;
    linkError.style.display = "flex";
  }

  function hideLinkError() {
    linkError.style.display = "none";
  }

  // ══════════════════════════════════════════════════════
  //  3. TAB 2: AUDIO / VIDEO FILE TRANSCRIBER (v2.2)
  // ══════════════════════════════════════════════════════

  btnBrowse.addEventListener("click", (e) => {
    e.stopPropagation();
    fileInput.click();
  });
  dropZone.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelected(e.target.files[0]);
    }
  });

  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("dragover");
  });

  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("dragover");
  });

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  });

  function handleFileSelected(file) {
    selectedFile = file;
    fileName.textContent = file.name;
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    fileSize.textContent =
      file.size > 18 * 1024 * 1024
        ? `${sizeMb} MB (Otimização automática 16kHz ativa)`
        : `${sizeMb} MB`;

    dropZone.style.display = "none";
    fileSelectedBox.style.display = "flex";
    btnStartTranscribe.disabled = false;
    transcribeOutputBox.style.display = "none";
  }

  btnRemoveFile.addEventListener("click", () => {
    selectedFile = null;
    fileInput.value = "";
    dropZone.style.display = "flex";
    fileSelectedBox.style.display = "none";
    btnStartTranscribe.disabled = true;
    transcribeOutputBox.style.display = "none";
  });

  btnStartTranscribe.addEventListener("click", async () => {
    if (!selectedFile) return;

    const engine = selectEngine.value;
    const lang = selectAudioLang.value;

    btnStartTranscribe.disabled = true;
    transcribeProgressWrap.style.display = "flex";
    transcribeProgressFill.style.width = "15%";
    transcribeOutputBox.style.display = "none";

    try {
      let result = null;

      if (engine === "whisper-turbo" || engine === "whisper-v3") {
        const apiKey = (inputApiKey.value || "").trim();
        if (!apiKey) {
          switchTab("tab-settings");
          inputApiKey.focus();
          throw new Error(
            "Para usar o Whisper AI, insira sua chave gratuita da Groq (gsk_...) na aba '⚙️ Configurações' (leva 15 segundos)!"
          );
        }

        const modelName = engine === "whisper-v3" ? "whisper-large-v3" : "whisper-large-v3-turbo";

        result = await AudioTranscriber.transcribeWithWhisper({
          file: selectedFile,
          apiKey,
          language: lang,
          model: modelName,
          onProgress: ({ message, percent }) => {
            if (message) transcribeStatus.textContent = message;
            if (percent) transcribeProgressFill.style.width = `${percent}%`;
          }
        });
      } else {
        // Native Web Speech Recognition
        transcribeProgressFill.style.width = "40%";
        transcribeStatus.textContent = "Reproduzindo áudio e decodificando fala localmente...";

        const fileUrl = URL.createObjectURL(selectedFile);
        result = await AudioTranscriber.transcribeWithWebSpeech({
          audioUrl: fileUrl,
          language: lang === "pt" ? "pt-BR" : lang === "es" ? "es-ES" : "en-US",
          onSegment: (seg, full) => {
            transcriptionText.textContent = full;
          },
          onProgress: ({ message, interim, percent }) => {
            if (message) transcribeStatus.textContent = message;
            if (percent) transcribeProgressFill.style.width = `${percent}%`;
            if (interim) transcribeStatus.textContent = `Ouvindo: "${interim.substring(0, 45)}..."`;
          }
        });
      }

      currentFileTranscriptionResult = result;
      transcribeProgressFill.style.width = "100%";
      transcribeStatus.textContent = "✓ Transcrição concluída com sucesso!";

      const finalTxt =
        prefIncludeTimestamps.checked && result.segments?.length
          ? DownsubClient.cleanSubtitleToText(DownsubClient.segmentsToSrt(result.segments), {
              cleanTags: prefCleanTags.checked,
              includeTimestamps: true
            })
          : result.text;

      transcriptionText.textContent = finalTxt || "Nenhuma fala compreensível detectada.";
      const wordCount = ((result.text || "").match(/\S+/g) || []).length;
      outputStats.textContent = `${wordCount} palavras • ${(result.text || "").length} caracteres`;
      transcribeOutputBox.style.display = "flex";

      saveToHistory({
        platform: "Arquivo Local",
        title: selectedFile.name,
        duration: result.duration ? `${Math.round(result.duration)}s` : ""
      });
    } catch (err) {
      transcribeStatus.textContent = `⚠️ ${err.message}`;
      alert(err.message);
    } finally {
      btnStartTranscribe.disabled = false;
    }
  });

  // Output Box Actions
  btnCopyTranscription.addEventListener("click", async () => {
    const txt = transcriptionText.textContent;
    if (txt) {
      await navigator.clipboard.writeText(txt);
      btnCopyTranscription.textContent = "✓ Copiado!";
      setTimeout(() => (btnCopyTranscription.textContent = "📋 Copiar"), 2000);
    }
  });

  btnSaveTxt.addEventListener("click", async () => {
    const txt = transcriptionText.textContent;
    if (!txt) return;
    const baseName = (selectedFile?.name || "transcricao").replace(/\.[^/.]+$/, "");
    const fname = buildSafeTranscriptFilename(`${baseName} - transcricao`, "", "txt");
    await triggerBlobDownload(txt, fname, "txt");
    showToast(`✓ Salvo: ${fname}`);
  });

  btnSaveSrt.addEventListener("click", async () => {
    if (!currentFileTranscriptionResult) return;
    const segments = currentFileTranscriptionResult.segments;
    const srt =
      segments && segments.length > 0
        ? DownsubClient.segmentsToSrt(segments)
        : `1\n00:00:00,000 --> 00:00:10,000\n${transcriptionText.textContent}\n`;
    const baseName = (selectedFile?.name || "transcricao").replace(/\.[^/.]+$/, "");
    const fname = buildSafeTranscriptFilename(baseName, "", "srt");
    await triggerBlobDownload(srt, fname, "srt");
    showToast(`✓ Salvo: ${fname}`);
  });

  if (btnSaveVtt) {
    btnSaveVtt.addEventListener("click", async () => {
      if (!currentFileTranscriptionResult) return;
      const segments = currentFileTranscriptionResult.segments;
      const vtt =
        segments && segments.length > 0
          ? DownsubClient.segmentsToVtt(segments)
          : `WEBVTT\n\n1\n00:00:00.000 --> 00:00:10.000\n${transcriptionText.textContent}\n`;
      const baseName = (selectedFile?.name || "transcricao").replace(/\.[^/.]+$/, "");
      const fname = buildSafeTranscriptFilename(baseName, "", "vtt");
      await triggerBlobDownload(vtt, fname, "vtt");
      showToast(`✓ Salvo: ${fname}`);
    });
  }

  // ══════════════════════════════════════════════════════
  //  4. TAB 3: SETTINGS, API KEY VALIDATOR & STORAGE
  // ══════════════════════════════════════════════════════

  chrome.storage.local.get(
    ["groqApiKey", "prefCleanTags", "prefIncludeTimestamps", "prefSaveHistory", "transcriptionHistory"],
    (res) => {
      if (res.groqApiKey) inputApiKey.value = res.groqApiKey;
      if (typeof res.prefCleanTags === "boolean") prefCleanTags.checked = res.prefCleanTags;
      if (typeof res.prefIncludeTimestamps === "boolean") prefIncludeTimestamps.checked = res.prefIncludeTimestamps;
      if (typeof res.prefSaveHistory === "boolean") prefSaveHistory.checked = res.prefSaveHistory;
      renderHistory(res.transcriptionHistory || []);
    }
  );

  inputApiKey.addEventListener("input", () => {
    chrome.storage.local.set({ groqApiKey: inputApiKey.value.trim() });
    if (keyStatusMsg) keyStatusMsg.style.display = "none";
  });

  btnToggleKey.addEventListener("click", () => {
    inputApiKey.type = inputApiKey.type === "password" ? "text" : "password";
    btnToggleKey.textContent = inputApiKey.type === "password" ? "👁️" : "🔒";
  });

  if (btnTestKey) {
    btnTestKey.addEventListener("click", async () => {
      const key = (inputApiKey.value || "").trim();
      if (!key) {
        showKeyStatus("⚠️ Digite uma chave gsk_... ou sk-... primeiro.", false);
        return;
      }
      btnTestKey.disabled = true;
      btnTestKey.textContent = "⏳...";
      try {
        const isOpenAI = key.startsWith("sk-") && !key.startsWith("gsk_");
        const url = isOpenAI ? "https://api.openai.com/v1/models" : "https://api.groq.com/openai/v1/models";
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${key}` }
        });
        if (res.ok) {
          chrome.storage.local.set({ groqApiKey: key });
          showKeyStatus(`✓ Chave ${isOpenAI ? "OpenAI" : "Groq Whisper"} válida e pronta!`, true);
        } else {
          showKeyStatus(`❌ Chave inválida (Status ${res.status}). Verifique e tente novamente.`, false);
        }
      } catch (e) {
        showKeyStatus(`❌ Erro de conexão ao validar: ${e.message}`, false);
      } finally {
        btnTestKey.disabled = false;
        btnTestKey.textContent = "⚡ Validar Chave";
      }
    });
  }

  function showKeyStatus(msg, ok) {
    if (!keyStatusMsg) return;
    keyStatusMsg.textContent = msg;
    keyStatusMsg.style.display = "block";
    keyStatusMsg.style.background = ok ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)";
    keyStatusMsg.style.color = ok ? "#34d399" : "#fca5a5";
  }

  prefCleanTags.addEventListener("change", () => {
    chrome.storage.local.set({ prefCleanTags: prefCleanTags.checked });
  });

  prefIncludeTimestamps.addEventListener("change", () => {
    chrome.storage.local.set({ prefIncludeTimestamps: prefIncludeTimestamps.checked });
  });

  prefSaveHistory.addEventListener("change", () => {
    chrome.storage.local.set({ prefSaveHistory: prefSaveHistory.checked });
  });

  btnClearHistory.addEventListener("click", () => {
    chrome.storage.local.set({ transcriptionHistory: [] });
    renderHistory([]);
  });

  function saveToHistory(item) {
    if (!prefSaveHistory.checked) return;
    chrome.storage.local.get(["transcriptionHistory"], (res) => {
      let list = res.transcriptionHistory || [];
      list = list.filter((x) => !(x.url && item.sourceUrl && x.url === item.sourceUrl));
      list.unshift({
        title: item.title,
        platform: item.platform,
        url: item.sourceUrl || "",
        date: new Date().toLocaleDateString("pt-BR")
      });
      if (list.length > 25) list = list.slice(0, 25);
      chrome.storage.local.set({ transcriptionHistory: list });
      renderHistory(list);
    });
  }

  function renderHistory(items) {
    historyList.innerHTML = "";
    if (!items || !items.length) {
      historyList.innerHTML = `<p class="empty-history">Nenhuma transcrição recente ainda.</p>`;
      return;
    }

    items.forEach((it) => {
      const el = document.createElement("div");
      el.className = "history-item";
      el.innerHTML = `
        <span class="history-title" title="${it.title}">[${it.platform}] ${it.title}</span>
        <span class="sub-auto-tag">${it.date}</span>
      `;
      if (it.url) {
        el.style.cursor = "pointer";
        el.addEventListener("click", () => {
          inputVideoUrl.value = it.url;
          switchTab("tab-link");
          searchSubtitles(it.url);
        });
      }
      historyList.appendChild(el);
    });
  }

  // Auto-detect on popup open if active tab is YouTube or supported video platform
  if (!initialTab) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs && tabs[0]?.url) {
        const u = tabs[0].url;
        const isSupported =
          u.includes("youtube.com/watch") ||
          u.includes("youtube.com/shorts/") ||
          u.includes("youtu.be/") ||
          u.includes("tiktok.com/") ||
          u.includes("instagram.com/reel/") ||
          u.includes("instagram.com/reels/") ||
          u.includes("instagram.com/p/") ||
          u.includes("twitter.com/") ||
          u.includes("x.com/") ||
          u.includes("facebook.com/watch") ||
          u.includes("facebook.com/reel");
        if (isSupported) {
          inputVideoUrl.value = u;
          searchSubtitles(u);
        }
      }
    });
  }
});
