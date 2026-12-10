// "Fai il punto": il riassunto della giornata pronto in un comando. Jarvis raccoglie da solo
// il diario di oggi, gli impegni di domani e le squadre al lavoro, e li dà al capo insieme alla
// richiesta: il capo non deve cercarli con gli strumenti, e risponde subito.

/** "fai il punto", "fammi il punto della giornata", "riepilogo di oggi", "com'è andata oggi". */
export function puntoChiesto(t: string): boolean {
  if (t.split(" ").length > 12) return false;
  // "ogni sera alle sette riassumimi la giornata" è un'abitudine da mettere in agenda, non il punto di adesso
  if (/\b(ogni|ricordami|tutti i giorni|tutte le sere|tutte le mattine|alle (\d|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|mezzogiorno|mezzanotte))/.test(t)) return false;
  // "fa il punto": Whisper perde la i di "fai"
  return /\b(fai|fa|fammi|facciamo|famm[ie]) (il |un )?punto\b/.test(t)
    || /^(il )?punto (della giornata|della situazione|di oggi)\b/.test(t)
    || /\b(riepilogo|riassunto|resoconto) (della giornata|di oggi|di stasera)\b/.test(t)
    || /\b(riepilogami|riassumimi) (la giornata|oggi)\b/.test(t)
    // "come è andata": Cohere Transcribe scioglie l'apostrofo
    || /\bcom(e |'? ?)e andat[aeo] (oggi|la giornata)\b/.test(t);
}

export interface DatiPunto {
  diario: string;
  domani: string[];
  squadre: string;
}

/** Il blocco con i dati, da mettere dopo il comando dell'utente. */
export function richiestaPunto(dati: DatiPunto): string {
  return [
    "<punto della giornata>",
    "Dati raccolti da Jarvis adesso (non serve cercarli con gli strumenti):",
    "",
    dati.diario.trim(),
    "",
    dati.domani.length ? `Impegni di domani:\n${dati.domani.map((r) => `- ${r}`).join("\n")}` : "Impegni di domani: nessuno in agenda.",
    "",
    `Squadre:\n${dati.squadre.trim()}`,
    "</punto della giornata>",
    "Fai il punto a voce, nel tuo modo di parlare, in poche frasi: cosa si è fatto oggi (le cose che contano, non ogni comando), cosa c'è domani, chi delle squadre sta lavorando e su cosa. Se una parte è vuota dillo in mezza frase o saltala. Se aiuta, metti sulla lavagna un riquadro compiti o una cronologia con domani.",
  ].join("\n");
}
