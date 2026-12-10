// L'entità a punti: una sola nuvola che cambia forma in base a cosa fa l'agente.
// Porting in Three.js del motore di Orb.dc.html. Il cambio forma è un'interpolazione
// sulla GPU (attributi "da" e "a" + uMix), con un ritardo diverso per ogni punto.
import * as THREE from "three";
import { creaForme, type NomeForma } from "./forme.ts";
import type { Stato } from "../tipi.ts";

type RGB = [number, number, number];

interface Modo {
  forma: NomeForma;
  colore: RGB;
  giro?: number;      // velocità di rotazione (rad/s)
  vis: number;        // frazione di punti visibili
  vortice?: boolean;
  ascolto?: boolean;
  parla?: boolean;
  piatta?: boolean;   // forme 2D: tornano di fronte e oscillano appena
  errore?: boolean;
}

const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;

// Colori di default dal piano (sezione 11.4); l'utente li cambia nelle Impostazioni.
export const COLORI_BASE = {
  riposo: "#E2E8F0",
  ascolto: "#5EEAD4",
  ragiona: "#A78BFA",
  azione: "#60A5FA",
  permesso: "#FBBF24",
  parla: "#F1F3F7",
  errore: "#F87171",
};
type NomeColore = keyof typeof COLORI_BASE;
export const COLORI = Object.fromEntries(Object.entries(COLORI_BASE).map(([k, v]) => [k, hex(v)])) as Record<NomeColore, RGB>;

/** Colori dell'utente: cambiano gli array sul posto, così valgono anche per MODI. Quelli che mancano tornano ai default. */
export function applicaColori(scelti: Partial<Record<string, string>>) {
  for (const k of Object.keys(COLORI_BASE) as NomeColore[]) {
    const c = scelti[k];
    const v = hex(c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : COLORI_BASE[k]);
    for (let i = 0; i < 3; i++) COLORI[k][i] = v[i]!;
  }
}

export const MODI: Record<Stato, Modo> = {
  riposo: { forma: "sfera", colore: COLORI.riposo, giro: 0.07, vis: 0.45 },
  ascolto: { forma: "sfera", colore: COLORI.ascolto, giro: 0.14, vis: 0.95, ascolto: true },
  ragiona: { forma: "sfera", colore: COLORI.ragiona, giro: 0.28, vis: 1, vortice: true },
  cerca: { forma: "lente", colore: COLORI.azione, vis: 1, piatta: true },
  terminale: { forma: "terminale", colore: COLORI.azione, vis: 1, piatta: true },
  file: { forma: "documento", colore: COLORI.azione, vis: 1, piatta: true },
  web: { forma: "globo", colore: COLORI.azione, giro: 0.2, vis: 1 },
  permesso: { forma: "domanda", colore: COLORI.permesso, vis: 1, piatta: true },
  parla: { forma: "sfera", colore: COLORI.parla, giro: 0.08, vis: 1, parla: true },
  errore: { forma: "sfera", colore: COLORI.errore, giro: 0.05, vis: 1, errore: true },
};

const DURATA_MORPH = 1.1; // secondi: cambi di forma lenti (feedback del mock)
/**
 * Una forma resta almeno tanto (s) prima di cambiare ancora: l'agente passa da ragiona a file a
 * terminale anche tre volte al secondo, e ogni cambio faceva ripartire il morph da capo (la nuvola
 * tremava senza mai arrivare). Nel frattempo vale solo l'ultima forma chiesta.
 */
const SOSTA_FORMA = 0.75;
/** Quanto ci mettono la grandezza e la posizione della sfera ad arrivare (s), con partenza e arrivo dolci. */
const DURATA_INQUADRA = 0.8;
const MAX_ONDE = 8;
/** campioni di volume del microfono nella forma d'onda (~31 al secondo: poco più di un secondo) */
const STORIA = 40;

const vertex = /* glsl */ `
attribute vec3 aTo;
attribute float aSeed;
// tre numeri casuali indipendenti per punto (la forma d'onda: posizione, altezza, profondità)
attribute vec3 aCaso;
uniform float uTime, uMix, uRot, uTilt, uVis, uSwirl, uListen, uAmp, uSpeak, uEnv, uScatter;
uniform float uDpr, uSmall, uGlow, uPunto, uDensita;
uniform vec3 uSpec;
uniform vec2 uScala, uCentro;
uniform float uOnde[${MAX_ONDE}];
// forma d'onda quando parla l'utente: uParlaUtente 0..1, uStoria = volume del microfono (0 = adesso)
uniform float uParlaUtente;
uniform float uStoria[${STORIA}];
varying float vAlpha;

void main() {
  float s = aSeed;
  // ritardo per punto: i punti non partono tutti insieme
  float k = clamp(uMix * 1.6 - s * 0.6, 0.0, 1.0);
  k = k * k * (3.0 - 2.0 * k);
  vec3 p = mix(position, aTo, k);

  float nz = mix(0.012, 0.03, uSwirl);
  float x = p.x + sin(uTime * 1.7 + s * 40.0) * nz;
  float y = p.y + cos(uTime * 1.3 + s * 57.0) * nz;
  float z = p.z + sin(uTime * 1.1 + s * 23.0) * nz;

  // errore: punti dispersi che si ricompongono
  vec3 dir = normalize(vec3(sin(s * 91.3), sin(s * 47.7 + 1.3), sin(s * 13.1 + 2.7)) + 0.0001);
  vec3 q = vec3(x, y, z) + dir * uScatter * (0.35 + fract(s * 7.0) * 0.9);
  x = q.x; y = q.y; z = q.z;

  // ragiona: vortice
  if (uSwirl > 0.001) {
    float a = sin(y * 3.0 + uTime * 1.4) * 0.9 * uSwirl;
    float ca = cos(a), sa = sin(a);
    float nx = x * ca - z * sa;
    z = x * sa + z * ca; x = nx;
  }

  // ascolto: increspatura col volume del microfono
  float f = 1.0 + uListen * uAmp * 0.16 * sin(s * 31.0 + uTime * 9.0);
  x *= f; y *= f; z *= f;

  // parla: sfera liquida, onde per parola, fascia forma d'onda all'equatore
  float lit = 1.0;
  if (uSpeak > 0.001) {
    float n3 = (sin(x * 5.0 + uTime * 2.6) + sin(y * 6.0 - uTime * 2.1) + sin(z * 5.5 + uTime * 1.8)) / 3.0;
    float g = 1.0 + uSpeak * (0.018 * sin(uTime * 2.0) + uEnv * (0.05 + 0.13 * n3));
    float d = length(vec2(x, y));
    for (int w = 0; w < ${MAX_ONDE}; w++) {
      float age = uOnde[w];
      if (age >= 0.0 && age < 1.4) {
        float dd = d - age * 0.75;
        g += exp(-(dd * dd) / 0.01) * 0.05 * (1.0 - age / 1.4) * uSpeak;
      }
    }
    x *= g; y *= g; z *= g;
    float band = max(0.0, 1.0 - abs(y) / 0.16) * uSpeak;
    float th = atan(z, x);
    y += (uSpec.x * sin(th * 5.0 + uTime * 3.0) + uSpec.y * sin(th * 11.0 - uTime * 5.0) + uSpec.z * sin(th * 19.0 + uTime * 8.0)) * uEnv * 0.13 * band;
    lit = 1.0 + band * uEnv * 1.4;
  }

  float cr = cos(uRot), sr = sin(uRot), ct = cos(uTilt), st = sin(uTilt);
  float rx = x * cr + z * sr, rz = -x * sr + z * cr;
  float ry = y * ct - rz * st, rz2 = y * st + rz * ct;
  float f2 = 2.8 / (2.8 - rz2);
  // l'utente parla: la nuvola si stende in una forma d'onda, fatta degli stessi punti sparsi
  // della sfera (niente griglia, niente linee). Il volume più recente sta al centro e scorre
  // verso i lati; i punti si addensano sul bordo dell'onda, come la sfera sul suo contorno.
  if (uParlaUtente > 0.001) {
    float wx = (aCaso.x * 2.0 - 1.0) * 1.05;
    float pos = abs(wx) / 1.05 * float(${STORIA} - 1);
    int i0 = int(floor(pos));
    int i1 = min(i0 + 1, ${STORIA} - 1);
    float a = mix(uStoria[i0], uStoria[i1], fract(pos));
    float bordo = pow(max(0.0, 1.0 - wx * wx / 1.1025), 1.2);
    float vivo = 0.8 + 0.2 * sin(uTime * 5.0 + wx * 9.0);
    float alto = (0.025 + a * 0.85 * vivo) * bordo;
    // dove sta il punto tra il centro e il bordo: più punti verso il bordo
    float u = abs(aCaso.y * 2.0 - 1.0);
    float r = 1.0 - (1.0 - u) * (1.0 - u) * (1.0 - u);
    float lato = aCaso.y < 0.5 ? -1.0 : 1.0;
    float wy = lato * r * alto + sin(uTime * 1.7 + s * 40.0) * 0.008;
    float wz = (aCaso.z - 0.5) * 0.5; // profondità finta, come le icone
    float k2 = uParlaUtente * uParlaUtente * (3.0 - 2.0 * uParlaUtente);
    // ritardo per punto, come nei cambi di forma
    float kp = clamp(k2 * 1.5 - s * 0.5, 0.0, 1.0);
    rx = mix(rx, wx, kp);
    ry = mix(ry, wy, kp);
    rz2 = mix(rz2, wz, kp);
    f2 = mix(f2, 2.8 / (2.8 - wz), kp);
    // alle punte i punti si ammucchiano: meno luce, se no bruciano
    lit = mix(lit, (0.9 + a * 0.6) * (0.35 + 0.65 * bordo), kp);
  }

  // y del mock verso il basso: qui la ribaltiamo
  gl_Position = vec4(uCentro.x + rx * f2 * uScala.x, uCentro.y - ry * f2 * uScala.y, 0.0, 1.0);

  float depth = clamp((rz2 + 1.0) / 2.0, 0.0, 1.0);
  float visibile = clamp((uVis * uDensita - s) * 25.0, 0.0, 1.0);
  vAlpha = min(1.0, (0.16 + depth * 0.6) * visibile * uSmall * uGlow * lit);
  gl_PointSize = (0.9 + depth * 1.5) * uDpr * uSmall * uPunto;
}
`;

const fragment = /* glsl */ `
precision mediump float;
uniform vec3 uCol;
varying float vAlpha;
void main() {
  if (vAlpha < 0.01) discard;
  // colore premoltiplicato, sommato (come 'lighter' nel mock)
  gl_FragColor = vec4(uCol * vAlpha, vAlpha);
}
`;

export interface OpzioniEntita {
  punti: number;
  /** raggio della sfera rispetto al lato corto del canvas (mock: 0.44) */
  raggio?: number;
  /** centro in coordinate NDC */
  centro?: [number, number];
  piccola?: boolean;
}

export class Entita {
  private renderer: THREE.WebGLRenderer;
  private scena = new THREE.Scene();
  private camera = new THREE.Camera();
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  private forme: Record<NomeForma, Float32Array>;
  private seed: Float32Array;
  private da: Float32Array;
  private a: Float32Array;
  private n: number;
  private u: Record<string, THREE.IUniform>;

  private stato: Stato = "riposo";
  private forma: NomeForma = "sfera";
  private mix = 1;
  private col: RGB = [...COLORI.riposo];
  private rot = 0;
  private tilt = 0.32;
  private vis = 0.45;
  private swirl = 0;
  private listen = 0;
  private speak = 0;
  private amp = 0;
  private ampT = 0;
  // voce simulata (come nel mock): sillabe, inviluppo, tre bande
  private env = 0;
  private envT = 0;
  private spec: RGB = [0.6, 0.3, 0.15];
  private specT: RGB = [0.6, 0.3, 0.15];
  private sillabe: { at: number; a: number; sp: RGB }[] = [];
  private onde: number[] = [];
  private prossimaParola = 0;
  private erroreDa = 0;
  // voce vera (dal server): ultimo frame di volume e bande, e quando è arrivato
  private voceVera: { v: number; b: RGB; quando: number } | null = null;
  // forma d'onda dell'utente
  private parlaUtente = 0;
  private parlaUtenteT = 0;
  private storia: number[] = new Array(STORIA).fill(0);

  private densita = 1;
  private densitaT = 1;
  // grandezza e posizione della sfera: correnti e obiettivo, così salire piccola in alto è un movimento
  private raggio: number;
  private raggioT: number;
  private centro: [number, number];
  private centroT: [number, number];
  private daRaggio = 0;
  private daCentro: [number, number] = [0, 0];
  private inquadraDa = -1;
  private formaInAttesa: NomeForma | null = null;
  private ultimoCambio = -10;
  private raf = 0;
  private attiva = false;
  private ultimo = 0;
  private frame = 0;

  constructor(private contenitore: HTMLElement, private opz: OpzioniEntita) {
    this.n = opz.punti;
    this.raggio = this.raggioT = opz.raggio ?? 0.44;
    this.centro = [...(opz.centro ?? [0, 0])];
    this.centroT = [...this.centro];
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, premultipliedAlpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    contenitore.appendChild(this.renderer.domElement);
    Object.assign(this.renderer.domElement.style, { width: "100%", height: "100%", display: "block" });

    this.forme = creaForme(this.n);
    this.seed = new Float32Array(this.n);
    this.da = new Float32Array(this.n * 3);
    this.a = new Float32Array(this.forme.sfera);
    for (let i = 0; i < this.n; i++) {
      this.seed[i] = Math.random();
      for (let k = 0; k < 3; k++) this.da[i * 3 + k] = (Math.random() - 0.5) * 2.4;
    }
    this.mix = 0; // all'avvio i punti si condensano nella sfera

    this.geo.setAttribute("position", new THREE.BufferAttribute(this.da, 3));
    this.geo.setAttribute("aTo", new THREE.BufferAttribute(this.a, 3));
    this.geo.setAttribute("aSeed", new THREE.BufferAttribute(this.seed, 1));
    const caso = new Float32Array(this.n * 3);
    for (let i = 0; i < caso.length; i++) caso[i] = Math.random();
    this.geo.setAttribute("aCaso", new THREE.BufferAttribute(caso, 3));

    this.u = {
      uTime: { value: 0 }, uMix: { value: 0 }, uRot: { value: 0 }, uTilt: { value: 0.32 },
      uVis: { value: 0.45 }, uSwirl: { value: 0 }, uListen: { value: 0 }, uAmp: { value: 0 },
      uSpeak: { value: 0 }, uEnv: { value: 0 }, uScatter: { value: 0 },
      uDpr: { value: 1 }, uSmall: { value: opz.piccola ? 0.75 : 1 }, uGlow: { value: 1 }, uPunto: { value: 1 }, uDensita: { value: 1 },
      uSpec: { value: new THREE.Vector3(0.6, 0.3, 0.15) },
      uScala: { value: new THREE.Vector2(1, 1) },
      uCentro: { value: new THREE.Vector2(...(opz.centro ?? [0, 0])) },
      uOnde: { value: new Array(MAX_ONDE).fill(-1) },
      uParlaUtente: { value: 0 }, uStoria: { value: this.storia },
      uCol: { value: new THREE.Vector3(...this.col.map((c) => c / 255)) },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: vertex, fragmentShader: fragment,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    });
    const punti = new THREE.Points(this.geo, this.mat);
    punti.frustumCulled = false;
    this.scena.add(punti);

    new ResizeObserver(() => this.ridimensiona()).observe(contenitore);
    this.ridimensiona();
    this.tick = this.tick.bind(this);
  }

  private w = 1;
  private h = 1;

  private ridimensiona() {
    this.w = this.contenitore.clientWidth || 1;
    this.h = this.contenitore.clientHeight || 1;
    this.renderer.setSize(this.w, this.h, false);
    this.u.uDpr!.value = this.renderer.getPixelRatio();
    this.scala();
  }

  /** Grandezza della sfera nel riquadro (dal raggio corrente): ogni frame mentre si sposta. */
  private scala() {
    const { w, h } = this;
    const R = Math.min(w, h) * this.raggio;
    (this.u.uScala!.value as THREE.Vector2).set(R / (w / 2), R / (h / 2));
    (this.u.uCentro!.value as THREE.Vector2).set(this.centro[0], this.centro[1]);
    // punti un po' più grossi quando la sfera è grande ma i punti sono pochi
    this.u.uPunto!.value = Math.max(1, Math.min(2.2, Math.sqrt((R * R * 0.094) / this.n) * 0.9));
  }

  /**
   * Grandezza e posizione della sfera nel suo riquadro, e quanti punti restano accesi (0..1):
   * in un riquadro piccolo servono meno punti, se no la luce sommata satura.
   */
  inquadra(raggio: number, centro: [number, number], densita = 1) {
    // ci arriva con calma nel tick: niente salti, il riquadro resta lo stesso (niente canvas ridimensionato)
    this.daRaggio = this.raggio;
    this.daCentro = [...this.centro];
    this.raggioT = raggio;
    this.centroT = [centro[0], centro[1]];
    this.inquadraDa = performance.now() / 1000;
    this.densitaT = densita;
  }

  /** Forma a riposo: il logo dell'utente (punti già campionati) o, con null, una delle forme (la sfera di base). */
  formaRiposo(punti: Float32Array | null, forma: NomeForma = "sfera") {
    if (punti) this.forme.logo = punti;
    const r = MODI.riposo;
    r.forma = punti ? "logo" : forma;
    r.piatta = !!punti;
    r.vis = punti ? 0.7 : 0.45;
    // se è a riposo adesso, cambia forma subito (anche da un logo a un altro)
    if (this.stato === "riposo") { this.forma = "globo"; this.vaiA(r.forma); }
  }

  imposta(stato: Stato) {
    if (stato === this.stato) return;
    this.stato = stato;
    const m = MODI[stato];
    if (m.errore) this.erroreDa = this.ultimo;
    this.chiediForma(m.forma);
  }

  /** La forma cambia subito se l'ultima è lì da un po', se no appena ha finito la sosta. */
  private chiediForma(forma: NomeForma) {
    if (forma === this.forma) { this.formaInAttesa = null; return; }
    const ora = performance.now() / 1000;
    if (ora - this.ultimoCambio < SOSTA_FORMA) { this.formaInAttesa = forma; return; }
    this.formaInAttesa = null;
    this.vaiA(forma);
  }

  private vaiA(forma: NomeForma) {
    if (forma !== this.forma) {
      // le posizioni di adesso diventano il punto di partenza del nuovo morph
      for (let i = 0; i < this.n; i++) {
        let k = Math.min(1, Math.max(0, this.mix * 1.6 - this.seed[i]! * 0.6));
        k = k * k * (3 - 2 * k);
        for (let j = 0; j < 3; j++) {
          const q = i * 3 + j;
          this.da[q] = this.da[q]! + (this.a[q]! - this.da[q]!) * k;
        }
      }
      this.a.set(this.forme[forma]);
      this.geo.attributes.position!.needsUpdate = true;
      this.geo.attributes.aTo!.needsUpdate = true;
      this.forma = forma;
      this.mix = 0;
      this.ultimoCambio = performance.now() / 1000;
    }
  }

  /** Un frame della voce vera di Jarvis: volume 0..1 e tre bande (bassi, medi, acuti). */
  voce(v: number, b: [number, number, number]) {
    this.voceVera = { v, b, quando: performance.now() };
  }

  /** Inizio di una parola: un'onda leggera parte dal centro. */
  onda() {
    if (this.ultimo) this.onde.push(this.ultimo);
  }

  /** Volume del microfono, 0..1. */
  volume(v: number) {
    this.ampT = Math.max(0, Math.min(1, v));
    // il più recente al centro della forma d'onda, i vecchi scorrono verso i lati
    this.storia.pop();
    this.storia.unshift(this.ampT);
  }

  /** L'utente parla (o ha smesso): la sfera diventa una forma d'onda e poi torna. */
  utente(parla: boolean) { this.parlaUtenteT = parla ? 1 : 0; }

  avvia() {
    if (this.attiva) return;
    this.attiva = true;
    this.ultimo = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  ferma() {
    this.attiva = false;
    cancelAnimationFrame(this.raf);
  }

  private parola(t: number, sillabe: number) {
    this.onde.push(t);
    const gap = 0.12 + Math.random() * 0.04;
    for (let k = 0; k < sillabe; k++) {
      const accento = k === sillabe - 2 || sillabe === 1 ? 1 : 0.72;
      this.sillabe.push({ at: t + k * gap, a: (0.55 + Math.random() * 0.35) * accento, sp: [0.4 + Math.random() * 0.6, Math.random() * 0.6, Math.random() * 0.4] });
    }
    this.sillabe.sort((a, b) => a.at - b.at);
  }

  private tick(ora: number) {
    if (!this.attiva) return;
    this.raf = requestAnimationFrame(this.tick);
    const t = ora / 1000;
    const dt = Math.min(0.05, this.ultimo ? t - this.ultimo : 0.016);
    this.ultimo = t;
    const m = MODI[this.stato];

    // a riposo basta mezzo frame rate
    this.frame++;
    const leggero = this.stato === "riposo" && this.mix >= 1 && this.parlaUtente < 0.001 && !this.parlaUtenteT
      && !this.formaInAttesa && this.inquadraDa < 0;
    if (leggero && this.frame % 2 === 1) return;
    const passo = leggero ? dt * 2 : dt;

    // smorzamento esponenziale: lo stesso movimento a 60 e a 120 Hz, e anche con un frame saltato
    const ease = (da: number, a: number, vel: number) => da + (a - da) * (1 - Math.exp(-passo * vel));
    if (this.formaInAttesa && t - this.ultimoCambio >= SOSTA_FORMA) { const f = this.formaInAttesa; this.formaInAttesa = null; this.vaiA(f); }
    // grandezza e posizione: verso l'obiettivo, poi ferme (niente lavoro quando sono arrivate)
    if (this.inquadraDa >= 0) {
      const p = Math.min(1, (t - this.inquadraDa) / DURATA_INQUADRA);
      // ease in-out cubica: parte piano, accelera, arriva piano
      const e = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
      this.raggio = this.daRaggio + (this.raggioT - this.daRaggio) * e;
      this.centro = [this.daCentro[0] + (this.centroT[0] - this.daCentro[0]) * e, this.daCentro[1] + (this.centroT[1] - this.daCentro[1]) * e];
      this.scala();
      if (p >= 1) this.inquadraDa = -1;
    }
    const colore = this.parlaUtenteT ? COLORI.ascolto : m.colore;
    for (let k = 0; k < 3; k++) this.col[k] = ease(this.col[k]!, colore[k]!, 2.2);
    if (m.piatta) {
      const base = Math.round(this.rot / (Math.PI * 2)) * Math.PI * 2;
      this.rot = ease(this.rot, base + Math.sin(t * 0.8) * 0.35, 3);
    } else this.rot += (m.giro ?? 0.2) * passo;
    this.tilt = ease(this.tilt, m.piatta ? 0.04 : 0.32, 3);
    this.mix = Math.min(1, this.mix + passo / DURATA_MORPH);
    // circa un secondo per stendersi e per tornare sfera
    this.parlaUtente = ease(this.parlaUtente, this.parlaUtenteT, 3.2);
    if (this.parlaUtente < 0.002 && !this.parlaUtenteT) this.parlaUtente = 0;
    this.densita = ease(this.densita, this.densitaT, 2.5);
    this.vis = ease(this.vis, Math.max(m.vis, this.parlaUtenteT ? 1 : 0), 2);
    this.swirl = ease(this.swirl, m.vortice ? 1 : 0, 2.5);
    this.listen = ease(this.listen, m.ascolto ? 1 : 0, 2.5);
    this.speak = ease(this.speak, m.parla ? 1 : 0, 2.5);
    this.amp = ease(this.amp, 0.12 + this.ampT * 0.88, 12);

    // voce vera se arriva dal server; altrimenti simulata a sillabe (demo)
    const vera = this.voceVera && performance.now() - this.voceVera.quando < 300 ? this.voceVera : null;
    if (vera) {
      this.envT = Math.max(this.envT * 0.6, vera.v);
      this.specT = [vera.b[0] * 1.2, vera.b[1] * 1.2, vera.b[2] * 1.6];
      this.prossimaParola = t + 0.5;
    } else if (m.parla && t > this.prossimaParola) {
      const s = 1 + ((Math.random() * 4) | 0);
      this.parola(t, s);
      this.prossimaParola = t + s * 0.14 + 0.08 + (Math.random() < 0.15 ? 0.35 : 0);
    }
    if (!m.parla && !vera) { this.envT = 0; this.sillabe = []; }
    this.onde = this.onde.filter((w) => t - w < 1.4).slice(-MAX_ONDE);
    while (this.sillabe.length && this.sillabe[0]!.at <= t) {
      const s = this.sillabe.shift()!;
      this.envT = Math.max(this.envT, s.a);
      this.specT = s.sp;
    }
    for (let q = 0; q < 3; q++) this.spec[q] = ease(this.spec[q]!, this.specT[q]!, 10);
    this.env = ease(this.env, this.envT, 22);
    this.envT *= Math.exp(-passo * 7.5);

    // errore: esplode, si ricompone, ricomincia ogni 2,6 secondi
    let scatter = 0;
    if (m.errore) {
      const c = ((t - this.erroreDa) % 2.6) / 2.6;
      scatter = c < 0.08 ? Math.sin((c / 0.08) * Math.PI / 2) : Math.max(0, 1 - (c - 0.08) / 0.55) ** 2;
      scatter *= 0.9;
    }

    const u = this.u;
    u.uTime!.value = t;
    u.uMix!.value = this.mix;
    u.uRot!.value = this.rot;
    u.uTilt!.value = this.tilt;
    u.uVis!.value = this.vis;
    u.uDensita!.value = this.densita;
    u.uSwirl!.value = this.swirl;
    u.uListen!.value = this.listen;
    u.uParlaUtente!.value = this.parlaUtente;
    u.uAmp!.value = this.amp;
    u.uSpeak!.value = Math.max(this.speak, vera ? 0.85 : 0);
    u.uEnv!.value = this.env;
    u.uScatter!.value = scatter;
    u.uGlow!.value = 1 + this.env * 0.7 * this.speak;
    (u.uSpec!.value as THREE.Vector3).set(...this.spec);
    (u.uCol!.value as THREE.Vector3).set(this.col[0] / 255, this.col[1] / 255, this.col[2] / 255);
    const onde = u.uOnde!.value as number[];
    for (let w = 0; w < MAX_ONDE; w++) onde[w] = w < this.onde.length ? t - this.onde[w]! : -1;

    this.renderer.render(this.scena, this.camera);
  }
}
