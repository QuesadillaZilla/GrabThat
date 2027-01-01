//! Puts images on the clipboard: the system's own way first, then the plugin's.

use image::RgbaImage;
use tauri::AppHandle;
use tauri::image::Image;
use tauri_plugin_clipboard_manager::ClipboardExt;

use crate::platform;
use crate::util::err;

pub fn write_image(app: &AppHandle, img: &RgbaImage) -> Result<(), String> {
    if let Err(e) = platform::clipboard::write_image(img) {
        log::warn!("copying the image the plain way: {e}");
        return app.clipboard().write_image(&Image::new(img.as_raw(), img.width(), img.height())).map_err(err);
    }
    Ok(())
}
