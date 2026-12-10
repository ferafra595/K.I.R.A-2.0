# Voce Qwen3-TTS (Apache-2.0) per Jarvis: un processo sempre acceso con il modello caricato.
# Lo avvia il server con il Python che Jarvis installa in .jarvis/modelli/qwen (mai quello di sistema).
#
#   python qwen.py <cartella del modello> <mlx|torch> <voci|create> <riferimento.wav> <testo del riferimento>
# "voci": il modello con le voci preimpostate (voce = Aiden, Serena...), stile in "istruzione".
# "create": il modello Base rifà una voce dal suo riferimento (riferimento + testoRiferimento nella
# richiesta). I riferimenti sono voci inventate con il modello VoiceDesign, mai la voce di una persona.
#
# Riga per riga su stdin (JSON):
#   {"id": 1, "testo": "...", "voce": "Aiden", "istruzione": "", "lingua": "italian"}
#   {"id": 2, "testo": "...", "riferimento": ".../maggiordomo.wav", "testoRiferimento": "...", "lingua": "italian"}
#   {"annulla": 1}
# Su stdout (JSON, una riga per messaggio):
#   {"pronto": true, "rate": 24000}
#   {"id": 1, "pcm": "<base64 int16 mono>"}   uno o più pezzi, man mano che escono
#   {"id": 1, "fine": true} | {"id": 1, "errore": "..."}
#
# mlx (Mac con Apple Silicon): streaming vero, il primo pezzo esce in circa 0,3 s.
# torch (Linux, Windows, Mac Intel): la frase esce intera; in tempo reale serve una scheda NVIDIA.
import base64
import json
import queue
import sys
import threading

import numpy as np

cartella, motore, tipo = sys.argv[1], sys.argv[2], sys.argv[3]
rif_prova, testo_rif_prova = sys.argv[4], sys.argv[5]
uscita = sys.stdout
sys.stdout = sys.stderr  # le librerie che stampano non devono sporcare il canale
lock = threading.Lock()
richieste: "queue.Queue[dict]" = queue.Queue()
annullate: set = set()


def scrivi(m: dict):
    with lock:
        uscita.write(json.dumps(m) + "\n")
        uscita.flush()


def pcm(audio) -> str:
    a = np.clip(np.asarray(audio, dtype=np.float32).reshape(-1), -1, 1)
    return base64.b64encode((a * 32767).astype("<i2").tobytes()).decode()


def leggi():
    for riga in sys.stdin:
        try:
            m = json.loads(riga)
        except ValueError:
            continue
        if "annulla" in m:
            annullate.add(m["annulla"])
        else:
            richieste.put(m)
    richieste.put({"esci": True})


if motore == "mlx":
    from mlx_audio.tts.utils import load_model

    modello = load_model(cartella)
    rate = modello.sample_rate

    def genera(r: dict):
        if tipo == "create":
            k = {"ref_audio": r["riferimento"], "ref_text": r["testoRiferimento"]}
        else:
            k = {"voice": r.get("voce") or None, "instruct": r.get("istruzione") or None}
        for p in modello.generate(text=r["testo"], lang_code=r.get("lingua", "italian"), stream=True, streaming_interval=0.4, **k):
            if r["id"] in annullate:
                return
            yield p.audio

else:
    import torch
    from qwen_tts import Qwen3TTSModel

    cuda = torch.cuda.is_available()
    modello = Qwen3TTSModel.from_pretrained(
        cartella,
        device_map="cuda:0" if cuda else "cpu",
        dtype=torch.bfloat16 if cuda else torch.float32,
    )
    rate = 24000
    prompt: dict = {}  # il riferimento si prepara una volta sola per voce

    def genera(r: dict):
        lingua = r.get("lingua", "italian").capitalize()
        if tipo == "create":
            f = r["riferimento"]
            if f not in prompt:
                prompt[f] = modello.create_voice_clone_prompt(ref_audio=f, ref_text=r["testoRiferimento"], x_vector_only_mode=False)
            wavs, sr = modello.generate_voice_clone(text=r["testo"], language=lingua, voice_clone_prompt=prompt[f])
        else:
            wavs, sr = modello.generate_custom_voice(text=r["testo"], language=lingua, speaker=r["voce"], instruct=r.get("istruzione") or None)
        yield wavs[0]

# un giro a vuoto: la prima frase vera parte subito
prova = {"id": -1, "testo": "Pronto.", "voce": "Aiden"} if tipo == "voci" else {"id": -1, "testo": "Pronto.", "riferimento": rif_prova, "testoRiferimento": testo_rif_prova}
for _ in genera(prova):
    pass
scrivi({"pronto": True, "rate": rate})
threading.Thread(target=leggi, daemon=True).start()

while True:
    r = richieste.get()
    if r.get("esci"):
        break
    try:
        for audio in genera(r):
            if r["id"] in annullate:
                break
            scrivi({"id": r["id"], "pcm": pcm(audio)})
        scrivi({"id": r["id"], "fine": True})
    except Exception as e:  # una frase che non va non deve fermare la voce
        scrivi({"id": r["id"], "errore": str(e)[:300]})
    annullate.discard(r["id"])
