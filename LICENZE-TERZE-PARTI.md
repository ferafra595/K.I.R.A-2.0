# Licenze di terze parti

**Italiano** | [English](THIRD-PARTY-LICENSES.md)

Il codice di Jarvis è sotto la [PolyForm Shield 1.0.0](LICENSE): puoi usarlo, modificarlo e condividerlo come vuoi, anche per lavoro, ma non offrire un prodotto che gli fa concorrenza.

Quella licenza copre solo il codice di Jarvis. Jarvis usa librerie e modelli di altri, che restano sotto le loro licenze. Alcune sono più permissive (MIT, Apache-2.0) e valgono per quei componenti anche se la licenza di Jarvis è più stretta. Altre hanno regole d'uso proprie, come la OpenRAIL di Supertonic. Se ridistribuisci Jarvis o un suo pezzo, rispetta anche queste.

Versioni e dettagli sono nei file di ogni pacchetto (`package.json`, `Cargo.toml`, le schede dei modelli). Questo elenco è una guida, non sostituisce le licenze originali.

## Dentro l'app

Librerie incluse nell'app o installate con `bun install`.

| Componente | A cosa serve | Licenza |
|---|---|---|
| [Bun](https://bun.sh) | runtime del server, compilato nell'eseguibile | MIT; include JavaScriptCore di WebKit (LGPL-2) |
| [Tauri v2](https://tauri.app) e i suoi plugin | finestre, barra dei menu, scorciatoie | MIT o Apache-2.0 |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (`sherpa-onnx-node`) | ascolto e voce in locale | Apache-2.0 |
| [ONNX Runtime](https://onnxruntime.ai) (dentro sherpa-onnx) | esegue i modelli | MIT |
| [PvRecorder e PvSpeaker](https://github.com/Picovoice) di Picovoice | microfono e altoparlante | Apache-2.0 |
| [Agent Client Protocol SDK](https://github.com/agentclientprotocol) | parla con gli agenti | Apache-2.0 |
| [Playwright](https://playwright.dev) (`playwright-core`) | il browser di Jarvis (componente facoltativo, scaricato da npm solo se l'utente lo sceglie) | Apache-2.0 |
| [three.js](https://threejs.org) | la sfera a particelle | MIT |
| [Lobe Icons](https://github.com/lobehub/lobe-icons) | i loghi degli agenti, di OpenAI (Whisper), Cohere, Qwen, ElevenLabs, Ollama, MCP e Microsoft | MIT |
| [Simple Icons](https://simpleicons.org) | i loghi di Apple, Linux, GitHub, Notion, Home Assistant, Brave, Telegram e Upstash (Context7) | CC0-1.0 |

I loghi indicano solo cosa scegli o colleghi (l'agente, la voce, il modello, il connettore). I marchi (Claude, Codex, Grok, OpenCode, OpenAI, GitHub, Telegram e gli altri) appartengono ai rispettivi proprietari. Jarvis non è affiliato a nessuno di loro.

## Modelli scaricati con un clic

Jarvis non contiene questi modelli: li scarica dai loro autori solo quando li scegli.

| Modello | A cosa serve | Licenza |
|---|---|---|
| [Silero VAD](https://github.com/snakers4/silero-vad) | capisce quando parli | MIT |
| [Whisper](https://github.com/openai/whisper) di OpenAI (tiny, base, small, turbo), nella versione di sherpa-onnx | trascrive quello che dici | MIT |
| [Cohere Transcribe](https://huggingface.co/CohereLabs) di Cohere: il 2B nella versione ufficiale di sherpa-onnx, il 2.0 Nano nella conversione di [choppli](https://huggingface.co/choppli/choppli-cohere-transcribe-2-nano-sherpa) per sherpa-onnx | trascrive quello che dici | Apache-2.0 |
| [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) | voce | Apache-2.0 |
| [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) di Supertone, nella versione di sherpa-onnx | voce | OpenRAIL: uso libero con limiti d'uso responsabile, leggi la licenza del modello |
| [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) di Alibaba Qwen (CustomVoice e Base, 1.7B), anche nelle conversioni MLX di [mlx-community](https://huggingface.co/mlx-community) | voce | Apache-2.0 |

### Il Python per Qwen

Per Qwen, Jarvis installa un suo Python in `.jarvis/modelli/qwen` e non tocca quello di sistema. Lo installa con:

- [uv](https://github.com/astral-sh/uv) (MIT o Apache-2.0);
- [mlx-audio](https://github.com/Blaizzy/mlx-audio) e [MLX](https://github.com/ml-explore/mlx) (MIT) sui Mac con Apple Silicon;
- [qwen-tts](https://github.com/QwenLM/Qwen3-TTS) (Apache-2.0) con [PyTorch](https://pytorch.org) (BSD-3) sugli altri computer;
- [Transformers](https://github.com/huggingface/transformers) e [huggingface_hub](https://github.com/huggingface/huggingface_hub) (Apache-2.0).

### Voci di esempio

Il Maggiordomo e l'Assistente sono voci inventate: le ha generate da una descrizione il modello Qwen3-TTS VoiceDesign (Apache-2.0) e non imitano nessuna persona reale. I loro file (`server/voce/riferimenti/`) e i campioni in `web/campioni/` fanno parte di Jarvis.

### Per fare i pacchetti

Servono solo a chi costruisce l'app, non finiscono dentro: [dmgbuild](https://github.com/dmgbuild/dmgbuild), con [ds_store](https://github.com/dmgbuild/ds_store) e [mac_alias](https://github.com/dmgbuild/mac_alias), fa la finestra del dmg su macOS (MIT; lo scarica `uvx` al momento della build).

## Fuori da Jarvis

Jarvis usa anche servizi e programmi che installi tu. Hanno le loro condizioni e non sono inclusi:

- gli agenti: Claude Code, Codex, Grok e OpenCode, con il tuo abbonamento;
- Ollama;
- Google Chrome;
- le voci del sistema operativo;
- ElevenLabs, se metti una tua chiave;
- i connettori che aggiungi (server MCP come GitHub, Notion, Home Assistant, Brave Search, Context7): li scarica e li avvia l'agente dai loro autori, con le loro licenze e condizioni.

Il meteo viene da [Open-Meteo](https://open-meteo.com), con dati sotto licenza CC BY 4.0.
