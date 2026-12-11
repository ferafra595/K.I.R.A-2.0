// Aggiornamenti firmati, solo dal guscio nativo; nessun permesso updater esposto al webview.
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_updater::UpdaterExt;
static IN_CORSO: AtomicBool = AtomicBool::new(false);
struct Guardia;
impl Drop for Guardia { fn drop(&mut self) { IN_CORSO.store(false, Ordering::Release); } }

pub fn controlla(app: AppHandle, manuale: bool) {
    // Solo il canale Windows x64 viene pubblicato dal workflow dedicato.
    if !cfg!(all(target_os = "windows", target_arch = "x86_64")) || option_env!("KIRA_UPDATER_ENABLED") != Some("1") {
        if manuale { app.dialog().message("Canale aggiornamenti non configurato per questa versione.").title("K.I.R.A.").show(|_| {}); }
        return;
    }
    if IN_CORSO.swap(true, Ordering::AcqRel) { return; }
    tauri::async_runtime::spawn(async move {
        let _guardia = Guardia;
        if let Err(e) = aggiorna(&app, manuale).await {
            super::registra_server(&format!("Aggiornamento: {e}"));
            if manuale { app.dialog().message(format!("Aggiornamento non riuscito: {e}")).title("K.I.R.A.").show(|_| {}); }
        }
    });
}
async fn aggiorna(app: &AppHandle, manuale: bool) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let h = app.clone();
    let updater = app.updater_builder().on_before_exit(move || {
        if let Some(figlio) = h.state::<super::Stato>().server.lock().unwrap().take() {
            let _ = figlio.kill();
        }
    }).build()?;
    let Some(update) = updater.check().await? else {
        if manuale { app.dialog().message("K.I.R.A. è già aggiornata.").title("Aggiornamenti").show(|_| {}); }
        return Ok(());
    };
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().message(format!("Versione {} disponibile. Salva e termina i lavori in corso prima di confermare. K.I.R.A. verrà riavviata.", update.version))
        .title("Aggiornamento K.I.R.A.")
        .buttons(MessageDialogButtons::OkCancelCustom("Aggiorna".into(), "Più tardi".into()))
        .show(move |ok| { let _ = tx.send(ok); });
    if !rx.await.unwrap_or(false) { return Ok(()); }
    update.download_and_install(|_, _| {}, || {}).await?;
    app.restart();
}
