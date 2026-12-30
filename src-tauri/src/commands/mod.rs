//! Everything the frontend can `invoke`, grouped by the window that mostly calls it. Each
//! command keeps the name the frontend uses, and the ones that block (dialogs, files, text
//! recognition) are async so they run off the main thread.

pub mod capture;
pub mod editor;
pub mod library;
pub mod panel;
pub mod settings;
pub mod transfer;
