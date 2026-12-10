// Vedere: la foto dello schermo e il testo copiato negli appunti, per il capo.
// Solo quando l'utente lo chiede: se il comando non parla di schermo o di appunti, Jarvis
// chiede il permesso a voce (una pagina web non deve poter far guardare lo schermo all'agente).
// La foto passa da un file temporaneo fuori dalla cartella di lavoro e poi si cancella.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Il comando dell'utente chiede di guardare lo schermo? */
export const CHIEDE_SCHERMO = /schermo|screen|guarda|vedi\b|vedere|cosa vedi|finestra|questa pagina|questo (sito|errore|grafico|messaggio|file)|che c'è qui|leggi (qui|questo|quello)/i;
/** Il comando dell'utente parla degli appunti? */
export const CHIEDE_APPUNTI = /appunt|copiat|copiato|incoll|clipboard/i;

const LATO = 1600;

/** Comandi da provare in ordine per fare la foto in `file`. */
export function comandiFoto(file: string, piattaforma = process.platform): string[][] {
  if (piattaforma === "darwin") return [["screencapture", "-x", "-m", "-t", "jpg", file]];
  if (piattaforma === "win32") {
    const ps = [
      "Add-Type -AssemblyName System.Windows.Forms,System.Drawing",
      "$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds",
      "$f=New-Object System.Drawing.Bitmap $b.Width,$b.Height",
      "$g=[System.Drawing.Graphics]::FromImage($f)",
      "$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size)",
      `$s=[Math]::Min(1,${LATO}/$b.Width)`,
      "$o=New-Object System.Drawing.Bitmap $f,([int]($b.Width*$s)),([int]($b.Height*$s))",
      `$o.Save('${file.replace(/'/g, "''")}',[System.Drawing.Imaging.ImageFormat]::Jpeg)`,
    ].join(";");
    return [["powershell", "-NoProfile", "-NonInteractive", "-Command", ps]];
  }
  // Linux: Wayland (grim), GNOME, KDE, poi X11
  return [["grim", file], ["gnome-screenshot", "-f", file], ["spectacle", "-b", "-n", "-o", file], ["import", "-window", "root", file], ["scrot", "-o", file]];
}

export function comandiAppunti(piattaforma = process.platform): string[][] {
  if (piattaforma === "darwin") return [["pbpaste"]];
  if (piattaforma === "win32") return [["powershell", "-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Raw"]];
  return [["wl-paste", "-n"], ["xclip", "-selection", "clipboard", "-o"], ["xsel", "-ob"]];
}

async function prova(cmd: string[]): Promise<{ ok: boolean; out: string }> {
  try {
    const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
    const t = setTimeout(() => p.kill(), 15_000);
    const out = await new Response(p.stdout).text();
    clearTimeout(t);
    return { ok: (await p.exited) === 0, out };
  } catch {
    return { ok: false, out: "" }; // il programma non c'è
  }
}

function tipo(b: Uint8Array): string {
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  return "";
}

export async function fotoSchermo(piattaforma = process.platform): Promise<{ data: string; mimeType: string }> {
  const dir = mkdtempSync(join(tmpdir(), "jarvis-schermo-"));
  const file = join(dir, piattaforma === "linux" ? "schermo.png" : "schermo.jpg");
  try {
    for (const cmd of comandiFoto(file, piattaforma)) {
      if (!(await prova(cmd)).ok || !existsSync(file)) continue;
      // su macOS si rimpicciolisce: meno token, si legge lo stesso
      if (piattaforma === "darwin") await prova(["sips", "-Z", String(LATO), file]);
      const b = readFileSync(file);
      const mime = tipo(b);
      if (b.length > 1000 && mime) return { data: b.toString("base64"), mimeType: mime };
    }
    throw new Error(piattaforma === "darwin"
      ? "non riesco a fare la foto dello schermo: serve il permesso Registrazione dello schermo per Jarvis in Impostazioni di Sistema, Privacy e sicurezza"
      : piattaforma === "linux"
        ? "non riesco a fare la foto dello schermo: serve uno di grim, gnome-screenshot, spectacle, ImageMagick (import) o scrot"
        : "non riesco a fare la foto dello schermo");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function leggiAppunti(piattaforma = process.platform): Promise<string> {
  for (const cmd of comandiAppunti(piattaforma)) {
    const r = await prova(cmd);
    if (r.ok) {
      const t = r.out.replace(/\r\n/g, "\n").trim();
      if (!t) return "Gli appunti sono vuoti (o contengono un'immagine o un file, che non leggo).";
      return t.length > 20_000 ? `${t.slice(0, 20_000)}\n[... tagliato, erano ${t.length} caratteri]` : t;
    }
  }
  throw new Error(piattaforma === "linux" ? "non riesco a leggere gli appunti: serve wl-paste, xclip o xsel" : "non riesco a leggere gli appunti");
}
