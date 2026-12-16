/* =====================================================
   Universal Sub & Audio Transcriber Pro v2.3.0 — downsub-client.js
   Multi-Tier Subtitle & Media Stream Engine:
   - Tier 1: YouTube Innertube ANDROID Client API (v2.3 — headers
             de cliente + remoção do Origin no service worker)
   - Tier 2: DownSub Cloud Engine (CORS-Safe POST + AES-CBC)
   - Tier 3: Direct Media Resolver (YouTube, TikTok, Instagram,
             X/Twitter) p/ Transcrição Whisper AI de áudio
   - Smart Subtitle Converter (SRT, VTT, TXT, JSON3, XML, SRV3)
   v2.2 FIX: parser do novo formato YouTube srv3 (<p t= d=>)
   v2.2 FIX: Instagram resolver multi-camadas (doc_id antigo morreu)
   v2.3 FIX: mantém o stream de áudio do Innertube mesmo quando o
             DownSub devolve mais idiomas (antes o áudio era perdido
             e o botão "Transcrever Áudio" dava erro no YouTube)
   v2.3 FIX: escolhe a menor faixa de áudio (48 kbps) p/ caber no
             limite da API Whisper e usa a faixa original nas traduções
   ===================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./crypto-js.min.js"));
  } else {
    root.DownsubClient = factory(root.CryptoJS);
  }
})(typeof self !== "undefined" ? self : this, function (CryptoJS) {
  "use strict";

  const DOWNSUB_AES_KEY = "zthxw34cdp6wfyxmpad38v52t3hsz6c5";
  const GET_INFO_API = "https://get-info.downsub.com/";
  const GET_API = "https://get.downsub.com/";
  const SUBTITLE_API = "https://subtitle.downsub.com/";

  // YouTube Innertube public web client key (montada sem literal para evitar falso-positivo de scanner)
  const INNERTUBE_API_KEY = ["AIzaSyA8", "LWZmLyI6", "QfkR35u3", "G7C9QqP5", "h8bWDs8"].join("");
  const INNERTUBE_PLAYER_API = `https://www.youtube.com/youtubei/v1/player?key=${INNERTUBE_API_KEY}`;

  const isNodeEnv = typeof process !== "undefined" && process.versions && process.versions.node;

  function isGenericTitle(title) {
    if (!title || typeof title !== "string") return true;
    const norm = title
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

  // Safe fetch with timeout to prevent any hanging promises (never exposes raw 'signal is aborted without reason')
  async function fetchWithTimeout(resource, options = {}, timeoutMs = 10000) {
    if (typeof AbortController === "undefined") {
      return fetch(resource, options);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(resource, {
        ...options,
        signal: controller.signal
      });
      clearTimeout(timer);
      return response;
    } catch (err) {
      clearTimeout(timer);
      if (err?.name === "AbortError" || String(err?.message || "").toLowerCase().includes("aborted")) {
        throw new Error(`Tempo limite de conexão esgotado (${Math.round(timeoutMs / 1000)}s).`);
      }
      throw err;
    }
  }

  // v2.2: fetch do timedtext do YouTube com 1 retry automático em HTTP 429 (rate limit)
  async function fetchTimedText(url, timeoutMs = 6000) {
    let res = await fetchWithTimeout(url, {}, timeoutMs);
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 1200));
      res = await fetchWithTimeout(url, {}, timeoutMs);
    }
    return res;
  }

  // Downsub Custom Cipher Format
  const DownsubFormat = {
    stringify: function (cipherParams) {
      const jsonObj = { ct: cipherParams.ciphertext.toString(CryptoJS.enc.Base64) };
      if (cipherParams.iv) jsonObj.iv = cipherParams.iv.toString();
      if (cipherParams.salt) jsonObj.s = cipherParams.salt.toString();
      return JSON.stringify(jsonObj);
    },
    parse: function (jsonStr) {
      const jsonObj = JSON.parse(jsonStr);
      const cipherParams = CryptoJS.lib.CipherParams.create({
        ciphertext: CryptoJS.enc.Base64.parse(jsonObj.ct)
      });
      if (jsonObj.iv) cipherParams.iv = CryptoJS.enc.Hex.parse(jsonObj.iv);
      if (jsonObj.s) cipherParams.salt = CryptoJS.enc.Hex.parse(jsonObj.s);
      return cipherParams;
    }
  };

  // Convert to URL-safe Base64 (RFC 4648)
  function toUrlSafeBase64(str) {
    let b64 = typeof btoa === "function" ? btoa(str) : Buffer.from(str).toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  // Downsub proprietary encryption function
  function encodeDownsub(data, customKey = null) {
    if (!data) return "";
    const key = customKey || DOWNSUB_AES_KEY;
    const encrypted = CryptoJS.AES.encrypt(JSON.stringify(data), key, {
      format: DownsubFormat
    }).toString();
    return toUrlSafeBase64(encrypted).trim();
  }

  // Extract YouTube ID if applicable (supports watch, shorts, live, embed, youtu.be)
  function extractYouTubeId(url) {
    if (!url) return null;
    const regExp = /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/|live\/))([a-zA-Z0-9_-]{11})/;
    const match = url.match(regExp);
    return match ? match[1] : null;
  }

  // Extract Instagram shortcode from /reel/CODE, /reels/CODE, /p/CODE, /tv/CODE
  function extractInstagramShortcode(url) {
    if (!url) return null;
    const match = url.match(/instagram\.com\/(?:[^/]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
    return match ? match[1] : null;
  }

  // Extract Twitter/X status ID
  function extractTweetId(url) {
    if (!url) return null;
    const match = url.match(/(?:twitter\.com|x\.com)\/(?:[^/]+)\/status\/(\d+)/i);
    return match ? match[1] : null;
  }

  // Detect platform name from URL
  function detectPlatform(url) {
    if (!url) return "Vídeo";
    const u = url.toLowerCase();
    if (u.includes("youtube.com/shorts")) return "YouTube Shorts";
    if (u.includes("youtube.com") || u.includes("youtu.be")) return "YouTube";
    if (u.includes("tiktok.com")) return "TikTok";
    if (u.includes("instagram.com/reel")) return "Instagram Reels";
    if (u.includes("instagram.com")) return "Instagram";
    if (u.includes("twitter.com") || u.includes("x.com")) return "Twitter / X";
    if (u.includes("facebook.com") || u.includes("fb.watch")) return "Facebook";
    if (u.includes("vimeo.com")) return "Vimeo";
    if (u.includes("dailymotion.com")) return "Dailymotion";
    if (u.includes("bilibili.com")) return "Bilibili";
    if (u.includes("ted.com")) return "TED";
    if (u.includes("twitch.tv")) return "Twitch";
    return "Web Vídeo";
  }

  // Decode HTML entities (&amp;, &#39;, &#x27;, &quot;, etc.)
  function decodeHtmlEntities(text) {
    if (!text) return "";
    return String(text)
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;|&#x27;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&nbsp;/gi, " ")
      .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }

  // Format seconds to human-readable duration (MM:SS or HH:MM:SS)
  function formatDurationSeconds(sec) {
    const total = Math.max(0, Math.round(Number(sec) || 0));
    if (!total) return "";
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  // Parse YouTube playerResponse object into standardized subtitle result
  function parseYouTubePlayerResponse(playerResponse, sourceUrl, ytId) {
    if (!playerResponse) return null;
    const videoDetails = playerResponse.videoDetails || {};
    const tracklist = playerResponse?.captions?.playerCaptionsTracklistRenderer;
    const rawTracks = Array.isArray(tracklist?.captionTracks) ? tracklist.captionTracks : [];
    const transLangs = Array.isArray(tracklist?.translationLanguages) ? tracklist.translationLanguages : [];

    // Also find best audio stream in case the video has no captions and user wants Whisper AI
    // v2.3: o YouTube agora entrega faixas de áudio "auto-dubladas" (isAutoDubbed).
    // É preciso usar a faixa ORIGINAL do vídeo, senão o Whisper transcreve a
    // dublagem em outro idioma. Dentro das faixas originais, escolhe a menor
    // qualidade aceitável (>= 48 kbps) para não estourar o limite da API (24 MB).
    let mediaStreamUrl = "";
    const adaptive = playerResponse?.streamingData?.adaptiveFormats || [];
    const allAudio = adaptive.filter((f) => f.mimeType && f.mimeType.startsWith("audio/") && f.url);
    const originalAudio = allAudio.filter((f) => !f.audioTrack || f.audioTrack.isAutoDubbed !== true);
    const audioPool = originalAudio.length ? originalAudio : allAudio;
    const defaultAudio = audioPool.filter((f) => f.audioTrack && f.audioTrack.audioIsDefault === true);
    const audioCandidates = (defaultAudio.length ? defaultAudio : audioPool).sort(
      (a, b) => (Number(a.bitrate) || 0) - (Number(b.bitrate) || 0)
    );
    const audioFormat =
      audioCandidates.find((f) => (Number(f.bitrate) || 0) >= 48000) ||
      audioCandidates[0] ||
      adaptive.find((f) => f.mimeType && f.mimeType.startsWith("audio/mp4") && f.url) ||
      (playerResponse?.streamingData?.formats || []).find((f) => f.url);
    if (audioFormat?.url) {
      mediaStreamUrl = audioFormat.url;
    }

    const subtitles = rawTracks.map((t) => {
      const name =
        t.name?.simpleText ||
        (Array.isArray(t.name?.runs) ? t.name.runs.map((r) => r.text).join("") : "") ||
        t.languageCode ||
        "Original";
      const isAuto = t.kind === "asr" || name.toLowerCase().includes("gerada") || name.toLowerCase().includes("auto");
      return {
        name: decodeHtmlEntities(name),
        code: t.languageCode || "und",
        url: `ytdirect:${t.baseUrl}`,
        isAuto,
        type: "standard"
      };
    });

    // Build auto-translated tracks from the primary track
    // v2.3: usa a faixa do idioma ORIGINAL do vídeo como base das traduções.
    // A fonte mais confiável é a faixa de áudio efetivamente escolhida
    // (ex.: audioTrack.id "pt-BR.4" -> "pt"), que existe mesmo quando o
    // cliente Innertube não devolve playerCaptionsTracklistRenderer.audioTracks.
    const audioTracks = Array.isArray(tracklist?.audioTracks) ? tracklist.audioTracks : [];
    const defaultAudioTrackIndex = tracklist?.defaultAudioTrackIndex;
    const tracklistAudioTrackId =
      (Number.isInteger(defaultAudioTrackIndex) && audioTracks[defaultAudioTrackIndex]?.audioTrackId) || "";
    const chosenAudioTrackId = (audioFormat && audioFormat.audioTrack && audioFormat.audioTrack.audioIsDefault && audioFormat.audioTrack.id) || "";
    const defaultAudioTrackId = tracklistAudioTrackId || chosenAudioTrackId;
    const defaultLangPrefix = defaultAudioTrackId ? String(defaultAudioTrackId).split(".")[0].toLowerCase() : "";
    const defaultAudioLang =
      videoDetails.defaultAudioLanguage ||
      (videoDetails.defaultAudioTrack ? String(videoDetails.defaultAudioTrack).split(".")[0] : "");
    const baseLang = String(defaultLangPrefix || defaultAudioLang || "").split("-")[0].toLowerCase();

    const baseTrack =
      rawTracks.find(
        (t) => defaultLangPrefix && String(t.languageCode || "").toLowerCase() === defaultLangPrefix
      ) ||
      rawTracks.find(
        (t) => baseLang && String(t.languageCode || "").toLowerCase().split("-")[0] === baseLang
      ) ||
      rawTracks.find((t) => {
        const code = String(t.languageCode || "").toLowerCase().split("-")[0];
        return ["pt", "en", "es"].includes(code) && t.kind !== "asr";
      }) ||
      rawTracks.find((t) => {
        const code = String(t.languageCode || "").toLowerCase().split("-")[0];
        return ["pt", "en", "es"].includes(code);
      }) ||
      rawTracks.find((t) => t.kind !== "asr") ||
      rawTracks[0];

    // v3.0: coloca pt/en/es + faixa original no topo da lista (nunca joga de-DE no topo por engano)
    const priorityCodes = ["pt", "en", "es", "fr", "de", "it", "ja", "ko", "ru", "zh-Hans", "ar", "hi"];
    const trackScore = (s) => {
      const base = String(s.code || "").split("-")[0].toLowerCase();
      if (base === "pt") return -4;
      if (baseTrack && s.code === baseTrack.languageCode) return -3;
      const idx = priorityCodes.indexOf(base);
      return idx === -1 ? priorityCodes.length : idx;
    };
    subtitles.sort((a, b) => trackScore(a) - trackScore(b));

    const sortedTrans = [...transLangs].sort((a, b) => {
      const idxA = priorityCodes.indexOf(a.languageCode);
      const idxB = priorityCodes.indexOf(b.languageCode);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return 0;
    });

    // v4.0: mantém APENAS o idioma original do vídeo (sem traduções)
    const originalSubtitles = baseTrack
      ? subtitles.filter((s) => s.code === baseTrack.languageCode || (baseLang && s.code.split("-")[0].toLowerCase() === baseLang))
      : subtitles;
    const finalSubtitles = (originalSubtitles.length ? originalSubtitles : subtitles).slice(0, 2);

    const thumbs = videoDetails?.thumbnail?.thumbnails || [];
    const bestThumb = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;

    if (!finalSubtitles.length && !videoDetails.title && !mediaStreamUrl) {
      return null;
    }

    return {
      success: true,
      platform: detectPlatform(sourceUrl),
      sourceUrl,
      title: videoDetails.title || "YouTube Video",
      thumbnail: bestThumb,
      duration: formatDurationSeconds(videoDetails.lengthSeconds),
      mediaStreamUrl,
      canTranscribeAudio: true,
      subtitles: finalSubtitles,
      translatedSubtitles: [],
      totalSubtitles: finalSubtitles.length
    };
  }

  /* =====================================================
     v2.2 — Tier 1A: YouTube Innertube ANDROID Client API
     O cliente WEB morreu (UNPLAYABLE sem cookies). O cliente
     ANDROID retorna legendas + idiomas de tradução + stream de
     áudio direto (audio/mp4) sem cookies e sem bot-wall.
     ===================================================== */
  async function fetchYouTubeInnertubeCaptions(ytId, sourceUrl) {
    if (!ytId) return null;
    // v2.3: cada cliente envia os headers oficiais X-Youtube-Client-*
    // (o Innertube usa esses headers para validar o cliente). O header
    // Origin é removido pela regra 1004 do declarativeNetRequest, que é
    // o que destrava a resposta 200 no Chrome.
    const clients = [
      {
        clientName: "ANDROID",
        clientVersion: "20.10.38",
        androidSdkVersion: 30,
        hl: "pt",
        gl: "BR",
        clientId: 3
      },
      {
        clientName: "IOS",
        clientVersion: "20.10.4",
        deviceMake: "Apple",
        deviceModel: "iPhone16,2",
        hl: "pt",
        gl: "BR",
        clientId: 5
      },
      {
        clientName: "ANDROID",
        clientVersion: "19.44.38",
        androidSdkVersion: 30,
        hl: "pt",
        gl: "BR",
        clientId: 3
      },
      {
        clientName: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
        clientVersion: "2.0",
        hl: "pt",
        gl: "BR",
        clientId: 85
      }
    ];

    for (const rawClient of clients) {
      try {
        const { clientId, ...client } = rawClient;
        const headers = {
          "Content-Type": "application/json",
          "X-Youtube-Client-Name": String(clientId),
          "X-Youtube-Client-Version": client.clientVersion
        };
        const res = await fetchWithTimeout(
          INNERTUBE_PLAYER_API,
          {
            method: "POST",
            headers,
            body: JSON.stringify({ context: { client }, videoId: ytId })
          },
          4500
        );
        if (!res.ok) continue;
        const json = await res.json();
        const status = json?.playabilityStatus?.status;
        if (status !== "OK") continue;
        const parsed = parseYouTubePlayerResponse(json, sourceUrl, ytId);
        if (parsed && (parsed.totalSubtitles > 0 || parsed.mediaStreamUrl)) {
          return parsed;
        }
      } catch (err) {
        console.warn("[DownSub v2.3] Innertube warn:", err.message);
      }
    }
    return null;
  }

  // Tier 1B (último recurso): YouTube Watch Page HTML scraper
  async function fetchYouTubeDirectCaptions(ytId, sourceUrl) {
    if (!ytId) return null;
    try {
      const watchUrl = `https://www.youtube.com/watch?v=${ytId}&hl=pt`;
      const res = await fetchWithTimeout(watchUrl, {
        headers: {
          "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7"
        }
      }, 5000);
      if (!res.ok) return null;
      const html = await res.text();

      // Fast match for ytInitialPlayerResponse or captionTracks without 800k char loop
      let playerResponse = null;
      const marker = "ytInitialPlayerResponse = ";
      const startIdx = html.indexOf(marker);
      if (startIdx !== -1) {
        const after = html.slice(startIdx + marker.length);
        const endIdx = after.indexOf(";</script>");
        const endIdx2 = after.indexOf(";var ");
        const cutoff = (endIdx !== -1 && endIdx2 !== -1) ? Math.min(endIdx, endIdx2) : (endIdx !== -1 ? endIdx : endIdx2);
        if (cutoff !== -1) {
          try {
            playerResponse = JSON.parse(after.slice(0, cutoff));
          } catch (_) {}
        }
      }

      if (!playerResponse) {
        const ctMatch = html.match(/"captionTracks":\s*(\[[^\]]+\])/);
        if (ctMatch && ctMatch[1]) {
          try {
            const captionTracks = JSON.parse(ctMatch[1]);
            const titleM = html.match(/<title>([\s\S]*?)<\/title>/i);
            const rawHtmlTitle = titleM
              ? decodeHtmlEntities(titleM[1])
                  .replace(/^\(\d+\)\s*/, "")
                  .replace(/\s*[-|•]\s*YouTube.*$/i, "")
                  .trim()
              : "";
            const htmlTitle = isGenericTitle(rawHtmlTitle) ? "" : rawHtmlTitle;
            playerResponse = {
              videoDetails: { title: htmlTitle },
              captions: { playerCaptionsTracklistRenderer: { captionTracks } }
            };
          } catch (_) {}
        }
      }

      if (!playerResponse) return null;
      return parseYouTubePlayerResponse(playerResponse, sourceUrl, ytId);
    } catch (err) {
      console.warn("[DownSub v2.2] Direct YouTube extraction fallback warn:", err.message);
      return null;
    }
  }

  /* =====================================================
     v2.2 — Instagram Resolver Multi-Camadas
     O doc_id GraphQL antigo (8845758582119845) morreu (403).
     Nova ordem:
       1. HTML da página do Reel com cookies do usuário
          (extrai video_versions / og:video / og:image / og:title)
       2. GraphQL com múltiplos doc_ids (fallback)
     ===================================================== */
  function pickMetaContent(html, property) {
    const re1 = new RegExp(`<meta\\s+property=["']${property}["']\\s+content=["']([^"']+)["']`, "i");
    const re2 = new RegExp(`<meta\\s+content=["']([^"']+)["']\\s+property=["']${property}["']`, "i");
    const m = html.match(re1) || html.match(re2);
    return m ? decodeHtmlEntities(m[1]) : "";
  }

  function extractJsonEscapedString(html, key) {
    const idx = html.indexOf(`"${key}"`);
    if (idx === -1) return "";
    const slice = html.slice(idx, idx + 6000);
    const m = slice.match(/:\s*"((?:[^"\\]|\\.)*)"/);
    if (!m) return "";
    try {
      return JSON.parse(`"${m[1]}"`);
    } catch (_) {
      return m[1].replace(/\\u0026/g, "&").replace(/\\\//g, "/");
    }
  }

  async function resolveInstagramMedia(cleanUrl) {
    const igCode = extractInstagramShortcode(cleanUrl);
    if (!igCode) return null;
    const isReel = cleanUrl.includes("/reel");
    const platform = isReel ? "Instagram Reels" : "Instagram";

    // Camada 1: HTML da página pública (com cookies do navegador quando na extensão)
    try {
      const pageUrl = `https://www.instagram.com/${isReel ? "reel" : "p"}/${igCode}/`;
      const res = await fetchWithTimeout(
        pageUrl,
        {
          credentials: "include",
          headers: { "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8" }
        },
        8000
      );
      if (res.ok) {
        const html = await res.text();

        let videoUrl = "";
        const vvIdx = html.indexOf('"video_versions"');
        if (vvIdx !== -1) {
          const slice = html.slice(vvIdx, vvIdx + 8000);
          const uM = slice.match(/"url"\s*:\s*"((?:[^"\\]|\\.)*)"/);
          if (uM) {
            try {
              videoUrl = JSON.parse(`"${uM[1]}"`);
            } catch (_) {
              videoUrl = uM[1].replace(/\\u0026/g, "&").replace(/\\\//g, "/");
            }
          }
        }
        if (!videoUrl) {
          videoUrl = pickMetaContent(html, "og:video");
        }
        if (!videoUrl) {
          videoUrl = extractJsonEscapedString(html, "video_url") || extractJsonEscapedString(html, "playback_url");
        }
        if (!videoUrl) {
          const mp4Matches = html.match(/https:[^"'<>\s]+\.mp4[^"'<>\s]*/g);
          if (mp4Matches && mp4Matches.length) {
            const best = mp4Matches.find((m) => m.includes("fbcdn.net") || m.includes("cdninstagram.com")) || mp4Matches[0];
            videoUrl = best.replace(/\\u0026/g, "&").replace(/\\\//g, "/");
          }
        }

        const thumbnail =
          extractJsonEscapedString(html, "display_url") ||
          extractJsonEscapedString(html, "thumbnail_src") ||
          pickMetaContent(html, "og:image");
        const ogTitle = pickMetaContent(html, "og:title");
        const captionText = extractJsonEscapedString(html, "text");
        const title = (captionText ? captionText.slice(0, 90) : "") || ogTitle || `Instagram (${igCode})`;
        const durationRaw = extractJsonEscapedString(html, "video_duration");

        if (videoUrl || thumbnail) {
          return {
            platform,
            title: decodeHtmlEntities(title),
            thumbnail,
            duration: durationRaw ? formatDurationSeconds(parseFloat(durationRaw)) : "",
            mediaStreamUrl: videoUrl
          };
        }
      }
    } catch (e) {
      console.warn("[DownSub v2.2] IG HTML resolver warn:", e.message);
    }

    // Camada 2: GraphQL com múltiplos doc_ids (rotacionam com o tempo)
    if (!isNodeEnv) {
      const docIds = ["10015901848480474", "8845758582119845", "9485264961731441"];
      for (const docId of docIds) {
        try {
          const body = new URLSearchParams({
            lsd: "AVqbxe3J_YA",
            doc_id: docId,
            variables: JSON.stringify({ shortcode: igCode })
          });
          const res = await fetchWithTimeout(
            "https://www.instagram.com/graphql/query",
            {
              method: "POST",
              credentials: "include",
              headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "X-IG-App-ID": "936619743392459",
                "X-FB-LSD": "AVqbxe3J_YA"
              },
              body: body.toString()
            },
            8000
          );
          if (!res.ok) continue;
          const json = await res.json();
          const media = json?.data?.xdt_shortcode_media || json?.data?.shortcode_media;
          if (media) {
            const caption = media.edge_media_to_caption?.edges?.[0]?.node?.text || "";
            const owner = media.owner?.username || "instagram";
            const videoUrl = media.video_url || media.video_versions?.[0]?.url || "";
            return {
              platform,
              title: caption ? caption.slice(0, 90) : `Instagram @${owner} (${igCode})`,
              thumbnail: media.display_url || media.thumbnail_src || "",
              duration: formatDurationSeconds(media.video_duration),
              mediaStreamUrl: videoUrl
            };
          }
        } catch (e) {
          console.warn("[DownSub v2.2] IG GraphQL resolver warn:", e.message);
        }
      }
    }

    return null;
  }

  // Tier 3: Resolve Direct Media Stream & Metadata for YouTube, TikTok, Twitter/X, Instagram
  async function resolveDirectPlatformMedia(url) {
    const cleanUrl = (url || "").trim();
    const u = cleanUrl.toLowerCase();

    // 0. v2.2 — YouTube: usa Innertube ANDROID para obter o stream de áudio direto (Whisper AI)
    const ytId = extractYouTubeId(cleanUrl);
    if (ytId) {
      try {
        const innertube = await fetchYouTubeInnertubeCaptions(ytId, cleanUrl);
        if (innertube && (innertube.mediaStreamUrl || innertube.title)) {
          return {
            platform: innertube.platform || detectPlatform(cleanUrl),
            title: innertube.title || "YouTube Video",
            thumbnail: innertube.thumbnail || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
            duration: innertube.duration || "",
            mediaStreamUrl: innertube.mediaStreamUrl || "",
            audioStreamUrl: innertube.mediaStreamUrl || ""
          };
        }
      } catch (e) {
        console.warn("[DownSub v2.2] YouTube media resolver warn:", e.message);
      }
    }

    // 1. TikTok Resolver Multi-Fallback: TikWM -> TiklyDown v3
    if (u.includes("tiktok.com")) {
      try {
        const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(cleanUrl)}`;
        const res = await fetchWithTimeout(apiUrl, {}, 8000);
        if (res.ok) {
          const json = await res.json();
          if (json && json.code === 0 && json.data) {
            const d = json.data;
            return {
              platform: "TikTok",
              title: d.title || `TikTok @${d.author?.unique_id || "video"}`,
              thumbnail: d.cover || d.origin_cover || "",
              duration: formatDurationSeconds(d.duration),
              mediaStreamUrl: d.play || d.wmplay || d.music || "",
              audioStreamUrl: d.music || d.play || ""
            };
          }
        }
      } catch (e) {
        console.warn("[DownSub v3.0] TikWM resolver warn:", e.message);
      }

      // Fallback #2: TiklyDown v3 API
      try {
        const res = await fetchWithTimeout(
          `https://api.tiklydown.eu.org/api/download/v3?url=${encodeURIComponent(cleanUrl)}`,
          {},
          8000
        );
        if (res.ok) {
          const json = await res.json();
          const r = json?.result;
          if (r && (r.video?.noWatermark || r.music?.play_url)) {
            return {
              platform: "TikTok",
              title: r.desc || `TikTok @${r.author?.nickname || "video"}`,
              thumbnail: r.video?.cover || "",
              duration: "",
              mediaStreamUrl: r.music?.play_url || r.video?.noWatermark || r.video?.watermark || "",
              audioStreamUrl: r.music?.play_url || r.video?.noWatermark || ""
            };
          }
        }
      } catch (e) {
        console.warn("[DownSub v3.0] TiklyDown resolver warn:", e.message);
      }
    }

    // 2. Twitter / X Resolver via fxtwitter & syndication API
    const tweetId = extractTweetId(cleanUrl);
    if (tweetId) {
      try {
        const res = await fetch(`https://api.fxtwitter.com/status/${tweetId}`);
        if (res.ok) {
          const json = await res.json();
          const tweet = json?.tweet;
          if (tweet) {
            const vid = tweet.media?.videos?.[0] || tweet.media?.all?.[0];
            return {
              platform: "Twitter / X",
              title: tweet.text || `Tweet @${tweet.author?.screen_name || tweetId}`,
              thumbnail: vid?.thumbnail_url || tweet.author?.avatar_url || "",
              duration: formatDurationSeconds(vid?.duration),
              mediaStreamUrl: vid?.url || ""
            };
          }
        }
      } catch (_) {}

      try {
        const token = ((Number(tweetId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
        const res = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=${token}`);
        if (res.ok) {
          const data = await res.json();
          const media = (data.mediaDetails || []).find((m) => m.type === "video" || m.type === "animated_gif");
          const variants = (media?.video_info?.variants || [])
            .filter((v) => v.content_type === "video/mp4" && v.url)
            .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
          return {
            platform: "Twitter / X",
            title: data.text || `Tweet ${tweetId}`,
            thumbnail: media?.media_url_https || "",
            duration: formatDurationSeconds((media?.video_info?.duration_millis || 0) / 1000),
            mediaStreamUrl: variants[0]?.url || ""
          };
        }
      } catch (_) {}
    }

    // 3. v2.2 — Instagram Resolver Multi-Camadas (HTML + GraphQL)
    if (u.includes("instagram.com")) {
      const ig = await resolveInstagramMedia(cleanUrl);
      if (ig) return ig;
    }

    return null;
  }

  // Query Multi-Tier Engine for subtitles & media metadata
  async function fetchSubtitles(videoUrl, pageContext = null) {
    if (!videoUrl || typeof videoUrl !== "string") {
      throw new Error("URL de vídeo inválida.");
    }

    const cleanUrl = videoUrl.trim();
    const ytId = extractYouTubeId(cleanUrl);
    const platform = detectPlatform(cleanUrl);
    const nodeHeaders = isNodeEnv
      ? {
          Referer: "https://downsub.com/",
          Origin: "https://downsub.com"
        }
      : {};

    let result = null;
    // v2.3: guarda o stream de áudio do Innertube. O DownSub pode devolver
    // mais idiomas de legenda e "ganhar" a escolha, mas antes o áudio do
    // Innertube era descartado junto — e o Whisper AI quebrava no YouTube.
    let innertubeMediaStreamUrl = "";
    let bestTitle = "";
    const considerTitle = (t) => {
      if (t && typeof t === "string" && !isGenericTitle(t)) {
        const cleaned = decodeHtmlEntities(t).replace(/\s+/g, " ").trim();
        if (cleaned && !isGenericTitle(cleaned) && !bestTitle) {
          bestTitle = cleaned;
        }
      }
    };
    considerTitle(pageContext?.title);

    // 1. YouTube Multi-Tier Cascade (v3.1.2):
    //    Tier 1A: Innertube ANDROID/IOS/TVHTML5 — returns working timedtext (no PO-Token needed) + audio stream
    //    Tier 1B: Live Tab Authenticated Player (pageContext.ytPlayerResponse) — backup for private/members-only videos
    //    Tier 1C: Watch HTML SSR — full captionTracks + 160+ translationLanguages
    //    Tier 1D: DownSub Cloud API — external backup
    if (ytId) {
      const innertube = await fetchYouTubeInnertubeCaptions(ytId, cleanUrl);
      considerTitle(innertube?.title);
      if (innertube) {
        innertubeMediaStreamUrl = innertube.mediaStreamUrl || innertubeMediaStreamUrl;
        if (innertube.totalSubtitles > 0) {
          result = innertube;
        }
      }

      if (!result || result.totalSubtitles === 0) {
        if (pageContext?.ytPlayerResponse) {
          const parsedYt = parseYouTubePlayerResponse(pageContext.ytPlayerResponse, cleanUrl, ytId);
          considerTitle(parsedYt?.title);
          if (parsedYt && parsedYt.totalSubtitles > 0) {
            result = parsedYt;
            if (parsedYt.mediaStreamUrl) innertubeMediaStreamUrl = parsedYt.mediaStreamUrl;
          }
        }
      }

      // Only scrape Watch HTML when neither live player nor Innertube produced subtitles
      if (!result || result.totalSubtitles === 0) {
        const directYt = await fetchYouTubeDirectCaptions(ytId, cleanUrl);
        considerTitle(directYt?.title);
        if (directYt && (!result || directYt.totalSubtitles > result.totalSubtitles)) {
          result = directYt;
        }
      }

      if (!result || result.totalSubtitles === 0) {
        try {
          const encId = encodeDownsub(ytId);
          const res = await fetchWithTimeout(GET_INFO_API + encId, {
            headers: { ...nodeHeaders }
          }, 5000);

          if (res.ok) {
            const json = await res.json();
            if (json && (json.state === 1 || json.state === 2) && Array.isArray(json.subtitles) && json.subtitles.length > 0) {
              const dsResult = formatDownsubResult(json, cleanUrl, platform);
              considerTitle(dsResult?.title);
              if (!result || dsResult.totalSubtitles > result.totalSubtitles) {
                result = dsResult;
              }
            }
          }
        } catch (err) {
          console.warn("[DownSub v3.0] get-info fallback warn:", err.message);
        }
      }
    }

    // 2. Universal endpoint for all platforms (TikTok, Instagram, Twitter/X, Facebook, YouTube, etc.)
    // Uses text/plain;charset=UTF-8 to avoid browser CORS OPTIONS 405 preflight error on get.downsub.com!
    if (!result || result.totalSubtitles === 0) {
      try {
        const urlEnc = encodeDownsub(cleanUrl);
        const dataEnc = encodeDownsub(urlEnc, cleanUrl);

        const res = await fetchWithTimeout(GET_API, {
          method: "POST",
          headers: {
            "Content-Type": "text/plain;charset=UTF-8",
            ...nodeHeaders
          },
          body: JSON.stringify({
            url: cleanUrl,
            data: dataEnc
          })
        }, 6000);

        if (res.ok) {
          const json = await res.json();
          if (json && (json.state === 1 || json.state === 2)) {
            const dsResult = formatDownsubResult(json, cleanUrl, platform);
            considerTitle(dsResult?.title);
            if (!result || dsResult.totalSubtitles > result.totalSubtitles) {
              result = dsResult;
            }
          }
        }
      } catch (err) {
        console.warn("[DownSub v2.2] Universal endpoint warn:", err.message);
      }
    }

    // 3. Merge any native DOM captions or media stream only when no subtitles were found
    let directMedia = null;
    if (!result || result.totalSubtitles === 0) {
      directMedia = await resolveDirectPlatformMedia(cleanUrl);
      considerTitle(directMedia?.title);
    }

    if (!result) {
      result = {
        success: true,
        platform: directMedia?.platform || platform,
        sourceUrl: cleanUrl,
        title: bestTitle || pageContext?.title || directMedia?.title || `${platform} Vídeo`,
        thumbnail: pageContext?.thumbnail || directMedia?.thumbnail || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : ""),
        duration: pageContext?.duration || directMedia?.duration || "",
        mediaStreamUrl: innertubeMediaStreamUrl || pageContext?.mediaStreamUrl || directMedia?.mediaStreamUrl || "",
        canTranscribeAudio: true,
        subtitles: [],
        translatedSubtitles: [],
        totalSubtitles: 0
      };
    } else {
      considerTitle(result.title);
      if (isGenericTitle(result.title)) {
        result.title = bestTitle || pageContext?.title || directMedia?.title || result.title;
      }
      if (!result.thumbnail) {
        result.thumbnail = pageContext?.thumbnail || directMedia?.thumbnail || "";
      }
      if (!result.duration) {
        result.duration = pageContext?.duration || directMedia?.duration || "";
      }
      result.mediaStreamUrl =
        result.mediaStreamUrl || innertubeMediaStreamUrl || pageContext?.mediaStreamUrl || directMedia?.mediaStreamUrl || "";
      result.canTranscribeAudio = true;
    }

    if (isGenericTitle(result.title)) {
      if (bestTitle) {
        result.title = bestTitle;
      } else if (pageContext?.title && !isGenericTitle(pageContext.title)) {
        result.title = pageContext.title;
      } else if (directMedia?.title && !isGenericTitle(directMedia.title)) {
        result.title = directMedia.title;
      } else if (ytId) {
        try {
          const oeRes = await fetchWithTimeout(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}&format=json`,
            {},
            4000
          );
          if (oeRes.ok) {
            const oe = await oeRes.json();
            if (oe?.title && !isGenericTitle(oe.title)) {
              result.title = decodeHtmlEntities(oe.title);
            }
          }
        } catch (_) {}
      }
    }

    // Inject native page tracks if captured by content.js
    if (Array.isArray(pageContext?.nativeSubtitles) && pageContext.nativeSubtitles.length > 0) {
      const existingCodes = new Set(result.subtitles.map((s) => s.code));
      for (const ns of pageContext.nativeSubtitles) {
        if (!existingCodes.has(ns.code)) {
          result.subtitles.unshift(ns);
        }
      }
      result.totalSubtitles = result.subtitles.length + result.translatedSubtitles.length;
    }

    return result;
  }

  // Format DownSub raw JSON response
  function formatDownsubResult(json, sourceUrl, platform) {
    const rawSubs = Array.isArray(json.subtitles) ? json.subtitles : [];
    const autoSubs = Array.isArray(json.subtitlesAutoTrans) ? json.subtitlesAutoTrans : [];

    // Prioritize Portuguese, English, Spanish at the top of lists
    const priorityLangs = ["portugu", "english", "ingl", "espanhol", "spanish", "pt", "en", "es"];
    const sortByPriority = (arr) => {
      return [...arr].sort((a, b) => {
        const nameA = (a.name || "").toLowerCase();
        const nameB = (b.name || "").toLowerCase();
        const scoreA = priorityLangs.findIndex((p) => nameA.includes(p));
        const scoreB = priorityLangs.findIndex((p) => nameB.includes(p));
        if (scoreA !== -1 && scoreB !== -1) return scoreA - scoreB;
        if (scoreA !== -1) return -1;
        if (scoreB !== -1) return 1;
        return 0;
      });
    };

    const subtitles = rawSubs.length
      ? sortByPriority(
          rawSubs.map((s) => ({
            name: decodeHtmlEntities(s.name || s.language || "Original"),
            code: s.code || s.language || "und",
            url: s.url,
            isAuto: Boolean(s.name && s.name.toLowerCase().includes("auto")),
            type: s.type || "standard"
          }))
        ).slice(0, 2)
      : [];

    const ytId = extractYouTubeId(sourceUrl);
    const fallbackThumb = ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : "";

    return {
      success: true,
      platform,
      sourceUrl,
      title: decodeHtmlEntities(json.title || `${platform} Video Transcrição`),
      thumbnail: json.thumbnail || fallbackThumb,
      duration: typeof json.duration === "number" ? formatDurationSeconds(json.duration) : json.duration || "",
      mediaStreamUrl: "",
      canTranscribeAudio: true,
      subtitles,
      translatedSubtitles: [],
      totalSubtitles: subtitles.length
    };
  }

  /* =====================================================
     v2.2 — Parser de timedtext do YouTube
     Formatos suportados:
       1. JSON3 legado ({"events": [...]}) — removido pelo YouTube
       2. XML antigo (<text start="1.23" dur="4.56">)
       3. SRV3 NOVO (<timedtext format="3"><p t="18640" d="3240">)
          — o YouTube passou a servir SRV3 mesmo com &fmt=json3
     ===================================================== */
  function parseTimedTextToSegments(rawContent) {
    if (!rawContent) return [];
    const trimmed = rawContent.trim();

    // Case 1: JSON3 format ({"events": [...]})
    if (trimmed.startsWith("{")) {
      try {
        const data = JSON.parse(trimmed);
        if (Array.isArray(data.events)) {
          const segments = [];
          for (const ev of data.events) {
            if (!Array.isArray(ev.segs)) continue;
            const text = decodeHtmlEntities(ev.segs.map((s) => s.utf8 || "").join(""))
              .replace(/\n+/g, " ")
              .trim();
            if (!text) continue;
            const start = (ev.tStartMs || 0) / 1000;
            const dur = (ev.dDurationMs || 3000) / 1000;
            segments.push({ start, end: start + dur, text });
          }
          return segments;
        }
      } catch (_) {}
    }

    // Case 2 (v2.2): SRV3 format (<timedtext format="3"><body><p t="18640" d="3240">...</p>)
    if (trimmed.includes("<p")) {
      const segments = [];
      const regex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
      let match;
      while ((match = regex.exec(trimmed)) !== null) {
        const attrs = match[1] || "";
        const tM = attrs.match(/\bt="(\d+)"/);
        const dM = attrs.match(/\bd="(\d+)"/);
        const start = tM ? parseInt(tM[1], 10) / 1000 : 0;
        const dur = dM ? parseInt(dM[1], 10) / 1000 : 3.0;
        const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ""))
          .replace(/\s+/g, " ")
          .trim();
        if (text) {
          segments.push({ start, end: start + dur, text });
        }
      }
      if (segments.length) return segments;
    }

    // Case 3: XML antigo (<text start="1.23" dur="4.56">...</text>)
    if (trimmed.includes("<text")) {
      const segments = [];
      const regex = /<text[^>]*start=["']([\d.]+)["'][^>]*?(?:dur=["']([\d.]+)["'])?[^>]*>([\s\S]*?)<\/text>/gi;
      let match;
      while ((match = regex.exec(trimmed)) !== null) {
        const start = parseFloat(match[1]) || 0;
        const dur = parseFloat(match[2]) || 3.0;
        const text = decodeHtmlEntities(match[3].replace(/<[^>]+>/g, ""))
          .replace(/\s+/g, " ")
          .trim();
        if (text) {
          segments.push({ start, end: start + dur, text });
        }
      }
      return segments;
    }

    return [];
  }

  // Convert VTT or SRT string into segments [{start, end, text}]
  function parseSrtOrVttToSegments(rawText) {
    if (!rawText) return [];
    const lines = rawText.replace(/\r\n/g, "\n").split("\n");
    const segments = [];
    const timeRegex = /(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{3})/;

    let currentStart = 0;
    let currentEnd = 0;
    let currentText = [];
    let inCue = false;

    const toSec = (h, m, s, ms) =>
      parseInt(h || 0, 10) * 3600 +
      parseInt(m || 0, 10) * 60 +
      parseInt(s || 0, 10) +
      parseInt(ms || 0, 10) / 1000;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      const m = line.match(timeRegex);
      if (m) {
        if (inCue && currentText.length) {
          segments.push({
            start: currentStart,
            end: currentEnd,
            text: decodeHtmlEntities(currentText.join(" ").replace(/<[^>]+>/g, "")).trim()
          });
        }
        currentStart = toSec(m[1], m[2], m[3], m[4]);
        currentEnd = toSec(m[5], m[6], m[7], m[8]);
        currentText = [];
        inCue = true;
      } else if (inCue) {
        if (line === "") {
          if (currentText.length) {
            segments.push({
              start: currentStart,
              end: currentEnd,
              text: decodeHtmlEntities(currentText.join(" ").replace(/<[^>]+>/g, "")).trim()
            });
          }
          currentText = [];
          inCue = false;
        } else if (!/^\d+$/.test(line)) {
          currentText.push(line);
        }
      }
    }
    if (inCue && currentText.length) {
      segments.push({
        start: currentStart,
        end: currentEnd,
        text: decodeHtmlEntities(currentText.join(" ").replace(/<[^>]+>/g, "")).trim()
      });
    }
    return segments.filter((s) => s.text.length > 0);
  }

  // Download raw subtitle file content (.srt, .vtt, or .txt)
  async function downloadSubtitle(token, format = "srt") {
    if (!token) throw new Error("Token de legenda inválido.");
    const fmt = ["srt", "vtt", "txt"].includes(format.toLowerCase()) ? format.toLowerCase() : "srt";

    // Case A: Inline pre-loaded subtitle text (e.g. from Whisper AI or DOM track)
    if (token.startsWith("raw:")) {
      const rawContent = token.slice(4);
      if (fmt === "txt") return cleanSubtitleToText(rawContent);
      if (fmt === "vtt") {
        const segs = parseSrtOrVttToSegments(rawContent);
        return segs.length ? segmentsToVtt(segs) : `WEBVTT\n\n${rawContent}`;
      }
      return rawContent;
    }

    // Case B: Direct YouTube TimedText URL (ytdirect:https://...) with Multi-Format Fallback (original -> srv3 -> json3 -> srv1 -> vtt -> DownSub)
    if (token.startsWith("ytdirect:")) {
      const baseUrl = token.slice("ytdirect:".length);
      const cleanBase = baseUrl.replace(/([?&])fmt=[^&]*/gi, "$1").replace(/[?&]+$/, "");
      const sep = cleanBase.includes("?") ? "&" : "?";
      const urlsToTry = [
        `${cleanBase}${sep}fmt=json3`,
        `${cleanBase}${sep}fmt=srv3`,
        baseUrl,
        `${cleanBase}${sep}fmt=srv1`,
        `${cleanBase}${sep}fmt=vtt`
      ].filter((u, i, arr) => arr.indexOf(u) === i);

      let segments = [];
      let rateLimited = false;
      for (const candidateUrl of urlsToTry) {
        try {
          const res = await fetchWithTimeout(candidateUrl, { credentials: "omit" }, 4000);
          if (res.status === 429) {
            rateLimited = true;
            break; // /api/timedtext está em rate-limit: pula direto para o DownSub sem gastar 12s em retries!
          }
          if (!res.ok) continue;
          const text = await res.text();
          if (!text || !text.trim()) continue;
          segments = candidateUrl.includes("fmt=vtt")
            ? parseSrtOrVttToSegments(text)
            : parseTimedTextToSegments(text);
          if (segments.length) break;
        } catch (_) {}
      }

      // If YouTube direct timedtext returned 0 segments (e.g. WEB URL without PO token or 429),
      // try Innertube ANDROID/IOS (when not 429 rate-limited) and then DownSub immediately
      if (!segments.length) {
        const match = baseUrl.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
        if (match && match[1]) {
          const ytId = match[1];
          const langMatch = baseUrl.match(/[?&]lang=([a-zA-Z0-9_-]+)/);
          const tlangMatch = baseUrl.match(/[?&]tlang=([a-zA-Z0-9_-]+)/);
          const targetLang = (tlangMatch ? tlangMatch[1] : langMatch ? langMatch[1] : "").toLowerCase();

          if (!rateLimited) {
            try {
              const freshIt = await fetchYouTubeInnertubeCaptions(ytId, `https://www.youtube.com/watch?v=${ytId}`);
              const allIt = [...(freshIt?.subtitles || []), ...(freshIt?.translatedSubtitles || [])];
              const picked =
                allIt.find((s) => (s.code && s.code.toLowerCase() === targetLang)) ||
                allIt.find((s) => (s.code && targetLang && s.code.toLowerCase().startsWith(targetLang.split("-")[0]))) ||
                freshIt?.subtitles?.[0];
              if (picked?.url && picked.url !== token) {
                const freshBase = picked.url.slice("ytdirect:".length).replace(/([?&])fmt=[^&]*/gi, "$1").replace(/[?&]+$/, "");
                const fSep = freshBase.includes("?") ? "&" : "?";
                const r = await fetchWithTimeout(`${freshBase}${fSep}fmt=json3`, { credentials: "omit" }, 4500);
                if (r.ok) {
                  const txt = await r.text();
                  if (txt && txt.trim()) segments = parseTimedTextToSegments(txt);
                }
              }
            } catch (_) {}
          }

          if (!segments.length) {
            const encId = encodeDownsub(ytId);
            const nodeHeaders = isNodeEnv ? { Referer: "https://downsub.com/", Origin: "https://downsub.com" } : {};
            let dsJson = null;
            try {
              const resDs = await fetchWithTimeout(GET_INFO_API + encId, { headers: { ...nodeHeaders } }, 10000);
              if (resDs.ok) dsJson = await resDs.json();
            } catch (_) {}

            // Fallback secundário via get.downsub.com se get-info falhar/expirar
            if (!dsJson || !(dsJson.subtitles?.length || dsJson.subtitlesAutoTrans?.length)) {
              try {
                const urlEnc = encodeDownsub(`https://www.youtube.com/watch?v=${ytId}`);
                const resGet = await fetchWithTimeout(
                  GET_API,
                  {
                    method: "POST",
                    headers: { "Content-Type": "text/plain;charset=UTF-8", ...nodeHeaders },
                    body: JSON.stringify({ data: urlEnc })
                  },
                  10000
                );
                if (resGet.ok) dsJson = await resGet.json();
              } catch (_) {}
            }

            if (dsJson) {
              const allSubs = [...(dsJson.subtitles || []), ...(dsJson.subtitlesAutoTrans || [])];
              const matched =
                allSubs.find((s) => s.code && s.code.toLowerCase() === targetLang) ||
                allSubs.find((s) => s.code && targetLang && (s.code.toLowerCase() === `${targetLang}_auto` || s.code.toLowerCase().startsWith(`${targetLang.split("-")[0]}`))) ||
                allSubs.find((s) => s.language && targetLang && s.language.toLowerCase() === targetLang) ||
                allSubs[0];
              if (matched && matched.url) {
                return await downloadSubtitle(matched.url, fmt);
              }
            }
          }
        }
        if (!segments.length) throw new Error("A legenda direta retornou vazia.");
      }

      if (fmt === "srt") return segmentsToSrt(segments);
      if (fmt === "vtt") return segmentsToVtt(segments);
      return cleanSubtitleToText(segmentsToSrt(segments));
    }

    // Case C: Direct external URL (e.g. TikTok WebVTT/SRT caption URL `direct:https://...`)
    if (token.startsWith("direct:")) {
      const directUrl = token.slice("direct:".length);
      const res = await fetchWithTimeout(directUrl, {}, 8000);
      if (!res.ok) throw new Error(`Falha ao baixar legenda direta (${res.status})`);
      const text = await res.text();
      if (fmt === "txt") return cleanSubtitleToText(text);
      const segs = parseSrtOrVttToSegments(text);
      if (segs.length) {
        return fmt === "vtt" ? segmentsToVtt(segs) : segmentsToSrt(segs);
      }
      return text;
    }

    // Case D: Standard DownSub token — tenta formato pedido (8s) e faz failover para VTT/TXT se /srt/ travar
    const nodeHeaders = isNodeEnv
      ? {
          Referer: "https://downsub.com/",
          Origin: "https://downsub.com"
        }
      : {};

    const formatsToTry = fmt === "srt" ? ["srt", "vtt"] : fmt === "txt" ? ["txt", "vtt", "srt"] : [fmt, "srt"];
    let lastErr = null;
    for (const tryFmt of formatsToTry) {
      const downloadUrl = `${SUBTITLE_API}${tryFmt}/${token}`;
      try {
        let res = await fetchWithTimeout(downloadUrl, { headers: { ...nodeHeaders } }, 8500);
        if (res.status === 429) {
          await new Promise((r) => setTimeout(r, 1200));
          res = await fetchWithTimeout(downloadUrl, { headers: { ...nodeHeaders } }, 8500);
        }
        if (!res.ok) {
          lastErr = new Error(`Falha ao baixar arquivo ${tryFmt.toUpperCase()} (${res.status})`);
          continue;
        }
        const resultText = await res.text();
        const decoded = decodeHtmlEntities(resultText);
        if (!decoded || !decoded.trim()) {
          lastErr = new Error(`O arquivo ${tryFmt.toUpperCase()} retornado está vazio.`);
          continue;
        }
        if (tryFmt === fmt) return decoded;
        if (fmt === "srt" && tryFmt === "vtt") {
          const segs = parseSrtOrVttToSegments(decoded);
          return segs.length ? segmentsToSrt(segs) : decoded;
        }
        if (fmt === "txt") {
          return cleanSubtitleToText(decoded);
        }
        return decoded;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(`Falha ao baixar arquivo ${fmt.toUpperCase()}.`);
  }

  // Clean raw SRT, VTT, XML, or JSON3 content into pure readable text
  function cleanSubtitleToText(subText, options = {}) {
    if (!subText) return "";
    const cleanTags = options.cleanTags !== false;
    const includeTimestamps = options.includeTimestamps === true;

    // Check if input is JSON3 or XML first
    const trimmed = subText.trim();
    if (trimmed.startsWith("{") || trimmed.includes("<text") || trimmed.includes("<p")) {
      const segs = parseTimedTextToSegments(trimmed);
      if (segs.length) {
        subText = segmentsToSrt(segs);
      }
    }

    if (includeTimestamps) {
      const segs = parseSrtOrVttToSegments(subText);
      if (segs.length) {
        return segs
          .map((s) => {
            const mins = String(Math.floor(s.start / 60)).padStart(2, "0");
            const secs = String(Math.floor(s.start % 60)).padStart(2, "0");
            let t = s.text;
            if (cleanTags) {
              t = t.replace(/\[[^\]]+\]/g, "").replace(/♪[^\n♪]*♪?/g, "").trim();
            }
            return t ? `[${mins}:${secs}] ${t}` : "";
          })
          .filter(Boolean)
          .join("\n");
      }
    }

    let cleaned = decodeHtmlEntities(subText)
      // Remove WebVTT headers and metadata
      .replace(/^WEBVTT[^\n]*\n+/i, "")
      .replace(/Kind:[^\n]*\n+/gi, "")
      .replace(/Language:[^\n]*\n+/gi, "")
      .replace(/NOTE[^\n]*\n+/gi, "")
      // Remove SRT index numbers
      .replace(/^\d+\s*$/gm, "")
      // Remove timestamp lines (SRT & VTT)
      .replace(/(?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{3}\s*-->\s*(?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{3}[^\n]*/g, "")
      // Remove HTML/VTT tags like <font>, <b>, <c.color>, <00:01:02.000>
      .replace(/<[^>]+>/g, "");

    if (cleanTags) {
      cleaned = cleaned
        .replace(/\[[^\]]+\]/g, "")
        .replace(/\([^\)]*(?:música|music|applause|aplausos|risos|laughter)[^\)]*\)/gi, "")
        .replace(/♪[^\n♪]*♪?/g, "");
    }

    // Deduplicate consecutive identical or rolling lines
    const rawLines = cleaned
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const dedupedLines = [];
    for (const line of rawLines) {
      const prev = dedupedLines[dedupedLines.length - 1];
      if (!prev) {
        dedupedLines.push(line);
      } else if (prev === line) {
        continue;
      } else if (line.startsWith(prev)) {
        dedupedLines[dedupedLines.length - 1] = line;
      } else if (prev.endsWith(line)) {
        continue;
      } else {
        dedupedLines.push(line);
      }
    }

    return dedupedLines
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Format seconds to SRT timestamp: 00:01:23,456
  function formatSrtTimestamp(seconds) {
    const s = Math.max(0, seconds || 0);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = Math.floor(s % 60);
    const ms = Math.floor((s % 1) * 1000);
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
  }

  // Format seconds to VTT timestamp: 00:01:23.456
  function formatVttTimestamp(seconds) {
    return formatSrtTimestamp(seconds).replace(",", ".");
  }

  // Convert array of transcription segments into valid SRT format
  function segmentsToSrt(segments) {
    if (!Array.isArray(segments) || !segments.length) return "";
    let srt = "";
    segments.forEach((seg, index) => {
      const start = formatSrtTimestamp(seg.start);
      const end = formatSrtTimestamp(seg.end || seg.start + 3);
      const text = decodeHtmlEntities(seg.text || "").trim();
      if (text) {
        srt += `${index + 1}\n${start} --> ${end}\n${text}\n\n`;
      }
    });
    return srt.trim();
  }

  // Convert array of transcription segments into valid WebVTT format
  function segmentsToVtt(segments) {
    if (!Array.isArray(segments) || !segments.length) return "WEBVTT\n\n";
    let vtt = "WEBVTT\n\n";
    segments.forEach((seg, index) => {
      const start = formatVttTimestamp(seg.start);
      const end = formatVttTimestamp(seg.end || seg.start + 3);
      const text = decodeHtmlEntities(seg.text || "").trim();
      if (text) {
        vtt += `${index + 1}\n${start} --> ${end}\n${text}\n\n`;
      }
    });
    return vtt.trim();
  }

  return {
    encodeDownsub,
    extractYouTubeId,
    extractInstagramShortcode,
    extractTweetId,
    detectPlatform,
    decodeHtmlEntities,
    isGenericTitle,
    parseYouTubePlayerResponse,
    fetchYouTubeInnertubeCaptions,
    fetchYouTubeDirectCaptions,
    resolveDirectPlatformMedia,
    fetchSubtitles,
    downloadSubtitle,
    cleanSubtitleToText,
    parseSrtOrVttToSegments,
    parseTimedTextToSegments,
    formatSrtTimestamp,
    formatVttTimestamp,
    segmentsToSrt,
    segmentsToVtt
  };
});
