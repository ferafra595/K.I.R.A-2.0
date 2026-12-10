// Icone a linea nostre (niente marchi): sezioni delle Impostazioni e motori senza un logo.
// 24 × 24, tratto del colore del testo, come le icone della barra di stato dell'HUD.
const ICONE: Record<string, string> = {
  generale: `<circle cx="12" cy="8" r="3.2"/><path d="M5.5 19.5c1.2-3.3 3.6-5 6.5-5s5.3 1.7 6.5 5"/>`,
  voce: `<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>`,
  ascolto: `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>`,
  modelli: `<path d="M12 3v11M7.5 9.5 12 14l4.5-4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>`,
  aspetto: `<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4v2M12 18v2M4 12h2M18 12h2"/>`,
  connettori: `<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0V7zM12 16v5"/>`,
  telefono: `<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>`,
  consumi: `<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>`,
  altro: `<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>`,
  // motori e modelli senza un marchio
  onda: `<path d="M3 12h2l2-5 3 10 3-14 3 12 2-6 1 3h2"/>`,
  rilevatore: `<path d="M3 12h3M18 12h3"/><path d="M8 9v6M12 6v12M16 9v6"/><circle cx="12" cy="12" r="10" stroke-dasharray="2 3"/>`,
  computer: `<rect x="3" y="4" width="18" height="12" rx="1.8"/><path d="M9 20h6M12 16v4"/>`,
  chiave: `<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2.5 2.5"/>`,
  finestra: `<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 9h18M6.5 6.8h.01M9 6.8h.01"/><path d="M10 12.5l4.5 2-2 .6-.6 2z"/>`,
};

export const icona = (id: string, misura = 18) =>
  `<svg width="${misura}" height="${misura}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONE[id] ?? ""}</svg>`;
