// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Started by GrabThat itself, to read text in images (ocr.rs).
    if std::env::args().nth(1).as_deref() == Some(grabthat_lib::READ_TEXT) {
        return grabthat_lib::read_text();
    }
    grabthat_lib::run()
}
