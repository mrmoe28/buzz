//! Speaks agent chat messages aloud outside of a huddle session.
//!
//! Huddle TTS is tied to a live call; this path serves the timeline instead —
//! an agent posts a normal channel message and the desktop reads it out. The
//! pipeline is created lazily on the first spoken message and then kept warm,
//! because building one loads the Pocket model (seconds) while reusing one
//! costs nothing. A voice-preference change re-selects the reference style on
//! the existing pipeline rather than rebuilding it.

use std::sync::{Arc, Mutex, OnceLock};

use tauri::AppHandle;

use super::{models, tts::TtsPipeline, tts_settings::pocket_voice_reference};

struct ChatTts {
    pipeline: TtsPipeline,
    /// Reference-voice name the live pipeline was built or last switched to.
    voice: String,
}

static CHAT_TTS: OnceLock<Mutex<Option<ChatTts>>> = OnceLock::new();

fn slot() -> &'static Mutex<Option<ChatTts>> {
    CHAT_TTS.get_or_init(|| Mutex::new(None))
}

/// Synthesize and play `text` with the configured Pocket voice.
///
/// Returns `Ok(())` without speaking when the model files are still
/// downloading, so a caller firing on every agent message never surfaces a
/// transient startup error as a failure.
pub fn speak(app: &AppHandle, voice_preferences: &[String], text: String) -> Result<(), String> {
    if text.trim().is_empty() {
        return Ok(());
    }
    if !models::is_tts_ready() {
        return Ok(());
    }
    let model_dir = models::tts_model_dir().ok_or("Pocket voice files are unavailable")?;
    let voice = pocket_voice_reference(app, voice_preferences)?;

    let mut guard = slot()
        .lock()
        .map_err(|_| "chat text-to-speech lock poisoned".to_string())?;

    // A finished worker means the pipeline died (init failure or crash); drop
    // it so the next speak rebuilds instead of silently queueing into nothing.
    if guard.as_ref().is_some_and(|c| c.pipeline.is_finished()) {
        *guard = None;
    }

    match guard.as_mut() {
        Some(chat) => {
            if chat.voice != voice {
                chat.pipeline.select_voice(&voice);
                chat.voice = voice;
            }
        }
        None => {
            let pipeline = TtsPipeline::new_with_voice(
                model_dir,
                Arc::new(std::sync::atomic::AtomicBool::new(false)),
                Arc::new(std::sync::atomic::AtomicBool::new(false)),
                &voice,
                None,
                None,
            )?;
            *guard = Some(ChatTts { pipeline, voice });
        }
    }

    guard
        .as_ref()
        .expect("chat tts installed above")
        .pipeline
        .speak(text)
}

/// Drop the warm pipeline, releasing the model and audio device.
pub fn shutdown() {
    let Ok(mut guard) = slot().lock() else {
        return;
    };
    if let Some(chat) = guard.take() {
        chat.pipeline.shutdown();
    }
}
