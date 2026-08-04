import { invokeTauri } from "@/shared/api/tauri";

/**
 * Tracks whether an agent is speaking right now, so the UI can offer a way to
 * stop it.
 *
 * The backend owns the truth (`is_agent_speaking`), but there is no event for
 * it — playback ends inside the TTS worker thread. Rather than add an event
 * channel for a flag the UI only cares about while audio is playing, this
 * polls, and only between the moment a message is handed to the backend and
 * the moment playback drains. While nothing is speaking, nothing runs.
 */

const POLL_INTERVAL_MS = 400;
/**
 * Synthesis of the first sentence happens before `is_agent_speaking` flips
 * true, so a poll that gave up on the first "false" would stop tracking before
 * playback even began. Keep polling until it has stayed false this long.
 */
const START_GRACE_MS = 8000;

let speaking = false;
let pollId: number | null = null;
let notSpeakingSince: number | null = null;
const listeners = new Set<() => void>();

function setSpeaking(next: boolean) {
  if (speaking === next) return;
  speaking = next;
  for (const listener of listeners) listener();
}

function stopPolling() {
  if (pollId !== null) {
    window.clearInterval(pollId);
    pollId = null;
  }
  notSpeakingSince = null;
}

async function poll() {
  let active = false;
  try {
    active = await invokeTauri<boolean>("is_agent_speaking");
  } catch (error) {
    console.warn("[agent-speech] status check failed:", error);
    setSpeaking(false);
    stopPolling();
    return;
  }
  setSpeaking(active);
  if (active) {
    notSpeakingSince = null;
    return;
  }
  notSpeakingSince ??= Date.now();
  if (Date.now() - notSpeakingSince >= START_GRACE_MS) stopPolling();
}

/** Begin tracking playback after handing a message to the backend. */
export function trackAgentSpeech() {
  notSpeakingSince = null;
  if (pollId !== null) return;
  pollId = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
  void poll();
}

/** Silence the current utterance and drop anything still queued behind it. */
export async function stopAgentSpeech() {
  // Optimistic: the button should disappear on click, not a poll tick later.
  setSpeaking(false);
  try {
    await invokeTauri<void>("stop_agent_speech");
  } catch (error) {
    console.warn("[agent-speech] stop failed:", error);
  }
}

export function subscribeAgentSpeech(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAgentSpeaking() {
  return speaking;
}

/** Reset on community switch — see `resetCommunityState()`. */
export function resetAgentSpeechState() {
  stopPolling();
  setSpeaking(false);
}
