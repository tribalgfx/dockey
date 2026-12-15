//! De gewone vensters van Windows om een bestand op te slaan of te openen.

use std::path::PathBuf;
use windows::core::{w, Interface, HSTRING};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{FileOpenDialog, FileSaveDialog, IFileDialog, IFileOpenDialog, IFileSaveDialog, SIGDN_FILESYSPATH};

/// Laat een JSON-bestand kiezen. `save_as`: opslaan onder die voorgestelde
/// naam; anders openen. None: geannuleerd (of het venster kon niet open).
/// Draait op een eigen draad, want het venster wil een STA-draad.
pub fn pick_json(owner: isize, save_as: Option<String>) -> Option<PathBuf> {
    std::thread::spawn(move || unsafe {
        if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_err() {
            return None;
        }
        let path = show(owner, save_as.as_deref()).ok();
        CoUninitialize();
        path
    })
    .join()
    .ok()
    .flatten()
}

unsafe fn show(owner: isize, save_as: Option<&str>) -> windows::core::Result<PathBuf> {
    let dialog: IFileDialog = match save_as {
        Some(_) => CoCreateInstance::<_, IFileSaveDialog>(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?.cast()?,
        None => CoCreateInstance::<_, IFileOpenDialog>(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?.cast()?,
    };
    dialog.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: w!("JSON (*.json)"), pszSpec: w!("*.json") }])?;
    dialog.SetDefaultExtension(w!("json"))?;
    if let Some(name) = save_as {
        dialog.SetFileName(&HSTRING::from(name))?;
    }
    // Annuleren geeft hier een fout (ERROR_CANCELLED).
    dialog.Show(Some(HWND(owner as *mut _)))?;
    let raw = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
    let path = PathBuf::from(raw.to_string()?);
    CoTaskMemFree(Some(raw.0 as *const _));
    Ok(path)
}
