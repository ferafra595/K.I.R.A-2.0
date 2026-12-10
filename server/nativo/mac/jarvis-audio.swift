// jarvis-audio: microfono e altoparlante di Jarvis su macOS con la cancellazione dell'eco
// del sistema (voice processing, la stessa delle chiamate). Funziona solo se la voce di Jarvis
// passa dallo stesso motore audio: per questo qui c'è sia la cattura sia la riproduzione.
//
// Protocollo su stdin/stdout, messaggi binari: [tipo: 1 byte][lunghezza: UInt32 LE][dati]
//   server -> qui:  P = PCM Int16 LE mono 24 kHz da suonare
//                   S = zitto subito (svuota la coda)
//                   M = microfono acceso (1) o spento (0)
//   qui -> server:  R = pronto (JSON con rate e canali dell'ingresso, e `uscita`: latenza dell'altoparlante in secondi)
//                   A = frame del microfono già ripulito: 512 campioni Int16 LE mono 16 kHz
//                   E = errore (testo)
// Esce quando stdin si chiude.
import AVFoundation
import Foundation

let uscita = FileHandle.standardOutput
let blocco = NSLock()

func scrivi(_ tipo: Character, _ dati: Data) {
    var testa = Data([tipo.asciiValue!])
    var n = UInt32(dati.count).littleEndian
    withUnsafeBytes(of: &n) { testa.append(contentsOf: $0) }
    testa.append(dati)
    blocco.lock()
    uscita.write(testa)
    blocco.unlock()
}

func errore(_ s: String) { scrivi("E", s.data(using: .utf8) ?? Data()) }

let motore = AVAudioEngine()
let ingresso = motore.inputNode

do {
    // JARVIS_AEC=0 solo per le prove: stessa catena senza cancellazione dell'eco
    try ingresso.setVoiceProcessingEnabled(ProcessInfo.processInfo.environment["JARVIS_AEC"] != "0")
} catch {
    errore("voice processing non disponibile: \(error.localizedDescription)")
    exit(2)
}
if #available(macOS 14.0, *) {
    // il voice processing abbassa l'audio delle altre app: lo teniamo al minimo
    ingresso.voiceProcessingOtherAudioDuckingConfiguration =
        AVAudioVoiceProcessingOtherAudioDuckingConfiguration(enableAdvancedDucking: false, duckingLevel: .min)
}

// riproduzione: la voce di Jarvis arriva a 24 kHz mono
let lettore = AVAudioPlayerNode()
let formatoVoce = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)!
motore.attach(lettore)
// Il collegamento automatico mixer -> uscita sceglie 44,1 kHz e con il voice processing l'avvio
// fallisce (-10875) se l'hardware va a 48 kHz: lo colleghiamo noi, mono, alla frequenza vera.
let rateUscita = motore.outputNode.outputFormat(forBus: 0).sampleRate
motore.connect(motore.mainMixerNode, to: motore.outputNode,
               format: AVAudioFormat(standardFormatWithSampleRate: rateUscita > 0 ? rateUscita : 48000, channels: 1))
motore.connect(lettore, to: motore.mainMixerNode, format: formatoVoce)

// cattura: con il voice processing l'ingresso può avere più canali; il primo è quello ripulito
let formatoIn = ingresso.outputFormat(forBus: 0)
let monoIn = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: formatoIn.sampleRate, channels: 1, interleaved: false)!
let formato16 = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
guard let convertitore = AVAudioConverter(from: monoIn, to: formato16) else {
    errore("conversione a 16 kHz non disponibile (\(formatoIn))")
    exit(2)
}

let statoMic = NSLock()
var micAcceso = false
var accumulo: [Int16] = []
let FRAME = 512

ingresso.installTap(onBus: 0, bufferSize: 1024, format: formatoIn) { buf, _ in
    statoMic.lock(); let acceso = micAcceso; statoMic.unlock()
    guard acceso, let canali = buf.floatChannelData, buf.frameLength > 0 else { return }
    guard let mono = AVAudioPCMBuffer(pcmFormat: monoIn, frameCapacity: buf.frameLength) else { return }
    mono.frameLength = buf.frameLength
    memcpy(mono.floatChannelData![0], canali[0], Int(buf.frameLength) * MemoryLayout<Float>.size)
    let capienza = AVAudioFrameCount(Double(buf.frameLength) * 16000 / formatoIn.sampleRate) + 64
    guard let fuori = AVAudioPCMBuffer(pcmFormat: formato16, frameCapacity: capienza) else { return }
    var dato = false
    var err: NSError?
    convertitore.convert(to: fuori, error: &err) { _, stato in
        if dato { stato.pointee = .noDataNow; return nil }
        dato = true
        stato.pointee = .haveData
        return mono
    }
    if err != nil || fuori.frameLength == 0 { return }
    accumulo.append(contentsOf: UnsafeBufferPointer(start: fuori.int16ChannelData![0], count: Int(fuori.frameLength)))
    while accumulo.count >= FRAME {
        let frame = Array(accumulo[0..<FRAME])
        accumulo.removeFirst(FRAME)
        scrivi("A", frame.withUnsafeBufferPointer { Data(buffer: $0) })
    }
}

do {
    motore.prepare()
    try motore.start()
    lettore.play()
} catch {
    errore("avvio audio fallito: \(error.localizedDescription)")
    exit(2)
}
// quanto ci mette l'audio scritto ad arrivare all'altoparlante: l'HUD accende le parole con quel ritardo
let latenza = max(0, motore.outputNode.presentationLatency) + Double(motore.outputNode.outputFormat(forBus: 0).sampleRate > 0 ? 512 / motore.outputNode.outputFormat(forBus: 0).sampleRate : 0.01)
let pronto = "{\"rate\":\(Int(formatoIn.sampleRate)),\"canali\":\(formatoIn.channelCount),\"uscita\":\(String(format: "%.3f", latenza))}"
scrivi("R", pronto.data(using: .utf8)!)

func leggi(_ n: Int) -> Data? {
    var d = Data()
    while d.count < n {
        let pezzo = FileHandle.standardInput.readData(ofLength: n - d.count)
        if pezzo.isEmpty { return nil }
        d.append(pezzo)
    }
    return d
}

Thread {
    while let testa = leggi(5) {
        let b = [UInt8](testa)
        let n = Int(b[1]) | Int(b[2]) << 8 | Int(b[3]) << 16 | Int(b[4]) << 24
        let dati = n > 0 ? (leggi(n) ?? Data()) : Data()
        switch Character(UnicodeScalar(b[0])) {
        case "P":
            let campioni = dati.count / 2
            guard campioni > 0, let buf = AVAudioPCMBuffer(pcmFormat: formatoVoce, frameCapacity: AVAudioFrameCount(campioni)) else { continue }
            buf.frameLength = AVAudioFrameCount(campioni)
            let dest = buf.floatChannelData![0]
            dati.withUnsafeBytes { (p: UnsafeRawBufferPointer) in
                let src = p.bindMemory(to: Int16.self)
                for i in 0..<campioni { dest[i] = Float(Int16(littleEndian: src[i])) / 32768 }
            }
            lettore.scheduleBuffer(buf, completionHandler: nil)
            if !lettore.isPlaying { lettore.play() }
        case "S":
            lettore.stop()
            lettore.play()
        case "M":
            statoMic.lock(); micAcceso = dati.first == 1; statoMic.unlock()
        default:
            break
        }
    }
    exit(0)
}.start()

dispatchMain()
