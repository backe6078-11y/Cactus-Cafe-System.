let audioContext = null;
let audioUnlocked = false;
let audioResumePromise = null;
const seenNotificationKeys = new Set();
const MAX_SEEN_NOTIFICATION_KEYS = 1000;

const rememberNotificationKey = (notificationKey) => {
  if (seenNotificationKeys.has(notificationKey)) return false;
  seenNotificationKeys.add(notificationKey);

  if (seenNotificationKeys.size > MAX_SEEN_NOTIFICATION_KEYS) {
    const oldestKey = seenNotificationKeys.values().next().value;
    seenNotificationKeys.delete(oldestKey);
  }

  return true;
};

const getAudioContext = () => {
  if (typeof window === "undefined") return null;

  const AudioContextConstructor =
    window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) return null;

  try {
    if (!audioContext || audioContext.state === "closed") {
      audioContext = new AudioContextConstructor();
      audioUnlocked = false;
    }
    return audioContext;
  } catch (audioError) {
    console.warn("Unable to create notification audio:", audioError);
    return null;
  }
};

export function unlockNotificationChime() {
  const context = getAudioContext();
  if (!context) return Promise.resolve(false);

  if (context.state === "running") {
    audioUnlocked = true;
    return Promise.resolve(true);
  }
  if (audioResumePromise) return audioResumePromise;

  try {
    audioResumePromise = context.resume()
      .then(() => {
        audioUnlocked = context.state === "running";
        return audioUnlocked;
      })
      .catch((audioError) => {
        console.warn("Unable to enable notification sound:", audioError);
        return false;
      })
      .finally(() => {
        audioResumePromise = null;
      });
    return audioResumePromise;
  } catch (audioError) {
    console.warn("Unable to enable notification sound:", audioError);
    return Promise.resolve(false);
  }
}

export function installNotificationChimeUnlock() {
  if (typeof document === "undefined") return () => {};

  const handleUserInteraction = () => {
    void unlockNotificationChime();
  };
  document.addEventListener("pointerdown", handleUserInteraction, true);
  document.addEventListener("keydown", handleUserInteraction, true);

  return () => {
    document.removeEventListener("pointerdown", handleUserInteraction, true);
    document.removeEventListener("keydown", handleUserInteraction, true);
  };
}

export async function playNotificationChime(notificationKey) {
  if (
    typeof notificationKey !== "string"
    || !notificationKey
    || !rememberNotificationKey(notificationKey)
  ) {
    return false;
  }

  let context = audioContext;
  if (!context || (!audioUnlocked && !audioResumePromise)) return false;

  try {
    if (context.state !== "running") {
      const resumed = await (
        audioResumePromise || unlockNotificationChime()
      );
      context = audioContext;
      if (!resumed || context.state !== "running") return false;
    }

    const notes = [
      { frequency: 880, startOffset: 0 },
      { frequency: 1174.66, startOffset: 0.11 },
    ];

    notes.forEach(({ frequency, startOffset }) => {
      const startAt = context.currentTime + startOffset;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, startAt);
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.035, startAt + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.19);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + 0.2);
    });

    return true;
  } catch (audioError) {
    console.warn("Unable to play notification sound:", audioError);
    return false;
  }
}
