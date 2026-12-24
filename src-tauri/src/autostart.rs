//! "Starten met Windows": de autostart-vermelding gelijktrekken met de instelling.
//!
//! Alleen schrijven als er iets te wijzigen valt: een programma dat zich bij
//! elke start opnieuw in de autostart zet, kan een virusscanner verdacht vinden.

use std::path::Path;
use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

pub fn sync(app: &AppHandle, wanted: bool) {
    let Ok(exe) = std::env::current_exe() else { return };
    // Een testbuild deelt de instellingen met de geïnstalleerde Dockey en zou
    // anders diens plek in de autostart overnemen (of hem eruit halen).
    if is_cargo_build(&exe) {
        return;
    }
    let auto = app.autolaunch();
    let enabled = auto.is_enabled().unwrap_or(false);
    let result = if wanted && !(enabled && registered().is_some_and(|r| points_to(&r, &exe))) {
        auto.enable()
    } else if !wanted && enabled {
        auto.disable()
    } else {
        return;
    };
    if let Err(e) = result {
        crate::util::log(&format!("autostart bijwerken mislukt: {e}"));
    }
}

/// Wat er nu in de autostart van deze gebruiker staat. De plug-in kan dat niet vertellen.
fn registered() -> Option<String> {
    windows_registry::CURRENT_USER
        .open("Software\\Microsoft\\Windows\\CurrentVersion\\Run")
        .and_then(|run| run.get_string("Dockey"))
        .ok()
}

/// De plug-in schrijft het pad met een spatie erachter (daar komen de argumenten).
fn points_to(entry: &str, exe: &Path) -> bool {
    entry.trim_end().eq_ignore_ascii_case(&exe.display().to_string())
}

/// Staat dit exe-bestand in de uitvoermap van cargo (target\release of target\debug)?
// shortcut: een eigen CARGO_TARGET_DIR met een andere naam herkent dit niet; aanpassen als iemand die gebruikt.
fn is_cargo_build(exe: &Path) -> bool {
    let parts: Vec<_> = exe.iter().map(|p| p.to_string_lossy().to_ascii_lowercase()).collect();
    parts.windows(2).any(|w| w[0] == "target" && (w[1] == "release" || w[1] == "debug"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn testbuild_herkennen() {
        assert!(is_cargo_build(Path::new(r"D:\code\Dockey\src-tauri\target\release\dockey.exe")));
        assert!(is_cargo_build(Path::new(r"D:\code\Dockey\src-tauri\Target\debug\dockey.exe")));
        assert!(!is_cargo_build(Path::new(r"C:\Users\ik\AppData\Local\Programs\Dockey\dockey.exe")));
        assert!(!is_cargo_build(Path::new(r"D:\release\dockey.exe")));
    }

    #[test]
    fn vermelding_wijst_naar_dit_bestand() {
        let exe = Path::new(r"C:\Programs\Dockey\dockey.exe");
        assert!(points_to(r"C:\Programs\Dockey\dockey.exe ", exe));
        assert!(points_to(r"c:\programs\dockey\Dockey.exe", exe));
        assert!(!points_to(r"D:\code\target\release\dockey.exe ", exe));
    }
}
