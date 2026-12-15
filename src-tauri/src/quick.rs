//! Snelle instellingen: Bluetooth, toetsenbordindeling en Niet storen.

use serde::Serialize;
use std::ffi::c_void;
use windows::core::PCWSTR;
use windows::Devices::Radios::{Radio, RadioKind, RadioState};
use windows::Win32::Foundation::{LPARAM, WPARAM};
use windows::Win32::Globalization::{GetLocaleInfoEx, LCIDToLocaleName, LOCALE_SABBREVLANGNAME, LOCALE_SLOCALIZEDDISPLAYNAME};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyboardLayout, GetKeyboardLayoutList, HKL};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, PostMessageW, WM_INPUTLANGCHANGEREQUEST};

fn bluetooth_radio() -> windows::core::Result<Option<Radio>> {
    let radios = Radio::GetRadiosAsync()?.join()?;
    for i in 0..radios.Size()? {
        let radio = radios.GetAt(i)?;
        if radio.Kind()? == RadioKind::Bluetooth {
            return Ok(Some(radio));
        }
    }
    Ok(None)
}

/// None: geen Bluetooth op deze pc.
pub fn bluetooth() -> Option<bool> {
    let radio = bluetooth_radio().ok()??;
    Some(radio.State().ok()? == RadioState::On)
}

pub fn set_bluetooth(on: bool) -> windows::core::Result<()> {
    Radio::RequestAccessAsync()?.join()?;
    if let Some(radio) = bluetooth_radio()? {
        radio.SetStateAsync(if on { RadioState::On } else { RadioState::Off })?.join()?;
    }
    Ok(())
}

/// shortcut: Windows heeft geen openbare API voor Niet storen; dit leest de
/// ongedocumenteerde WNF-status (0 = uit, anders aan; zo getest op Windows 11
/// build 26300). Verandert die in een update, dan toont Dockey "uit"; zoek dan een nieuwe bron.
pub fn dnd() -> bool {
    #[link(name = "ntdll")]
    extern "system" {
        fn NtQueryWnfStateData(name: *const u64, type_id: *const c_void, scope: *const c_void, stamp: *mut u32, buf: *mut c_void, size: *mut u32) -> i32;
    }
    const WNF_SHEL_QUIETHOURS_ACTIVE_PROFILE_CHANGED: u64 = 0x0D83_063E_A3BF_1C75;
    let (mut stamp, mut value, mut size) = (0u32, 0u32, 4u32);
    let status = unsafe {
        NtQueryWnfStateData(
            &WNF_SHEL_QUIETHOURS_ACTIVE_PROFILE_CHANGED,
            std::ptr::null(),
            std::ptr::null(),
            &mut stamp,
            &mut value as *mut u32 as *mut c_void,
            &mut size,
        )
    };
    status == 0 && size == 4 && value != 0
}

/// Indeling van het voorste venster, als dat niet van Dockey is (het paneel
/// heeft zelf de focus zodra het openstaat).
pub fn foreground_layout() -> Option<isize> {
    unsafe {
        let mut pid = 0u32;
        let thread = GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut pid));
        if thread == 0 || pid == std::process::id() {
            return None;
        }
        Some(GetKeyboardLayout(thread).0 as isize)
    }
}

#[derive(Serialize)]
pub struct Layout {
    pub hkl: isize,
    /// Bijv. "NLD"
    pub short: String,
    /// Bijv. "Nederlands (Nederland)"
    pub name: String,
}

fn locale_info(locale: &[u16], kind: u32) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetLocaleInfoEx(PCWSTR(locale.as_ptr()), kind, Some(&mut buf)) };
    String::from_utf16_lossy(&buf[..(n.max(1) as usize - 1)])
}

/// shortcut: toont de taal van een indeling, niet de toetsenbordnaam; twee
/// indelingen voor dezelfde taal heten dus gelijk. Pas aanpassen als iemand dat mist.
pub fn layouts() -> Vec<Layout> {
    unsafe {
        let mut list = vec![HKL::default(); GetKeyboardLayoutList(None).max(0) as usize];
        let n = GetKeyboardLayoutList(Some(&mut list)).max(0) as usize;
        list.truncate(n);
        list.iter()
            .map(|h| {
                let mut locale = [0u16; 85];
                LCIDToLocaleName(h.0 as usize as u32 & 0xffff, Some(&mut locale), 0);
                Layout { hkl: h.0 as isize, short: locale_info(&locale, LOCALE_SABBREVLANGNAME), name: locale_info(&locale, LOCALE_SLOCALIZEDDISPLAYNAME) }
            })
            .collect()
    }
}

/// Zet de indeling van de app die na het sluiten van het paneel weer voor staat.
pub fn set_layout(hkl: isize) {
    std::thread::sleep(std::time::Duration::from_millis(250));
    unsafe {
        let window = GetForegroundWindow();
        let mut pid = 0u32;
        GetWindowThreadProcessId(window, Some(&mut pid));
        if pid != std::process::id() {
            let _ = PostMessageW(Some(window), WM_INPUTLANGCHANGEREQUEST, WPARAM(0), LPARAM(hkl));
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn indelingen_hebben_een_naam() {
        let list = super::layouts();
        assert!(!list.is_empty());
        assert!(list.iter().all(|l| l.hkl != 0 && !l.short.is_empty() && !l.name.is_empty()));
        // Ter controle bij `cargo test -- --nocapture`.
        println!("indelingen: {:?}", list.iter().map(|l| (&l.short, &l.name)).collect::<Vec<_>>());
        println!("bluetooth: {:?}, niet storen: {}", super::bluetooth(), super::dnd());
    }
}
