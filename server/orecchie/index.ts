// Orecchie: frame del microfono -> VAD (Silero) -> trascrittore (Whisper o Cohere Transcribe) solo quando c'è voce -> testo.
// Il campo si chiama ancora `whisper`: è il trascrittore, qualunque sia.
// Tutto in locale: l'audio non esce mai dal computer.
import { EventEmitter } from "node:events";
import { Cohere, Vad, Whisper } from "../nativo/sherpa.ts";
import { CARTELLA_COHERE_2B, LINGUE_COHERE, idAscolto, installato, percorsoModello, type Ascolto, type IdModello } from "../modelli.ts";
import { audio } from "./microfono.ts";
import { inventata, quasiNome, senzaRipetizioni } from "./nome.ts";

const RATE = 16000;
/** Il VAD si accorge della voce un attimo dopo che è iniziata: recuperiamo 300 ms prima. */
const PRIMA = Math.round(RATE * 0.3);
const STORIA = RATE * 40;
/** Il primo pezzo di voce dove cercare il nome perso, e fino a quanto dura un comando corto (s). */
const TESTA = Math.round(RATE * 0.9);
const MAX_COMANDO_CORTO = 6;
/**
 * Voce lunga fuori dalla conversazione (oltre LUNGA s, senza il nome all'inizio): si trascrive solo
 * la CODA finale, dove cadrebbe "..., Jarvis, fai questo". Whisper su 20 s di parlato rumoroso
 * può decodificare a lungo, e con gente che parla vicino al microfono lavorava di continuo.
 */
const LUNGA = 8;
const CODA = Math.round(RATE * 5);
const INIZIO_LUNGA = Math.round(RATE * 3);
/** Silenzio (s) dopo cui Whisper parte in anticipo, prima che la frase sia chiusa. */
const SILENZIO_ANTICIPO = 0.3;

/** inizio/fine: quando è stato registrato l'audio (ms, performance.now), per riconoscere l'eco. */
export interface Sentito {
  testo: string; durata: number;
  /** quanto si è aspettato il testo dopo la fine della frase */
  ms: number;
  inizio?: number; fine?: number;
  /** il testo era già pronto (trascritto in anticipo, durante la pausa) */
  anticipo?: boolean;
}
type Eventi = { sentito: [Sentito]; voce: [boolean]; pronte: [] };

/**
 * Se il testo di un comando corto non ha il nome ma servirebbe, trascrive di nuovo solo il
 * primo secondo (dopo i 0,3 s recuperati prima del VAD): se lì c'è il nome, lo rimette davanti.
 */
export async function ritrovaNome(whisper: { trascrivi(s: Float32Array, rate: number): Promise<string> }, s: Float32Array, testo: string,
  serveNome: (t: string) => boolean, nomeIn: (t: string) => string | null): Promise<string> {
  if (s.length > RATE * MAX_COMANDO_CORTO || testo.split(/\s+/).length > 8 || !serveNome(testo)) return testo;
  const testa = await whisper.trascrivi(s.subarray(0, Math.min(s.length, PRIMA + TESTA)), RATE);
  const nome = nomeIn(testa);
  if (!nome) return testo;
  console.log(`orecchie: nome ritrovato all'inizio ("${testa}"): "${testo}"`);
  // la prima parola era il nome sentito male ("Cervis", "Cervis, che ore sono?"): lo sostituisce,
  // altrimenti "Cervis" diventava un comando per l'agente
  const m = testo.match(/^\s*([\p{L}\p{M}']+)[\s,.!?:;]*/u);
  if (m && quasiNome(m[1]!, nome)) {
    const resto = testo.slice(m[0].length).trim();
    return resto ? `${nome}, ${resto}` : nome;
  }
  return `${nome}, ${testo}`;
}

export class Orecchie extends EventEmitter<Eventi> {
  private vad: Vad | null = null;
  private whisper: { trascrivi(s: Float32Array, rate: number): Promise<string> } | null = null;
  private coda: { s: Float32Array; inizio: number; fine: number; pronto?: Promise<string | null>; lunga?: boolean }[] = [];
  /**
   * Trascrizione in anticipo. Il VAD chiude la frase dopo `pausa` secondi di silenzio (1,2 di
   * base), e solo allora partiva Whisper (circa un secondo). Un secondo VAD, che si accorge di un
   * silenzio di 0,3 s, fa partire Whisper subito; se poi la frase finisce davvero senza altra voce,
   * il testo è già pronto o quasi. Se l'utente riprende a parlare, l'anticipo si butta.
   */
  private veloce: Vad | null = null;
  private primoVeloce: number | null = null;
  private anticipo: { da: number; a: number; risultato: Promise<string | null> } | null = null;
  private daAnticipare = false;
  /**
   * Parlato che non è per noi. Fuori dalla conversazione serve il nome: se l'anticipo della voce in
   * corso non l'ha trovato e la voce continua (gente che parla nella stanza, un video), fino a lì
   * è già controllata. Niente altri anticipi per quella voce, e alla fine si trascrive solo la parte
   * nuova: prima ogni pausa di 0,3 s faceva ripartire Whisper su tutta la frase, sempre più lunga.
   */
  private estraneoFino: number | null = null;
  /** Le prove lo spengono per misurare la differenza. */
  tagliaEstranei = true;
  /** Quante trascrizioni (per le prove e il registro). */
  trascrizioni = 0;
  private lavoro = false;
  private inVoce = false;
  private attive = false;
  // ultimi 40 s di audio, per recuperare l'attacco delle frasi
  private storia = new Float32Array(STORIA);
  private totale = 0;
  /** Vero quando si aspetta un sì o un no: allora valgono anche i pezzi brevi (un "sì" dura 0.2 s). */
  breve: () => boolean = () => false;
  /**
   * Il nome perso. In un comando corto Whisper a volte non scrive il nome detto all'inizio
   * ("Jarvis, schermo intero" diventa "Schermo intero."): una volta su tre con Whisper turbo
   * e un po' di rumore. Trascrivendo di nuovo solo il primo secondo il nome torna (prove in
   * server/prove/nome-perso.ts). `serveNome` dice se il testo senza nome andrebbe perso
   * (fuori dalla conversazione); `nomeIn` restituisce il nome se c'è nel pezzo iniziale.
   */
  serveNome: (testo: string) => boolean = () => false;
  nomeIn: (testo: string) => string | null = () => null;

  /** pausa: secondi di silenzio che chiudono la frase (config.pausa). */
  constructor(private modello: Ascolto, private lingua: string, private pausa = 1.2) { super(); }

  /** Mancano modelli? Restituisce gli id da scaricare. */
  mancanti(): IdModello[] {
    return (["vad", idAscolto(this.modello)] as IdModello[]).filter((id) => !installato(id));
  }

  async avvia() {
    if (this.mancanti().length) return false;
    this.vad = new Vad(percorsoModello("silero_vad_v5.onnx"), { sogliaSilenzio: this.pausa, minParlato: 0.15, maxParlato: 20 });
    this.veloce = this.pausa > SILENZIO_ANTICIPO + 0.2 ? new Vad(percorsoModello("silero_vad_v5.onnx"), { sogliaSilenzio: SILENZIO_ANTICIPO, minParlato: 0.1, maxParlato: 20 }) : null;
    if (this.modello === "cohere-nano" || this.modello === "cohere-2b") {
      if (!LINGUE_COHERE.includes(this.lingua)) console.warn(`orecchie: Cohere Transcribe non ha la lingua "${this.lingua}", meglio Whisper`);
      // parola per parola: il testo "ripulito" sbagliava di più con i comandi (prove in ricerca)
      this.whisper = await Cohere.crea(percorsoModello(this.modello === "cohere-nano" ? "cohere-nano" : CARTELLA_COHERE_2B), this.lingua, false);
    } else this.whisper = await Whisper.crea(percorsoModello(""), this.modello, this.lingua);
    if (!this.attive) audio.on("pcm", this.frame);
    this.attive = true;
    this.emit("pronte");
    return true;
  }

  get pronte() { return this.whisper !== null; }

  /** Stacca dal microfono e dagli ascoltatori (quando si cambia modello o pausa). */
  ferma() {
    audio.off("pcm", this.frame);
    this.attive = false;
    this.coda = [];
    this.removeAllListeners();
  }

  private frame = (pcm: Int16Array) => {
    const f = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) f[i] = pcm[i]! / 32768;
    this.ascolta(f);
  };

  /** Audio a 16 kHz (anche da file, per le prove). */
  ascolta(f: Float32Array) {
    if (!this.vad) return;
    for (let i = 0; i < f.length; i++) this.storia[(this.totale + i) % STORIA] = f[i]!;
    this.totale += f.length;
    this.vad.accetta(f);
    this.veloce?.accetta(f);
    const voce = this.vad.parla();
    if (voce !== this.inVoce) { this.inVoce = voce; this.emit("voce", voce); }
    // un silenzio breve dentro la frase: Whisper parte già (o appena è libero)
    if (this.veloce) {
      for (const { inizio } of this.veloce.segmenti()) {
        if (!voce) continue;
        this.primoVeloce ??= inizio;
        this.anticipa();
      }
    }
    for (const { samples, inizio } of this.vad.segmenti()) {
      const anticipo = this.anticipo;
      this.anticipo = null;
      this.primoVeloce = null;
      this.daAnticipare = false;
      if (samples.length < RATE * (this.breve() ? 0.15 : 0.3)) continue;
      const da = Math.max(0, inizio - PRIMA, this.totale - STORIA);
      const prima = inizio - da;
      const s = new Float32Array(prima + samples.length);
      for (let i = 0; i < prima; i++) s[i] = this.storia[(da + i) % STORIA]!;
      s.set(samples, prima);
      // l'ultimo campione ricevuto è "adesso": da lì si risale all'ora di ogni campione
      const ora = performance.now();
      const quando = (k: number) => ora - ((this.totale - k) / RATE) * 1000;
      // l'anticipo vale se copre tutta la voce della frase (nessuna parola dopo) e parte lì vicino
      const fine = inizio + samples.length;
      const vale = anticipo && anticipo.a >= fine - RATE * 0.1 && Math.abs(anticipo.da - da) < RATE * 0.6;
      const controllata = this.estraneoFino;
      this.estraneoFino = null;
      if (!vale && controllata !== null && controllata > da && this.serveNome("")) {
        // fino a `controllata` niente nome: resta solo la parte nuova, con mezzo secondo prima
        // (il nome può cadere a cavallo); un soffio dopo il controllo non si trascrive nemmeno
        // e di una voce lunga solo la fine
        const da2 = Math.max(da, controllata - Math.round(RATE * 0.5), this.tagliaEstranei && fine - da > RATE * LUNGA ? fine - CODA : 0);
        if (fine - controllata < RATE * 0.3) { console.log(`orecchie: senza nome, ${((fine - da) / RATE).toFixed(1)} s lasciati`); continue; }
        console.log(`orecchie: senza nome nei primi ${((controllata - da) / RATE).toFixed(1)} s, trascrivo solo gli ultimi ${((fine - da2) / RATE).toFixed(1)}`);
        this.coda.push({ s: s.subarray(da2 - da), inizio: quando(da2), fine: quando(fine) });
        continue;
      }
      // voce lunga senza un controllo prima: in coda la si guarda dall'inizio (vedi trascriviCoda)
      const lunga = !vale && this.tagliaEstranei && s.length > RATE * LUNGA && this.serveNome("");
      this.coda.push({ s, inizio: quando(da), fine: quando(fine), pronto: vale ? anticipo.risultato : undefined, lunga });
    }
    void this.trascriviCoda();
  }

  /** Fa partire Whisper sulla frase fin qui; se è occupato, appena si libera. */
  private anticipa() {
    if (this.primoVeloce === null || !this.whisper) return;
    // questa voce non era per noi: niente altri anticipi (finché serve il nome)
    if (this.estraneoFino !== null && this.serveNome("")) { this.daAnticipare = false; return; }
    if (this.lavoro) { this.daAnticipare = true; return; }
    this.daAnticipare = false;
    // ha ripreso a parlare: si aspetta il prossimo silenzio, se no Whisper sarebbe occupato proprio alla fine
    if (this.veloce?.parla()) return;
    if (this.totale - this.primoVeloce < RATE * (this.breve() ? 0.15 : 0.3)) return;
    const da = Math.max(0, this.primoVeloce - PRIMA, this.totale - STORIA);
    const s = this.pezzo(da, this.totale);
    this.lavoro = true;
    const risultato = this.elabora(s).catch(() => null).finally(() => {
      this.lavoro = false;
      if (this.daAnticipare) this.anticipa();
      void this.trascriviCoda();
    });
    const a = this.totale;
    this.anticipo = { da, a, risultato };
    // la voce va avanti e fin qui non c'è il nome: il resto della voce si tratta da estraneo
    void risultato.then((t) => {
      // la stessa voce è ancora aperta (il VAD principale non l'ha chiusa): l'anticipo non basterà
      if (this.anticipo?.risultato !== risultato || this.primoVeloce === null) return;
      if (this.tagliaEstranei && (t === null || this.serveNome(t))) this.estraneoFino = a;
    });
    if (process.env.JARVIS_DEBUG_ANTICIPO) console.log(`anticipo da ${(da / RATE).toFixed(2)} a ${(this.totale / RATE).toFixed(2)} s`);
  }

  /** L'audio della storia tra due indici del flusso. */
  private pezzo(da: number, a: number) {
    const s = new Float32Array(a - da);
    for (let i = 0; i < s.length; i++) s[i] = this.storia[(da + i) % STORIA]!;
    return s;
  }

  /** Whisper, senza le ripetizioni, con il nome perso ritrovato; null se non c'è niente da dire. */
  private async elabora(s: Float32Array): Promise<string | null> {
    this.trascrizioni++;
    const testo = senzaRipetizioni(await this.whisper!.trascrivi(s, RATE));
    if (!testo || inventata(testo)) return null;
    return ritrovaNome(this.whisper!, s, testo, this.serveNome, this.nomeIn);
  }

  /**
   * Voce lunga fuori dalla conversazione: prima i primi 3 s. Con il nome è un comando lungo e si
   * trascrive tutta; senza, solo gli ultimi 5 s (il nome detto alla fine). Due trascrizioni corte
   * al posto di una lunghissima, e una sola quando il nome c'è (all'inizio poi si rifà tutta).
   */
  private async lunga(s: Float32Array): Promise<string | null> {
    if (!this.serveNome("")) return this.elabora(s);
    this.trascrizioni++;
    const testa = senzaRipetizioni(await this.whisper!.trascrivi(s.subarray(0, PRIMA + INIZIO_LUNGA), RATE));
    if (testa && !this.serveNome(testa)) return this.elabora(s);
    console.log(`orecchie: voce lunga (${(s.length / RATE).toFixed(1)} s) senza nome all'inizio, trascrivo solo gli ultimi ${CODA / RATE} s`);
    return this.elabora(s.subarray(s.length - CODA));
  }

  /** Trascrive un audio intero (un vocale dal telefono), a pezzi da 25 secondi, aspettando che Whisper sia libero. */
  async trascriviAudio(s: Float32Array): Promise<string> {
    if (!this.whisper) throw new Error("i modelli dell'ascolto non sono pronti");
    while (this.lavoro) await new Promise((r) => setTimeout(r, 100));
    this.lavoro = true;
    try {
      const passo = RATE * 25;
      const out: string[] = [];
      for (let i = 0; i < s.length; i += passo) {
        const t = await this.whisper.trascrivi(s.subarray(i, i + passo), RATE);
        if (t && !inventata(t)) out.push(t);
      }
      return out.join(" ").replace(/\s+/g, " ").trim();
    } finally {
      this.lavoro = false;
      void this.trascriviCoda();
    }
  }

  /** Dimentica l'audio in attesa (es. mentre Jarvis parla e sentiamo la sua eco). */
  svuota() { this.coda = []; this.anticipo = null; this.primoVeloce = null; this.daAnticipare = false; this.estraneoFino = null; }

  private async trascriviCoda() {
    if (!this.whisper) return;
    // quelle con il testo già pronto (anticipo) non aspettano Whisper libero
    while (this.coda[0]?.pronto) {
      const { s, inizio, fine, pronto } = this.coda.shift()!;
      const t0 = performance.now();
      const testo = await pronto;
      if (testo) this.emit("sentito", { testo, durata: s.length / RATE, ms: Math.round(performance.now() - t0), inizio, fine, anticipo: true });
    }
    if (this.lavoro || !this.coda.length) return;
    this.lavoro = true;
    try {
      while (this.coda.length && !this.coda[0]!.pronto) {
        const { s, inizio, fine, lunga } = this.coda.shift()!;
        const t0 = performance.now();
        const testo = lunga ? await this.lunga(s) : await this.elabora(s);
        if (testo) this.emit("sentito", { testo, durata: s.length / RATE, ms: Math.round(performance.now() - t0), inizio, fine });
      }
    } finally {
      this.lavoro = false;
    }
    if (this.daAnticipare) this.anticipa();
    if (this.coda.length) void this.trascriviCoda();
  }
}
