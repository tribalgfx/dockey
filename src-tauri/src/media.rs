//! "Nu speelt": leest wat Windows als actieve mediasessie kent (Spotify,
//! browser, enz.) en stuurt afspeelknoppen terug.

use base64::Engine;
use serde::Serialize;
use windows::Foundation::TimeSpan;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Media::MediaPlaybackAutoRepeatMode as Repeat;
use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};

#[derive(Serialize, Clone, Default, PartialEq, Debug)]
pub struct Media {
    pub title: String,
    pub artist: String,
    pub playing: bool,
    /// data-URL van de albumhoes, of leeg.
    pub art: String,
    /// Positie en lengte in seconden (lengte 0 = onbekend). De speler meldt de
    /// positie af en toe; de interface telt vanaf `at` (ms sinds 1970) door.
    pub position: f64,
    pub duration: f64,
    pub at: i64,
    /// Kan de speler spoelen?
    pub seek: bool,
    /// Kan de speler naar het vorige/volgende nummer? (Een radiostream meestal niet.)
    pub prev: bool,
    pub next: bool,
    /// Shuffle aan/uit; None als de speler het niet ondersteunt.
    pub shuffle: Option<bool>,
    /// "none", "track" of "list"; None als de speler het niet ondersteunt.
    pub repeat: Option<String>,
    /// De speler (AppUserModelID, bij Spotify "Spotify.exe").
    pub app: String,
}

fn session() -> windows::core::Result<Session> {
    Manager::RequestAsync()?.join()?.GetCurrentSession()
}

fn read_thumbnail(reference: &IRandomAccessStreamReference) -> windows::core::Result<String> {
    let stream = reference.OpenReadAsync()?.join()?;
    let size = stream.Size()?.min(4 * 1024 * 1024) as u32;
    if size == 0 {
        return Ok(String::new());
    }
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    reader.LoadAsync(size)?.join()?;
    let mut bytes = vec![0u8; size as usize];
    reader.ReadBytes(&mut bytes)?;
    let mime = if bytes.starts_with(&[0x89, b'P', b'N', b'G']) { "image/png" } else { "image/jpeg" };
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// TimeSpan (eenheden van 100 ns) naar seconden.
fn secs(t: TimeSpan) -> f64 {
    t.Duration as f64 / 1e7
}

/// Windows-tijd (100 ns sinds 1601) naar ms sinds 1970.
fn unix_ms(ticks: i64) -> i64 {
    (ticks - 116_444_736_000_000_000) / 10_000
}

fn repeat_name(mode: Repeat) -> &'static str {
    match mode {
        Repeat::Track => "track",
        Repeat::List => "list",
        _ => "none",
    }
}

pub struct Watcher {
    last: Option<Media>,
    /// Het opvragen is een aanroep naar een ander proces: één keer, en
    /// opnieuw na een echte fout (bijv. als de mediadienst herstart).
    manager: Option<Manager>,
}

impl Watcher {
    pub fn new() -> Self {
        Self { last: None, manager: None }
    }

    /// Huidige sessie, of None als er niets speelt/gepauzeerd klaarstaat.
    pub fn poll(&mut self) -> Option<Media> {
        let current = self.read().ok().filter(|m| !m.title.is_empty());
        self.last = current.clone();
        current
    }

    fn session(&mut self) -> windows::core::Result<Session> {
        let manager = match self.manager.take() {
            Some(m) => m,
            None => Manager::RequestAsync()?.join()?,
        };
        let session = manager.GetCurrentSession();
        // Speelt er niets, dan is er geen sessie maar ook geen foutcode: beheerder houden.
        if !session.as_ref().is_err_and(|e| e.code().is_err()) {
            self.manager = Some(manager);
        }
        session
    }

    fn read(&mut self) -> windows::core::Result<Media> {
        let session = self.session()?;
        let props = session.TryGetMediaPropertiesAsync()?.join()?;
        let title = props.Title()?.to_string();
        let artist = props.Artist()?.to_string();
        let info = session.GetPlaybackInfo()?;
        let playing = info.PlaybackStatus()? == Status::Playing;
        let controls = info.Controls()?;
        let timeline = session.GetTimelineProperties()?;
        let start = secs(timeline.StartTime()?);
        let duration = (secs(timeline.EndTime()?) - start).max(0.0);
        let position = (secs(timeline.Position()?) - start).clamp(0.0, duration.max(0.0));
        let at = unix_ms(timeline.LastUpdatedTime()?.UniversalTime);
        let shuffle = if controls.IsShuffleEnabled()? { info.IsShuffleActive().and_then(|v| v.Value()).ok() } else { None };
        let repeat = if controls.IsRepeatEnabled()? {
            info.AutoRepeatMode().and_then(|v| v.Value()).ok().map(|m| repeat_name(m).to_string())
        } else {
            None
        };

        // De albumhoes alleen opnieuw inlezen als het nummer wisselt.
        let art = match &self.last {
            Some(prev) if prev.title == title && prev.artist == artist && !prev.art.is_empty() => prev.art.clone(),
            _ => props.Thumbnail().and_then(|t| read_thumbnail(&t)).unwrap_or_default(),
        };
        Ok(Media {
            title,
            artist,
            playing,
            art,
            position,
            duration,
            at,
            seek: controls.IsPlaybackPositionEnabled()? && duration > 0.0,
            prev: controls.IsPreviousEnabled()?,
            next: controls.IsNextEnabled()?,
            shuffle,
            repeat,
            app: session.SourceAppUserModelId()?.to_string(),
        })
    }
}

/// Afspeelknoppen; `position` (seconden) bij "seek".
pub fn command(cmd: &str, position: Option<f64>) -> windows::core::Result<()> {
    let s = session()?;
    match cmd {
        "next" => s.TrySkipNextAsync()?.join()?,
        "prev" => s.TrySkipPreviousAsync()?.join()?,
        "seek" => {
            let start = s.GetTimelineProperties()?.StartTime()?.Duration;
            let ticks = start + (position.unwrap_or(0.0).max(0.0) * 1e7) as i64;
            s.TryChangePlaybackPositionAsync(ticks)?.join()?
        }
        "shuffle" => {
            let on = s.GetPlaybackInfo()?.IsShuffleActive().and_then(|v| v.Value()).unwrap_or(false);
            s.TryChangeShuffleActiveAsync(!on)?.join()?
        }
        // Uit → hele lijst → dit nummer → uit, zoals in Spotify.
        "repeat" => {
            let mode = s.GetPlaybackInfo()?.AutoRepeatMode().and_then(|v| v.Value()).unwrap_or(Repeat::None);
            let next = match mode {
                Repeat::None => Repeat::List,
                Repeat::List => Repeat::Track,
                _ => Repeat::None,
            };
            s.TryChangeAutoRepeatModeAsync(next)?.join()?
        }
        _ => s.TryTogglePlayPauseAsync()?.join()?,
    };
    Ok(())
}
