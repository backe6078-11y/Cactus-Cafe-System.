import assert from "node:assert/strict";
import test from "node:test";

import {
  installNotificationChimeUnlock,
  playNotificationChime,
} from "../src/utils/notificationChime.js";

test("notification chime waits for interaction and plays once per key", async () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const listeners = new Map();
  const audioContexts = [];

  class FakeAudioContext {
    constructor() {
      this.state = "suspended";
      this.currentTime = 0;
      this.destination = {};
      this.oscillators = [];
      audioContexts.push(this);
    }

    resume() {
      this.state = "running";
      return Promise.resolve();
    }

    createOscillator() {
      const oscillator = {
        frequency: { setValueAtTime() {} },
        connect() {},
        start() {},
        stop() {},
      };
      this.oscillators.push(oscillator);
      return oscillator;
    }

    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
  }

  globalThis.window = { AudioContext: FakeAudioContext };
  globalThis.document = {
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    removeEventListener(type) {
      listeners.delete(type);
    },
  };

  try {
    assert.equal(await playNotificationChime("initial-load"), false);
    const removeUnlockListeners = installNotificationChimeUnlock();
    listeners.get("pointerdown")();
    await Promise.resolve();

    assert.equal(await playNotificationChime("firestore:notification-1"), true);
    assert.equal(await playNotificationChime("firestore:notification-1"), false);
    assert.equal(audioContexts[0].oscillators.length, 2);

    removeUnlockListeners();
    assert.equal(listeners.size, 0);
  } finally {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
    if (originalDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = originalDocument;
    }
  }
});
