//! Composer dictation — offline speech-to-text into the message composer.
//!
//! Mental model:
//!
//! ```text
//! AudioWorklet (48 kHz f32 PCM)
//!   → push_audio_pcm (Tauri cmd)
//!   → DictationSession::push_audio  [reuses huddle::stt::SttPipeline]
//!   → stt worker thread (resample → VAD → Parakeet)
//!   → text_rx  [mpsc channel]
//!   → tokio task (spawn_transcript_task)
//!       emits `dictation-transcript` to the frontend
//! ```
//!
//! This shares the entire STT pipeline with huddle transcription. The two
//! differences are the endpointing profile ([`SttTuning::dictation`] waits
//! 800 ms instead of 300 ms before decoding, so natural mid-sentence pauses
//! do not split a thought across two composer inserts) and the sink: huddle
//! transcription publishes a kind:9 relay event, dictation emits a local
//! Tauri event that the composer appends at the caret.
//!
//! ## Mutual exclusion with huddles
//!
//! Dictation and huddles both want the microphone and both want the STT
//! worker. Running them together would double-decode the same audio and
//! post the user's dictated text into the huddle channel as a transcript.
//! [`start_dictation`] therefore refuses to start while a huddle is live, and
//! the frontend disables the mic button for the same reason.

use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Arc, Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::{
    app_state::AppState,
    huddle::{models, stt, HuddlePhase},
};

/// Emitted once per decoded utterance with the transcribed text.
pub const DICTATION_TRANSCRIPT_EVENT: &str = "dictation-transcript";

/// Emitted whenever dictation starts or stops, so the UI can resync if a
/// session ends for a reason the frontend did not initiate.
pub const DICTATION_STATE_EVENT: &str = "dictation-state-changed";

// ── State ─────────────────────────────────────────────────────────────────────

/// Live dictation session state, stored on [`AppState`].
#[derive(Default)]
pub struct DictationState {
    /// The running pipeline, if dictation is active.
    pipeline: Option<Arc<stt::SttPipeline>>,
    /// Incremented on every start/stop so a superseded transcript task exits
    /// instead of emitting text into a session the user already ended.
    generation: Arc<AtomicU64>,
}

impl DictationState {
    /// Whether a dictation session is currently running.
    pub fn is_active(&self) -> bool {
        self.pipeline.is_some()
    }

    /// Feed raw PCM bytes to the dictation pipeline, if one is running.
    ///
    /// No-op when dictation is inactive.
    pub fn push_audio(&self, pcm_bytes: &[u8]) -> Result<(), String> {
        match self.pipeline {
            Some(ref p) => p.push_audio(pcm_bytes.to_vec()),
            None => Ok(()),
        }
    }
}

/// Snapshot of dictation availability for the frontend mic button.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DictationStatus {
    /// A dictation session is running.
    pub active: bool,
    /// Parakeet STT models have finished downloading.
    pub models_ready: bool,
    /// A huddle owns the microphone, so dictation cannot start.
    pub blocked_by_huddle: bool,
}

// ── Commands ──────────────────────────────────────────────────────────────────

/// Report whether dictation is running and whether it could start.
///
/// The frontend polls this to drive the mic button between its enabled,
/// disabled, and "still downloading the model" states.
#[tauri::command]
pub fn dictation_status(
    state: State<'_, AppState>,
    dictation: State<'_, DictationStore>,
) -> Result<DictationStatus, String> {
    let blocked_by_huddle = huddle_is_live(&state)?;
    let active = dictation.lock()?.is_active();
    Ok(DictationStatus {
        active,
        models_ready: models::is_stt_ready(),
        blocked_by_huddle,
    })
}

/// Start a composer dictation session.
///
/// Returns `Err` when a huddle is live (it owns the mic) or when the Parakeet
/// models have not finished downloading. Calling this while dictation is
/// already running is a no-op rather than an error, so a double-click on the
/// mic button cannot tear down and restart the pipeline mid-utterance.
#[tauri::command]
pub async fn start_dictation(
    app: AppHandle,
    state: State<'_, AppState>,
    dictation: State<'_, DictationStore>,
) -> Result<(), String> {
    if huddle_is_live(&state)? {
        return Err("a huddle is using the microphone — leave the huddle first".to_string());
    }
    if !models::is_stt_ready() {
        return Err("speech model is still downloading".to_string());
    }
    if dictation.lock()?.is_active() {
        return Ok(());
    }

    let model_dir = models::stt_model_dir().ok_or("STT model directory not found")?;

    // Dictation has no TTS to duck against — the flag exists only because the
    // pipeline is shared with huddles, where TTS echo gating matters. A flag
    // that is never set leaves the echo-gating branches permanently inactive.
    let tts_active = Arc::new(AtomicBool::new(false));

    // Continuous VAD mode: `ptt_active: None` means the worker decodes on every
    // natural pause rather than gating on a held key.
    let constructed = tokio::task::spawn_blocking(move || {
        stt::SttPipeline::new(
            model_dir,
            tts_active,
            None,
            None,
            stt::SttTuning::dictation(),
        )
    })
    .await
    .map_err(|e| format!("spawn_blocking failed: {e}"))?;

    let (pipeline, text_rx) = constructed?;

    let session_generation = {
        let mut ds = dictation.lock()?;
        // Re-check under the lock: another start_dictation may have won the race
        // while this one was awaiting spawn_blocking. Dropping our pipeline here
        // is correct — the winner's is already installed.
        if ds.pipeline.is_some() {
            return Ok(());
        }
        let generation = ds.generation.fetch_add(1, Ordering::AcqRel) + 1;
        ds.pipeline = Some(Arc::new(pipeline));
        generation
    };

    let generation_handle = Arc::clone(&dictation.lock()?.generation);
    spawn_transcript_task(app.clone(), text_rx, generation_handle, session_generation);

    emit_state(&app, true);
    Ok(())
}

/// Stop the active dictation session.
///
/// Idempotent — stopping when nothing is running succeeds silently, so the
/// composer can always call this on unmount or on send without guarding.
#[tauri::command]
pub fn stop_dictation(app: AppHandle, dictation: State<'_, DictationStore>) -> Result<(), String> {
    // Take the pipeline out from under the lock before dropping it. `Drop`
    // joins the STT worker thread (~200 ms) and must not run while the mutex
    // is held, or every concurrent `push_audio_pcm` stalls behind it.
    let pipeline = {
        let mut ds = dictation.lock()?;
        ds.generation.fetch_add(1, Ordering::AcqRel);
        ds.pipeline.take()
    };

    let was_active = pipeline.is_some();
    if let Some(p) = pipeline {
        p.shutdown();
        drop(p);
    }

    if was_active {
        emit_state(&app, false);
    }
    Ok(())
}

// ── Internals ─────────────────────────────────────────────────────────────────

/// Whether a huddle currently owns the microphone.
fn huddle_is_live(state: &AppState) -> Result<bool, String> {
    let hs = state.huddle()?;
    Ok(!matches!(hs.phase, HuddlePhase::Idle))
}

/// Emit the dictation active/inactive transition to the frontend.
///
/// Best-effort: a failed emit means the window is gone, in which case there is
/// no UI left to resync.
fn emit_state(app: &AppHandle, active: bool) {
    let _ = app.emit(DICTATION_STATE_EVENT, active);
}

/// Forward decoded utterances to the frontend until the session is superseded.
///
/// Exits when the pipeline's text channel closes (worker shut down) or when
/// `generation` advances past `session_generation`, which happens on every
/// stop and restart. Without the generation check, a slow final decode from an
/// ended session could land in the composer after the user stopped dictating.
fn spawn_transcript_task(
    app: AppHandle,
    mut text_rx: tokio::sync::mpsc::Receiver<String>,
    generation: Arc<AtomicU64>,
    session_generation: u64,
) {
    tokio::spawn(async move {
        while let Some(text) = text_rx.recv().await {
            if generation.load(Ordering::Acquire) != session_generation {
                break;
            }
            let trimmed = text.trim();
            if trimmed.is_empty() {
                continue;
            }
            if app.emit(DICTATION_TRANSCRIPT_EVENT, trimmed).is_err() {
                break;
            }
        }
    });
}

// ── Managed state ─────────────────────────────────────────────────────────────

/// Tauri-managed wrapper around [`DictationState`].
///
/// Registered as its own managed state rather than added as an `AppState`
/// field: dictation is self-contained, and `AppState` is already over the
/// repo's file-size limit, which the pre-commit ratchet forbids growing.
#[derive(Default)]
pub struct DictationStore(Mutex<DictationState>);

impl DictationStore {
    /// Lock the dictation state, converting a poisoned lock to a String.
    pub fn lock(&self) -> Result<std::sync::MutexGuard<'_, DictationState>, String> {
        self.0.lock().map_err(|e| e.to_string())
    }
}
