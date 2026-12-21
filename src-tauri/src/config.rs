//! Instellingen: opgeslagen als JSON in %APPDATA%\Dockey\config.json.

use serde::{Deserialize, Serialize};
use std::{fs, path::Path, path::PathBuf};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Widgets {
    pub media: bool,
    pub weather: bool,
    pub system: bool,
    pub network: bool,
    /// Eén knop met wifi, volume en accu, die het paneel met snelle instellingen opent.
    pub quick: bool,
    pub wifi: bool,
    pub volume: bool,
    pub battery: bool,
    pub agenda: bool,
    pub tray: bool,
    pub clock: bool,
}

impl Default for Widgets {
    fn default() -> Self {
        Self { media: true, weather: false, system: true, network: false, quick: true, wifi: false, volume: false, battery: false, agenda: true, tray: true, clock: true }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Weather {
    pub place: String,
    pub lat: f64,
    pub lon: f64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Pinned {
    /// Groepssleutel: exe-pad in kleine letters, of `aumid:<AppUserModelID>`.
    pub key: String,
    pub name: String,
    /// Wat ShellExecute moet openen (snelkoppeling, exe of shell:AppsFolder\...).
    pub launch: String,
}

/// Een widget die de gebruiker zelf toevoegt.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct CustomWidget {
    pub id: String,
    /// "status" (het statusformaat, zie de README) | "json" (tekst of waarde van een adres)
    pub kind: String,
    pub name: String,
    /// Het adres om op te halen.
    pub url: String,
    /// json: tekst met {pad.naar.waarde}; leeg = de hele (korte) tekst.
    pub template: String,
    /// json: emoji of een paar tekens vóór de waarde.
    pub icon: String,
    /// Wat een klik opent; leeg = bij status de link uit het antwoord, anders niets.
    pub open_url: String,
    /// Seconden tussen twee keer ophalen.
    pub interval: u32,
    /// Zelfondertekend certificaat accepteren (thuisnetwerk).
    pub insecure: bool,
}

/// Een gekoppelde agenda: een (geheime) iCal-link van Google, Outlook, Proton, iCloud, …
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Calendar {
    pub id: String,
    pub name: String,
    pub url: String,
    pub color: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    /// "bottom" | "left" | "right"
    pub position: String,
    /// "dock" (zwevende pil) | "panel" (zwevend over de volle breedte, zoals KDE
    /// Plasma) | "bar" (volle breedte, tegen de rand)
    pub layout: String,
    /// Kleuren: "auto" (die van de stijl; licht/donker en accentkleur volgen
    /// Windows) | "glas" | "rookglas" | "zwart" | "wit" | "middernacht" | "gloed" |
    /// "oceaan" | "bos" | "bloesem" | "zand" | "contrast"
    pub theme: String,
    /// Vorm en gedrag van de balk: "dockey" | "fluent" (Windows 11) |
    /// "cupertino" (macOS) | "adwaita" (GNOME) | "breeze" (KDE Plasma)
    pub style: String,
    /// "s" | "m" | "l"
    pub size: String,
    /// Taal van de interface: "auto" (de weergavetaal van Windows) | "nl" | "en"
    pub language: String,
    /// Wat er met de Windows-taakbalk gebeurt: "hidden" | "autohide" | "none"
    pub taskbar: String,
    /// Schermruimte reserveren zodat gemaximaliseerde vensters de balk niet bedekken.
    pub reserve_space: bool,
    /// Bij een gemaximaliseerd venster: balk over de volle breedte en ondoorzichtig,
    /// zodat er geen bureaubladachtergrond rond de balk te zien is.
    pub expand_on_maximize: bool,
    pub autostart: bool,
    pub clock24: bool,
    pub show_seconds: bool,
    /// Transparantie van de balk in procenten (0 = zoals het thema, tot 80).
    pub transparency: u32,
    /// Eens per dag bij GitHub kijken of er een nieuwe versie is.
    pub update_check: bool,
    /// Live voorbeelden van de vensters tonen als de muis boven een app-icoon blijft.
    pub previews: bool,
    /// Ook een balk op de andere schermen (met apps, Start en de klok).
    pub all_monitors: bool,
    /// Met meerdere balken: elke balk toont alleen de vensters op zijn eigen
    /// scherm (vastgemaakte apps staan op elke balk).
    pub apps_per_monitor: bool,
    pub widgets: Widgets,
    pub custom_widgets: Vec<CustomWidget>,
    /// Volgorde van de widgets (sleutels als "clock" of "custom:<id>"); leeg =
    /// standaardvolgorde. Ook uitgezette widgets houden zo hun plek.
    pub widget_order: Vec<String>,
    /// Een notch midden bovenaan, naast de balk: verborgen tot de muis er komt.
    pub notch: bool,
    /// Widgets in de notch (sleutels als bij `widget_order`); die staan dan niet in de balk.
    pub notch_widgets: Vec<String>,
    /// Kleur van de notch: "notch" (zwart), "bar" (zoals de balk) of een thema als bij `theme`.
    pub notch_theme: String,
    /// Transparantie van de notch in procent, als bij `transparency`.
    pub notch_transparency: u32,
    /// Toont de dichte notch storingen, naderende afspraken en het nummer dat speelt
    /// (van de widgets die in de notch staan)?
    pub notch_live: bool,
    pub calendars: Vec<Calendar>,
    /// Systeemvakpictogrammen die in de balk staan; de rest zit achter ^.
    pub tray_pinned: Vec<String>,
    pub weather: Weather,
    pub pinned: Vec<Pinned>,
    pub pins_imported: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            position: "bottom".into(),
            layout: "dock".into(),
            theme: "rookglas".into(),
            style: "dockey".into(),
            size: "m".into(),
            language: "auto".into(),
            taskbar: "hidden".into(),
            reserve_space: true,
            expand_on_maximize: true,
            autostart: false,
            clock24: true,
            show_seconds: false,
            transparency: 0,
            update_check: true,
            previews: true,
            all_monitors: false,
            apps_per_monitor: true,
            widgets: Widgets::default(),
            custom_widgets: Vec::new(),
            widget_order: Vec::new(),
            notch: false,
            notch_widgets: vec!["media".into(), "agenda".into()],
            notch_theme: "notch".into(),
            notch_transparency: 0,
            notch_live: true,
            calendars: Vec::new(),
            tray_pinned: Vec::new(),
            weather: Weather::default(),
            pinned: Vec::new(),
            pins_imported: false,
        }
    }
}

/// Schermrand waar de balk staat.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Edge {
    Bottom,
    Top,
    Left,
    Right,
}

impl Edge {
    pub fn vertical(self) -> bool {
        matches!(self, Edge::Left | Edge::Right)
    }
}

/// De weergavetaal van Windows: "nl" bij Nederlands, anders "en".
pub fn system_language() -> &'static str {
    use windows::Win32::Globalization::GetUserDefaultUILanguage;
    const LANG_DUTCH: u16 = 0x13;
    if unsafe { GetUserDefaultUILanguage() } & 0x3ff == LANG_DUTCH {
        "nl"
    } else {
        "en"
    }
}

impl Config {
    /// De taal van de interface, met "auto" ingevuld.
    pub fn ui_language(&self) -> &'static str {
        match self.language.as_str() {
            "nl" => "nl",
            "en" => "en",
            _ => system_language(),
        }
    }

    /// Dikte van de vensterstrook in logische pixels (pil + marge): de hoogte
    /// bij een balk boven/onder, de breedte bij een balk links/rechts.
    pub fn strip_thickness(&self) -> f64 {
        let pill = match self.size.as_str() {
            "s" => 44.0,
            "l" => 64.0,
            _ => 54.0,
        };
        let margin = if self.layout == "bar" { 0.0 } else { 6.0 };
        pill + margin * 2.0
    }

    pub fn edge(&self) -> Edge {
        match self.position.as_str() {
            "left" => Edge::Left,
            "right" => Edge::Right,
            _ => Edge::Bottom,
        }
    }

    /// Leest config.json. Een BOM ervoor (Kladblok, PowerShell 5.1) is geen
    /// fout: anders zou Dockey met standaardinstellingen starten en die opslaan.
    fn parse(text: &str) -> serde_json::Result<Self> {
        let value: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}'))?;
        // Van vóór de knop met snelle instellingen: die vervangt wifi, volume en accu.
        let before_quick = value.get("widgets").is_some_and(|w| w.get("quick").is_none());
        let mut cfg: Self = serde_json::from_value(value)?;
        if before_quick {
            let w = &mut cfg.widgets;
            (w.quick, w.wifi, w.volume, w.battery) = (true, false, false, false);
        }
        // "Boven" bestaat niet meer: de balk gaat naar onder, de notch neemt de bovenkant.
        if cfg.position == "top" {
            cfg.position = "bottom".into();
            cfg.notch = true;
        }
        Ok(cfg)
    }

    /// Een geëxporteerd bestand terug. Alleen een bestand met `widgets` (dat
    /// schrijft Dockey altijd) telt: een willekeurig ander JSON-bestand zou
    /// anders stil alles op de standaard zetten.
    pub fn import(text: &str) -> Result<Self, String> {
        let value: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| "ERR_NOT_DOCKEY")?;
        if !value.get("widgets").is_some_and(|w| w.is_object()) {
            return Err("ERR_NOT_DOCKEY".into());
        }
        let mut cfg = Self::parse(text).map_err(|e| e.to_string())?;
        // Een bestand van iemand anders mag niets van het netwerk laten openen: alleen al het
        // icoon van \\server\x.exe opvragen stuurt de Windows-login (NTLM) naar die server.
        let remote = |s: &str| {
            let s = s.trim_start().to_ascii_lowercase();
            s.starts_with("\\\\") || s.starts_with("//") || s.starts_with("file:")
        };
        cfg.pinned.retain(|p| !remote(&p.key) && !remote(&p.launch));
        for w in &mut cfg.custom_widgets {
            if !(w.open_url.starts_with("http://") || w.open_url.starts_with("https://")) {
                w.open_url.clear();
            }
        }
        Ok(cfg)
    }

    pub fn load() -> Self {
        Self::read(&data_dir()).unwrap_or_else(|e| {
            crate::util::log(&format!("config.json onleesbaar ({e}); kopie in config.onleesbaar.json, standaardinstellingen gebruikt"));
            Self::default()
        })
    }

    /// config.json uit `dir`; ontbreekt het, dan de standaard. Is het onleesbaar
    /// (half geschreven, UTF-16 uit PowerShell 5.1, vergrendeld), dan eerst een
    /// kopie, zodat de volgende keer opslaan de oude instellingen niet zomaar wegvaagt.
    fn read(dir: &Path) -> Result<Self, String> {
        let path = dir.join("config.json");
        let result = match fs::read_to_string(&path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(e) => Err(e.to_string()),
            Ok(text) => Self::parse(&text).map_err(|e| e.to_string()),
        };
        if result.is_err() {
            let _ = fs::copy(&path, dir.join("config.onleesbaar.json"));
        }
        result
    }

    /// Schrijft eerst naar een tijdelijk bestand en zet dat dan op zijn plek:
    /// een stroomstoring of crash halverwege laat zo nooit een half bestand achter.
    pub fn save(&self) {
        use std::io::Write;
        let dir = data_dir();
        let _ = fs::create_dir_all(&dir);
        let Ok(json) = serde_json::to_string_pretty(self) else { return };
        let tmp = dir.join("config.json.tmp");
        // Eerst echt naar schijf (sync_all): anders kan na een stroomstoring de
        // nieuwe naam er al staan terwijl de inhoud nog leeg is.
        let saved = fs::File::create(&tmp)
            .and_then(|mut f| f.write_all(json.as_bytes()).and_then(|_| f.sync_all()))
            .and_then(|_| fs::rename(&tmp, dir.join("config.json")));
        if let Err(e) = saved {
            crate::util::log(&format!("instellingen opslaan mislukt: {e}"));
        }
    }
}

fn appdata() -> PathBuf {
    std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir)
}

pub fn data_dir() -> PathBuf {
    appdata().join("Dockey")
}

/// Dockey heette eerder Lichtbalk. Neemt bij de eerste start de instellingen en
/// de bewaarde stand van de Windows-taakbalk over, en haalt de oude
/// autostart-vermelding weg (de nieuwe zet Dockey zelf, als autostart aanstaat).
pub fn migrate_from_lichtbalk() {
    let (old, new) = (appdata().join("Lichtbalk"), data_dir());
    if new.exists() || !old.exists() {
        return;
    }
    let _ = fs::create_dir_all(&new);
    for file in ["config.json", "taakbalk-origineel.txt"] {
        let _ = fs::copy(old.join(file), new.join(file));
    }
    if let Ok(run) = windows_registry::CURRENT_USER
        .options()
        .read()
        .write()
        .open("Software\\Microsoft\\Windows\\CurrentVersion\\Run")
    {
        let _ = run.remove_value("Lichtbalk");
    }
    crate::util::log("instellingen overgenomen van Lichtbalk");
}

#[cfg(test)]
mod tests {
    use super::Config;

    #[test]
    fn bom_ervoor_is_geen_fout() {
        let cfg = Config::parse("\u{feff}{\"position\": \"left\", \"style\": \"fluent\"}").unwrap();
        assert_eq!((cfg.position.as_str(), cfg.style.as_str()), ("left", "fluent"));
    }

    #[test]
    fn onleesbaar_bestand_wordt_bewaard() {
        let dir = std::env::temp_dir().join(format!("dockey-test-config-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // Ontbreekt: gewoon de standaard, geen kopie.
        assert!(Config::read(&dir).is_ok());
        assert!(!dir.join("config.onleesbaar.json").exists());
        // UTF-16, zoals Out-File in PowerShell 5.1 schrijft: geen UTF-8, dus niet te lezen.
        let utf16: Vec<u8> = [0xFF, 0xFE].into_iter().chain("{\"position\": \"left\"}".encode_utf16().flat_map(u16::to_le_bytes)).collect();
        std::fs::write(dir.join("config.json"), &utf16).unwrap();
        assert!(Config::read(&dir).is_err());
        assert_eq!(std::fs::read(dir.join("config.onleesbaar.json")).unwrap(), utf16);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn boven_wordt_onder_met_notch() {
        let cfg = Config::parse("{\"position\": \"top\"}").unwrap();
        assert_eq!((cfg.position.as_str(), cfg.notch), ("bottom", true));
    }

    #[test]
    fn export_komt_terug_en_vreemde_json_niet() {
        let mut cfg = Config::default();
        cfg.position = "left".into();
        let back = Config::import(&serde_json::to_string_pretty(&cfg).unwrap()).unwrap();
        assert_eq!(back.position, "left");
        assert_eq!(Config::import("{\"name\": \"iets anders\"}").unwrap_err(), "ERR_NOT_DOCKEY");
        assert_eq!(Config::import("geen json").unwrap_err(), "ERR_NOT_DOCKEY");
    }

    #[test]
    fn import_opent_niets_van_het_netwerk() {
        let text = r#"{"widgets": {}, "pinned": [
            {"key": "c:\\windows\\notepad.exe", "name": "Kladblok", "launch": "c:\\windows\\notepad.exe"},
            {"key": "\\\\aanvaller\\share\\x.exe", "name": "Chrome", "launch": "c:\\x.exe"},
            {"key": "c:\\chrome.exe", "name": "Chrome", "launch": "//aanvaller/share/x.exe"},
            {"key": "aumid:App", "name": "App", "launch": "FILE://aanvaller/x.exe"}
        ], "customWidgets": [
            {"id": "a", "openUrl": "https://dienst.voorbeeld/"},
            {"id": "b", "openUrl": "\\\\aanvaller\\share\\x.exe"}
        ]}"#;
        let cfg = Config::import(text).unwrap();
        assert_eq!(cfg.pinned.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Kladblok"]);
        let urls: Vec<&str> = cfg.custom_widgets.iter().map(|w| w.open_url.as_str()).collect();
        assert_eq!(urls, ["https://dienst.voorbeeld/", ""]);
    }

    #[test]
    fn snelle_instellingen_vervangen_wifi_volume_en_accu() {
        let w = Config::parse("{\"widgets\": {\"wifi\": true, \"volume\": true, \"battery\": true}}").unwrap().widgets;
        assert_eq!((w.quick, w.wifi, w.volume, w.battery), (true, false, false, false));
        // Daarna blijft een eigen keuze staan.
        let w = Config::parse("{\"widgets\": {\"quick\": false, \"volume\": true}}").unwrap().widgets;
        assert_eq!((w.quick, w.volume), (false, true));
    }
}
