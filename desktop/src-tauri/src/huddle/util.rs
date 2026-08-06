//! Small helpers shared across the huddle module.
//!
//! Extracted from `huddle/mod.rs` to keep that file under the 1000-line
//! ratchet after merging upstream `main`. Behavior is unchanged — these are
//! the same two functions, moved verbatim.

/// Drain and discard all pending messages until shutdown or disconnect.
/// Shared by both the STT and TTS worker threads for graceful degradation
/// when model files are missing or initialization fails.
pub(super) fn drain_until_shutdown<T>(
    rx: std::sync::mpsc::Receiver<T>,
    shutdown: &std::sync::atomic::AtomicBool,
) {
    loop {
        if shutdown.load(std::sync::atomic::Ordering::Acquire) {
            break;
        }
        match rx.recv_timeout(std::time::Duration::from_millis(100)) {
            Ok(_) => continue,
            Err(_) => break,
        }
    }
}

/// Collapse whitespace, fall back when empty, and cap at 80 characters.
pub(super) fn normalize_huddle_channel_name(candidate: Option<String>, fallback: &str) -> String {
    let normalized = candidate
        .unwrap_or_default()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    let name = if normalized.is_empty() {
        fallback
    } else {
        normalized.as_str()
    };

    name.chars().take(80).collect()
}
