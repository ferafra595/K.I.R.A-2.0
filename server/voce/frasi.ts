// Spezza lo streaming dell'agente in frasi da dire, man mano che arriva.

/** Toglie il markdown: si legge ad alta voce, non si guarda. */
export function pulisci(t: string) {
  return t
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "il link")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_~>|]/g, "")
    .replace(/[–—]/g, ",")
    .replace(/[ \t]+/g, " ");
}

export class Frasi {
  private buf = "";
  private inCodice = false;
  private dette = 0;

  /** Aggiunge testo; restituisce le frasi complete. */
  aggiungi(pezzo: string): string[] {
    this.buf += pezzo;
    const out: string[] = [];
    while (true) {
      // blocchi di codice: non si leggono
      if (this.inCodice) {
        const fine = this.buf.indexOf("```");
        if (fine < 0) return out;
        this.buf = this.buf.slice(fine + 3);
        this.inCodice = false;
        continue;
      }
      const recinto = this.buf.indexOf("```");
      const testo = recinto < 0 ? this.buf : this.buf.slice(0, recinto);
      // fine frase: punteggiatura seguita da uno spazio (così "3.5" non si spezza), o un a capo
      const m = /[.!?…]+["')\]]?\s|\n/.exec(testo);
      // la prima frase può fermarsi a una virgola se è già lunga: si comincia a parlare prima
      const v = this.dette === 0 && !m ? /[,;:]\s/.exec(testo.slice(40)) : null;
      const taglio = m ? m.index + m[0].length : v ? 40 + v.index + v[0].length : recinto >= 0 ? recinto : -1;
      if (taglio < 0) return out;
      this.emetti(this.buf.slice(0, taglio), out);
      this.buf = this.buf.slice(taglio);
      if (taglio === recinto) { this.buf = this.buf.slice(3); this.inCodice = true; }
    }
  }

  private emetti(t: string, out: string[]) {
    const frase = pulisci(t).replace(/\s+/g, " ").trim();
    if (frase && /[\p{L}\p{N}]/u.test(frase)) { out.push(frase); this.dette++; }
  }

  /** Fine dello streaming: quello che resta. */
  fine(): string[] {
    const out: string[] = [];
    if (!this.inCodice) this.emetti(this.buf, out);
    this.buf = "";
    this.inCodice = false;
    return out;
  }
}
