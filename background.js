/* =====================================================
   Universal Sub & Audio Transcriber Pro v2.3.1 — background.js
   Service Worker:
   - declarativeNetRequest Header Spoofing (DownSub, Instagram & YouTube)
   - Multi-Tier Subtitle Broker & Direct Media Whisper AI Engine
   - Bulletproof Organized Downloads (Downloads/Transcricoes/)
   v2.2 FIX: fila de nomes de download limitada (sem memory leak)
   v2.3 FIX: remove o header Origin nas chamadas youtubei/v1/player
             (o YouTube devolvia HTTP 403 "Sorry..." por causa do
             Origin chrome-extension:// e o Innertube caia sempre)
   v2.3 FIX: MIME type correto por extensão (.srt/.vtt não viram .txt)
   v2.3.1 FIX (crítico): restringe TODAS as regras declarativeNetRequest
             com initiatorDomains: [extHost] para que NUNCA interceptem ou
             removam headers Origin/Referer do player do YouTube (o que
             quebrava CORS no googlevideo.com e impedia assistir vídeos).
   ===================================================== */

const LOG = "[SubTranscriber v3.0 BG]";

if (typeof importScripts === "function") {
  try {
    importScripts("lib/crypto-js.min.js", "lib/downsub-client.js", "lib/audio-transcriber.js");
  } catch (e) {
    console.error(`${LOG} Erro ao importar scripts:`, e);
  }
}

// Configure declarativeNetRequest rules strictly scoped to THIS extension's own requests
let headerRulesPromise = null;
async function setupHeaderRules() {
  if (!chrome.declarativeNetRequest) return;
  if (headerRulesPromise) return headerRulesPromise;

  headerRulesPromise = (async () => {
    const ALL_RULE_IDS = [1001, 1002, 1003, 1004, 1005];
    try {
      // Hostname da própria extensão (chrome-extension://<id> no Chrome/Edge/Brave
      // ou moz-extension://<uuid> no Firefox). Restringir initiatorDomains garante
      // que as regras NUNCA modifiquem requisições feitas pelo YouTube, Instagram
      // ou qualquer outro site — apenas requisições feitas pela própria extensão.
      const extHost = new URL(chrome.runtime.getURL("")).hostname;
      if (!extHost) {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: ALL_RULE_IDS });
        console.warn(`${LOG} Não foi possível obter o host da extensão; regras DNR removidas por segurança.`);
        return;
      }

      const rules = [
        {
          id: 1001,
          priority: 1,
          action: {
            type: "modifyHeaders",
            requestHeaders: [
              { header: "Referer", operation: "set", value: "https://downsub.com/" },
              { header: "Origin", operation: "set", value: "https://downsub.com" }
            ]
          },
          condition: {
            urlFilter: "||downsub.com",
            initiatorDomains: [extHost],
            resourceTypes: ["xmlhttprequest", "other"]
          }
        },
        {
          id: 1002,
          priority: 10,
          action: {
            type: "modifyHeaders",
            requestHeaders: [
              { header: "Origin", operation: "remove" },
              { header: "Referer", operation: "remove" },
              { header: "Sec-Fetch-Site", operation: "remove" },
              { header: "Sec-Fetch-Mode", operation: "remove" },
              { header: "Sec-Fetch-Dest", operation: "remove" }
            ]
          },
          condition: {
            urlFilter: "||youtube.com/api/timedtext",
            initiatorDomains: [extHost],
            resourceTypes: ["xmlhttprequest", "other"]
          }
        },
        {
          id: 1003,
          priority: 1,
          action: {
            type: "modifyHeaders",
            requestHeaders: [
              { header: "Referer", operation: "set", value: "https://www.instagram.com/" },
              { header: "Origin", operation: "set", value: "https://www.instagram.com" }
            ]
          },
          condition: {
            urlFilter: "||instagram.com/graphql/query",
            initiatorDomains: [extHost],
            resourceTypes: ["xmlhttprequest", "other"]
          }
        },
        // v2.3.1 FIX: initiatorDomains: [extHost] restringe a remoção de Origin/Referer
        // APENAS às requisições do service worker da extensão, preservando 100% do player do YouTube.
        {
          id: 1004,
          priority: 10,
          action: {
            type: "modifyHeaders",
            requestHeaders: [
              { header: "Origin", operation: "remove" },
              { header: "Referer", operation: "remove" },
              { header: "Sec-Fetch-Site", operation: "remove" },
              { header: "Sec-Fetch-Mode", operation: "remove" },
              { header: "Sec-Fetch-Dest", operation: "remove" }
            ]
          },
          condition: {
            urlFilter: "||youtube.com/youtubei/",
            initiatorDomains: [extHost],
            resourceTypes: ["xmlhttprequest", "other"]
          }
        },
        // v2.3.1 FIX: restringe a remoção de Origin em googlevideo.com APENAS às
        // requisições fetch da extensão (sem "media" e com initiatorDomains: [extHost]),
        // preservando o CORS do player nativo do YouTube.
        {
          id: 1005,
          priority: 10,
          action: {
            type: "modifyHeaders",
            requestHeaders: [{ header: "Origin", operation: "remove" }]
          },
          condition: {
            urlFilter: "||googlevideo.com/",
            initiatorDomains: [extHost],
            resourceTypes: ["xmlhttprequest", "other"]
          }
        }
      ];

      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: ALL_RULE_IDS,
        addRules: rules
      });
      console.log(`${LOG} Regras de rede declarativeNetRequest v2.3.1 ativas (escopo exclusivo: ${extHost})!`);
    } catch (err) {
      console.warn(`${LOG} Aviso ao configurar declarativeNetRequest:`, err.message);
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: ALL_RULE_IDS });
      } catch (_) {}
    } finally {
      headerRulesPromise = null;
    }
  })();

  return headerRulesPromise;
}

// Re-inject content scripts into already-opened video tabs on install/reload
async function reinjectContentScripts() {
  if (!chrome.tabs || !chrome.scripting) return;
  try {
    const tabs = await chrome.tabs.query({
      url: [
        "*://*.instagram.com/*",
        "*://*.youtube.com/*",
        "*://*.tiktok.com/*",
        "*://*.twitter.com/*",
        "*://*.x.com/*",
        "*://*.facebook.com/*"
      ]
    });

    await Promise.allSettled(
      tabs.map(async (tab) => {
        if (!tab.id) return;
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ["content.js"]
          });
          await chrome.scripting.insertCSS({
            target: { tabId: tab.id },
            files: ["content.css"]
          });
          console.log(`${LOG} Content script re-injetado na aba ${tab.id} (${tab.url})`);
        } catch (_) {}
      })
    );
  } catch (_) {}
}

chrome.runtime.onInstalled.addListener(() => {
  console.log(`${LOG} Extensão Universal Sub & Audio Transcriber Pro instalada!`);
  setupHeaderRules();
  reinjectContentScripts();
});

chrome.runtime.onStartup.addListener(() => {
  setupHeaderRules();
  reinjectContentScripts();
});

setupHeaderRules();
// v3.0 FIX: NÃO chama reinjectContentScripts() no top-level do service worker!
// Antes, toda vez que o service worker acordava (a cada ~30s), re-injetava content.js
// duplicado em todas as abas abertas, causando listeners duplicados e travamentos.

// Live Media Stream Interceptor (webRequest) for Instagram, TikTok, Twitter/X, Facebook
const tabMediaMap = new Map(); // tabId -> { url: string, timestamp: number }

function cleanSniffedAudioUrl(rawUrl) {
  if (!rawUrl) return "";
  if (/(?:fbcdn|cdninstagram)\./i.test(rawUrl) && rawUrl.includes("bytestart=")) {
    return rawUrl.replace(/[&?]bytestart=\d+/gi, "").replace(/[&?]byteend=\d+/gi, "");
  }
  return rawUrl;
}

if (typeof chrome !== "undefined" && chrome.webRequest && chrome.webRequest.onBeforeRequest) {
  try {
    chrome.webRequest.onBeforeRequest.addListener(
      (details) => {
        if (!details.url) return;
        const u = details.url;
        const isPureAudio =
          u.includes("mime_type=audio_mp4") || u.includes("/m368/") || u.includes(".m4a") || u.includes(".mp3");
        const isCleanVideo = u.includes(".mp4") && !u.includes("bytestart=");
        const isSupportedCdn =
          u.includes("fbcdn.net") ||
          u.includes("cdninstagram.com") ||
          u.includes("tiktokcdn.com") ||
          u.includes("twimg.com");

        if ((isPureAudio || isCleanVideo) && isSupportedCdn) {
          if (details.tabId && details.tabId > 0) {
            const clean = cleanSniffedAudioUrl(u);
            const prev = tabMediaMap.get(details.tabId);
            // Prioritize pure audio stream over full video container
            if (!prev || isPureAudio || Date.now() - prev.timestamp > 8000) {
              tabMediaMap.set(details.tabId, { url: clean, isAudio: isPureAudio, timestamp: Date.now() });
            }
          }
        }
      },
      {
        urls: [
          "*://*.fbcdn.net/*",
          "*://*.cdninstagram.com/*",
          "*://*.tiktokcdn.com/*",
          "*://*.twimg.com/*"
        ]
      }
    );
    console.log(`${LOG} Sniffer passivo de streams de mídia (webRequest) ativo!`);
  } catch (err) {
    console.warn(`${LOG} Aviso ao registrar webRequest:`, err.message);
  }
}

// Helper: Read user Instagram cookies to allow authenticated fetch if needed
async function getInstagramCookiesHeader() {
  if (!chrome.cookies) return "";
  try {
    const cookies = await chrome.cookies.getAll({ domain: ".instagram.com" });
    if (!cookies || !cookies.length) return "";
    return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch (_) {
    return "";
  }
}

// Enforce clean filenames and paths for downloads (Chrome/Edge only; Firefox handles path in downloads.download)
const pendingPathMap = new Map();
const pendingPathQueue = [];

if (typeof chrome !== "undefined" && chrome.downloads && chrome.downloads.onDeterminingFilename && chrome.downloads.onDeterminingFilename.addListener) {
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    // v3.1.0 FIX: só intercepta downloads iniciados por ESTA extensão (nunca interfere em blob <a download> nem em outras extensões!)
    if (item.byExtensionId !== chrome.runtime.id) return;

    let custom = pendingPathMap.get(item.id) || pendingPathMap.get(item.url);
    if (!custom && item.url && item.url.startsWith("data:") && pendingPathQueue.length > 0) {
      custom = pendingPathQueue.shift();
    }
    if (custom) {
      suggest({ filename: custom.replace(/\\/g, "/"), conflictAction: "uniquify" });
      if (item.id) pendingPathMap.delete(item.id);
      if (item.url) pendingPathMap.delete(item.url);
    }
  });
}

function withTimeout(promise, ms, fallback = null) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

// v3.1.1: Extrai playerResponse VIVO (slim/clonável) do MAIN world da aba do YouTube (valida videoId + timeout 2.5s)
async function extractYouTubePlayerFromTab(tabId, expectedYtId = "") {
  if (!tabId || !chrome.scripting || !chrome.scripting.executeScript) return null;
  try {
    const execPromise = chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      args: [expectedYtId || ""],
      func: (targetId) => {
        try {
          const candidates = [];
          const player = document.getElementById("movie_player");
          if (player && typeof player.getPlayerResponse === "function") {
            const livePr = player.getPlayerResponse();
            if (livePr) candidates.push(livePr);
          }
          const flexy = document.querySelector("ytd-watch-flexy");
          const pd = flexy?.playerData || flexy?.__data?.playerData;
          if (pd) candidates.push(pd);
          const rawPr = window.ytplayer?.config?.args?.raw_player_response;
          if (rawPr) candidates.push(rawPr);
          if (window.ytInitialPlayerResponse) candidates.push(window.ytInitialPlayerResponse);

          const playerLinkTitle = (document.querySelector("#movie_player .ytp-title-link")?.textContent || "").trim();

          for (const pr of candidates) {
            if (!pr || (!pr.captions && !pr.videoDetails)) continue;
            const vid = pr.videoDetails?.videoId || "";
            if (targetId && vid && vid !== targetId) continue; // Ignora vídeo antigo em cache da SPA!

            const rawVd = pr.videoDetails || {};
            const slimThumbs = Array.isArray(rawVd.thumbnail?.thumbnails)
              ? rawVd.thumbnail.thumbnails.slice(-2)
              : null;
            const slimVd = {
              videoId: rawVd.videoId || "",
              title: rawVd.title || playerLinkTitle || "",
              lengthSeconds: rawVd.lengthSeconds || "",
              defaultAudioLanguage: rawVd.defaultAudioLanguage || "",
              thumbnail: slimThumbs ? { thumbnails: slimThumbs } : null
            };

            const slimCaptions = pr.captions?.playerCaptionsTracklistRenderer
              ? { playerCaptionsTracklistRenderer: pr.captions.playerCaptionsTracklistRenderer }
              : null;

            const audioFormats = Array.isArray(pr.streamingData?.adaptiveFormats)
              ? pr.streamingData.adaptiveFormats
                  .filter((f) => f && f.url && String(f.mimeType || "").startsWith("audio/"))
                  .slice(0, 6)
                  .map((f) => ({
                    mimeType: f.mimeType,
                    url: f.url,
                    bitrate: f.bitrate || 0,
                    audioTrack: f.audioTrack || null
                  }))
              : [];

            return {
              videoDetails: slimVd,
              captions: slimCaptions,
              streamingData: { adaptiveFormats: audioFormats }
            };
          }
        } catch (_) {}
        return null;
      }
    });
    const results = await withTimeout(execPromise, 2500, null);
    return results?.[0]?.result || null;
  } catch (_) {
    return null;
  }
}

function cleanTabTitle(tabTitle) {
  return String(tabTitle || "")
    .replace(/^\(\d+\)\s*/, "")
    .replace(/\s*[-|•]\s*(YouTube|Instagram|TikTok|X|Facebook).*$/i, "")
    .trim();
}

// Helper: query active tab's content script for page context (YouTube playerResponse, video URL, native tracks)
async function getPageContextFromTab(tabId, targetUrl) {
  try {
    let tid = tabId;
    let matchedTab = null;
    const ytIdTarget =
      typeof DownsubClient !== "undefined" && targetUrl ? DownsubClient.extractYouTubeId(targetUrl) : "";

    if (!tid) {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs && tabs[0]) {
        const t = tabs[0];
        if (!targetUrl) {
          tid = t.id;
          matchedTab = t;
        } else if (ytIdTarget && typeof DownsubClient !== "undefined") {
          if (DownsubClient.extractYouTubeId(t.url) === ytIdTarget) {
            tid = t.id;
            matchedTab = t;
          }
        } else if (t.url && t.url.split("#")[0] === targetUrl.split("#")[0]) {
          tid = t.id;
          matchedTab = t;
        }
      }
    }
    // If not found in active tab, search all open tabs for targetUrl (matching exact ytId on YouTube!)
    if (!tid && targetUrl) {
      const allTabs = await chrome.tabs.query({});
      let match = null;
      if (ytIdTarget && typeof DownsubClient !== "undefined") {
        match = allTabs.find((t) => t.url && DownsubClient.extractYouTubeId(t.url) === ytIdTarget);
      } else {
        const targetClean = targetUrl.split("#")[0].split("?")[0];
        match = allTabs.find((t) => t.url && t.url.split("#")[0].split("?")[0] === targetClean);
      }
      if (match) {
        tid = match.id;
        matchedTab = match;
      }
    }
    if (!tid) return null;
    if (!matchedTab) {
      try {
        matchedTab = await chrome.tabs.get(tid);
      } catch (_) {}
    }

    const ctx = await new Promise((resolve) => {
      let done = false;
      const finish = (val) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(val);
        }
      };
      const timer = setTimeout(() => finish(null), 2000);
      try {
        const p = chrome.tabs.sendMessage(tid, { action: "extractPageVideoContext" }, (res) => {
          if (chrome.runtime.lastError || !res?.success) {
            finish(null);
          } else {
            finish(res.context);
          }
        });
        if (p && typeof p.catch === "function") {
          p.catch(() => finish(null));
        }
      } catch (_) {
        finish(null);
      }
    });

    const merged = ctx || { url: targetUrl || "", nativeSubtitles: [] };

    if (matchedTab?.title) {
      const cleanedTabTitle = cleanTabTitle(matchedTab.title);
      const isGenericFn =
        typeof DownsubClient !== "undefined" && DownsubClient.isGenericTitle
          ? DownsubClient.isGenericTitle
          : (t) => !t || /^(youtube|youtube vídeo|youtube video|vídeo)$/i.test(String(t).trim());
      if (cleanedTabTitle && !isGenericFn(cleanedTabTitle) && (!merged.title || isGenericFn(merged.title))) {
        merged.title = cleanedTabTitle;
      }
    }

    if (!merged.mediaStreamUrl && tabMediaMap.has(tid)) {
      merged.mediaStreamUrl = tabMediaMap.get(tid).url;
    }

    // Enrich with live authenticated YouTube playerResponse if this is a YouTube tab
    const finalUrl = targetUrl || merged.url || "";
    const isYt = finalUrl.toLowerCase().includes("youtube.com") || finalUrl.toLowerCase().includes("youtu.be");
    if (isYt && !merged.ytPlayerResponse) {
      const ytId = typeof DownsubClient !== "undefined" ? DownsubClient.extractYouTubeId(finalUrl) : "";
      const ytPr = await extractYouTubePlayerFromTab(tid, ytId || "");
      if (ytPr) merged.ytPlayerResponse = ytPr;
    }

    return merged;
  } catch (_) {
    return null;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "downloadFile") {
    downloadFile(message.content, message.filename, message.mimeType)
      .then((id) => sendResponse({ success: true, downloadId: id }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "fetchSubtitles") {
    (async () => {
      try {
        if (typeof DownsubClient === "undefined") {
          throw new Error("DownsubClient não inicializado no service worker");
        }
        const targetTabId = sender?.tab?.id || message.tabId || null;
        const pageContext =
          message.pageContext || (await getPageContextFromTab(targetTabId, message.url)) || {};
        if (
          !pageContext.ytPlayerResponse &&
          String(message.url || "").toLowerCase().includes("youtube.com") &&
          targetTabId
        ) {
          const ytId = DownsubClient.extractYouTubeId(message.url);
          const ytPr = await extractYouTubePlayerFromTab(targetTabId, ytId || "");
          if (ytPr) pageContext.ytPlayerResponse = ytPr;
        }
        const data = await DownsubClient.fetchSubtitles(message.url, pageContext);
        sendResponse({ success: true, data });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.action === "downloadSubtitle") {
    if (typeof DownsubClient === "undefined") {
      sendResponse({ success: false, error: "DownsubClient não inicializado no service worker" });
      return true;
    }
    (async () => {
      try {
        const data = await DownsubClient.downloadSubtitle(message.token, message.format);
        sendResponse({ success: true, data });
      } catch (primaryErr) {
        // Fallback extra: tenta ler transcrição/legenda diretamente da aba aberta do YouTube (world: MAIN)
        const tabId = sender?.tab?.id || message.tabId || null;
        if (tabId && chrome.scripting) {
          try {
            const execRes = await chrome.scripting.executeScript({
              target: { tabId },
              world: "MAIN",
              func: async () => {
                // 1. Tenta ler segmentos já abertos no painel Transcrição do YouTube
                const segs = Array.from(document.querySelectorAll("ytd-transcript-segment-renderer"));
                if (segs.length > 0) {
                  return segs
                    .map((el) => {
                      const ts = el.querySelector(".segment-timestamp")?.textContent?.trim() || "0:00";
                      const txt = el.querySelector(".segment-text")?.textContent?.trim() || "";
                      return { ts, txt };
                    })
                    .filter((x) => x.txt);
                }
                // 2. Tenta buscar via baseUrl da sessão viva da aba
                const tracks = window.ytInitialPlayerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
                for (const t of tracks) {
                  if (!t?.baseUrl) continue;
                  try {
                    const r = await fetch(`${t.baseUrl}&fmt=json3`, { credentials: "include" });
                    if (r.ok) {
                      const txt = await r.text();
                      if (txt && txt.trim()) return { raw: txt };
                    }
                  } catch (_) {}
                }
                return null;
              }
            });
            const val = execRes?.[0]?.result;
            if (val?.raw) {
              const segs = DownsubClient.parseTimedTextToSegments(val.raw);
              if (segs.length) {
                const srt = DownsubClient.segmentsToSrt(segs);
                const out = message.format === "txt" ? DownsubClient.cleanSubtitleToText(srt) : srt;
                sendResponse({ success: true, data: out });
                return;
              }
            } else if (Array.isArray(val) && val.length > 0) {
              const srt = val
                .map((item, idx) => {
                  const parts = item.ts.split(":").map(Number);
                  const sec = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : (parts[0] || 0) * 60 + (parts[1] || 0);
                  const fmtTime = (s) => {
                    const h = String(Math.floor(s / 3600)).padStart(2, "0");
                    const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
                    const ss = String(Math.floor(s % 60)).padStart(2, "0");
                    return `${h}:${m}:${ss},000`;
                  };
                  return `${idx + 1}\n${fmtTime(sec)} --> ${fmtTime(sec + 4)}\n${item.txt}\n`;
                })
                .join("\n");
              const out = message.format === "txt" ? val.map((v) => v.txt).join("\n") : srt;
              sendResponse({ success: true, data: out });
              return;
            }
          } catch (_) {}
        }
        sendResponse({ success: false, error: primaryErr.message });
      }
    })();
    return true;
  }

  if (message.action === "cleanSubtitleToText") {
    if (typeof DownsubClient === "undefined") {
      sendResponse({ success: false, error: "DownsubClient não inicializado no service worker" });
      return true;
    }
    try {
      const data = DownsubClient.cleanSubtitleToText(message.subText, message.options || {});
      sendResponse({ success: true, data });
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
    return true;
  }

  // 1-Click Whisper AI Transcription for any video URL or mediaStreamUrl (from Modal or Popup)
  if (message.action === "transcribeVideoUrlWithWhisper") {
    (async () => {
      try {
        const storage = await chrome.storage.local.get(["groqApiKey"]);
        const apiKey = (message.apiKey || storage.groqApiKey || "").trim();
        if (!apiKey) {
          throw new Error(
            "Chave da API Whisper (Groq Grátis) não configurada. Abra a extensão na aba '⚙️ Configurações' e cole sua chave gsk_... (leva 15 segundos)!"
          );
        }

        let mediaUrl = message.mediaStreamUrl || "";
        const senderTabId = sender?.tab?.id || message.tabId;

        // 1. Check live sniffer cache for the tab
        if (!mediaUrl && senderTabId && tabMediaMap.has(senderTabId)) {
          mediaUrl = tabMediaMap.get(senderTabId).url;
        }

        // 2. Query tab content context
        if (!mediaUrl && message.pageUrl) {
          const ctx = await getPageContextFromTab(senderTabId, message.pageUrl);
          if (ctx?.mediaStreamUrl) mediaUrl = ctx.mediaStreamUrl;
        }

        // 3. Search all open tabs if user is transcribing a link from another tab
        if (!mediaUrl && message.pageUrl) {
          try {
            const allTabs = await chrome.tabs.query({});
            const targetClean = message.pageUrl.split("#")[0].split("?")[0];
            const matchingTab = allTabs.find((t) => t.url && t.url.split("#")[0].split("?")[0] === targetClean);
            if (matchingTab && tabMediaMap.has(matchingTab.id)) {
              mediaUrl = tabMediaMap.get(matchingTab.id).url;
            }
          } catch (_) {}
        }

        // 4. Downsub / Platform resolver fallback
        if (!mediaUrl && message.pageUrl && typeof DownsubClient !== "undefined") {
          const resolved = await DownsubClient.resolveDirectPlatformMedia(message.pageUrl);
          if (resolved?.mediaStreamUrl) mediaUrl = resolved.mediaStreamUrl;
        }

        if (!mediaUrl || mediaUrl.startsWith("blob:")) {
          throw new Error(
            "Não foi possível localizar o stream de áudio deste vídeo automaticamente. Certifique-se de que o vídeo começou a tocar na página ou cole sua chave da Groq na aba 'Configurações'!"
          );
        }

        let result = null;
        try {
          result = await AudioTranscriber.transcribeFromMediaUrl({
            mediaUrl,
            apiKey,
            language: message.language || "auto"
          });
        } catch (firstErr) {
          // v3.0 Multi-Fallback: se o primeiro link expirou (403/410) ou falhou, tenta re-resolver um stream fresco!
          if (message.pageUrl && typeof DownsubClient !== "undefined" && !String(firstErr.message).includes("Chave da API inválida")) {
            const freshResolved = await DownsubClient.resolveDirectPlatformMedia(message.pageUrl);
            const freshUrl = freshResolved?.audioStreamUrl || freshResolved?.mediaStreamUrl || "";
            if (freshUrl && freshUrl !== mediaUrl && !freshUrl.startsWith("blob:")) {
              result = await AudioTranscriber.transcribeFromMediaUrl({
                mediaUrl: freshUrl,
                apiKey,
                language: message.language || "auto"
              });
            } else {
              throw firstErr;
            }
          } else {
            throw firstErr;
          }
        }

        const srt =
          result.segments && result.segments.length
            ? DownsubClient.segmentsToSrt(result.segments)
            : `1\n00:00:00,000 --> 00:00:10,000\n${result.text}\n`;

        sendResponse({
          success: true,
          text: result.text,
          srt,
          segments: result.segments,
          duration: result.duration
        });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.action === "openStudioWindow") {
    const studioUrl = chrome.runtime.getURL(
      `popup.html?studio=1${message.tab ? `&tab=${encodeURIComponent(message.tab)}` : ""}`
    );
    chrome.windows.create(
      {
        url: studioUrl,
        type: "popup",
        width: 500,
        height: 700
      },
      (win) => {
        sendResponse({ success: true, windowId: win?.id });
      }
    );
    return true;
  }

  if (message.action === "fetchProxy") {
    fetch(message.url, message.options || {})
      .then(async (res) => {
        const text = await res.text();
        sendResponse({ success: res.ok, status: res.status, data: text });
      })
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "getActiveTabUrl") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs && tabs[0]) {
        sendResponse({
          success: true,
          url: tabs[0].url,
          title: tabs[0].title,
          tabId: tabs[0].id
        });
      } else {
        sendResponse({ success: false, error: "Nenhuma aba ativa encontrada" });
      }
    });
    return true;
  }
});

function sanitizeFilename(name) {
  let clean = (name || "transcricao.txt")
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\x00-\x1f\x7f]/g, "")
    .replace(/[<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "")
    .trim();
  if (!clean) clean = "transcricao.txt";
  const lastDot = clean.lastIndexOf(".");
  const stem = (lastDot > 0 ? clean.slice(0, lastDot) : clean).replace(/^[. ]+|[. ]+$/g, "").trim() || "transcricao";
  const ext = lastDot > 0 ? clean.slice(lastDot) : "";
  const safeStem = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(stem) ? `${stem}_video` : stem;
  return `${safeStem}${ext}`;
}

// v2.3 FIX (crítico): o Chrome define a extensão final do arquivo a partir
// do MIME type da URL de download. Enviar sempre "text/plain" fazia todo
// arquivo .SRT / .VTT ser salvo como ".txt". Aqui escolhemos o MIME correto
// para cada extensão, preservando o nome pedido.
function mimeTypeForFilename(name) {
  const ext = String(name || "").split(".").pop().toLowerCase();
  switch (ext) {
    case "srt":
      return "application/x-subrip";
    case "vtt":
      return "text/vtt";
    case "json":
      return "application/json";
    case "csv":
      return "text/csv";
    case "html":
      return "text/html;charset=utf-8";
    default:
      return "text/plain;charset=utf-8";
  }
}

async function downloadFile(content, filename, mimeType = null) {
  if (!content || !content.trim()) throw new Error("Conteúdo da legenda está vazio");

  const cleanName = sanitizeFilename(filename || "transcricao.txt");
  const folder = "Transcricoes";
  const fullPath = `${folder}/${cleanName}`;
  const finalMime = mimeType || mimeTypeForFilename(cleanName);
  const ext = cleanName.split(".").pop().toLowerCase();
  const textPayload =
    ["txt", "srt", "vtt"].includes(ext) && !content.startsWith("\uFEFF") ? `\uFEFF${content}` : content;

  const utf8Bytes = new TextEncoder().encode(textPayload);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < utf8Bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, utf8Bytes.subarray(i, i + chunkSize));
  }
  const base64 = btoa(binary);
  const dataUrl = `data:${finalMime};base64,${base64}`;

  pendingPathMap.set(dataUrl, fullPath);
  pendingPathQueue.push(fullPath);
  // v2.2: evita crescimento infinito da fila/mapas em sessões longas
  while (pendingPathQueue.length > 25) pendingPathQueue.shift();
  if (pendingPathMap.size > 60) {
    const oldestKey = pendingPathMap.keys().next().value;
    pendingPathMap.delete(oldestKey);
  }

  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      {
        url: dataUrl,
        filename: fullPath,
        saveAs: false,
        conflictAction: "uniquify"
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          pendingPathMap.delete(dataUrl);
          const qIdx = pendingPathQueue.indexOf(fullPath);
          if (qIdx !== -1) pendingPathQueue.splice(qIdx, 1);
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          if (downloadId) pendingPathMap.set(downloadId, fullPath);
          resolve(downloadId);
        }
      }
    );
  });
}
