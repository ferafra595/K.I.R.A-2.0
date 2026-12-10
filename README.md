# Jarvis

**Italiano** | [English](README.en.md)

**Versione 0.0.1** (prima versione di prova) | [Scarica](https://github.com/castedev-oss/jarvis/releases) | [Novità](#novità)

Un assistente vocale con un HUD a particelle, che gira sul tuo computer. Gli parli ("Jarvis, ..."), lui passa la richiesta all'agente AI che hai già (Claude Code, Codex, Grok o OpenCode) e ti risponde a voce mentre la risposta arriva. I lavori lunghi li affida a un operaio in background e ti avvisa quando ha finito. Numeri, tabelle e grafici li mette su una lavagna a schermo intero.

Usa l'abbonamento che hai già: Jarvis si collega agli agenti con l'[Agent Client Protocol](https://agentclientprotocol.com) e avvia solo i loro CLI ufficiali, con il login che hai già fatto. Non legge e non tocca mai i loro token o le loro credenziali. Prima di avviare un agente toglie le chiavi di API dall'ambiente, così non paghi a consumo per sbaglio.

Ascolto e voce girano in locale: la tua voce non lascia il computer. All'agente arriva solo il testo, come quando scrivi.

### Per partire

1. Scarica il pacchetto del tuo sistema dalle [Release](https://github.com/castedev-oss/jarvis/releases) e installalo ([come si fa](#pacchetti-pronti)).
2. Installa un agente e fai il login, una volta ([Collegare un agente](#collegare-un-agente)).
3. Apri Jarvis: la configurazione guidata fa il resto. Poi prova: "Jarvis, che ore sono?".

## Su quali sistemi gira

| Sistema | Stato | Note |
|---|---|---|
| macOS, Apple Silicon | provato | app firmata e notarizzata; cancellazione dell'eco del sistema, quindi niente cuffie; tutte le voci, Qwen compreso |
| macOS, Intel | dovrebbe andare | profilo Leggero consigliato; Qwen è troppo lento |
| Linux x64 | da provare | il codice c'è, ma nessuno l'ha ancora provato; meglio le cuffie (niente cancellazione dell'eco); Qwen in tempo reale solo con una scheda NVIDIA |
| Windows 10 o 11, x64 | da provare | come Linux |

Non c'è Linux ARM: le librerie del microfono e dell'altoparlante (PvRecorder, PvSpeaker) non lo hanno.

### Cosa serve al computer

- **Memoria:** almeno 8 GB; 16 GB se vuoi la voce Qwen.
- **Spazio:** da 300 MB a 6 GB, a seconda del profilo:

  | Profilo | Ascolto | Voce | Da scaricare |
  |---|---|---|---|
  | Leggero | Whisper base | Supertonic | circa 300 MB |
  | Equilibrato | Cohere Transcribe Nano | Kokoro | circa 1 GB |
  | Il migliore | Cohere Transcribe 2B | Qwen, o Kokoro dove Qwen è lento | da 2 a 5,6 GB |

  La prima volta, Qwen installa anche un suo Python: circa 650 MB sul Mac, 2,6 GB altrove.
- **Microfono e altoparlanti.** Su Linux e Windows meglio le cuffie: senza, Jarvis può sentire la propria voce.
- **Un agente installato, con il login già fatto:** Claude Code, Codex, OpenCode o Grok. Come si fa, passo per passo, in [Collegare un agente](#collegare-un-agente).
- **Internet** per l'agente e per scaricare i modelli la prima volta. Ascolto e voce poi funzionano senza.
- **Google Chrome**, solo se vuoi che Jarvis navighi sul web per te. Serve anche il "Controllo del browser" (3 MB, facoltativo), che si sceglie nella configurazione guidata o si scarica dopo dalle Impostazioni, in Modelli.

## Installazione

### Pacchetti pronti

Si scaricano dalle [Release](https://github.com/castedev-oss/jarvis/releases) del repo: apri l'ultima, scendi ad "Assets" e prendi il file del tuo sistema.

| Sistema | File da scaricare |
|---|---|
| Mac con Apple Silicon (M1, M2, M3, M4...) | `Jarvis_<versione>_aarch64.dmg` |
| Mac con Intel | `Jarvis_<versione>_x64.dmg` |
| Linux x64, Debian e Ubuntu | `Jarvis_<versione>_amd64.deb` |
| Linux x64, Fedora | `Jarvis-<versione>-1.x86_64.rpm` |
| Linux x64, tutte le altre | `Jarvis_<versione>_amd64.AppImage` |
| Windows x64 | `Jarvis_<versione>_x64-setup.exe` (o il `.msi`) |

Non sai che Mac hai? Menu Apple, "Informazioni su questo Mac": alla voce "Chip" c'è Apple M qualcosa, alla voce "Processore" c'è Intel.

Il dmg per Mac con Apple Silicon è firmato e notarizzato da Apple: si apre come qualunque app. Gli altri pacchetti non sono firmati, quindi la prima volta il sistema chiede conferma.

**macOS**

1. Apri il `.dmg` e trascina Jarvis nella cartella Applicazioni.
2. Apri Jarvis da Applicazioni. Con Apple Silicon si apre e basta: salta al passo 4. Con un Mac Intel macOS dice che non può verificare lo sviluppatore: premi "Fine" (o "OK").
3. Impostazioni di Sistema, "Privacy e sicurezza": in fondo c'è "Jarvis è stato bloccato"; premi "Apri comunque" e conferma con la password del Mac.
4. Da lì in poi si apre normalmente. Al primo avvio chiede il microfono: serve per sentirti.

Se preferisci il Terminale, al posto dei passi 2 e 3: `xattr -dr com.apple.quarantine /Applications/Jarvis.app`. Lo stesso comando serve se macOS dice che Jarvis "è danneggiato" (succedeva con i primi dmg della v0.0.1): premi "Annulla", non cestinarlo, lancia il comando e riaprilo.

**Linux**

- `.deb`: `sudo apt install ./Jarvis_<versione>_amd64.deb`, poi Jarvis è tra le applicazioni.
- `.rpm`: `sudo dnf install ./Jarvis-<versione>-1.x86_64.rpm`.
- `.AppImage`: `chmod +x Jarvis_<versione>_amd64.AppImage`, poi `./Jarvis_<versione>_amd64.AppImage`.
- Per la voce del sistema installa anche `espeak-ng` (`sudo apt install espeak-ng`).

**Windows**

1. Lancia `Jarvis_<versione>_x64-setup.exe`.
2. Se compare "Windows ha protetto il PC", premi "Ulteriori informazioni", poi "Esegui comunque".
3. Segui l'installazione; Jarvis finisce nel menu Start.

Dopo l'installazione si apre la configurazione guidata: vedi [Primo avvio](#primo-avvio).

Per chi pubblica: i pacchetti li fa il workflow "Pacchetti" di GitHub Actions (`.github/workflows/pacchetti.yml`), ogni sistema sul suo computer. Un tag `v*` (`git tag v0.0.2 && git push origin v0.0.2`) li fa tutti e li mette nella Release di quel tag, senza sostituire i file che ci sono già (così il dmg firmato e notarizzato a mano resta quello). Per firmarlo: un certificato "Developer ID Application" nel portachiavi e un profilo `xcrun notarytool store-credentials jarvis-notarizza`; `bun run app:build` li trova da solo, firma, notarizza e attacca il biglietto (`app/scripts/dmg.ts`), poi `gh release upload <tag> <dmg> --clobber`; lanciato a mano restano solo tra gli artifact della corsa.

### Dal codice

Serve:

- [Bun](https://bun.sh) 1.3 o più recente;
- [Rust](https://rustup.rs) stabile;
- i prerequisiti di [Tauri v2](https://v2.tauri.app/start/prerequisites/) per il tuo sistema, descritti qui sotto.

```sh
git clone https://github.com/castedev-oss/jarvis.git
cd jarvis
bun install
```

#### macOS

1. Installa gli strumenti di Xcode: `xcode-select --install`. Servono anche per il pezzo in Swift che usa la cancellazione dell'eco.
2. Compila e apri l'app:
   ```sh
   bun run app:build
   open app/src-tauri/target/release/bundle/macos/Jarvis.app
   ```
   Oppure lanciala senza fare il pacchetto: `bun run app`.
3. La prima volta macOS chiede il permesso per il microfono. Se l'app non ti sente, controlla in Impostazioni di Sistema, Privacy e sicurezza, Microfono. L'app compilata in casa non è firmata, quindi dopo ogni nuova compilazione il permesso va riattivato.

#### Linux

1. Pacchetti di sistema (Debian e Ubuntu; per le altre distribuzioni guarda la pagina di Tauri):
   ```sh
   sudo apt install build-essential curl wget file libwebkit2gtk-4.1-dev libxdo-dev libssl-dev \
     libayatana-appindicator3-dev librsvg2-dev espeak-ng
   ```
   `espeak-ng` serve per la voce del sistema, quella che non va scaricata.
2. Lancia l'app: `bun run app`. Oppure fai un pacchetto:
   ```sh
   bun run --cwd app tauri build --bundles deb      # oppure appimage
   ```

#### Windows

1. Installa i [Build Tools di Visual Studio](https://visualstudio.microsoft.com/visual-cpp-build-tools/) con "Sviluppo di applicazioni desktop con C++". Ti serve anche WebView2, che su Windows 11 c'è già.
2. Lancia l'app: `bun run app`. Oppure fai l'installatore:
   ```sh
   bun run --cwd app tauri build --bundles nsis
   ```

#### Senza l'app

`bun run dev` avvia solo il server e l'HUD su http://127.0.0.1:7777. La pagina ha anche una casella per scrivere i comandi. Va bene per provare Jarvis o per lavorarci sopra.

## Primo avvio

Si apre la configurazione guidata. Jarvis:

1. controlla quali agenti hai e se hai fatto il login. Se manca qualcosa, clicca l'agente: ti mostra i comandi da copiare nel Terminale, uno per passo (vedi [Collegare un agente](#collegare-un-agente));
2. ti fa ascoltare le voci per sceglierne una;
3. propone un profilo adatto al tuo computer (Equilibrato, Il migliore, Leggero, Tutto in locale), o ti lascia scegliere l'ascolto;
4. ti mostra cosa va scaricato e quanto pesa. Scarica solo quando premi "Scarica": da solo non scarica mai niente;
5. prova il microfono;
6. ti chiede che nome dargli, anche a voce ("chiamami Friday").

Puoi rifare la configurazione dalle Impostazioni. Lì ogni sezione dice in cima a cosa serve, le parole tecniche (modello, permessi, operai, connettori) hanno un "?" con la spiegazione, e accanto a ogni scelta c'è il logo del servizio: l'agente, il motore della voce, Whisper, i connettori, Telegram.

## Collegare un agente

Jarvis non ha un cervello suo: passa quello che dici a un agente AI che usi già, con il tuo abbonamento. Ne basta uno. Jarvis non installa niente e non legge le tue credenziali: i passi qui sotto li fai tu, una volta, e poi nella configurazione guidata premi "ricontrolla".

Dove si scrivono i comandi:

- **macOS:** apri il Terminale (Cmd + Spazio, scrivi "Terminale", Invio).
- **Windows:** apri PowerShell (tasto Windows, scrivi "PowerShell", Invio).
- **Linux:** apri il terminale della tua distribuzione.

Incolla il comando, premi Invio e aspetta che finisca. Dopo un'installazione chiudi e riapri il terminale, così il comando nuovo si trova.

### Claude Code

Serve un abbonamento Claude Pro o Max. È l'agente più provato con Jarvis.

1. Installa [Node.js](https://nodejs.org), la versione LTS, se non ce l'hai (`node -v` nel terminale risponde con un numero). Jarvis parla con Claude attraverso un piccolo adattatore che gira con Node.
2. Installa Claude Code:
   - macOS e Linux: `curl -fsSL https://claude.ai/install.sh | bash`
   - Windows (PowerShell): `irm https://claude.ai/install.ps1 | iex`
3. Scrivi `claude` e premi Invio. La prima volta si apre il browser: entra con il tuo account Claude e torna al terminale.
4. Quando vedi il prompt di Claude, scrivi `/exit`.
5. Nella configurazione guidata di Jarvis premi "ricontrolla": Claude diventa "pronto".

Guida ufficiale: [code.claude.com/docs/en/setup](https://code.claude.com/docs/en/setup).

### Codex

Serve un abbonamento ChatGPT (Plus, Pro o Team). Jarvis rende la sua cartella di lavoro un repo git, perché Codex lavora così.

1. Installa Codex:
   - macOS: `brew install --cask codex` (con [Homebrew](https://brew.sh)), oppure `npm install -g @openai/codex`
   - Linux e Windows: `npm install -g @openai/codex`

   In ogni caso serve [Node.js](https://nodejs.org), la versione LTS: anche Codex passa da un adattatore che gira con Node.
2. Scrivi `codex login` e premi Invio: si apre il browser, scegli "Sign in with ChatGPT" ed entra con il tuo account.
3. Nella configurazione guidata premi "ricontrolla".

Guida ufficiale: [github.com/openai/codex](https://github.com/openai/codex).

### OpenCode

Non serve un abbonamento: OpenCode ha modelli gratuiti (OpenCode Zen) e usa anche i modelli che fai girare in locale con Ollama.

1. Installa OpenCode:
   - macOS e Linux: `curl -fsSL https://opencode.ai/install | bash`
   - Windows: `npm install -g opencode-ai` (serve [Node.js](https://nodejs.org))
2. Scrivi `opencode auth login` e scegli il fornitore (OpenCode Zen per i modelli gratuiti).
3. Facoltativo, per lavorare tutto in locale: installa [Ollama](https://ollama.com), scarica un modello (`ollama pull qwen3:8b`) e lascialo acceso. Jarvis lo passa a OpenCode da solo.
4. Nella configurazione guidata premi "ricontrolla".

Guida ufficiale: [opencode.ai/docs](https://opencode.ai/docs).

### Grok

Serve un abbonamento SuperGrok. Il CLI di xAI è ancora in beta.

1. Installa il CLI `grok`:
   - macOS e Linux: `curl -fsSL https://x.ai/cli/install.sh | bash`
   - Windows (PowerShell): `irm https://x.ai/cli/install.ps1 | iex`
2. Scrivi `grok login` e premi Invio: si apre il browser, entra con il tuo account.
3. Nella configurazione guidata premi "ricontrolla".

Guida ufficiale: [docs.x.ai/build/overview](https://docs.x.ai/build/overview).

### Se non diventa "pronto"

- **"non installato":** il comando non si trova. Chiudi e riapri il terminale e prova a scrivere il nome dell'agente (`claude`, `codex`, `opencode`, `grok`). Se lì parte, premi "ricontrolla": Jarvis cerca i comandi come fa il tuo terminale, dovunque li abbia messi l'installazione (nvm, Homebrew, npm, gli installatori ufficiali...). Se non parte nemmeno lì, l'installazione non è finita: rifalla.
- **"serve il login":** rifai il passo del login.
- **"non risponde":** aggiorna l'agente rifacendo il comando di installazione, poi "ricontrolla".
- Le chiavi di API nell'ambiente (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`...) Jarvis le toglie prima di avviare l'agente: paghi solo l'abbonamento.

## Come si usa

### Chiamarlo e fermarlo

- **"Jarvis"** da solo: ascolta per qualche secondo senza bisogno del nome; se resti in silenzio risponde "Sì, signore?" (o come vuole la personalità). La prima volta dopo qualche ora ti saluta secondo l'ora ("Buon pomeriggio, signore") e ti ricorda il prossimo impegno di oggi, se l'agenda ne ha uno.
- **"Jarvis, ..."** con il comando nella stessa frase.
- **⌥Spazio:** come dire il nome. Mentre parla o lavora, lo ferma.
- **Interromperlo:** parlagli sopra. Su macOS (con la cancellazione dell'eco) dopo mezzo secondo di voce si mette in pausa e ti ascolta:
  - "continua", "ok", "scusa" o niente: riprende dalla frase dove si era fermato;
  - "aspetta": resta zitto finché non dici "continua" (intanto puoi parlare con qualcun altro);
  - "basta": si ferma;
  - qualsiasi altra frase è un comando nuovo.

  Ovunque, mentre parla, "stop", "basta", "smetti", "fermo", "aspetta" lo fermano anche senza il nome.
- **Altri comandi che fa da solo:** "stop" (si ferma e la conversazione finisce, poi serve di nuovo il nome), "chiuditi" o "vai via" (tace e sparisce), "schermo intero", "riduciti", "nasconditi", "apri le impostazioni", "spegni il microfono", "nuova conversazione", "chiudi il browser".
- **Eco:** su Mac Jarvis non si sente da solo, perché il microfono usa la cancellazione dell'eco del sistema, come nelle chiamate. Su Windows e Linux per ora meglio le cuffie.

### Schermo intero

- Si apre dal menu della barra (Schermo intero) o con "Jarvis, schermo intero"; Esc o "riduciti" per uscire. Con Aspetto "schermo intero" nelle Impostazioni si apre così a ogni comando.
- Con più schermi, in Impostazioni, Aspetto, Schermo scegli dove compare Jarvis (overlay, schermo intero e browser); di base è quello dove sta il puntatore.
- In alto la barra di stato: cervello, batteria, microfono, consumi e, se scrivi una città nelle Impostazioni, il meteo da Open-Meteo. In alto a sinistra un pulsante spegne e riaccende il microfono.
- A sinistra squadre e operai con i passi del loro piano, a destra la conversazione e le attività. Quando la lavagna è piena i pannelli si nascondono, ma chi sta lavorando resta nel riquadro "Al lavoro" in alto a sinistra: stato, passo di adesso, passi fatti e da quanto tempo.

### La lavagna

- Chiedi numeri, confronti o grafici ("mettimelo in un grafico") e Jarvis li mostra a schermo intero: grafici, tabelle, note, liste di cose da fare che si spuntano man mano, cronologie, barre di avanzamento e timer che scorrono da soli, grafi di cose collegate, immagini, video e gallerie (per esempio le ads trovate sul web, fotografate com'erano, con la fonte sotto; un clic le apre in grande), file e siti della cartella di lavoro, e composizioni libere in html.
- Mentre Jarvis spiega i pannelli compaiono uno per frase, come dati che si accumulano.
- **"Mostrami la memoria":** la sfera diventa un cervello, e sulla lavagna ci sono i numeri (ricordi, procedure, giorni di diario), il grafo dei file come nuvole di punti collegate dalle parole che hanno in comune, e l'ultimo ricordo.
- **"Mostrami gli operai"** (o "le squadre", "gli agenti", "il quartier generale", "come sta lavorando la squadra"): Jarvis al centro e intorno ogni operaio e membro delle squadre con una piccola sfera di punti che cambia forma con quello che sta facendo: ragiona, cerca (una lente), lancia comandi (un terminale), scrive file (un documento), naviga (un globo), aspetta il tuo permesso (un "?"), si è fermato (rossa). Sotto, il piano di ogni operaio passo per passo. La vista segue il lavoro dal vivo.
- **"Fai il punto"** (o "riepilogo della giornata", "com'è andata oggi"): in poche frasi cosa si è fatto oggi, cosa c'è domani in agenda e chi delle squadre sta lavorando. Va bene anche come abitudine: "ogni mattina alle otto fai il punto".
- "Togli" o "pulisci lo schermo" per tornare alla sfera.

### Lavori lunghi: operai e squadre

- **Operai:** per un lavoro lungo ("fammi un sito per la pizzeria") Jarvis fa partire un operaio, un altro agente che lavora in background in `progetti/<nome>` con il suo piano a passi. Tu intanto continui a parlare con Jarvis, che ti avvisa quando l'operaio ha finito.
- **Squadre:** "crea un team vendite: uno controlla le mie ads, uno scrive i post". I membri restano, ognuno con il suo ruolo, la sua memoria e la sua finestra di Chrome, e lavorano in parallelo; puoi dare alla squadra un obiettivo comune. "Chiedi a quello delle ads com'è andata la settimana". Possono passarsi il lavoro.
- Quanti lavorano insieme, operai e membri, si sceglie nelle Impostazioni.

### Web

- "Jarvis, vai su ... e trovami ...". Jarvis usa un suo Chrome, separato dal tuo: serve Google Chrome installato, più il controllo del browser (3 MB, dalla configurazione guidata o dalle Impostazioni, in Modelli).
- Se gliel'hai chiesto tu al computer, Chrome si apre nella sua finestra, con il cursore di Jarvis. Se Jarvis era a schermo intero passa al riquadro in alto a destra, così vedi tutti e due; a fine lavoro la finestra si chiude e Jarvis torna a schermo intero. La finestra resta aperta quando servi tu: un accesso, un controllo anti-robot, o se dici "fammi vedere".
- Quando lavora per conto suo (dal telefono, da un'abitudine, i membri delle squadre e gli operai) resta dietro le quinte, senza finestre. A schermo intero la pagina sta sulla lavagna, dal vivo: un clic sulla pagina e la usi tu (clicchi, scorri, scrivi), un clic fuori e la lasci.
- Vede le pagine come un agente con Claude in Chrome: la struttura della pagina e la foto di quello che c'è sullo schermo, e clicca, scrive, scorre, preme tasti e sceglie dai menu. Ogni agente ha la sua finestra con le sue schede, così lavorano insieme senza togliersi le pagine.
- Non scrive mai password: l'accesso lo fai tu nella finestra, una volta, e resta anche dopo aver chiuso il browser o Jarvis. Non aggira mai i controlli anti-robot: te li passa e aspetta.
- Nella modalità senza domande chiede solo prima di pagare; nelle altre anche prima di inviare, confermare o scaricare. Per contattare un negozio usa il sito del negozio, la tua posta o WhatsApp Web nella sua finestra.

### Vedere, ricordare, programmare

- **Vedere:** "cosa vedi sullo schermo?", "leggimi questo errore", "riassumi quello che ho copiato". Jarvis fa una foto dello schermo principale o legge gli appunti quando glielo chiedi (se l'agente ci prova per conto suo, fuori dalla modalità senza domande prima ti chiede). Per un testo selezionato, copialo prima. Su macOS la prima volta serve il permesso Registrazione dello schermo (Impostazioni di Sistema, Privacy e sicurezza); su Linux serve uno tra `grim`, `gnome-screenshot`, `spectacle`, ImageMagick o `scrot`, e per gli appunti `wl-paste`, `xclip` o `xsel`.
- **Memoria:** "ricordati che..." salva un fatto in `memoria/`. Prima di ogni comando Jarvis passa all'agente i ricordi e le procedure che c'entrano, così non devi ripeterli. Tiene anche un diario delle conversazioni (30 giorni, in `.jarvis/diario/`): "cosa abbiamo fatto ieri?".
- **"Ricordati come si fa":** dopo un lavoro riuscito Jarvis si segna i passi in `procedure/` e la volta dopo lo rifà uguale, con qualsiasi agente (con Claude diventa anche una skill). "Togli la procedura ..." la archivia.
- **Abitudini e promemoria:** "ogni sera alle sette riassumimi la giornata", "ricordami alle cinque di chiamare il dentista", "il lunedì alle nove controlla le mie campagne". Un promemoria lo dice e basta, un lavoro lo passa all'agente e ti dice il risultato. Se sta già parlando o lavorando aspetta; quello che è passato da più di mezz'ora mentre il computer dormiva salta. "Cosa c'è in agenda?", "togli la palestra". Anche a intervalli e per un membro di una squadra: "ogni 10 minuti, dalle 9 alle 19 nei giorni feriali, Ada controlla i messaggi WhatsApp"; se non c'è niente di nuovo, Jarvis non dice niente.
- **"Aprimelo nel Finder":** apre il Finder con il file selezionato (solo file della cartella di lavoro).
- **Consumi:** "quanto ho consumato oggi?". Per Claude e Codex Jarvis sa quanta parte dell'abbonamento hai usato (finestra di 5 ore e settimana) e quando si azzera; per tutti conta token e costo ai prezzi delle API.

### Come parla e quanto fa da solo

- **Personalità:** in Impostazioni, Generale scegli come parla: Maggiordomo (elegante, la chiama signore), Risposte brevi, Spiega tutto (come un insegnante), Cavernicolo ("Muro Berlino cadere 1989"), Amico, oppure La mia, dove scrivi tu come deve parlare. Vale dal comando dopo e cambia anche le frasi che Jarvis dice da solo.
- **Permessi:** ogni agente parte con la sua modalità predefinita (Claude: Auto, Codex: Auto review, OpenCode: chiede i comandi rischiosi). Nelle Impostazioni, alla voce Permessi, scegli tra le modalità che l'agente offre, e il cambio vale subito, anche a metà di un lavoro. Nelle modalità senza domande (per esempio Bypass permissions per Claude o accesso completo per Codex) gli agenti fanno siti e progetti, lanciano comandi, compilano moduli e mandano messaggi senza chiedere; Jarvis chiede a voce solo prima di spendere soldi. Nelle altre le richieste dell'agente diventano domande a voce: rispondi sì, no o sempre. Gli strumenti di Jarvis stesso (guardare una pagina, mettere un grafico) non chiedono mai.

## Impostazioni

Si aprono dal menu della barra, alla voce Impostazioni, oppure su http://127.0.0.1:7777/impostazioni.

- **Voce.** Ci sono cinque motori:
  - la voce del sistema operativo, che non va scaricata;
  - Kokoro, naturale e veloce;
  - Supertonic, leggera e rapidissima anche sui computer meno recenti;
  - Qwen, la più espressiva: le voci pronte, più il Maggiordomo e l'Assistente;
  - ElevenLabs, che richiede una tua chiave.

  Kokoro, Supertonic e Qwen si ascoltano prima di scaricarli. La velocità va da 0,7 a 1,5. Ore, date, numeri, percentuali, euro, unità di misura, abbreviazioni e nomi dei file si dicono a parole ("alle dieci e trenta", "dodici virgola cinque per cento"), mentre i sottotitoli mostrano il testo com'è.
- **Ascolto.** Cohere Transcribe Nano (consigliato), Cohere Transcribe 2B, o Whisper tiny, base, small e turbo. Nelle nostre prove in italiano il Nano sbaglia meno di Whisper turbo, anche con il rumore e detto di corsa, ci mette circa un quinto del tempo e non inventa frasi sul silenzio; Whisper serve per le lingue che Cohere non ha (Cohere ne fa 14, italiano e inglese compresi). Puoi regolare anche la pausa prima della risposta (1,2 s di partenza), cioè quanto silenzio chiude una frase. Il trascrittore comincia già durante la pausa, così il testo è pronto quasi subito.
- **Modelli.** L'elenco con le dimensioni. Si scaricano solo con un clic.
- **Nome.** Come si chiama Jarvis. Si può cambiare anche a voce, la prima volta. Il nome nuovo finisce anche nelle istruzioni della cartella di lavoro.
- **Agente.** Il cervello (Claude, Codex, Grok, OpenCode), il suo modello e quanti agenti lavorano insieme.
- **Aspetto dell'HUD.** I colori degli stati e la forma a riposo: la sfera, un cervello, un reticolo, un nastro, o un tuo logo SVG o PNG della cartella di lavoro, fatto di punti. Puoi scegliere quanti punti e se mostrare i pannelli a schermo intero.
- **Connettori.** Servizi che Jarvis usa per te con qualsiasi agente: GitHub, Notion, Home Assistant, Brave Search, Context7, con un clic. Vedi sotto.
- **Consumi.** Abbonamento, token e costo per giorno e per agente.

### Cervelli

| | Login | Note |
|---|---|---|
| Claude | `claude` (abbonamento Pro o Max) | consigliato |
| Codex | `codex login` (ChatGPT) | la cartella di lavoro diventa un repo git |
| Grok | `grok login` | serve il CLI `grok` |
| OpenCode | `opencode auth login` | i suoi modelli (OpenCode Zen, anche gratuiti) o Ollama in locale: installa Ollama, scarica un modello (`ollama pull qwen3:8b`) e Jarvis lo passa a OpenCode da solo; mai l'abbonamento Claude. Di base i comandi rischiosi nel terminale chiedono il permesso a voce |

Tutto finisce in `.jarvis/config.yaml` nella cartella di lavoro, che si può anche modificare a mano.

### Cartella di lavoro

Gli agenti lavorano solo lì, mai nella home. Di default è `~/jarvis-workspace`; per cambiarla scrivi il percorso nel file `cartella` dei dati dell'app (macOS `~/Library/Application Support/jarvis/`, Windows `%APPDATA%\jarvis\`, Linux `~/.config/jarvis/`) oppure usa la variabile `JARVIS_CARTELLA`.

Dentro: `CLAUDE.md`/`AGENTS.md` (istruzioni dell'agente), `memoria/` (un fatto per file), `procedure/` (come si fanno i lavori che tornano), `progetti/` (il lavoro degli operai), `.jarvis/` (config, sessioni, modelli).

### Connettori

Un connettore è un server [MCP](https://modelcontextprotocol.io) che dà a Jarvis nuovi strumenti: leggere le issue su GitHub, scrivere in Notion, accendere le luci con Home Assistant. Jarvis lo passa al capo, agli operai e alle squadre, con qualsiasi agente.

- Nelle Impostazioni, sezione Connettori, scegli dal catalogo e premi "Aggiungi". Se serve una chiave, la scrivi lì: finisce nel file `.env` dei dati dell'app, fuori dalla cartella di lavoro, e non viene più mostrata.
- Prima di cambiare qualcosa con un connettore (creare, cancellare, inviare, accendere) Jarvis ti chiede conferma a voce.
- Qualsiasi altro server MCP si aggiunge nella stessa sezione, sotto "Un altro server MCP": un nome, poi l'indirizzo (`https://.../mcp`), il comando che lo avvia (`npx -y pacchetto`) o la configurazione JSON della sua guida, così com'è (anche con `mcpServers`). La chiave, se serve, va nel suo campo: per un indirizzo diventa l'intestazione `Authorization` (con `Bearer` davanti), per un comando la variabile che scrivi tu. Anche le chiavi scritte nel JSON finiscono nel `.env`, mai nella config. Si possono scrivere anche a mano in `connettori` dentro `.jarvis/config.yaml`. Le chiavi si scrivono come `${NOME}` e Jarvis le prende dal `.env` solo quando avvia l'agente:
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
- I connettori via `url` funzionano con gli agenti che accettano MCP via HTTP (Claude sì; se un agente non li accetta, il registro lo dice); quelli con `comando` con tutti. Per quelli con `npx` serve [Node.js](https://nodejs.org).
- Se usi Claude Code, anche i server MCP, le skill e i plugin che hai già configurato per Claude Code valgono dentro Jarvis.

### Dal telefono

Jarvis si usa anche da Telegram, quando non sei al computer: scrivi o mandi un vocale, lui fa il lavoro qui con il tuo agente e ti risponde per iscritto.

1. Su Telegram scrivi a @BotFather, manda `/newbot` e copia il token che ti dà.
2. In Impostazioni, Telefono, incolla il token: compare un codice di sei cifre.
3. Apri la chat col tuo bot e scrivi il codice. Da quel momento il bot risponde solo a te; gli altri vengono ignorati.

I vocali li trascrive sul computer il modello dell'ascolto (serve `ffmpeg`, su Mac `brew install ffmpeg`). Foto e file che mandi finiscono in `telefono/` nella cartella di lavoro, la posizione arriva all'agente come coordinate. Se è acceso "Permessi e annunci sul telefono", le domande di permesso arrivano anche lì (rispondi sì, no o sempre, hai dieci minuti) e così i lavori finiti degli operai e delle squadre e le abitudini dell'agenda. `/stop` ferma il lavoro in corso. Se mandi un vocale, la risposta arriva scritta e poi anche come vocale con la voce di Jarvis (si spegne nelle Impostazioni). Nessuna porta aperta: Jarvis chiede lui a Telegram se ci sono messaggi nuovi.

### Chiavi di Jarvis

Solo per servizi di Jarvis e per i connettori, mai per gli agenti: le chiavi degli agenti (`ANTHROPIC_*`, `OPENAI_API_KEY`, `CODEX_API_KEY`, `XAI_API_KEY`) non si possono usare. ElevenLabs: `ELEVENLABS_API_KEY` nel file `.env` della cartella dei dati dell'app, o nell'ambiente.

## Struttura

```
server/             Bun + TypeScript, su 127.0.0.1:7777
  orecchie/         microfono, rilevamento della voce + Cohere Transcribe o Whisper (sherpa-onnx), riconoscimento del nome
  voce/             motori di voce (sistema, Kokoro, Supertonic, Qwen, ElevenLabs), frasi in streaming, altoparlante
  direttore.ts      dal sentito all'agente e ritorno: stati, voce, permessi, comandi locali
  acp.ts            client ACP; agenti.ts: comandi e ambiente ripulito
  operai.ts         agenti in background in progetti/<nome>
  mcp-jarvis.ts     MCP locale per l'agente: operai, memoria, consumi, squadre, lavagna, browser
  benvenuto.ts      configurazione guidata
web/                HUD, lavagna, Impostazioni e configurazione guidata
app/                guscio Tauri v2: icona, scorciatoia, finestre, avvio del server
modello-workspace/  copiato nella cartella di lavoro alla prima esecuzione
```

Per lo sviluppo: `bun test` lancia i test (anche la batteria dei comandi parlati a livello di testo; `bun run test:parlato <cartella modelli>` la prova con l'audio vero, voce sintetica e rumore), `bun run typecheck` controlla i tipi. Le regole del progetto sono in `CLAUDE.md` (uguale a `AGENTS.md`).

## Novità

### v0.0.1, 9 dicembre 2026

La prima versione con i pacchetti pronti per macOS, Linux e Windows. Oltre a quello che Jarvis faceva già (voce, lavagna, operai, squadre, agenda, memoria, connettori), arrivano:

**Ascolto e voce**

- Cohere Transcribe Nano è il nuovo ascolto consigliato: nelle nostre prove in italiano sbaglia meno di Whisper turbo (96% dei comandi giusti contro 92%), ci mette circa 0,2 s per frase e non inventa testo sul silenzio. Il Cohere 2B nel profilo Il migliore.
- Ascolto più veloce: il trascrittore parte già durante la pausa e usa più core del processore. Dalla fine della frase al testo da 1,3 a 1,7 s, prima 2,2.
- Il nome si ritrova anche quando il trascrittore lo perde, lo sbaglia ("Cervis") o lo attacca alla parola dopo ("Jarvischiudi").
- Con gente che parla nella stanza lavora molto meno: il parlato senza il nome si taglia presto, e delle voci lunghe si ascolta solo la fine.
- Interruzioni: gli parli sopra e si mette in pausa; "continua", "aspetta", "basta".
- Ore, date, numeri, percentuali, valute, unità di misura e nomi dei file detti a parole.
- Sottotitoli allineati alla voce vera, anche con Qwen mentre parla.
- Cambiare voce vale subito, senza frasi vecchie dette dopo.
- Al primo richiamo dopo qualche ora, il saluto dell'ora con il prossimo impegno di oggi.

**Schermo intero e lavagna**

- Widget nuovi: grafo, quartier generale animato, foto dal web, video, gallerie, il browser dal vivo da usare con un clic, e i siti della cartella di lavoro mostrati come sono.
- Durante un turno i widget nuovi compaiono uno per frase.
- "Mostrami la memoria" e "mostrami gli operai": la memoria come grafo, e ogni operaio e membro con una sfera di punti che cambia forma con quello che fa.
- Il riquadro "Al lavoro": chi lavora resta sempre in vista, anche con la lavagna piena.
- "Fai il punto": la giornata, l'agenda di domani e le squadre in poche frasi.
- Un pulsante per il microfono in alto a sinistra.
- HUD più fluido, e tre forme a riposo nuove: cervello, reticolo, nastro.

**Browser**

- Il controllo del browser è un componente facoltativo da 3 MB, scaricato solo se lo scegli, alla versione fissata e controllato con l'impronta pubblicata da npm.
- Dallo schermo intero Jarvis passa al riquadro in alto a destra con Chrome davanti, e a fine lavoro torna a schermo intero.
- I controlli anti-robot passano a te invece di cambiare fonte in silenzio.
- Gli strumenti di Jarvis stesso non chiedono più il permesso.

**Agenti e squadre**

- Le squadre hanno un obiettivo comune.
- Operai e membri dicono cosa stanno facendo, e Jarvis lo mostra.
- Gli agenti si trovano dovunque siano installati, anche aprendo Jarvis dal Finder.
- Gli agenti non lavorano mai nella radice di un disco (contava su Windows).

**Telefono**

- Jarvis da Telegram: testo, vocali, foto, posizione; permessi e annunci arrivano anche lì.
- A un vocale risponde anche con un vocale, con la voce di Jarvis.

**Impostazioni e configurazione guidata**

- Impostazioni più chiare: loghi veri, spiegazioni, l'ascolto a schede.
- Qualsiasi server MCP si aggiunge dalle Impostazioni: indirizzo, comando o il JSON della sua guida; la chiave finisce nel `.env` privato.
- Come collegare un agente, passo per passo, per ogni sistema.
- Il nome si sceglie anche detto di corsa o sentito male.

**Pacchetti**

- Pacchetti per macOS (Apple Silicon e Intel), Linux (`.deb`, `.rpm`, `.AppImage`) e Windows (`.exe`, `.msi`) nelle [Release](https://github.com/castedev-oss/jarvis/releases), con la guida per installarli.
- Su Mac con Apple Silicon l'app è firmata e notarizzata da Apple: si apre con un doppio clic.
- Gli errori che fermano Jarvis all'avvio finiscono nel registro (`jarvis.log`).

## Licenza

Il codice di Jarvis è sotto la [PolyForm Shield 1.0.0](LICENSE). Puoi usarlo, studiarlo, modificarlo e condividerlo come vuoi, anche nel tuo lavoro e nei flussi della tua azienda (ordini, messaggi, fatture). Non puoi offrire un prodotto che gli fa concorrenza: rivenderlo, offrirlo come servizio o distribuirlo come alternativa a Jarvis, nemmeno gratis. Chi condivide il codice, anche modificato, deve passare la licenza e le sue note. Per usi diversi da questi si può chiedere una licenza a parte.

Le librerie e i modelli che Jarvis usa o scarica restano sotto le loro licenze. L'elenco completo è in [LICENZE-TERZE-PARTI.md](LICENZE-TERZE-PARTI.md).

Jarvis non è affiliato ad Anthropic, OpenAI, xAI, OpenCode né ad altri: i loro nomi servono solo a dire quale agente usi. Nessuna grafica di film, nessuna voce clonata da persone reali.
