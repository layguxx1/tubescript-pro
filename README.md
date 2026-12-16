# TubeScript Pro

Extensão para Google Chrome (**Manifest V3**) focada em **YouTube** para extrair transcrições e legendas no **idioma original do vídeo** nos formatos **SRT** e **TXT**, além de transcrever arquivos de áudio/vídeo locais via **Whisper AI**.

## Recursos
- **Extração Multi-Fallback para YouTube (`watch`, `shorts`, `live`, `youtu.be`):**
  1. Innertube (`ANDROID` / `IOS` / `TVHTML5`) para leitura direta sem exigir login
  2. Player autenticado da aba aberta do YouTube (`world: "MAIN"`)
  3. Fallback externo (`DownSub`) com failover automático entre formatos
- **Idioma Original + Formatos Limpos:** baixa apenas a faixa no idioma original do vídeo em **`.SRT`** (com timestamps) ou **`.TXT`** (texto limpo), além de pré-visualização e cópia rápida.
- **Transcrição de Áudio/Vídeo Local (Whisper AI):** aba dedicada para enviar arquivos locais (com compressão automática para 16 kHz) usando sua própria chave Groq/OpenAI salva localmente no `chrome.storage.local`.
- **Privacidade:** nenhuma chave de API vem embutida no código; todas as configurações ficam apenas no navegador do usuário.

## Instalação (Modo Desenvolvedor)
1. Baixe ou clone este repositório:
   ```bash
   git clone https://github.com/layguxx1/tubescript-pro.git
   ```
2. Abra `chrome://extensions/` no Google Chrome (ou Edge/Brave).
3. Ative o **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação** e selecione a pasta do projeto.

## Estrutura do Projeto
- `manifest.json` — Configuração Manifest V3 restrita a YouTube e APIs de transcrição
- `background.js` — Service Worker com regras `declarativeNetRequest` e orquestração multi-fallback
- `content.js` / `content.css` — Painel discreto opcional na página do YouTube
- `popup.html` / `popup.css` / `popup.js` — Interface compacta da extensão
- `lib/downsub-client.js` — Motor de resolução e conversão SRT/TXT
- `lib/audio-transcriber.js` — Compressor 16 kHz e cliente Whisper para arquivos locais

## Licença
MIT — consulte [LICENSE](LICENSE).
