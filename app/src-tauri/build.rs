fn main() {
    // I comandi dell'app richiedono un permesso esplicito (vedi permissions/ e capabilities/).
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["chiudi_schermo"])),
    )
    .expect("tauri build");
}
