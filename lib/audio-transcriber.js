/* =====================================================
   Universal Sub & Audio Transcriber Pro v2.2.0 — audio-transcriber.js
   Dual-Engine Audio & Video Transcriber:
   1. High-speed Whisper AI (Groq whisper-large-v3-turbo / OpenAI)
      + Client-side 16kHz Mono Audio Extraction & Auto-Chunking
      (Allows transcribing 100MB+ MP4/MKV videos & long audios!)
   2. Direct Video URL -> Whisper AI Stream Transcriber
   3. Browser Native SpeechRecognition (Local / Studio Mode)
   ===================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.AudioTranscriber = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_DIRECT_SIZE_BYTES = 18 * 1024 * 1024; // 18 MB safe threshold before WAV compression
  const CHUNK_DURATION_SEC = 600; // 10 minutes per chunk (~19.2 MB at 16kHz 16-bit mono WAV)
  const TARGET_SAMPLE_RATE = 16000; // Whisper's native internal sample rate

  // Encode an AudioBuffer slice [startSec, endSec) into a 16kHz Mono 16-bit PCM WAV Blob
  async function encodeAudioBufferSliceToWav(audioBuffer, startSec, endSec) {
    const duration = Math.max(0.1, endSec - startSec);
    const offlineCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(
      1,
      Math.ceil(duration * TARGET_SAMPLE_RATE),
      TARGET_SAMPLE_RATE
    );

    const source = offlineCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(offlineCtx.destination);
    source.start(0, startSec, duration);

    const renderedBuffer = await offlineCtx.startRendering();
    const samples = renderedBuffer.getChannelData(0);
    const numSamples = samples.length;

    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format = 1
    view.setUint16(22, 1, true); // Mono = 1 channel
    view.setUint32(24, TARGET_SAMPLE_RATE, true);
    view.setUint32(28, TARGET_SAMPLE_RATE * 2, true); // Byte rate
    view.setUint16(32, 2, true); // Block align
    view.setUint16(34, 16, true); // 16-bit
    writeStr(36, "data");
    view.setUint32(40, numSamples * 2, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    return new Blob([buffer], { type: "audio/wav" });
  }

  // Decode & prepare audio chunks if file is a large video or >18MB
  async function prepareAudioChunks(file, onProgress) {
    const isBrowserWithAudioCtx =
      typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    const fileName = (file.name || "audio.mp3").toLowerCase();
    const isVideoContainer =
      (file.type && file.type.startsWith("video/")) ||
      /\.(mp4|mov|mkv|avi|webm|flv)$/i.test(fileName);

    // Only send directly if it is already a pure AUDIO file (mp3, wav, m4a, ogg, flac) AND NOT a video container
    const isPureAudio = /\.(mp3|wav|m4a|ogg|flac)$/i.test(fileName) && !isVideoContainer;
    if (isPureAudio && file.size <= MAX_DIRECT_SIZE_BYTES) {
      const namedFile = file instanceof File ? file : new File([file], fileName, { type: file.type || "audio/mp3" });
      return [{ blob: namedFile, filename: fileName, offsetSec: 0 }];
    }

    if (!isBrowserWithAudioCtx) {
      const safeName = file.name || "audio.mp4";
      return [{ blob: file, filename: safeName, offsetSec: 0 }];
    }

    try {
      if (onProgress) {
        onProgress({
          status: "extracting",
          percent: 15,
          message: isVideoContainer
            ? "Extraindo e comprimindo faixa de áudio do vídeo (16kHz Mono)..."
            : "Otimizando arquivo de áudio grande para envio rápido..."
        });
      }

      const arrayBuffer = await file.arrayBuffer();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const audioCtx = new AudioCtx();
      let decodedBuffer;
      try {
        decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      } finally {
        if (audioCtx.close) audioCtx.close().catch(() => {});
      }

      const totalDuration = decodedBuffer.duration;
      const chunks = [];
      let currentStart = 0;
      let partIndex = 1;

      while (currentStart < totalDuration) {
        const currentEnd = Math.min(totalDuration, currentStart + CHUNK_DURATION_SEC);
        if (onProgress && totalDuration > CHUNK_DURATION_SEC) {
          onProgress({
            status: "compressing",
            percent: 25,
            message: `Preparando parte ${partIndex} (${Math.round(currentStart / 60)}m - ${Math.round(currentEnd / 60)}m)...`
          });
        }
        const wavBlob = await encodeAudioBufferSliceToWav(decodedBuffer, currentStart, currentEnd);
        chunks.push({
          blob: wavBlob,
          filename: `audio_part${partIndex}.wav`,
          offsetSec: currentStart
        });
        currentStart = currentEnd;
        partIndex++;
      }

      return chunks;
    } catch (err) {
      console.warn("[AudioTranscriber v2] Falha ao decodificar via WebAudio, enviando original:", err.message);
      return [{ blob: file, filename: file.name || "audio.mp4", offsetSec: 0 }];
    }
  }

  // Send single chunk to Groq / OpenAI Whisper API with automatic model fallback
  async function sendChunkToWhisperApi({ blob, filename, apiKey, language, prompt, preferredModel }) {
    const cleanKey = apiKey.trim();
    const isOpenAI = cleanKey.startsWith("sk-") && !cleanKey.startsWith("gsk_");
    const endpoint = isOpenAI
      ? "https://api.openai.com/v1/audio/transcriptions"
      : "https://api.groq.com/openai/v1/audio/transcriptions";

    const modelsToTry = isOpenAI
      ? ["whisper-1"]
      : preferredModel === "whisper-large-v3"
      ? ["whisper-large-v3", "whisper-large-v3-turbo"]
      : ["whisper-large-v3-turbo", "whisper-large-v3"];

    let lastError = null;

    for (const model of modelsToTry) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const formData = new FormData();
        formData.append("file", blob, filename || "audio.wav");
        formData.append("model", model);
        formData.append("response_format", "verbose_json");
        if (language && language !== "auto") {
          formData.append("language", language.substring(0, 2).toLowerCase());
        }
        if (prompt) {
          formData.append("prompt", prompt);
        }

        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cleanKey}`
          },
          body: formData
        });

        if (res.ok) {
          return await res.json();
        }

        const errJson = await res.json().catch(() => ({}));
        const errMsg = errJson?.error?.message || `HTTP ${res.status}`;
        lastError = new Error(`Erro na API Whisper (${model}): ${errMsg}`);

        // If invalid API key (401), don't retry
        if (res.status === 401) {
          throw new Error("Chave da API inválida ou expirada. Verifique sua chave na aba 'Configurações'.");
        }

        // Retry once on transient rate-limit / server errors
        if ([429, 500, 502, 503, 504].includes(res.status) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 1400));
          continue;
        }
        break;
      }
    }

    throw lastError || new Error("Falha desconhecida na API Whisper.");
  }

  // Transcribe audio/video file or Blob using Whisper AI (Groq / OpenAI endpoint)
  async function transcribeWithWhisper({
    file,
    apiKey,
    language = "pt",
    model = "whisper-large-v3-turbo",
    prompt = "",
    onProgress = null
  }) {
    if (!file) throw new Error("Nenhum arquivo de áudio ou vídeo fornecido.");
    if (!apiKey || !apiKey.trim()) {
      throw new Error("Chave da API Whisper (Groq ou OpenAI) necessária. Crie uma chave gratuita em 15 segundos na aba '⚙️ Configurações'!");
    }

    if (onProgress) {
      onProgress({
        status: "uploading",
        percent: 10,
        message: "Analisando arquivo de mídia para transcrição..."
      });
    }

    const chunks = await prepareAudioChunks(file, onProgress);
    const allSegments = [];
    const textParts = [];
    let totalDuration = 0;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const progressPct = Math.round(35 + ((i + 0.5) / chunks.length) * 55);
      if (onProgress) {
        onProgress({
          status: "processing",
          percent: progressPct,
          message:
            chunks.length > 1
              ? `Whisper AI transcrevendo parte ${i + 1} de ${chunks.length} em alta velocidade...`
              : "Whisper AI Turbo processando áudio em altíssima velocidade..."
        });
      }

      const data = await sendChunkToWhisperApi({
        blob: chunk.blob,
        filename: chunk.filename,
        apiKey,
        language,
        prompt: textParts.length ? textParts[textParts.length - 1].slice(-200) : prompt,
        preferredModel: model
      });

      if (data.text) {
        textParts.push(data.text.trim());
      }
      if (data.duration) {
        totalDuration += Number(data.duration) || 0;
      }
      if (Array.isArray(data.segments)) {
        for (const s of data.segments) {
          allSegments.push({
            start: (Number(s.start) || 0) + chunk.offsetSec,
            end: (Number(s.end) || 0) + chunk.offsetSec,
            text: (s.text || "").trim()
          });
        }
      }
    }

    const fullText = textParts.join(" ").replace(/\s+/g, " ").trim();

    if (onProgress) {
      onProgress({
        status: "completed",
        percent: 100,
        message: "Transcrição Whisper AI concluída com sucesso!"
      });
    }

    return {
      success: true,
      engine: "whisper",
      text: fullText,
      duration: totalDuration,
      segments: allSegments
    };
  }

  // Transcribe directly from a remote video/audio stream URL (TikTok, Instagram Reel, Twitter/X, etc.)
  async function transcribeFromMediaUrl({
    mediaUrl,
    apiKey,
    language = "auto",
    model = "whisper-large-v3-turbo",
    onProgress = null
  }) {
    if (!mediaUrl) {
      throw new Error("Não foi possível localizar o stream de áudio/vídeo direto desta publicação.");
    }
    if (!apiKey || !apiKey.trim()) {
      throw new Error("Para transcrever o áudio de vídeos sem legenda usando IA, configure sua chave gratuita da Groq na aba '⚙️ Configurações' da extensão!");
    }

    if (onProgress) {
      onProgress({
        status: "downloading_media",
        percent: 15,
        message: "Baixando stream de áudio do vídeo..."
      });
    }

    // v3.0: limpa bytestart/byteend de streams DASH do Instagram/Facebook para obter o áudio COMPLETO
    let cleanMediaUrl = String(mediaUrl).trim();
    if (/(?:fbcdn|cdninstagram)\./i.test(cleanMediaUrl) && cleanMediaUrl.includes("bytestart=")) {
      cleanMediaUrl = cleanMediaUrl
        .replace(/[&?]bytestart=\d+/gi, "")
        .replace(/[&?]byteend=\d+/gi, "");
    }

    const isMetaCdn = /(?:cdninstagram|fbcdn|instagram|facebook)\./i.test(cleanMediaUrl);
    const mediaHeaders = isMetaCdn ? { Referer: "https://www.instagram.com/" } : {};

    // Multi-attempt fetch: tries without credentials first, then with credentials:"include" (fixes logged-in CDNs)
    const fetchAttempts = [
      { headers: mediaHeaders },
      { headers: mediaHeaders, credentials: "include" }
    ];
    let res = null;
    let blob = null;
    let contentType = "";
    let lastFetchErr = "";

    for (const opts of fetchAttempts) {
      try {
        const r = await fetch(cleanMediaUrl, opts);
        if (!r.ok) {
          lastFetchErr = `HTTP ${r.status}`;
          continue;
        }
        const ct = (r.headers.get("content-type") || "").toLowerCase();
        const b = await r.blob();
        if (ct.includes("html") || ct.includes("xml") || !b || b.size < 4000) {
          lastFetchErr = "resposta inválida da rede";
          continue;
        }
        res = r;
        blob = b;
        contentType = ct;
        break;
      } catch (e) {
        lastFetchErr = e.message || String(e);
      }
    }

    if (!res || !blob) {
      throw new Error(`Falha ao baixar stream de mídia (${lastFetchErr || "link expirado"}). Abra o vídeo e tente novamente.`);
    }

    // v2.3: a API da Groq aceita até 25 MB por arquivo. Avisa de forma clara
    // em vez de deixar a API devolver um erro genérico.
    if (blob.size > 24 * 1024 * 1024) {
      throw new Error(
        `O áudio deste vídeo tem ${(blob.size / 1048576).toFixed(1)} MB e ultrapassa o limite de 24 MB da API Whisper. ` +
          `Para vídeos longos, baixe o arquivo de áudio e use a aba "Áudio / Vídeo Local" (a compressão automática 16kHz é aplicada lá).`
      );
    }

    const ext =
      contentType.includes("mpeg") || cleanMediaUrl.includes(".mp3")
        ? "audio.mp3"
        : contentType.includes("webm")
          ? "audio.webm"
          : contentType.includes("ogg")
            ? "audio.ogg"
            : "video_audio.mp4";
    const file = new File([blob], ext, { type: blob.type || "video/mp4" });

    return await transcribeWithWhisper({
      file,
      apiKey,
      language,
      model,
      onProgress
    });
  }

  // Browser Native Web Speech Recognition
  function transcribeWithWebSpeech({ audioUrl, language = "pt-BR", onSegment = null, onProgress = null }) {
    return new Promise((resolve, reject) => {
      const SpeechRecognition =
        typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
      if (!SpeechRecognition) {
        reject(
          new Error(
            "Seu navegador não suporta Web Speech API nativa. Recomendamos usar o modo Whisper AI (Groq Grátis) para transcrever arquivos em 3 segundos."
          )
        );
        return;
      }

      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = language || "pt-BR";

      const segments = [];
      let fullTranscript = "";
      let isDone = false;
      const startTime = Date.now();

      const audio = new Audio(audioUrl);

      recognition.onstart = () => {
        if (onProgress) {
          onProgress({
            status: "listening",
            percent: 50,
            message: "Reproduzindo áudio e capturando fala via microfone/sistema..."
          });
        }
        audio.play().catch((e) => console.warn("Auto-play error:", e));
      };

      recognition.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const transcript = res[0].transcript;
          if (res.isFinal) {
            const nowSec = (Date.now() - startTime) / 1000;
            const seg = {
              start: Math.max(0, nowSec - 4),
              end: nowSec,
              text: transcript.trim()
            };
            segments.push(seg);
            fullTranscript += " " + transcript.trim();
            if (onSegment) onSegment(seg, fullTranscript.trim());
          } else {
            interim += transcript;
          }
        }
        if (onProgress && interim) {
          onProgress({ status: "interim", percent: 70, interim: interim.trim() });
        }
      };

      recognition.onerror = (event) => {
        console.warn("Speech recognition error:", event.error);
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          isDone = true;
          try {
            audio.pause();
          } catch (_) {}
          reject(
            new Error(
              "Permissão de microfone bloqueada no popup. Clique no botão '🖥️ Janela Fixa' no topo para liberar o microfone OU selecione '🚀 Whisper AI' para transcrever o arquivo diretamente em 3 segundos!"
            )
          );
        }
      };

      recognition.onend = () => {
        if (!isDone) {
          if (!audio.paused && !audio.ended) {
            try {
              recognition.start();
            } catch (_) {}
            return;
          }
        }
        resolve({
          success: true,
          engine: "native",
          text: fullTranscript.trim(),
          segments
        });
      };

      audio.onended = () => {
        isDone = true;
        setTimeout(() => {
          try {
            recognition.stop();
          } catch (_) {}
        }, 800);
      };

      try {
        recognition.start();
      } catch (err) {
        reject(err);
      }
    });
  }

  return {
    transcribeWithWhisper,
    transcribeFromMediaUrl,
    transcribeWithWebSpeech
  };
});
