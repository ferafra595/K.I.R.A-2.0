# Jarvis

[Italiano](README.md) | **English**

**Version 0.0.1** (first test release) | [Download](https://github.com/castedev-oss/jarvis/releases) | [What's new](#whats-new)

A voice assistant with a particle HUD that runs on your own computer. You talk to it ("Jarvis, ..."), it hands your request to the AI agent you already have (Claude Code, Codex, Grok or OpenCode) and answers out loud while the reply comes in. Long jobs go to a worker in the background, and Jarvis tells you when they are done. Numbers, tables and charts go on a full screen board.

It runs on the subscription you already pay for. Jarvis connects to agents through the [Agent Client Protocol](https://agentclientprotocol.com) and only starts their official CLIs, using the login you have already done. It never reads or touches their tokens or credentials. Before starting an agent it removes API keys from the environment, so you never end up paying per use by mistake.

Listening and speech run locally: your voice never leaves the computer. The agent only receives text, as if you had typed it.

**Language.** Jarvis is built for Italian for now: the setup screens, the settings and the voice commands ("stop", "basta", "schermo intero"...) are in Italian. The agent itself understands any language. The Italian words in this guide are what you actually say.

### Getting started

1. Download the package for your system from the [Releases](https://github.com/castedev-oss/jarvis/releases) and install it ([how](#ready-made-packages)).
2. Install an agent and log in, once ([Connecting an agent](#connecting-an-agent)).
3. Open Jarvis: the guided setup does the rest. Then try: "Jarvis, che ore sono?" (what time is it?).

## Supported systems

| System | Status | Notes |
|---|---|---|
| macOS, Apple Silicon | tested | signed and notarized app; system echo cancellation, so no headphones needed; every voice, Qwen included |
| macOS, Intel | should work | the Light profile is recommended; Qwen is too slow |
| Linux x64 | untested | the code is there, but nobody has tried it yet; headphones are better (no echo cancellation); Qwen runs in real time only with an NVIDIA card |
| Windows 10 or 11, x64 | untested | same as Linux |

There is no Linux ARM build: the microphone and speaker libraries (PvRecorder, PvSpeaker) do not support it.

### What your computer needs

- **Memory:** at least 8 GB; 16 GB if you want the Qwen voice.
- **Disk:** from 300 MB to 6 GB, depending on the profile:

  | Profile | Listening | Voice | Download |
  |---|---|---|---|
  | Leggero (Light) | Whisper base | Supertonic | about 300 MB |
  | Equilibrato (Balanced) | Cohere Transcribe Nano | Kokoro | about 1 GB |
  | Il migliore (Best) | Cohere Transcribe 2B | Qwen, or Kokoro where Qwen is slow | 2 to 5.6 GB |

  The first time, Qwen also installs its own Python: about 650 MB on a Mac, 2.6 GB elsewhere.
- **A microphone and speakers.** On Linux and Windows headphones are better: without them Jarvis can hear its own voice.
- **An agent installed, already logged in:** Claude Code, Codex, OpenCode or Grok. Step by step in [Connecting an agent](#connecting-an-agent).
- **Internet** for the agent and for downloading the models the first time. After that, listening and speech work offline.
- **Google Chrome**, only if you want Jarvis to browse the web for you. It also needs "Browser control" (3 MB, optional), which you pick in the guided setup or download later in Settings, under Models.

## Installation

### Ready-made packages

Download them from the repo's [Releases](https://github.com/castedev-oss/jarvis/releases): open the latest one, scroll to "Assets" and pick the file for your system.

| System | File to download |
|---|---|
| Mac with Apple Silicon (M1, M2, M3, M4...) | `Jarvis_<version>_aarch64.dmg` |
| Mac with Intel | `Jarvis_<version>_x64.dmg` |
| Linux x64, Debian and Ubuntu | `Jarvis_<version>_amd64.deb` |
| Linux x64, Fedora | `Jarvis-<version>-1.x86_64.rpm` |
| Linux x64, any other | `Jarvis_<version>_amd64.AppImage` |
| Windows x64 | `Jarvis_<version>_x64-setup.exe` (or the `.msi`) |

Not sure which Mac you have? Apple menu, "About This Mac": "Chip" says Apple M-something, "Processor" says Intel.

The dmg for Apple Silicon Macs is signed and notarized by Apple: it opens like any other app. The other packages are not signed, so the first time the system asks you to confirm.

**macOS**

1. Open the `.dmg` and drag Jarvis into the Applications folder.
2. Open Jarvis from Applications. On Apple Silicon it just opens: skip to step 4. On an Intel Mac, macOS says it cannot verify the developer: press "Done" (or "OK").
3. System Settings, "Privacy & Security": at the bottom there is "Jarvis was blocked"; press "Open Anyway" and confirm with your Mac password.
4. From then on it opens normally. On first launch it asks for the microphone: it needs it to hear you.

If you prefer the Terminal, instead of steps 2 and 3: `xattr -dr com.apple.quarantine /Applications/Jarvis.app`. The same command helps if macOS says Jarvis "is damaged" (it happened with the first v0.0.1 dmgs): press "Cancel", do not move it to the Bin, run the command and open it again.

**Linux**

- `.deb`: `sudo apt install ./Jarvis_<version>_amd64.deb`, then Jarvis is among your applications.
- `.rpm`: `sudo dnf install ./Jarvis-<version>-1.x86_64.rpm`.
- `.AppImage`: `chmod +x Jarvis_<version>_amd64.AppImage`, then `./Jarvis_<version>_amd64.AppImage`.
- For the system voice also install `espeak-ng` (`sudo apt install espeak-ng`).

**Windows**

1. Run `Jarvis_<version>_x64-setup.exe`.
2. If "Windows protected your PC" appears, press "More info", then "Run anyway".
3. Follow the installer; Jarvis ends up in the Start menu.

After installing, the guided setup opens: see [First run](#first-run).

For maintainers: the packages are built by the "Pacchetti" GitHub Actions workflow (`.github/workflows/pacchetti.yml`), each system on its own machine. A `v*` tag (`git tag v0.0.2 && git push origin v0.0.2`) builds them all and puts them in that tag's Release, without replacing files already there (so a dmg signed and notarized by hand stays). To sign it: a "Developer ID Application" certificate in the keychain and a `xcrun notarytool store-credentials jarvis-notarizza` profile; `bun run app:build` finds them, signs, notarizes and staples (`app/scripts/dmg.ts`), then `gh release upload <tag> <dmg> --clobber`; started by hand they only stay among the run's artifacts.

### From source

You need:

- [Bun](https://bun.sh) 1.3 or newer;
- stable [Rust](https://rustup.rs);
- the [Tauri v2](https://v2.tauri.app/start/prerequisites/) prerequisites for your system, listed below.

```sh
git clone https://github.com/castedev-oss/jarvis.git
cd jarvis
bun install
```

#### macOS

1. Install the Xcode command line tools: `xcode-select --install`. They are also needed for the small Swift program that does echo cancellation.
2. Build and open the app:
   ```sh
   bun run app:build
   open app/src-tauri/target/release/bundle/macos/Jarvis.app
   ```
   Or run it without packaging: `bun run app`.
3. The first time, macOS asks for microphone access. If the app cannot hear you, check System Settings, Privacy & Security, Microphone. An app you build yourself is not signed, so after every new build you have to turn the permission on again.

#### Linux

1. System packages (Debian and Ubuntu; for other distributions see the Tauri page):
   ```sh
   sudo apt install build-essential curl wget file libwebkit2gtk-4.1-dev libxdo-dev libssl-dev \
     libayatana-appindicator3-dev librsvg2-dev espeak-ng
   ```
   `espeak-ng` is used by the system voice, the one with nothing to download.
2. Run the app: `bun run app`. Or build a package:
   ```sh
   bun run --cwd app tauri build --bundles deb      # or appimage
   ```

#### Windows

1. Install the [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with "Desktop development with C++". You also need WebView2, which Windows 11 already has.
2. Run the app: `bun run app`. Or build the installer:
   ```sh
   bun run --cwd app tauri build --bundles nsis
   ```

#### Without the app

`bun run dev` starts only the server and the HUD at http://127.0.0.1:7777. The page also has a box for typing commands. It is handy for trying Jarvis or working on it.

## First run

A guided setup opens. Jarvis:

1. checks which agents you have and whether you are logged in. If something is missing, click the agent: it shows the commands to copy into the Terminal, one per step (see [Connecting an agent](#connecting-an-agent));
2. lets you listen to the voices and pick one;
3. suggests a profile that suits your computer (Balanced, Best, Light, Fully local), or lets you choose the listening model;
4. shows what needs downloading and how big it is. Nothing downloads until you press "Scarica" (Download): Jarvis never downloads on its own;
5. tests the microphone;
6. asks what to call it, out loud too ("chiamami Friday", call me Friday).

You can run the setup again from the settings. There, each section says at the top what it is for, the technical words (model, permissions, workers, connectors) have a "?" with an explanation, and every choice shows the logo of the service: the agent, the voice engine, Whisper, the connectors, Telegram.

## Connecting an agent

Jarvis has no brain of its own: it passes what you say to an AI agent you already use, with your own subscription. One is enough. Jarvis installs nothing and never reads your credentials: you do the steps below once, then press "ricontrolla" (check again) in the guided setup.

Where to type the commands:

- **macOS:** open Terminal (Cmd + Space, type "Terminal", Enter).
- **Windows:** open PowerShell (Windows key, type "PowerShell", Enter).
- **Linux:** open your distribution's terminal.

Paste the command, press Enter and wait for it to finish. After an install, close and reopen the terminal so the new command is found.

### Claude Code

You need a Claude Pro or Max subscription. It is the agent most tested with Jarvis.

1. Install [Node.js](https://nodejs.org), the LTS version, if you do not have it (`node -v` in the terminal answers with a number). Jarvis talks to Claude through a small adapter that runs on Node.
2. Install Claude Code:
   - macOS and Linux: `curl -fsSL https://claude.ai/install.sh | bash`
   - Windows (PowerShell): `irm https://claude.ai/install.ps1 | iex`
3. Type `claude` and press Enter. The first time your browser opens: sign in with your Claude account and go back to the terminal.
4. When you see Claude's prompt, type `/exit`.
5. In Jarvis's guided setup press "ricontrolla": Claude turns "pronto" (ready).

Official guide: [code.claude.com/docs/en/setup](https://code.claude.com/docs/en/setup).

### Codex

You need a ChatGPT subscription (Plus, Pro or Team). Jarvis turns its working folder into a git repo, because that is how Codex works.

1. Install Codex:
   - macOS: `brew install --cask codex` (with [Homebrew](https://brew.sh)), or `npm install -g @openai/codex`
   - Linux and Windows: `npm install -g @openai/codex`

   Either way you need [Node.js](https://nodejs.org), the LTS version: Codex too goes through an adapter that runs on Node.
2. Type `codex login` and press Enter: your browser opens, pick "Sign in with ChatGPT" and sign in.
3. In the guided setup press "ricontrolla".

Official guide: [github.com/openai/codex](https://github.com/openai/codex).

### OpenCode

No subscription needed: OpenCode has free models (OpenCode Zen) and also uses models you run locally with Ollama.

1. Install OpenCode:
   - macOS and Linux: `curl -fsSL https://opencode.ai/install | bash`
   - Windows: `npm install -g opencode-ai` (needs [Node.js](https://nodejs.org))
2. Type `opencode auth login` and pick a provider (OpenCode Zen for the free models).
3. Optional, to run everything locally: install [Ollama](https://ollama.com), download a model (`ollama pull qwen3:8b`) and leave it running. Jarvis hands it to OpenCode on its own.
4. In the guided setup press "ricontrolla".

Official guide: [opencode.ai/docs](https://opencode.ai/docs).

### Grok

You need a SuperGrok subscription. xAI's CLI is still in beta.

1. Install the `grok` CLI:
   - macOS and Linux: `curl -fsSL https://x.ai/cli/install.sh | bash`
   - Windows (PowerShell): `irm https://x.ai/cli/install.ps1 | iex`
2. Type `grok login` and press Enter: your browser opens, sign in with your account.
3. In the guided setup press "ricontrolla".

Official guide: [docs.x.ai/build/overview](https://docs.x.ai/build/overview).

### If it does not turn "pronto"

- **"non installato" (not installed):** the command is not found. Close and reopen the terminal and try typing the agent's name (`claude`, `codex`, `opencode`, `grok`). If it starts there, press "ricontrolla": Jarvis looks for commands the way your terminal does, wherever the install put them (nvm, Homebrew, npm, the official installers...). If it does not start there either, the install did not finish: run it again.
- **"serve il login" (login needed):** do the login step again.
- **"non risponde" (not responding):** update the agent by running the install command again, then "ricontrolla".
- Jarvis removes API keys from the environment (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`...) before starting the agent: you only pay for your subscription.

## How to use it

### Calling it and stopping it

- **"Jarvis"** on its own: it listens for a few seconds without needing the name again. If you stay silent it answers "Sì, signore?" (or whatever fits the chosen personality). The first time after a few hours it greets you for the time of day ("Buon pomeriggio, signore") and reminds you of your next item for today, if the schedule has one.
- **"Jarvis, ..."** with the command in the same sentence.
- **⌥Space:** works like saying the name. While Jarvis is talking or working, it stops it.
- **Interrupting:** just talk over it. On macOS (with echo cancellation) after half a second of your voice it pauses and listens:
  - "continua" (go on), "ok", "scusa" (sorry) or nothing: it picks up again from the sentence where it stopped;
  - "aspetta" (wait): it stays quiet until you say "continua" (meanwhile you can talk to someone else);
  - "basta" (enough): it stops;
  - any other sentence is a new command.

  Everywhere, while it is talking, "stop", "basta", "smetti", "fermo" and "aspetta" stop it even without the name.
- **Other commands it handles itself:** "stop" (it stops and the conversation ends, after that you need the name again), "chiuditi" or "vai via" (it goes quiet and disappears), "schermo intero" (full screen), "riduciti" (shrink), "nasconditi" (hide), "apri le impostazioni" (open settings), "spegni il microfono" (mic off), "nuova conversazione" (new conversation), "chiudi il browser" (close the browser).
- **Echo:** on a Mac Jarvis does not hear itself, because the microphone uses the system echo cancellation, as in calls. On Windows and Linux, headphones are better for now.

### Full screen

- Open it from the menu bar (Schermo intero) or say "Jarvis, schermo intero"; press Esc or say "riduciti" to leave. With the "schermo intero" look in the settings it opens like this for every command.
- With several screens, pick where Jarvis shows up (overlay, full screen and browser) in the settings, under Aspetto, Schermo; by default it is the screen where the pointer is.
- At the top, the status bar: agent, battery, microphone, usage and, if you set a city in the settings, the weather from Open-Meteo. At the top left a button turns the microphone off and on.
- On the left, teams and workers with the steps of their plan; on the right, the conversation and the activity. When the board is full the side panels hide, but whoever is working stays in the "Al lavoro" (at work) box at the top left: status, current step, steps done and for how long.

### The board

- Ask for numbers, comparisons or charts ("mettimelo in un grafico", put it in a chart) and Jarvis shows them full screen: charts, tables, notes, to-do lists that get ticked off as work goes on, timelines, progress bars and timers that run on their own, graphs of linked things, images, videos and galleries (for example the ads it found on the web, captured as they looked, with the source underneath; a click opens one large), files and sites from the working folder, and free html layouts.
- While Jarvis explains, the panels appear one per sentence, like data piling up.
- **"Mostrami la memoria"** (show me your memory): the sphere turns into a brain, and the board shows the numbers (memories, procedures, days of diary), a graph of the files as point clouds linked by the words they share, and the latest memory.
- **"Mostrami gli operai"** (show me the workers; also "le squadre", "gli agenti", "il quartier generale", "come sta lavorando la squadra"): Jarvis in the middle and around it every worker and team member with a small sphere of points that changes shape with what it is doing: thinking, searching (a magnifying glass), running commands (a terminal), writing files (a document), browsing (a globe), waiting for your permission (a "?"), stopped (red). Below, each worker's plan step by step. The view follows the work live.
- **"Fai il punto"** (give me the rundown; also "riepilogo della giornata", "com'è andata oggi"): a few sentences on what got done today, what is on the schedule tomorrow and which team members are working. It works as a habit too: "ogni mattina alle otto fai il punto" (every morning at eight, give me the rundown).
- "Togli" or "pulisci lo schermo" (clear the screen) brings the sphere back.

### Long jobs: workers and teams

- **Workers:** for a long job ("fammi un sito per la pizzeria", make me a site for the pizzeria) Jarvis starts a worker, another agent that works in the background in `progetti/<name>` with its own step by step plan. Meanwhile you keep talking to Jarvis, which tells you when the worker is done.
- **Teams:** "crea un team vendite: uno controlla le mie ads, uno scrive i post" (create a sales team: one checks my ads, one writes the posts). The members stay around, each with its own role, memory and Chrome window, and they work in parallel; you can give the team a shared goal. "Chiedi a quello delle ads com'è andata la settimana" (ask the ads one how the week went). They can hand work to each other.
- How many work at once, workers and members together, is set in the settings.

### Web

- "Jarvis, vai su ... e trovami ..." (go to ... and find me ...). Jarvis uses its own Chrome, separate from yours: Google Chrome must be installed, plus the browser control (3 MB, from the guided setup or from Settings, under Modelli).
- If you asked at the computer, Chrome opens in its own window, with Jarvis's cursor. If Jarvis was full screen it moves to the box at the top right, so you see both; when the job is done the window closes and Jarvis goes back to full screen. The window stays open when you are needed: a login, an anti-bot check, or if you say "fammi vedere" (show me).
- When it works on its own (from your phone, from a habit, team members and workers) it stays behind the scenes, with no windows. In full screen the page sits on the board, live: click the page to use it yourself (click, scroll, type), click outside to let it go.
- It sees pages the way an agent does with Claude in Chrome: the page structure and a picture of what is on screen, and it clicks, types, scrolls, presses keys and picks from menus. Every agent has its own window with its own tabs, so they work at the same time without taking pages from each other.
- It never types passwords: you log in yourself in the window, once, and the login stays even after closing the browser or Jarvis. It never gets around anti-bot checks: it hands them to you and waits.
- In the no-questions mode it asks only before paying; in the others it also asks before sending, confirming or downloading. To contact a shop it uses the shop's website, your email or WhatsApp Web in its window.

### Seeing, remembering, scheduling

- **Seeing:** "cosa vedi sullo schermo?" (what do you see on the screen?), "leggimi questo errore" (read me this error), "riassumi quello che ho copiato" (sum up what I copied). Jarvis takes a picture of the main screen or reads the clipboard when you ask (if the agent tries on its own, outside the no-questions mode it asks you first). For selected text, copy it first. On macOS the first time it needs the Screen Recording permission (System Settings, Privacy & Security); on Linux it needs one of `grim`, `gnome-screenshot`, `spectacle`, ImageMagick or `scrot`, and `wl-paste`, `xclip` or `xsel` for the clipboard.
- **Memory:** "ricordati che..." (remember that...) saves a fact in `memoria/`. Before every command Jarvis gives the agent the memories and procedures that are relevant, so you do not have to repeat them. It also keeps a diary of your conversations (30 days, in `.jarvis/diario/`): "cosa abbiamo fatto ieri?" (what did we do yesterday?).
- **"Ricordati come si fa"** (remember how to do it): after a job that went well Jarvis writes the steps down in `procedure/` and does it the same way next time, with any agent (with Claude it also becomes a skill). "Togli la procedura ..." archives it.
- **Habits and reminders:** "ogni sera alle sette riassumimi la giornata" (every evening at seven sum up my day), "ricordami alle cinque di chiamare il dentista" (remind me at five to call the dentist), "il lunedì alle nove controlla le mie campagne" (on Mondays at nine check my campaigns). A reminder is just said, a job goes to the agent and you hear the result. If it is already talking or working it waits; anything missed by more than half an hour while the computer was asleep is skipped. "Cosa c'è in agenda?" (what is on the agenda?), "togli la palestra" (remove the gym). Also at intervals and for a team member: "ogni 10 minuti, dalle 9 alle 19 nei giorni feriali, Ada controlla i messaggi WhatsApp" (every 10 minutes, 9 to 7 on weekdays, Ada checks the WhatsApp messages); if there is nothing new, Jarvis says nothing.
- **"Aprimelo nel Finder"** (open it in Finder): opens Finder with the file selected (only files in the working folder).
- **Usage:** "quanto ho consumato oggi?" (how much have I used today?). For Claude and Codex Jarvis knows how much of your subscription you have used (5 hour window and week) and when it resets; for every agent it counts tokens and cost at API prices.

### How it talks and how much it does on its own

- **Personality:** in the settings, under Generale, pick how it talks: Maggiordomo (a polite butler who calls you sir), Risposte brevi (short answers), Spiega tutto (explains like a teacher), Cavernicolo (caveman: "Muro Berlino cadere 1989"), Amico (a friend), or La mia, where you write how it should talk. It applies from the next command and also changes what Jarvis says on its own.
- **Permissions:** each agent starts in its own default mode (Claude: Auto, Codex: Auto review, OpenCode: asks for risky commands). In the settings, under Permessi (permissions), you pick among the modes the agent offers, and the change applies right away, even in the middle of a job. In the no-questions modes (for example Bypass permissions for Claude or full access for Codex) the agents build sites and projects, run commands, fill in forms and send messages without asking; Jarvis asks you out loud only before spending money. In the other modes agent requests become spoken questions: you answer yes, no or always. Jarvis's own tools (looking at a page, putting up a chart) never ask.

## Settings

Open them from the menu bar (Impostazioni) or at http://127.0.0.1:7777/impostazioni.

- **Voice.** There are five engines:
  - the operating system voice, with nothing to download;
  - Kokoro, natural and fast;
  - Supertonic, light and very fast even on older computers;
  - Qwen, the most expressive: its ready-made voices, plus the Butler (Maggiordomo) and the Assistant (Assistente);
  - ElevenLabs, which needs your own key.

  You can listen to Kokoro, Supertonic and Qwen before downloading them. Speed goes from 0.7 to 1.5. In Italian, times, dates, numbers, percentages, euros, units, abbreviations and file names are spoken as words ("alle dieci e trenta", "dodici virgola cinque per cento"), while the subtitles show the text as written.
- **Listening.** Cohere Transcribe Nano (recommended), Cohere Transcribe 2B, or Whisper tiny, base, small and turbo. In our Italian tests the Nano makes fewer mistakes than Whisper turbo, also with noise and fast speech, takes about a fifth of the time and does not invent sentences out of silence; Whisper is there for the languages Cohere does not cover (Cohere does 14, Italian and English included). You can also set the pause before Jarvis answers (1.2 s by default), that is how much silence ends a sentence. The transcriber starts during the pause, so the text is ready almost at once.
- **Models.** The list with their sizes. They download only when you click.
- **Name.** What Jarvis is called. You can change it out loud too, the first time. The new name also goes into the instructions in the working folder.
- **Agent.** The brain (Claude, Codex, Grok, OpenCode), its model and how many agents work at once.
- **HUD look.** The state colours and the shape at rest: the sphere, a brain, a lattice, a ribbon, or your own SVG or PNG logo from the working folder, drawn with dots. You can choose how many dots and whether to show the panels in full screen.
- **Connectors (Connettori).** Services Jarvis uses for you with any agent: GitHub, Notion, Home Assistant, Brave Search, Context7, with one click. See below.
- **Usage.** Subscription, tokens and cost by day and by agent.

### Agents

| | Login | Notes |
|---|---|---|
| Claude | `claude` (Pro or Max subscription) | recommended |
| Codex | `codex login` (ChatGPT) | the working folder becomes a git repo |
| Grok | `grok login` | needs the `grok` CLI |
| OpenCode | `opencode auth login` | its own models (OpenCode Zen, some free) or Ollama locally: install Ollama, pull a model (`ollama pull qwen3:8b`) and Jarvis hands it to OpenCode on its own; never the Claude subscription. By default risky terminal commands ask for permission out loud |

Everything is saved in `.jarvis/config.yaml` in the working folder, which you can also edit by hand.

### Working folder

Agents only work there, never in your home folder. By default it is `~/jarvis-workspace`. To change it, write the path in the `cartella` file in the app data folder, or use the `JARVIS_CARTELLA` variable. The app data folder is:

- macOS: `~/Library/Application Support/jarvis/`
- Windows: `%APPDATA%\jarvis\`
- Linux: `~/.config/jarvis/`

Inside the working folder:

- `CLAUDE.md` and `AGENTS.md`: the agent instructions;
- `memoria/`: memory, one fact per file;
- `procedure/`: how to do the jobs that come back;
- `progetti/`: the workers' projects;
- `.jarvis/`: config, sessions, models.

### Connectors

A connector is an [MCP](https://modelcontextprotocol.io) server that gives Jarvis new tools: reading GitHub issues, writing in Notion, switching on the lights with Home Assistant. Jarvis passes it to the main agent, the workers and the teams, whatever agent you use.

- In the settings, Connettori section, pick one from the catalog and press "Aggiungi" (Add). If it needs a key, type it there: it goes into the `.env` file in the app data folder, outside the working folder, and is never shown again.
- Before changing anything through a connector (creating, deleting, sending, switching on) Jarvis asks you out loud.
- Any other MCP server goes in the same section, under "Un altro server MCP": a name, then the address (`https://.../mcp`), the command that starts it (`npx -y package`) or the JSON config from its guide, as it is (`mcpServers` included). The key, if needed, has its own field: for an address it becomes the `Authorization` header (with `Bearer` in front), for a command the variable you name. Keys written inside the JSON also end up in `.env`, never in the config. You can also write them by hand under `connettori` in `.jarvis/config.yaml`. Keys are written as `${NAME}` and Jarvis reads them from `.env` only when it starts the agent:
  ```yaml
  connettori:
    - nome: notion
      comando: npx
      argomenti: [-y, "@notionhq/notion-mcp-server"]
      ambiente: { NOTION_TOKEN: "${NOTION_TOKEN}" }
    - nome: casa
      url: http://homeassistant.local:8123/api/mcp
      intestazioni: { Authorization: "Bearer ${HASS_TOKEN}" }
  ```
- Connectors with a `url` work with agents that accept MCP over HTTP (Claude does; if an agent does not, the log says so); those with a `comando` (command) work with all of them. The `npx` ones need [Node.js](https://nodejs.org).
- If you use Claude Code, the MCP servers, skills and plugins you already set up for Claude Code also work inside Jarvis.

### From your phone

You can also use Jarvis from Telegram when you are away from the computer: write or send a voice note, it does the work here with your agent and answers in writing.

1. On Telegram, message @BotFather, send `/newbot` and copy the token it gives you.
2. In the settings, under Telefono, paste the token: a six digit code appears.
3. Open the chat with your bot and send the code. From then on the bot only answers you; everyone else is ignored.

Voice notes are transcribed on your computer by the listening model (it needs `ffmpeg`, on a Mac `brew install ffmpeg`). Photos and files you send go to `telefono/` in the working folder, and your location reaches the agent as coordinates. With "Permessi e annunci sul telefono" on, permission questions also arrive there (answer sì, no or sempre, you have ten minutes), and so do finished jobs from workers and teams and your schedule items. `/stop` stops the current job. If you send a voice note, the answer comes in writing and then also as a voice note in Jarvis's voice (you can turn this off in the settings). No open ports: Jarvis asks Telegram for new messages itself.

### Jarvis keys

Only for Jarvis's own services and for connectors, never for the agents: the agent keys (`ANTHROPIC_*`, `OPENAI_API_KEY`, `CODEX_API_KEY`, `XAI_API_KEY`) cannot be used. For ElevenLabs, put `ELEVENLABS_API_KEY` in the `.env` file in the app data folder, or in the environment.

## Structure

```
server/             Bun + TypeScript, on 127.0.0.1:7777
  orecchie/         microphone, voice detection + Cohere Transcribe or Whisper (sherpa-onnx), name recognition
  voce/             voice engines (system, Kokoro, Supertonic, Qwen, ElevenLabs), streaming sentences, speaker
  direttore.ts      from what was heard to the agent and back: states, voice, permissions, local commands
  acp.ts            ACP client; agenti.ts: commands and cleaned environment
  operai.ts         background agents in progetti/<name>
  mcp-jarvis.ts     local MCP for the agent: workers, memory, usage, teams, board, browser
  benvenuto.ts      guided setup
web/                HUD, board, settings and guided setup
app/                Tauri v2 shell: icon, shortcut, windows, server start
modello-workspace/  copied into the working folder on the first run
```

The code and its comments are in Italian. For development, `bun test` runs the tests (including the spoken command battery at text level; `bun run test:parlato <models folder>` runs it with real audio, a synthetic voice and noise) and `bun run typecheck` checks the types. The project rules are in `CLAUDE.md` (same as `AGENTS.md`).

## What's new

### v0.0.1, December 9, 2026

The first version with ready-made packages for macOS, Linux and Windows. On top of what Jarvis already did (voice, board, workers, teams, schedule, memory, connectors), this brings:

**Listening and voice**

- Cohere Transcribe Nano is the new recommended listening model: in our Italian tests it makes fewer mistakes than Whisper turbo (96% of commands right against 92%), takes about 0.2 s per sentence and does not invent text over silence. Cohere 2B in the Best profile.
- Faster listening: the transcriber starts during the pause and uses more processor cores. From the end of the sentence to the text, 1.3 to 1.7 s, down from 2.2.
- The name is found even when the transcriber drops it, gets it wrong ("Cervis") or glues it to the next word ("Jarvischiudi").
- With people talking in the room it works much less: speech without the name is cut early, and of long speech only the end is checked.
- Interruptions: talk over it and it pauses; "continua", "aspetta", "basta".
- Times, dates, numbers, percentages, currencies, units and file names are read out as words.
- Subtitles aligned with the real voice, Qwen included while it speaks.
- Changing voice applies at once, with no old sentences said afterwards.
- On the first call after a few hours, a greeting for the time of day with your next item for today.

**Full screen and board**

- New widgets: graph, animated headquarters, pictures from the web, videos, galleries, the live browser you can use with a click, and sites from the working folder shown as they are.
- During a turn, new widgets appear one per sentence.
- "Mostrami la memoria" and "mostrami gli operai": memory as a graph, and every worker and member with a sphere of points that changes shape with what it does.
- The "Al lavoro" box: whoever is working stays in view, even with a full board.
- "Fai il punto": the day, tomorrow's schedule and the teams in a few sentences.
- A microphone button at the top left.
- Smoother HUD, and three new resting shapes: brain, lattice, ribbon.

**Browser**

- Browser control is an optional 3 MB component, downloaded only if you choose it, at a pinned version and checked against the hash published by npm.
- From full screen Jarvis moves to the box at the top right with Chrome in front, and goes back to full screen when the job is done.
- Anti-bot checks are handed to you instead of silently switching source.
- Jarvis's own tools no longer ask for permission.

**Agents and teams**

- Teams have a shared goal.
- Workers and members say what they are doing, and Jarvis shows it.
- Agents are found wherever they are installed, also when Jarvis is opened from Finder.
- Agents never work in the root of a drive (this mattered on Windows).

**Phone**

- Jarvis from Telegram: text, voice messages, photos, location; permissions and announcements arrive there too.
- A voice message gets a voice message back, in Jarvis's voice.

**Settings and guided setup**

- Clearer settings: real logos, explanations, listening models as tabs.
- Any MCP server can be added from the settings: address, command or the JSON from its guide; the key goes into the private `.env`.
- How to connect an agent, step by step, for every system.
- The name can be chosen even when said quickly or misheard.

**Packages**

- Packages for macOS (Apple Silicon and Intel), Linux (`.deb`, `.rpm`, `.AppImage`) and Windows (`.exe`, `.msi`) in the [Releases](https://github.com/castedev-oss/jarvis/releases), with a guide to install them.
- On Apple Silicon Macs the app is signed and notarized by Apple: it opens with a double click.
- Errors that stop Jarvis at startup end up in the log (`jarvis.log`).

## License

Jarvis's code is under the [PolyForm Shield 1.0.0](LICENSE) license.

- **You can:** use it, study it, change it and share it freely, also in your own work and in your company's workflows (orders, messages, invoices).
- **You cannot:** provide a product that competes with it. That means reselling it, offering it as a service or distributing it as an alternative to Jarvis, even for free.
- If you share the code, changed or not, pass on the license and its notices. For other uses you can ask for a separate license.

The libraries and models Jarvis uses or downloads keep their own licenses. The full list is in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).

Jarvis is not affiliated with Anthropic, OpenAI, xAI, OpenCode or anyone else: their names only say which agent you use. No movie artwork, no voices cloned from real people.
