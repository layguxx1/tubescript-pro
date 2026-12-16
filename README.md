# TubeScript Pro

Extensão gratuita para Google Chrome (**Manifest V3**) focada em **YouTube** para baixar transcrições e legendas no **idioma original do vídeo** nos formatos **`.SRT`** (com tempo) e **`.TXT`** (texto limpo), além de transcrever arquivos de áudio/vídeo locais com **Whisper AI**.

> 🎥 **Tutorial em vídeo:** [Assistir / Baixar tutorial passo a passo (`tubescript-pro-tutorial.mp4`)](https://github.com/layguxx1/tubescript-pro/releases/download/v4.0.0/tubescript-pro-tutorial.mp4) • [Página da versão v4.0.0](https://github.com/layguxx1/tubescript-pro/releases/tag/v4.0.0)

---

## Como Instalar (Passo a Passo para Qualquer Pessoa)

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

---

## Como Usar no YouTube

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

## Estrutura do Projeto
- `manifest.json` — Configuração Manifest V3 restrita ao YouTube e APIs de transcrição
- `background.js` — Service Worker com regras `declarativeNetRequest` e cascata multi-fallback
- `content.js` / `content.css` — Painel discreto opcional na página do YouTube
- `popup.html` / `popup.css` / `popup.js` — Interface compacta da extensão
- `lib/downsub-client.js` — Motor de extração e conversão SRT/TXT
- `lib/audio-transcriber.js` — Compressor 16 kHz e cliente Whisper para arquivos locais

## Licença
MIT — consulte [LICENSE](LICENSE).
