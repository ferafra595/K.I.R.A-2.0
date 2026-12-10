// Strato grafico iniettato in ogni pagina del browser di Jarvis: cursore con il nome,
// fumetto con l'azione, evidenziazione prima del clic, onda al clic.
// Vive in uno shadow root con pointer-events: none: non tocca la pagina e non riceve clic.
// È una funzione serializzata da Playwright (addInitScript): niente import, niente chiusure.

export interface OpzioniStrato { nome: string; colore: string }

export function strato({ nome, colore }: OpzioniStrato) {
  type J = {
    vai(x: number, y: number, testo?: string): Promise<void>;
    evidenzia(x: number, y: number, w: number, h: number): void;
    onda(x: number, y: number): void;
    fumetto(testo: string): void;
  };
  const w = window as unknown as { __jarvis?: J };
  if (w.__jarvis || window.top !== window) return;

  let host: HTMLElement | null = null;
  let radice: ShadowRoot | null = null;
  let cursore: HTMLElement, fumetto: HTMLElement, riquadro: HTMLElement;
  // posizione del cursore: sopravvive ai cambi di pagina nella stessa scheda
  const salvata = (() => { try { return JSON.parse(sessionStorage.getItem("__jarvis_pos") ?? ""); } catch { return null; } })();
  let px: number = salvata?.x ?? innerWidth * 0.6, py: number = salvata?.y ?? innerHeight * 0.4;

  function monta() {
    if (host?.isConnected) return;
    host = document.createElement("jarvis-strato");
    host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;";
    radice = host.attachShadow({ mode: "closed" });
    radice.innerHTML = `
      <style>
        :host { all: initial; }
        .c { position: fixed; left: 0; top: 0; will-change: transform; filter: drop-shadow(0 2px 6px rgba(0,0,0,.35)); }
        .c svg { display: block; }
        .nome { position: absolute; left: 18px; top: 20px; padding: 2px 8px; border-radius: 6px; background: ${colore};
          color: #fff; font: 600 11px/1.6 ui-monospace, "SF Mono", Menlo, monospace; white-space: nowrap; letter-spacing: .02em; }
        .f { position: absolute; left: 18px; top: 44px; max-width: 360px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 6px 10px; border-radius: 10px;
          background: rgba(10,11,14,.92); color: #E7E9EE; font: 13px/1.35 -apple-system, system-ui, sans-serif;
          border: 1px solid ${colore}; opacity: 0; transform: translateY(-4px); transition: opacity .2s, transform .2s; }
        .f.on { opacity: 1; transform: none; }
        .r { position: fixed; border: 2px solid ${colore}; border-radius: 8px; box-shadow: 0 0 0 4px ${colore}33;
          opacity: 0; transition: opacity .2s; }
        .r.on { opacity: 1; }
        .o { position: fixed; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; border: 2px solid ${colore};
          animation: o .6s ease-out forwards; }
        @keyframes o { to { transform: scale(5); opacity: 0; } }
      </style>
      <div class="r"></div>
      <div class="c">
        <svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 21 L7.5 16 L11 24 L14.5 22.5 L11 14.5 L18.5 14.5 Z"
          fill="${colore}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>
        <div class="nome"></div>
        <div class="f"></div>
      </div>`;
    cursore = radice.querySelector(".c")!;
    fumetto = radice.querySelector(".f")!;
    riquadro = radice.querySelector(".r")!;
    radice.querySelector(".nome")!.textContent = nome;
    cursore.style.transform = `translate(${px}px, ${py}px)`;
    (document.body ?? document.documentElement).appendChild(host);
  }

  const j: J = {
    vai(x, y, testo) {
      monta();
      if (testo !== undefined) j.fumetto(testo);
      const x0 = px, y0 = py;
      const dist = Math.hypot(x - x0, y - y0);
      const durata = Math.min(900, 250 + dist * 0.8);
      // leggera curva: il cursore non va mai in linea retta come un robot
      const cx = (x0 + x) / 2 + (y - y0) * 0.15, cy = (y0 + y) / 2 - (x - x0) * 0.15;
      const t0 = performance.now();
      return new Promise<void>((fatto) => {
        const passo = (ora: number) => {
          const t = Math.min(1, (ora - t0) / durata);
          const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          px = (1 - e) * (1 - e) * x0 + 2 * (1 - e) * e * cx + e * e * x;
          py = (1 - e) * (1 - e) * y0 + 2 * (1 - e) * e * cy + e * e * y;
          cursore.style.transform = `translate(${px}px, ${py}px)`;
          if (t < 1) requestAnimationFrame(passo);
          else { try { sessionStorage.setItem("__jarvis_pos", JSON.stringify({ x: px, y: py })); } catch {} fatto(); }
        };
        requestAnimationFrame(passo);
      });
    },
    evidenzia(x, y, w, h) {
      monta();
      Object.assign(riquadro.style, { left: `${x - 4}px`, top: `${y - 4}px`, width: `${w + 8}px`, height: `${h + 8}px` });
      riquadro.classList.add("on");
      setTimeout(() => riquadro.classList.remove("on"), 900);
    },
    onda(x, y) {
      monta();
      const o = document.createElement("div");
      o.className = "o";
      Object.assign(o.style, { left: `${x}px`, top: `${y}px` });
      radice!.appendChild(o);
      setTimeout(() => o.remove(), 700);
    },
    fumetto(testo) {
      monta();
      fumetto.textContent = testo;
      fumetto.classList.toggle("on", !!testo);
    },
  };
  w.__jarvis = j;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", monta); else monta();
}
