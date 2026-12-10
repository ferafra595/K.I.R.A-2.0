// Worker del microfono: la lettura di PvRecorder è bloccante (aspetta il frame),
// quindi gira qui e non nel thread del server.
// Acceso/spento passa da un flag condiviso: il ciclo non può ricevere messaggi mentre legge.
import { caricaPv } from "../nativo/pv.ts";

declare const self: Worker;

const FRAME = 512; // 32 ms a 16 kHz: ~31 valori di volume al secondo

self.onmessage = (e: MessageEvent<{ flag: SharedArrayBuffer }>) => {
  const flag = new Int32Array(e.data.flag);
  let pv;
  try { pv = caricaPv(); } catch (err) { return self.postMessage({ t: "errore", errore: String(err) }); }

  const { handle, status } = pv.init(FRAME, -1, 50);
  if (status !== 0) return self.postMessage({ t: "errore", errore: `init fallito (stato ${status})` });

  let registra = false;
  while (true) {
    if (Atomics.load(flag, 0) === 0) {
      if (registra) { pv.stop(handle); registra = false; self.postMessage({ t: "spento" }); }
      Atomics.wait(flag, 0, 0); // dorme finché il server non riaccende
      continue;
    }
    if (!registra) {
      const st = pv.start(handle);
      if (st !== 0) { self.postMessage({ t: "errore", errore: `start fallito (stato ${st})` }); Atomics.store(flag, 0, 0); continue; }
      registra = true;
      self.postMessage({ t: "acceso", dispositivo: pv.get_selected_device(handle), rate: pv.sample_rate() });
    }
    const pcm = new Int16Array(FRAME);
    const st = pv.read(handle, pcm);
    if (st !== 0) { self.postMessage({ t: "errore", errore: `lettura fallita (stato ${st})` }); Atomics.store(flag, 0, 0); continue; }
    let somma = 0;
    for (let i = 0; i < FRAME; i++) somma += pcm[i]! * pcm[i]!;
    const rms = Math.sqrt(somma / FRAME) / 32768;
    self.postMessage({ t: "frame", rms, pcm }, [pcm.buffer]);
  }
};
