# TubeScript Pro

[🇺🇸 English](#-english) • [🇧🇷 Português (BR)](#-português-br)

> 🎥 **Tutorial Video / Vídeo Tutorial:** [Watch / Download (`tubescript-pro-tutorial.mp4`)](https://github.com/layguxx1/tubescript-pro/releases/download/v4.0.0/tubescript-pro-tutorial.mp4) • [Release v4.0.0](https://github.com/layguxx1/tubescript-pro/releases/tag/v4.0.0)

---

<a id="english"></a>

## 🇺🇸 English

Free Google Chrome extension (**Manifest V3**) focused on **YouTube** to extract video transcripts and captions in the **original video language** as **`.SRT`** (with timestamps) or **`.TXT`** (clean text), plus local audio/video transcription via **Whisper AI**.

### How to Install (No Coding Required)

1. On this GitHub page, click the green **`<> Code`** button and select **`Download ZIP`**.
2. Extract the downloaded `.zip` file to a permanent folder on your computer (e.g., `Documents\TubeScript-Pro`).
   - ⚠️ **Important:** Do not delete this folder afterward, as Chrome loads the extension directly from it.
3. Open Google Chrome (or Edge / Brave), type in the address bar, and press **Enter**:
   ```text
   chrome://extensions/
   ```
4. Enable **Developer mode** in the top-right corner.
5. Click **Load unpacked** (top-left corner) and select the extracted folder (the one containing `manifest.json`).
6. Click the puzzle piece icon (Extensions) next to the address bar and pin **TubeScript Pro** (**TS**).

### How to Use on YouTube

1. Open any YouTube video (`watch`, `shorts`, or `live`).
2. Click the **TS (TubeScript Pro)** icon in the Chrome toolbar.
3. Click **⚡ Detectar Vídeo da Aba Atual** (Detect Active Tab Video) — or paste a YouTube link and click **🔍 Buscar Legendas & Transcrições**.
4. Choose your preferred format in the original language row:
   - **📄 SRT** — downloads with timestamps (ideal for video editing and subtitles).
   - **📝 TXT** — downloads clean plain text (ideal for reading, summaries, or AI prompts).
   - **👁️** — previews the transcript right away to read or copy in 1 click.

### Transcribe Local Audio / Video (Optional — Whisper AI)
- To transcribe a local `.mp3`, `.mp4`, `.wav`, or `.m4a` file from your computer, open the **🎙️ Áudio / Vídeo Local** tab in the extension and paste your free Groq API key (`gsk_...`) or OpenAI key (`sk-...`) in **⚙️ Configurações**.
- Your key is stored **locally in your browser only** (`chrome.storage.local`).

---

<a id="português-br"></a>

## 🇧🇷 Português (BR)

Extensão gratuita para Google Chrome (**Manifest V3**) focada em **YouTube** para baixar transcrições e legendas no **idioma original do vídeo** nos formatos **`.SRT`** (com tempo) e **`.TXT`** (texto limpo), além de transcrever arquivos de áudio/vídeo locais com **Whisper AI**.

### Como Instalar (Passo a Passo para Qualquer Pessoa)

Você **não precisa saber programar** para usar:

1. Aqui nesta página do GitHub, clique no botão verde **`<> Code`** e depois em **`Download ZIP`**.
2. Extraia o arquivo `.zip` baixado para uma pasta fixa no seu computador (por exemplo, dentro de `Documentos\TubeScript-Pro`).
   - ⚠️ **Importante:** não apague essa pasta depois, pois o Chrome lê a extensão direto dela.
3. No Google Chrome (ou Edge / Brave), digite na barra de endereços e aperte **Enter**:
   ```text
   chrome://extensions/
   ```
4. No canto superior direito, ative a chave **Modo do desenvolvedor**.
5. Clique no botão **Carregar sem compactação** (canto superior esquerdo) e selecione a pasta extraída (onde está o arquivo `manifest.json`).
6. Clique no ícone de quebra-cabeça (Extensões) ao lado da barra de endereços e fixe o **TubeScript Pro** (**TS**).

### Como Usar no YouTube

1. Abra qualquer vídeo do YouTube (`watch`, `shorts` ou `live`).
2. Clique no ícone **TS (TubeScript Pro)** na barra do Chrome.
3. Clique em **⚡ Detectar Vídeo da Aba Atual** (ou cole o link e clique em **🔍 Buscar Legendas & Transcrições**).
4. Escolha o formato desejado na linha do idioma original:
   - **📄 SRT** — baixa com marcação de tempo (ideal para edição/legendagem).
   - **📝 TXT** — baixa apenas o texto limpo (ideal para leitura, resumo ou IA).
   - **👁️** — abre o texto na hora para ler ou copiar com 1 clique.

### Transcrever Áudio / Vídeo Local (Opcional — Whisper AI)
- Se quiser transcrever um arquivo `.mp3`, `.mp4`, `.wav` ou `.m4a` do seu PC, abra a aba **🎙️ Áudio / Vídeo Local** na extensão e cole sua chave gratuita da Groq (`gsk_...`) na aba **⚙️ Configurações**.
- Sua chave fica salva **apenas no seu navegador** (`chrome.storage.local`).

---

## Project Structure / Estrutura do Projeto
- `manifest.json` — Manifest V3 configuration scoped to YouTube and transcription APIs
- `background.js` — Service Worker with `declarativeNetRequest` rules and multi-fallback cascade
- `content.js` / `content.css` — Optional inline YouTube page panel
- `popup.html` / `popup.css` / `popup.js` — Compact extension UI
- `lib/downsub-client.js` — Subtitle extraction and SRT/TXT conversion engine
- `lib/audio-transcriber.js` — 16 kHz audio compressor and Whisper client for local files

## License / Licença
MIT — see [LICENSE](LICENSE).
