//! GrabThat as one of a Mac's apps: the Dock, its windows' title bars, quitting, and the menu bar.

use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{MainThreadMarker, msg_send, sel};
use objc2_app_kit::{NSApplication, NSEvent};
use tauri::{ActivationPolicy, App, AppHandle, LogicalPosition, RunEvent, TitleBarStyle, WebviewWindowBuilder, Wry};

use super::super::TitleBar;

/// Starts in the menu bar only, with no Dock icon.
pub fn start_quietly(app: &mut App) {
    app.set_activation_policy(ActivationPolicy::Accessory);
}

/// In the Dock and ⌘-Tab like a normal app, or only in the menu bar.
pub fn show_in_dock(app: &AppHandle, on: bool) {
    let policy = if on { ActivationPolicy::Regular } else { ActivationPolicy::Accessory };
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _ = handle.set_activation_policy(policy);
    });
}

/// The app was opened again (Finder, Dock) while it's running.
pub fn reopened(event: &RunEvent) -> bool {
    matches!(event, RunEvent::Reopen { .. })
}

/// Lets a window's page go up under its title bar.
pub fn title_bar<'a>(w: WebviewWindowBuilder<'a, Wry, AppHandle>, kind: TitleBar) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    let w = w.title_bar_style(TitleBarStyle::Overlay).hidden_title(true);
    match kind {
        TitleBar::Plain => w,
        // The window's buttons: 20 px in, and centred in the 38 px strip.
        TitleBar::Strip | TitleBar::Drawn => w.traffic_light_position(LogicalPosition::new(20.0, 21.0)),
    }
}

/// Whether ⌃ is held down.
pub fn control_held() -> bool {
    NSEvent::modifierFlags_class().contains(objc2_app_kit::NSEventModifierFlags::Control)
}

static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

/// AppKit's "may I quit?": yes, unless the editor has unsaved work. Then the answer is "not
/// now", and the app quits by itself once the editor has saved or asked.
extern "C-unwind" fn should_terminate(_this: &AnyObject, _cmd: Sel, _sender: *mut AnyObject) -> usize {
    match APP.get() {
        Some(app) if crate::editor::has_unsaved(app) => {
            crate::editor::quit(app);
            0 // NSTerminateCancel
        }
        _ => 1, // NSTerminateNow
    }
}

/// Makes ⌘Q, the Dock's Quit and logging out go through `editor::quit`. Tauri's app delegate
/// doesn't answer this question, so the method is added to it. Must run on the main thread.
pub fn ask_before_quitting(app: &tauri::AppHandle) {
    let _ = APP.set(app.clone());
    let Some(mtm) = MainThreadMarker::new() else { return };
    let ns = NSApplication::sharedApplication(mtm);
    let delegate: *mut AnyObject = unsafe { msg_send![&*ns, delegate] };
    if delegate.is_null() {
        return log::warn!("no app delegate: quitting won't ask about unsaved work");
    }
    // SAFETY: the function matches applicationShouldTerminate:'s signature (NSUInteger return,
    // one object argument), and the class outlives the app.
    let added = unsafe {
        let class = (*delegate).class() as *const AnyClass as *mut AnyClass;
        let imp: extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize = should_terminate;
        objc2::ffi::class_addMethod(class, sel!(applicationShouldTerminate:), std::mem::transmute::<extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize, Imp>(imp), c"Q@:@".as_ptr())
    };
    if !added.as_bool() {
        log::warn!("quitting won't ask about unsaved work");
    }
}

/// Sends an Edit menu command to whatever has the keyboard, as the system's own items do.
/// Main thread only.
pub fn edit_native(what: &str) {
    let action = match what {
        "undo" => sel!(undo:),
        "redo" => sel!(redo:),
        "cut" => sel!(cut:),
        "copy" => sel!(copy:),
        "paste" => sel!(paste:),
        "select-all" => sel!(selectAll:),
        "delete" => sel!(delete:),
        _ => return,
    };
    let Some(mtm) = MainThreadMarker::new() else { return };
    // SAFETY: standard actions, sent down the responder chain (no target).
    unsafe { NSApplication::sharedApplication(mtm).sendAction_to_from(action, None, None) };
}
