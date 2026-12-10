# Third-party licenses

[Italiano](LICENZE-TERZE-PARTI.md) | **English**

Jarvis's code is under the [PolyForm Shield 1.0.0](LICENSE) license: you can use, change and share it as you like, also for work, but not provide a product that competes with it.

That license covers only Jarvis's own code. Jarvis uses libraries and models made by others, and they keep their own licenses. Some are more permissive (MIT, Apache-2.0) and apply to those components even though Jarvis's own license is stricter. Others come with their own usage rules, such as Supertonic's OpenRAIL. If you redistribute Jarvis or any part of it, respect these as well.

Versions and details are in each package's files (`package.json`, `Cargo.toml`, the model cards). This list is a guide and does not replace the original licenses.

## Inside the app

Libraries bundled in the app or installed with `bun install`.

| Component | What it does | License |
|---|---|---|
| [Bun](https://bun.sh) | server runtime, compiled into the executable | MIT; includes WebKit's JavaScriptCore (LGPL-2) |
| [Tauri v2](https://tauri.app) and its plugins | windows, menu bar, shortcuts | MIT or Apache-2.0 |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (`sherpa-onnx-node`) | local listening and speech | Apache-2.0 |
| [ONNX Runtime](https://onnxruntime.ai) (inside sherpa-onnx) | runs the models | MIT |
| [PvRecorder and PvSpeaker](https://github.com/Picovoice) by Picovoice | microphone and speaker | Apache-2.0 |
| [Agent Client Protocol SDK](https://github.com/agentclientprotocol) | talks to the agents | Apache-2.0 |
| [Playwright](https://playwright.dev) (`playwright-core`) | Jarvis's browser (optional component, downloaded from npm only if the user picks it) | Apache-2.0 |
| [three.js](https://threejs.org) | the particle sphere | MIT |
| [Lobe Icons](https://github.com/lobehub/lobe-icons) | the logos of the agents, OpenAI (Whisper), Cohere, Qwen, ElevenLabs, Ollama, MCP and Microsoft | MIT |
| [Simple Icons](https://simpleicons.org) | the logos of Apple, Linux, GitHub, Notion, Home Assistant, Brave, Telegram and Upstash (Context7) | CC0-1.0 |

The logos only show what you are choosing or connecting (the agent, the voice, the model, the connector). The trademarks (Claude, Codex, Grok, OpenCode, OpenAI, GitHub, Telegram and the others) belong to their owners. Jarvis is not affiliated with any of them.

## Models downloaded with a click

Jarvis does not contain these models: it downloads them from their authors only when you choose them.

| Model | What it does | License |
|---|---|---|
| [Silero VAD](https://github.com/snakers4/silero-vad) | detects when you speak | MIT |
| OpenAI [Whisper](https://github.com/openai/whisper) (tiny, base, small, turbo), as packaged by sherpa-onnx | transcribes what you say | MIT |
| Cohere [Cohere Transcribe](https://huggingface.co/CohereLabs): the 2B as packaged by sherpa-onnx, the 2.0 Nano in the sherpa-onnx conversion by [choppli](https://huggingface.co/choppli/choppli-cohere-transcribe-2-nano-sherpa) | transcribes what you say | Apache-2.0 |
| [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) | voice | Apache-2.0 |
| Supertone [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), as packaged by sherpa-onnx | voice | OpenRAIL: free to use with responsible use restrictions, read the model license |
| Alibaba Qwen [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) (CustomVoice and Base, 1.7B), also in the MLX conversions by [mlx-community](https://huggingface.co/mlx-community) | voice | Apache-2.0 |

### The Python for Qwen

For Qwen, Jarvis installs its own Python in `.jarvis/modelli/qwen` and never touches the system one. It installs it with:

- [uv](https://github.com/astral-sh/uv) (MIT or Apache-2.0);
- [mlx-audio](https://github.com/Blaizzy/mlx-audio) and [MLX](https://github.com/ml-explore/mlx) (MIT) on Apple Silicon Macs;
- [qwen-tts](https://github.com/QwenLM/Qwen3-TTS) (Apache-2.0) with [PyTorch](https://pytorch.org) (BSD-3) on other computers;
- [Transformers](https://github.com/huggingface/transformers) and [huggingface_hub](https://github.com/huggingface/huggingface_hub) (Apache-2.0).

### Sample voices

The Butler and the Assistant are invented voices: the Qwen3-TTS VoiceDesign model (Apache-2.0) generated them from a written description, and they do not imitate any real person. Their files (`server/voce/riferimenti/`) and the samples in `web/campioni/` are part of Jarvis.

### For building the packages

Used only by whoever builds the app, never shipped inside it: [dmgbuild](https://github.com/dmgbuild/dmgbuild), with [ds_store](https://github.com/dmgbuild/ds_store) and [mac_alias](https://github.com/dmgbuild/mac_alias), makes the dmg window on macOS (MIT; `uvx` fetches it at build time).

## Outside Jarvis

Jarvis also uses services and programs that you install yourself. They have their own terms and are not included:

- the agents: Claude Code, Codex, Grok and OpenCode, with your own subscription;
- Ollama;
- Google Chrome;
- the operating system voices;
- ElevenLabs, if you add your own key;
- the connectors you add (MCP servers such as GitHub, Notion, Home Assistant, Brave Search, Context7): the agent downloads and runs them from their authors, under their own licenses and terms.

The weather comes from [Open-Meteo](https://open-meteo.com), with data under the CC BY 4.0 license.
