import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import React from "react";

import { setupAudioWorklet } from "@/features/huddle/lib/audioWorklet";

/**
 * Composer dictation — click-to-toggle continuous speech-to-text.
 *
 * Mic → AudioWorklet → push_audio_pcm → Rust STT (Parakeet) → `dictation-transcript`
 *
 * The audio path is shared verbatim with huddles (`setupAudioWorklet`); only
 * the Rust-side sink differs. Runs in VAD mode (`initialTransmitting: true`),
 * so the worklet ignores the Ctrl+Space push-to-talk shortcut and stays open
 * until the user clicks the mic button again.
 *
 * Transcripts arrive as whole utterances decoded on a silence boundary, not as
 * word-by-word interim results — Parakeet here is an offline recognizer. The
 * caller therefore receives complete phrases and should append rather than
 * replace previously inserted text.
 */

/** Tauri event carrying one decoded utterance. */
const TRANSCRIPT_EVENT = "dictation-transcript";
/** Tauri event carrying the backend's active/inactive transition. */
const STATE_EVENT = "dictation-state-changed";

/** How often to refresh model-download and huddle-conflict availability. */
const STATUS_POLL_MS = 5000;

/** Analyser FFT size — smallest useful window, keeps the level meter cheap. */
const LEVEL_FFT_SIZE = 32;

/** Number of discrete mic-level buckets reported to the UI (0 = silent). */
const LEVEL_STEPS = 4;

export type DictationPhase = "idle" | "starting" | "listening";

type DictationStatus = {
  active: boolean;
  modelsReady: boolean;
  blockedByHuddle: boolean;
};

export type UseDictationResult = {
  phase: DictationPhase;
  /** Mic level as a discrete bucket, 0 (silent) to `LEVEL_STEPS`. */
  level: number;
  /** False while the speech model is still downloading. */
  modelsReady: boolean;
  /** True when a huddle owns the mic — dictation cannot start. */
  blockedByHuddle: boolean;
  /** Last failure, surfaced next to the mic button. Cleared on the next start. */
  error: string | null;
  /** Start if idle, stop if running. */
  toggle: () => void;
  /** Stop unconditionally. Safe to call when already idle. */
  stop: () => void;
};

/**
 * @param onTranscript - Called with each decoded utterance. Must be stable or
 *   cheap to recreate; it is stored in a ref, so changing it does not restart
 *   the session.
 */
export function useDictation(
  onTranscript: (text: string) => void,
): UseDictationResult {
  const [phase, setPhase] = React.useState<DictationPhase>("idle");
  const [level, setLevel] = React.useState(0);
  const [modelsReady, setModelsReady] = React.useState(false);
  const [blockedByHuddle, setBlockedByHuddle] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Keep the callback in a ref so a new inline arrow from the parent's render
  // does not tear down and restart an in-flight dictation session.
  const onTranscriptRef = React.useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const workletRef = React.useRef<{ stop: () => void } | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const audioContextRef = React.useRef<AudioContext | null>(null);
  const rafRef = React.useRef<number | null>(null);
  // Incremented on every start/stop so a superseded async start aborts instead
  // of installing its mic stream over a newer session's.
  const tokenRef = React.useRef(0);

  /** Tear down every mic resource. Safe to call repeatedly. */
  const teardownAudio = React.useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    workletRef.current?.stop();
    workletRef.current = null;
    streamRef.current?.getTracks().forEach((t) => {
      t.stop();
    });
    streamRef.current = null;
    if (audioContextRef.current) {
      void audioContextRef.current.close();
      audioContextRef.current = null;
    }
    setLevel(0);
  }, []);

  const stop = React.useCallback(() => {
    tokenRef.current += 1;
    teardownAudio();
    setPhase("idle");
    void invoke("stop_dictation").catch(() => {
      // Backend already idle, or the window is tearing down. The local audio
      // path is already released above, so there is nothing to recover.
    });
  }, [teardownAudio]);

  /** Drive the mic level meter from an AnalyserNode on the same stream. */
  const startLevelMeter = React.useCallback(
    (stream: MediaStream, myToken: number) => {
      try {
        const ctx = new AudioContext();
        audioContextRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = LEVEL_FFT_SIZE;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          if (tokenRef.current !== myToken) return;
          analyser.getByteTimeDomainData(data);
          // Peak deviation from the 128 silence midpoint, normalised to 0–1.
          let peak = 0;
          for (const sample of data) {
            peak = Math.max(peak, Math.abs(sample - 128));
          }
          // Quantise to LEVEL_STEPS buckets and only commit on a bucket change.
          // A raw 0–1 float would setState ~60×/s, re-rendering the memoised
          // composer toolbar on every animation frame for a meter whose bars
          // cannot resolve that finely anyway.
          const bucket = Math.min(
            LEVEL_STEPS,
            Math.round((peak / 128) * LEVEL_STEPS),
          );
          setLevel((prev) => (prev === bucket ? prev : bucket));
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch {
        // Level meter is decorative — dictation still works without it.
      }
    },
    [],
  );

  const start = React.useCallback(async () => {
    tokenRef.current += 1;
    const myToken = tokenRef.current;
    setError(null);
    setPhase("starting");

    let stream: MediaStream | null = null;
    try {
      // 48 kHz matches the worklet's 960-sample (20 ms) buffer and the Rust
      // resampler's expected input rate.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 48000,
        },
      });
      if (tokenRef.current !== myToken) throw new Error("superseded");

      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error("no microphone track available");

      // Start the backend BEFORE the worklet so no PCM batch is pushed into a
      // pipeline that does not exist yet.
      await invoke("start_dictation");
      if (tokenRef.current !== myToken) throw new Error("superseded");

      // Open mic, continuous VAD — upstream split the old `initialTransmitting`
      // boolean into a mode plus a manual-unmute flag; dictation is the
      // always-transmitting case both halves used to express together.
      const worklet = await setupAudioWorklet(track, "voice_activity", true);
      if (tokenRef.current !== myToken) {
        worklet.stop();
        throw new Error("superseded");
      }
      workletRef.current = worklet;
      streamRef.current = stream;

      startLevelMeter(stream, myToken);
      setPhase("listening");
    } catch (err) {
      stream?.getTracks().forEach((t) => {
        t.stop();
      });
      // A superseded start was replaced by a newer one — its own state applies.
      if (tokenRef.current !== myToken) return;
      teardownAudio();
      setPhase("idle");
      setError(toDictationError(err));
      void invoke("stop_dictation").catch(() => {
        // Best-effort: the backend may never have started.
      });
    }
  }, [teardownAudio, startLevelMeter]);

  const toggle = React.useCallback(() => {
    if (phase === "idle") {
      void start();
    } else {
      stop();
    }
  }, [phase, start, stop]);

  // Subscribe to backend transcript + state events.
  React.useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];

    void (async () => {
      try {
        const offTranscript = await listen<string>(TRANSCRIPT_EVENT, (e) => {
          const text = e.payload?.trim();
          if (text) onTranscriptRef.current(text);
        });
        const offState = await listen<boolean>(STATE_EVENT, (e) => {
          // The backend can stop a session the UI did not stop (e.g. worker
          // exit). Resync so the button never shows "listening" over a dead
          // pipeline.
          if (!e.payload) {
            teardownAudio();
            setPhase("idle");
          }
        });
        if (disposed) {
          offTranscript();
          offState();
          return;
        }
        unlisteners.push(offTranscript, offState);
      } catch {
        // Event bridge unavailable (e.g. E2E mock without listen support).
        // Dictation start will surface a clearer error if actually used.
      }
    })();

    return () => {
      disposed = true;
      unlisteners.forEach((off) => {
        off();
      });
    };
  }, [teardownAudio]);

  // Poll availability so the button reflects model download progress and
  // huddle conflicts without needing a dedicated event.
  React.useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const status = await invoke<DictationStatus>("dictation_status");
        if (cancelled) return;
        setModelsReady(status.modelsReady);
        setBlockedByHuddle(status.blockedByHuddle);
      } catch {
        // Leave the last known status in place on a transient IPC failure.
      }
    };
    void refresh();
    const id = setInterval(() => {
      void refresh();
    }, STATUS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  // Release the mic if the composer unmounts mid-session.
  React.useEffect(() => {
    return () => {
      tokenRef.current += 1;
      teardownAudio();
      void invoke("stop_dictation").catch(() => {
        // Window is closing — nothing left to reconcile.
      });
    };
  }, [teardownAudio]);

  // A huddle taking the mic mid-dictation must stop us, not fight for input.
  React.useEffect(() => {
    if (blockedByHuddle && phase !== "idle") stop();
  }, [blockedByHuddle, phase, stop]);

  // Memoised: this object is passed as a prop into the React.memo'd composer
  // toolbar. A fresh object each render would defeat that memo and re-render
  // the whole toolbar on every keystroke (see AGENTS.md "React render perf").
  return React.useMemo(
    () => ({
      phase,
      level,
      modelsReady,
      blockedByHuddle,
      error,
      toggle,
      stop,
    }),
    [phase, level, modelsReady, blockedByHuddle, error, toggle, stop],
  );
}

/** Map a thrown value to a short message suitable for a tooltip. */
function toDictationError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === "NotAllowedError") return "Microphone permission denied";
    if (err.name === "NotFoundError") return "No microphone found";
    return err.message;
  }
  return typeof err === "string" ? err : "Could not start dictation";
}
