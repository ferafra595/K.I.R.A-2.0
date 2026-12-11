// Guscio Tauri di Jarvis: icona nella barra dei menu, scorciatoia globale,
// finestra overlay e finestra a schermo intero. Il server Bun gira come sidecar.

mod aggiornamenti;
use std::net::TcpStream;
use std::io::Write;
use std::path::PathBuf;

fn registra_server(testo: &str) {
    if let Some(base) = std::env::var_os("APPDATA") {
        let dir = PathBuf::from(base).join("jarvis");
        let _ = std::fs::create_dir_all(&dir);
        let file = dir.join("desktop.log");
        if std::fs::metadata(&file).map(|m| m.len() > 2_000_000).unwrap_or(false) { let _ = std::fs::remove_file(&file); }
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(file) { let _ = writeln!(f, "{testo}"); }
    }
}
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const SERVER: &str = "http://127.0.0.1:7777";
const OVERLAY_W: f64 = 520.0;
const OVERLAY_H: f64 = 220.0;
const MARGINE: f64 = 16.0;

#[derive(Default)]
struct Stato {
    server: Mutex<Option<CommandChild>>,
    mic_spento: Mutex<bool>,
    menu_overlay: Mutex<Option<CheckMenuItem<Wry>>>,
    menu_mic: Mutex<Option<CheckMenuItem<Wry>>>,
    /// lo schermo scelto nelle Impostazioni (id di `id_monitor`); None = quello del puntatore
    schermo_scelto: Mutex<Option<String>>,
}

/// Manda una riga JSON al server sullo stdin del sidecar.
fn al_server(app: &AppHandle, json: serde_json::Value) {
    let stato = app.state::<Stato>();
    let mut guard = stato.server.lock().unwrap();
    match guard.as_mut() {
        Some(figlio) => {
            let mut riga = json.to_string();
            riga.push('\n');
            if let Err(e) = figlio.write(riga.as_bytes()) {
                eprintln!("jarvis: scrittura al server fallita: {e}");
            }
        }
        None => eprintln!("jarvis: server esterno, comando non inviato: {json}"),
    }
}

fn aspetta_server(max: Duration) -> bool {
    let inizio = Instant::now();
    while inizio.elapsed() < max {
        if TcpStream::connect_timeout(&"127.0.0.1:7777".parse().unwrap(), Duration::from_millis(200)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

fn avvia_server(app: &AppHandle) -> tauri::Result<()> {
    if std::env::var("JARVIS_SERVER_ESTERNO").is_ok() {
        println!("jarvis: uso il server già avviato (JARVIS_SERVER_ESTERNO)");
        return Ok(());
    }
    let mut comando = app
        .shell()
        .sidecar("jarvis-server")
        .map_err(|e| tauri::Error::Anyhow(e.into()))?
        .env("JARVIS_SIDECAR", "1");
    // Risorse dell'app (vedi server/scripts/compile.ts): addon nativi, istruzioni iniziali, campioni.
    if let Ok(dir) = app.path().resource_dir() {
        let dir = if cfg!(target_os = "windows") {
            let raw = dir.to_string_lossy();
            if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
                PathBuf::from(format!(r"\\{unc}"))
            } else if let Some(normal) = raw.strip_prefix(r"\\?\") {
                PathBuf::from(normal)
            } else { dir.clone() }
        } else { dir };
        let r = dir.join("risorse");
        if r.exists() {
            comando = comando
                .env("JARVIS_RISORSE", &r)
                .env("JARVIS_NATIVO", r.join("nativo"))
                .env("JARVIS_MODELLO_WORKSPACE", r.join("modello-workspace"));
        }
    }
    #[cfg(target_os = "windows")]
    {
        // Stesso percorso del lancio manuale; mantiene eventuale cartella personalizzata.
        if let Ok(home) = std::env::var("USERPROFILE") {
            let personalizzata = std::env::var_os("JARVIS_CARTELLA").map(PathBuf::from)
                .or_else(|| std::env::var_os("APPDATA").and_then(|p| std::fs::read_to_string(PathBuf::from(p).join("jarvis").join("cartella")).ok()).filter(|p| !p.trim().is_empty()).map(|p| PathBuf::from(p.trim())));
            let lavoro = personalizzata.unwrap_or_else(|| PathBuf::from(home).join("jarvis-workspace"));
            if lavoro.is_absolute() && lavoro.is_dir() { comando = comando.current_dir(&lavoro); }
        }
        registra_server("Avvio sidecar Windows");
    }
    let (mut rx, figlio) = comando
        .spawn()
        .map_err(|e| tauri::Error::Anyhow(e.into()))?;
    *app.state::<Stato>().server.lock().unwrap() = Some(figlio);
    let h = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(ev) = rx.recv().await {
            match ev {
                CommandEvent::Stdout(l) => {
                    for riga in String::from_utf8_lossy(&l).lines() {
                        match riga.strip_prefix("@@jarvis ") {
                            Some(json) => match serde_json::from_str::<serde_json::Value>(json) {
                                Ok(v) => {
                                    let h2 = h.clone();
                                    let _ = h.run_on_main_thread(move || dal_server(&h2, v));
                                }
                                Err(e) => eprintln!("jarvis: riga del server non valida: {e}"),
                            },
                            None => println!("[server] {riga}"),
                        }
                    }
                }
                CommandEvent::Stderr(l) => { registra_server(&format!("[stderr] {}", String::from_utf8_lossy(&l))); eprint!("[server] {}", String::from_utf8_lossy(&l)); },
                CommandEvent::Terminated(t) => { registra_server(&format!("Server terminato: {:?}", t.code)); eprintln!("[server] terminato: {:?}", t.code); },
                _ => {}
            }
        }
    });
    Ok(())
}

fn crea_finestre(app: &AppHandle) -> tauri::Result<()> {
    let url = |p: &str| WebviewUrl::External(format!("{SERVER}{p}").parse().unwrap());

    let overlay = WebviewWindowBuilder::new(app, "overlay", url("/overlay"))
        .title("Jarvis")
        .inner_size(OVERLAY_W, OVERLAY_H)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .focused(false)
        .visible(false)
        .build()?;
    overlay.set_ignore_cursor_events(true)?;
    posiziona_overlay(app, &overlay)?;

    WebviewWindowBuilder::new(app, "schermo", url("/schermo"))
        .title("Jarvis")
        .background_color(tauri::window::Color(7, 8, 10, 255))
        .decorations(false)
        .visible(false)
        .build()?;
    Ok(())
}

/// Un id per riconoscere un monitor: nome e posizione (due monitor uguali hanno lo stesso nome).
fn id_monitor(m: &tauri::Monitor) -> String {
    format!("{}@{},{}", m.name().cloned().unwrap_or_default(), m.position().x, m.position().y)
}

/// Il monitor di Jarvis: quello scelto nelle Impostazioni, se è collegato; se no quello dove sta il
/// puntatore (dove sta lavorando l'utente), se no il principale.
/// Overlay, schermo intero e browser vanno tutti lì.
fn monitor_attivo(app: &AppHandle) -> Option<tauri::Monitor> {
    let scelto = app.state::<Stato>().schermo_scelto.lock().unwrap().clone();
    if let Some(id) = scelto {
        if let Some(m) = app.available_monitors().ok().and_then(|v| v.into_iter().find(|m| id_monitor(m) == id)) {
            return Some(m);
        }
    }
    let dal_puntatore = app
        .cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten());
    dal_puntatore.or_else(|| app.primary_monitor().ok().flatten())
}

/// Area utile del monitor in punti (logici), detta anche al server per la finestra del browser.
fn area_logica(app: &AppHandle, m: &tauri::Monitor) -> (f64, f64, f64, f64) {
    let scala = m.scale_factor();
    let a = m.work_area();
    let area = (
        a.position.x as f64 / scala,
        a.position.y as f64 / scala,
        a.size.width as f64 / scala,
        a.size.height as f64 / scala,
    );
    al_server(app, serde_json::json!({ "t": "area", "x": area.0, "y": area.1, "w": area.2, "h": area.3 }));
    area
}

/// In alto a destra del monitor di Jarvis, sotto la barra dei menu.
fn posiziona_overlay(app: &AppHandle, w: &WebviewWindow) -> tauri::Result<()> {
    if let Some(m) = monitor_attivo(app) {
        let (x, y, larga, _) = area_logica(app, &m);
        w.set_position(tauri::LogicalPosition::new(x + larga - OVERLAY_W - MARGINE, y + MARGINE))?;
    }
    Ok(())
}

fn finestre_visibili(app: &AppHandle) {
    let vis = |l: &str| app.get_webview_window(l).and_then(|w| w.is_visible().ok()).unwrap_or(false);
    al_server(app, serde_json::json!({ "t": "vista", "overlay": vis("overlay"), "schermo": vis("schermo") }));
}

fn schermo_aperto(app: &AppHandle) -> bool {
    app.get_webview_window("schermo").and_then(|w| w.is_visible().ok()).unwrap_or(false)
}

fn mostra_overlay(app: &AppHandle, mostra: bool) {
    // overlay e schermo intero non stanno mai insieme: con lo schermo intero aperto l'overlay resta via
    let mostra = mostra && !schermo_aperto(app);
    if let Some(w) = app.get_webview_window("overlay") {
        // si sposta sul monitor di Jarvis solo quando compare: già visibile resta dov'è
        let visibile = w.is_visible().unwrap_or(false);
        let _ = if !mostra { w.hide() } else if visibile { Ok(()) } else { posiziona_overlay(app, &w).and_then(|_| w.show()) };
    }
    let voce = app.state::<Stato>().menu_overlay.lock().unwrap().clone();
    if let Some(v) = voce {
        let _ = v.set_checked(mostra);
    }
    finestre_visibili(app);
}

fn apri_schermo(app: &AppHandle) {
    if let Some(o) = app.get_webview_window("overlay") {
        let _ = o.hide();
    }
    let voce = app.state::<Stato>().menu_overlay.lock().unwrap().clone();
    if let Some(v) = voce {
        let _ = v.set_checked(false);
    }
    if let Some(w) = app.get_webview_window("schermo") {
        // Fullscreen "semplice": niente nuovo Space né animazione, funziona anche senza bordi.
        // Un'app "accessory" non diventa mai l'app attiva, e allora macOS lascia
        // sopra la barra dei menu di un'altra app. Diventiamo "regular" finché è aperto.
        #[cfg(target_os = "macos")]
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
        // sul monitor di Jarvis: il fullscreen semplice riempie lo schermo dove sta la finestra
        if !w.is_visible().unwrap_or(false) {
            if let Some(m) = monitor_attivo(app) {
                let scala = m.scale_factor();
                let (p, d) = (m.position(), m.size());
                let _ = w.set_position(tauri::LogicalPosition::new(p.x as f64 / scala, p.y as f64 / scala));
                let _ = w.set_size(tauri::LogicalSize::new(d.width as f64 / scala, d.height as f64 / scala));
                area_logica(app, &m);
            }
        }
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.set_simple_fullscreen(true);
        // Esc dalla pagina arriva solo se il WebView ha il fuoco, e macOS non glielo dà
        // finché l'utente non clicca. Finché lo schermo intero è aperto, Esc è del guscio.
        let _ = app.global_shortcut().register(esc());
    }
    finestre_visibili(app);
}

/// I monitor collegati, per la scelta nelle Impostazioni (misure in punti, da sinistra a destra).
fn manda_schermi(app: &AppHandle) {
    let principale = app.primary_monitor().ok().flatten().map(|m| id_monitor(&m));
    let mut elenco: Vec<serde_json::Value> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let s = m.scale_factor();
            let id = id_monitor(m);
            serde_json::json!({
                "id": id,
                "nome": m.name().cloned().unwrap_or_default(),
                "x": m.position().x as f64 / s,
                "y": m.position().y as f64 / s,
                "w": (m.size().width as f64 / s).round(),
                "h": (m.size().height as f64 / s).round(),
                "principale": principale.as_deref() == Some(id.as_str()),
            })
        })
        .collect();
    elenco.sort_by(|a, b| a["x"].as_f64().unwrap_or(0.0).total_cmp(&b["x"].as_f64().unwrap_or(0.0)));
    al_server(app, serde_json::json!({ "t": "schermi", "elenco": elenco }));
}

/// Comandi dal server (righe "@@jarvis {json}" sullo stdout del sidecar).
fn dal_server(app: &AppHandle, m: serde_json::Value) {
    match m["t"].as_str() {
        Some("chiedi-schermi") => manda_schermi(app),
        Some("schermo") => {
            let id = m["id"].as_str().filter(|s| !s.is_empty()).map(String::from);
            *app.state::<Stato>().schermo_scelto.lock().unwrap() = id;
            // l'overlay già visibile si sposta subito sul nuovo schermo
            if let Some(w) = app.get_webview_window("overlay") {
                if w.is_visible().unwrap_or(false) {
                    let _ = posiziona_overlay(app, &w);
                }
            }
        }
        Some("mostra") => match m["vista"].as_str() {
            Some("overlay") => mostra_overlay(app, true),
            Some("schermo") => apri_schermo(app),
            Some("impostazioni") => apri_impostazioni(app),
            Some("benvenuto") => apri_benvenuto(app),
            Some("benvenuto-via") => {
                if let Some(w) = app.get_webview_window("benvenuto") {
                    let _ = w.close();
                }
            }
            Some("nessuna") => {
                chiudi_schermo(app.clone());
                mostra_overlay(app, false);
            }
            // a fine risposta: l'overlay si toglie, lo schermo intero resta se è aperto
            Some("overlay-via") => mostra_overlay(app, false),
            _ => {}
        },
        // il Chrome di Jarvis davanti (sopra lo schermo intero): da macOS 14 un'app può prendersi
        // il primo piano solo se gliela cede quella attiva, cioè Jarvis
        Some("attiva") => {
            #[cfg(target_os = "macos")]
            if let Some(pid) = m["pid"].as_i64() {
                use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
                if let Some(a) = NSRunningApplication::runningApplicationWithProcessIdentifier(pid as i32) {
                    a.activateWithOptions(NSApplicationActivationOptions::ActivateAllWindows);
                }
            }
        }
        Some("mic") => {
            let acceso = m["acceso"].as_bool().unwrap_or(true);
            let stato = app.state::<Stato>();
            *stato.mic_spento.lock().unwrap() = !acceso;
            let voce = stato.menu_mic.lock().unwrap().clone();
            if let Some(v) = voce {
                let _ = v.set_checked(!acceso);
            }
        }
        _ => {}
    }
}

/// Finestra normale con le Impostazioni, creata quando serve.
fn apri_impostazioni(app: &AppHandle) {
    apri_pagina(app, "impostazioni", "Jarvis: impostazioni", (760.0, 860.0), (520.0, 480.0), true, (11, 12, 15));
}

/// Configurazione guidata: misura fissa, come nei mock.
fn apri_benvenuto(app: &AppHandle) {
    apri_pagina(app, "benvenuto", "Benvenuto", (1100.0, 700.0), (1100.0, 700.0), false, (7, 8, 10));
}

/// Una finestra normale che carica una pagina del server (`/<etichetta>`).
fn apri_pagina(app: &AppHandle, etichetta: &str, titolo: &str, misura: (f64, f64), minima: (f64, f64), ridimensiona: bool, sfondo: (u8, u8, u8)) {
    if let Some(w) = app.get_webview_window(etichetta) {
        let _ = w.show();
        let _ = w.set_focus();
    } else {
        let url = WebviewUrl::External(format!("{SERVER}/{etichetta}").parse().unwrap());
        match WebviewWindowBuilder::new(app, etichetta, url)
            .title(titolo)
            .inner_size(misura.0, misura.1)
            .min_inner_size(minima.0, minima.1)
            .resizable(ridimensiona)
            .background_color(tauri::window::Color(sfondo.0, sfondo.1, sfondo.2, 255))
            .center()
            .build()
        {
            Ok(w) => {
                let _ = w.set_focus();
            }
            Err(e) => eprintln!("jarvis: finestra {etichetta}: {e}"),
        }
    }
    aggiorna_politica(app);
}

/// Un'app "accessory" (solo icona nella barra dei menu) non prende mai il fuoco:
/// diventiamo "regular" finché è aperta una finestra con cui si interagisce.
fn aggiorna_politica(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let vis = |l: &str| app.get_webview_window(l).and_then(|w| w.is_visible().ok()).unwrap_or(false);
        let regular = vis("schermo") || vis("impostazioni") || vis("benvenuto");
        let _ = app.set_activation_policy(if regular { tauri::ActivationPolicy::Regular } else { tauri::ActivationPolicy::Accessory });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

fn esc() -> Shortcut {
    Shortcut::new(None, Code::Escape)
}

#[tauri::command]
fn chiudi_schermo(app: AppHandle) {
    if app.global_shortcut().is_registered(esc()) {
        let _ = app.global_shortcut().unregister(esc());
    }
    if let Some(w) = app.get_webview_window("schermo") {
        let _ = w.set_simple_fullscreen(false);
        let _ = w.hide();
    }
    aggiorna_politica(&app);
    finestre_visibili(&app);
}

#[cfg(debug_assertions)]
fn prova_menu(app: AppHandle) {
    let passo = |nome: &str, secondi: u64| {
        println!("prova: {nome}");
        std::thread::sleep(Duration::from_secs(secondi));
    };
    passo("inizio", 2);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || mostra_overlay(&h, true));
    passo("overlay visibile", 4);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || al_server(&h, serde_json::json!({ "t": "mic", "acceso": false })));
    passo("microfono spento", 1);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || apri_schermo(&h));
    passo("schermo intero", 5);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || chiudi_schermo(h));
    passo("schermo chiuso", 3);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || h.exit(0));
}

pub fn run() {
    let alt_spazio = Shortcut::new(Some(Modifiers::ALT), Code::Space);

    let app = tauri::Builder::default()
        .manage(Stato::default())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, sc, ev| {
                    if ev.state() != ShortcutState::Pressed {
                        return;
                    }
                    if sc == &alt_spazio {
                        mostra_overlay(app, true);
                        al_server(app, serde_json::json!({ "t": "scorciatoia" }));
                    } else if sc == &esc() {
                        chiudi_schermo(app.clone());
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![chiudi_schermo])
        .on_window_event(|w, ev| {
            // chiusa la finestra delle Impostazioni: si torna solo icona nella barra dei menu
            if (w.label() == "impostazioni" || w.label() == "benvenuto") && matches!(ev, WindowEvent::Destroyed) {
                aggiorna_politica(w.app_handle());
            }
        })
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let h = app.handle().clone();
            avvia_server(&h)?;
            if !aspetta_server(Duration::from_secs(10)) {
                eprintln!("jarvis: il server non risponde su {SERVER}");
            }
            crea_finestre(&h)?;

            let voce_overlay = CheckMenuItem::with_id(app, "overlay", "Overlay", true, false, None::<&str>)?;
            let voce_schermo = MenuItem::with_id(app, "schermo", "Schermo intero", true, None::<&str>)?;
            let voce_mic = CheckMenuItem::with_id(app, "mic", "Microfono spento", true, false, None::<&str>)?;
            let voce_impostazioni = MenuItem::with_id(app, "impostazioni", "Impostazioni…", true, None::<&str>)?;
            let voce_aggiorna = MenuItem::with_id(app, "aggiorna", "Controlla aggiornamenti…", true, None::<&str>)?;
            let voce_esci = MenuItem::with_id(app, "esci", "Esci", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[
                &voce_overlay, &voce_schermo, &voce_mic,
                &PredefinedMenuItem::separator(app)?, &voce_impostazioni,
                &voce_aggiorna, &PredefinedMenuItem::separator(app)?, &voce_esci,
            ])?;
            {
                let stato = app.state::<Stato>();
                *stato.menu_overlay.lock().unwrap() = Some(voce_overlay.clone());
                *stato.menu_mic.lock().unwrap() = Some(voce_mic.clone());
            }

            let icona = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;
            TrayIconBuilder::with_id("jarvis")
                .icon_templated(icona)
                .tooltip("Jarvis")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(move |app, ev| match ev.id().as_ref() {
                    "overlay" => {
                        let vis = app.get_webview_window("overlay").and_then(|w| w.is_visible().ok()).unwrap_or(false);
                        mostra_overlay(app, !vis);
                    }
                    "schermo" => apri_schermo(app),
                    "impostazioni" => apri_impostazioni(app),
                    "mic" => {
                        let stato = app.state::<Stato>();
                        let spento = {
                            let mut m = stato.mic_spento.lock().unwrap();
                            *m = !*m;
                            *m
                        };
                        al_server(app, serde_json::json!({ "t": "mic", "acceso": !spento }));
                        let voce = stato.menu_mic.lock().unwrap().clone();
                        if let Some(v) = voce {
                            let _ = v.set_checked(spento);
                        }
                    }
                    "aggiorna" => aggiornamenti::controlla(app.clone(), true),
                    "esci" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            app.global_shortcut().register(alt_spazio)?;
            aggiornamenti::controlla(h.clone(), false);

            // Solo in debug: JARVIS_PROVA=1 esegue le azioni del menu in sequenza, per i test;
            // JARVIS_PROVA=schermo|overlay apre solo quella finestra.
            #[cfg(debug_assertions)]
            match std::env::var("JARVIS_PROVA").as_deref() {
                Ok("schermo") => {
                    // come dal menu: dopo l'avvio, non dentro setup
                    let h = app.handle().clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_secs(2));
                        let h2 = h.clone();
                        let _ = h.run_on_main_thread(move || apri_schermo(&h2));
                    });
                }
                Ok("overlay") => mostra_overlay(app.handle(), true),
                Ok("impostazioni") => apri_impostazioni(app.handle()),
                Ok("benvenuto") => apri_benvenuto(app.handle()),
                Ok(_) => {
                    let h = app.handle().clone();
                    std::thread::spawn(move || prova_menu(h));
                }
                Err(_) => {}
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("avvio dell'app Tauri");

    app.run(|app, ev| {
        if let RunEvent::Exit = ev {
            if let Some(figlio) = app.state::<Stato>().server.lock().unwrap().take() {
                let _ = figlio.kill();
            }
        }
    });
}
