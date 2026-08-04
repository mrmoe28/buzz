//! Manual controls for agent speech already in flight — stop playback and
//! query whether an agent is currently speaking, in a huddle or on the
//! timeline — plus resolving which voice a given speaker should use.

use tauri::{AppHandle, State};

use crate::app_state::AppState;

/// Per-agent voice reference for `speaker_pubkey`, falling back to `None`
/// (the caller's configured default voice) if none resolves.
pub(crate) fn resolve_speaker_voice_reference(
    app: &AppHandle,
    state: &State<'_, AppState>,
    speaker_pubkey: Option<&str>,
) -> Option<String> {
    speaker_pubkey.and_then(|pubkey| {
        super::agent_voice::timeline_agent_voice_key(app, state, pubkey)
            .and_then(|key| super::tts_settings::pocket_voice_reference(app, &[key]).ok())
    })
}

/// Stop agent speech that is playing right now, in a huddle or on the timeline.
///
/// Leaves the agent-speech setting alone — the next message is spoken as usual.
/// This is the manual equivalent of the huddle barge-in that push-to-talk and
/// remote participant speech already trigger.
#[tauri::command]
pub fn stop_agent_speech(state: State<'_, AppState>) -> Result<(), String> {
    super::chat_tts::stop();
    if let Ok(huddle) = state.huddle() {
        // Only while audio is actually playing: the worker consumes the flag on
        // its way through the queue, so setting it during silence would drop
        // the next message instead of the current one.
        if huddle.tts_active.load(std::sync::atomic::Ordering::Acquire) {
            huddle
                .tts_cancel
                .store(true, std::sync::atomic::Ordering::Release);
        }
    }
    Ok(())
}

/// `true` while an agent is speaking, in a huddle or on the timeline.
#[tauri::command]
pub fn is_agent_speaking(state: State<'_, AppState>) -> bool {
    if super::chat_tts::is_speaking() {
        return true;
    }
    state
        .huddle()
        .is_ok_and(|huddle| huddle.tts_active.load(std::sync::atomic::Ordering::Acquire))
}
