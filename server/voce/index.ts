// La voce di Jarvis: genera frase per frase (in ordine) e suona mentre l'agente scrive ancora.
import type { Config } from "../config.ts";
import { installato } from "../modelli.ts";
import { interrompi as zittisci, prossimoInizio, suona } from "./altoparlante.ts";
import { durataStimata, ParoleInFlusso, voceIn } from "./audio.ts";
import type { Clip } from "./audio.ts";
import { Frasi } from "./frasi.ts";
import { perLaVoce } from "./leggibile.ts";
import { motoreElevenLabs, motoreKokoro, motoreQwen, motoreSistema, motoreSupertonic, type Motore } from "./motori.ts";
import { qwenInstallato, voceCreata } from "./qwen.ts";

/** Quanto una frase aspetta la voce nuova che si sta caricando prima di uscire con quella di prima (ms). */
export const ATTESA_CAMBIO = 3000;

export class Voce {
  private coda: Promise<unknown> = Promise.resolve();
  private turno = 0;
  private cache = new Map<string, Clip>();
  /** Frasi dette di recente: servono a riconoscere l'eco della nostra voce nel microfono. */
  readonly dette: { testo: string; quando: number }[] = [];
  /** Frasi in coda o che stanno suonando, con quando finiscono (ms, performance.now) una volta scritte. */
  private inCoda: { testo: string; fine?: number }[] = [];
  /** In pausa perché l'utente parla: le frasi da dire alla ripresa, anche quelle arrivate intanto. */
  private sospese: string[] | null = null;

  /** La lingua delle regole di `perLaVoce` (ore, numeri, simboli detti a parole). */
  private lingua = "it";
  /**
   * Mentre il motore nuovo si carica (Qwen ci mette secondi, la prima volta dopo il download anche un minuto):
   * ogni frase lo aspetta al massimo `ATTESA_CAMBIO`, poi esce con la voce di prima. Così niente frasi
   * vecchie tenute da parte e dette tutte insieme alla chiamata dopo.
   */
  private cambio: Promise<void> | null = null;
  /** Secondi veri su secondi stimati delle ultime frasi in streaming: le parole stimate seguono il ritmo della voce. */
  private ritmo = 1;
  private constructor(private motore: Motore, public avviso?: string) {}

  get nome() { return this.motore.nome; }

  static async crea(c: Config, cartellaModelli: string): Promise<Voce> {
    const { motore, avviso } = await Voce.scegli(c, cartellaModelli);
    const v = new Voce(motore, avviso);
    v.lingua = c.lingua;
    console.log(`voce: ${motore.nome}`);
    return v;
  }

  /**
   * Cambia motore sul posto. Da subito tace e chiude il vecchio; quello che va detto intanto aspetta il
   * nuovo, così la prima risposta ha già la voce scelta. Restituisce l'avviso, se si è tornati al sistema.
   */
  cambia(c: Config, cartellaModelli: string): Promise<string | undefined> {
    this.interrompi();
    this.ritmo = 1;
    this.lingua = c.lingua;
    const prima = this.cambio ?? Promise.resolve();
    const fatto: Promise<void> = prima.then(async () => {
      // più cambi di fila (si provano le voci): si carica solo l'ultimo
      if (this.cambio !== fatto) return;
      const { motore, avviso } = await Voce.scegli(c, cartellaModelli);
      // nel frattempo è arrivato un altro cambio: questo motore non serve già più
      if (this.cambio !== fatto) { this.chiudiMotore(motore); return; }
      // il vecchio si chiude quando ha finito le frasi che stava dicendo
      const vecchio = this.motore;
      this.motore = motore;
      this.avviso = avviso;
      this.cache.clear();
      void this.coda.then(() => this.chiudiMotore(vecchio), () => this.chiudiMotore(vecchio));
      console.log(`voce: ${motore.nome}`);
    });
    this.cambio = fatto;
    return fatto.then(() => { if (this.cambio === fatto) this.cambio = null; return this.avviso; });
  }

  private chiusi = new WeakSet<Motore>();
  private chiudiMotore(m: Motore) { if (!this.chiusi.has(m)) { this.chiusi.add(m); m.chiudi?.(); } }

  private static async scegli(c: Config, cartellaModelli: string): Promise<{ motore: Motore; avviso?: string }> {
    let avviso: string | undefined;
    try {
      if (c.voce === "kokoro") {
        if (installato("kokoro")) return { motore: await motoreKokoro(c, cartellaModelli) };
        avviso = "Kokoro non è scaricato: uso la voce di sistema.";
      }
      if (c.voce === "supertonic") {
        if (installato("supertonic")) return { motore: await motoreSupertonic(c, cartellaModelli) };
        avviso = "Supertonic non è scaricato: uso la voce di sistema.";
      }
      if (c.voce === "qwen") {
        if (qwenInstallato(cartellaModelli, voceCreata(c.qwen.voce) ? "create" : "voci")) return { motore: await motoreQwen(c, cartellaModelli) };
        avviso = "La voce Qwen non è installata: uso la voce di sistema.";
      }
      if (c.voce === "elevenlabs") return { motore: await motoreElevenLabs(c) };
    } catch (e) {
      avviso = `${c.voce}: ${e instanceof Error ? e.message : e}. Uso la voce di sistema.`;
    }
    return { motore: await motoreSistema(c), avviso };
  }

  /** Genera in anticipo le frasi fisse (cortesia), così partono subito. */
  async prepara(frasi: string[]) {
    if (this.cambio) await this.cambio;
    // in streaming la prima voce esce in pochi decimi di secondo: prepararle occuperebbe solo il modello
    if (this.motore.flusso) return;
    for (const f of frasi) if (!this.cache.has(f)) this.cache.set(f, await this.motore.genera(f));
  }

  /** L'audio di una frase senza suonarlo (il vocale per il telefono). */
  clip(testo: string): Promise<Clip> { return this.genera(testo); }

  private async genera(testo: string) {
    return this.cache.get(testo) ?? this.motore.genera(perLaVoce(testo, this.lingua));
  }

  /** Mette una frase in coda. La generazione parte subito; la riproduzione rispetta l'ordine. */
  dici(testo: string, senzaAttesa = false): Promise<void> {
    if (this.sospese) { this.sospese.push(testo); return Promise.resolve(); }
    if (this.cambio && !senzaAttesa) {
      // durante il cambio la frase aspetta il motore nuovo, ma poco: poi esce con quello di prima
      const mio = this.turno;
      return Promise.race([this.cambio, Bun.sleep(ATTESA_CAMBIO)]).then(() => { if (mio === this.turno) return this.dici(testo, true); });
    }
    const ora = performance.now();
    this.inCoda = this.inCoda.filter((e) => e.fine === undefined || e.fine > ora);
    const voce = { testo } as { testo: string; fine?: number };
    this.inCoda.push(voce);
    if (this.motore.flusso && !this.cache.has(testo)) return this.diciAPezzi(testo, voce);
    const mio = this.turno;
    const clip = this.genera(testo).catch((e) => { console.error("voce:", e); return null; });
    const fatto = this.coda.then(async () => {
      const c = await clip;
      if (!c || mio !== this.turno) return;
      this.dette.push({ testo, quando: Date.now() });
      if (this.dette.length > 20) this.dette.shift();
      voce.fine = await suona(c, testo);
    });
    this.coda = fatto;
    return fatto;
  }

  /**
   * Motori in streaming: ogni pezzo suona appena esce. A ogni pezzo le parole si riallineano
   * all'audio arrivato (`ParoleInFlusso`): Qwen genera più in fretta di quanto parla, quindi quando
   * una parola suona i suoi tempi sono già quelli veri. La stima sulle sole sillabe sbagliava di 450 ms.
   */
  private diciAPezzi(testo: string, voce: { fine?: number }): Promise<void> {
    const mio = this.turno;
    const pezzi = inAnticipo(this.motore.flusso!(perLaVoce(testo, this.lingua)));
    const fatto = this.coda.then(async () => {
      let allinea: ParoleInFlusso | null = null;
      let fineAudio = 0, detto = 0; // ms (orologio locale) e secondi di audio già mandati
      const buchi: { a: number; ms: number }[] = []; // pezzi arrivati tardi: la frase si ferma lì
      const conBuchi = (p: { w: string; t: number }[]) => p.map((x) => ({ w: x.w, t: x.t + buchi.filter((b) => b.a <= x.t + 1e-3).reduce((n, b) => n + b.ms / 1000, 0) }));
      const tutti: Float32Array[] = [];
      let rate = 24000;
      try {
        for await (const c of pezzi) {
          if (mio !== this.turno) return;
          rate = c.rate;
          tutti.push(c.samples);
          if (!allinea) {
            allinea = new ParoleInFlusso(testo, c.rate, durataStimata(testo) * this.ritmo);
            this.dette.push({ testo, quando: Date.now() });
            if (this.dette.length > 20) this.dette.shift();
            fineAudio = voce.fine = await suona(c, testo, { parole: allinea.aggiungi(c.samples) });
          } else {
            // arrivato tardi: la voce si ferma un momento, e le parole da qui in poi con lei
            const buco = prossimoInizio() - fineAudio;
            if (buco > 20) buchi.push({ a: detto, ms: buco });
            fineAudio = voce.fine = await suona(c, testo, { segue: true, parole: conBuchi(allinea.aggiungi(c.samples)) });
          }
          detto += c.samples.length / c.rate;
        }
        // finita: le parole allineate all'audio intero, e il ritmo di questa voce per la prossima frase
        if (allinea && mio === this.turno) {
          await suona({ samples: new Float32Array(0), rate }, testo, { segue: true, parole: conBuchi(allinea.aggiungi(new Float32Array(0), true)) });
          const intero = new Float32Array(tutti.reduce((n, x) => n + x.length, 0));
          let o = 0;
          for (const x of tutti) { intero.set(x, o); o += x.length; }
          const v = voceIn(intero, rate);
          if (v) this.ritmo = Math.min(2, Math.max(0.5, 0.6 * this.ritmo + 0.4 * ((v.a - v.da) / durataStimata(testo))));
        }
      } catch (e) { console.error("voce:", e); }
      finally { await pezzi.return?.(undefined); }
    });
    this.coda = fatto;
    return fatto;
  }

  chiudi() { this.chiudiMotore(this.motore); }

  /** Per lo streaming dell'agente: aggiungi pezzi di testo, poi fine(). */
  streaming() {
    const f = new Frasi();
    return {
      aggiungi: (pezzo: string) => { for (const fr of f.aggiungi(pezzo)) void this.dici(fr); },
      fine: () => { for (const fr of f.fine()) void this.dici(fr); return this.coda; },
    };
  }

  interrompi() {
    this.turno++;
    this.coda = Promise.resolve();
    this.inCoda = [];
    this.sospese = null;
    zittisci();
  }

  /**
   * L'utente parla sopra: silenzio subito, ma quello che restava da dire si tiene (la frase a metà
   * dall'inizio, le altre in coda, e quelle che arrivano intanto). Vero se c'era qualcosa da tenere.
   */
  sospendi(): boolean {
    if (this.sospese) return true;
    const ora = performance.now();
    const resto = this.inCoda.filter((e) => e.fine === undefined || e.fine > ora).map((e) => e.testo);
    this.interrompi();
    this.sospese = resto;
    return resto.length > 0;
  }

  get inPausa() { return this.sospese !== null; }

  /** Riprende da dove si era fermato: la frase interrotta da capo, poi le altre. */
  riprendi(): Promise<void> {
    const resto = this.sospese ?? [];
    this.sospese = null;
    let fatto: Promise<void> = Promise.resolve();
    for (const t of resto) fatto = this.dici(t);
    return fatto;
  }

  /** Quello che restava da dire non serve più (un comando nuovo, o lo stop). */
  lasciaSospese() { this.sospese = null; }
}

/** Comincia subito a consumare il generatore (la generazione non aspetta il suo turno di parlare). */
function inAnticipo<T>(g: AsyncGenerator<T>): AsyncGenerator<T> {
  const buf: T[] = [];
  let fine = false, errore: unknown = null, fermo = false;
  const s: { sveglia: (() => void) | null } = { sveglia: null };
  void (async () => {
    try { for await (const x of g) { if (fermo) break; buf.push(x); s.sveglia?.(); } }
    catch (e) { errore = e; }
    fine = true; s.sveglia?.();
  })();
  return (async function* () {
    try {
      while (true) {
        if (buf.length) { yield buf.shift()!; continue; }
        if (fine) { if (errore) throw errore; return; }
        await new Promise<void>((ok) => { s.sveglia = ok; });
        s.sveglia = null;
      }
    } finally { fermo = true; }
  })();
}
