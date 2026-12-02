/**
 * Chrome silences a tab while it is captured. The tab audio is mixed into the recording and must
 * also be played back to the speakers, otherwise the person recording cannot hear their own tab.
 * The microphone is mixed into the recording only: playing it back would echo the speaker's voice.
 *
 * Muting the microphone must not silence the tab audio in the recording, and everything captured
 * must be released when the recording ends.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import createTabMediaStream from '../createTabMediaStream';

type FakeNode = {
  name: string;
  connect: jest.Mock;
  disconnect: jest.Mock;
  gain?: { value: number };
};

const makeTrack = (kind: string) => ({
  kind,
  enabled: true,
  stop: jest.fn(),
});

const speakers = { name: 'speakers' };
let mixedTrack = makeTrack('mixed-audio');
let recordingMix: {
  name: string;
  stream: { getAudioTracks: () => unknown[]; getTracks: () => unknown[] };
};
const sources: FakeNode[] = [];
const gains: FakeNode[] = [];
let audioContext: { state: string; close: jest.Mock };

class FakeMediaStream {
  tracks: unknown[] = [];
  addTrack(track: unknown) {
    this.tracks.push(track);
  }
}

let tabAudioTrack = makeTrack('tab-audio');
let tabVideoTrack = makeTrack('video');
let micTrack = makeTrack('mic-audio');
let tabStream: any;
let micStream: any;

const setGetUserMedia = (fn: unknown) => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: fn },
  });
};

beforeEach(() => {
  sources.length = 0;
  gains.length = 0;
  mixedTrack = makeTrack('mixed-audio');
  tabAudioTrack = makeTrack('tab-audio');
  tabVideoTrack = makeTrack('video');
  micTrack = makeTrack('mic-audio');
  tabStream = {
    name: 'tab',
    getVideoTracks: () => [tabVideoTrack],
    getTracks: () => [tabAudioTrack, tabVideoTrack],
  };
  micStream = { name: 'mic', getTracks: () => [micTrack] };
  recordingMix = {
    name: 'recordingMix',
    stream: {
      getAudioTracks: () => [mixedTrack],
      getTracks: () => [mixedTrack],
    },
  };

  (globalThis as any).MediaStream = FakeMediaStream;
  (globalThis as any).AudioContext = jest.fn(() => {
    audioContext = {
      state: 'running',
      close: jest.fn(async () => {
        audioContext.state = 'closed';
      }),
    };
    return Object.assign(audioContext, {
      destination: speakers,
      createMediaStreamDestination: () => recordingMix,
      createMediaStreamSource: (stream: { name: string }) => {
        const node = {
          name: stream.name,
          connect: jest.fn(),
          disconnect: jest.fn(),
        };
        sources.push(node);
        return node;
      },
      createGain: () => {
        const node = {
          name: 'micGain',
          gain: { value: 1 },
          connect: jest.fn(),
          disconnect: jest.fn(),
        };
        gains.push(node);
        return node;
      },
    });
  });
  (globalThis as any).chrome = {
    tabCapture: {
      getMediaStreamId: (_o: unknown, cb: (id: string) => void) => cb('tab-id'),
    },
  };
  setGetUserMedia(
    jest.fn(async (constraints: any) =>
      constraints.video ? tabStream : micStream,
    ),
  );
});

const sourceNamed = (name: string) => sources.find((s) => s.name === name)!;
const connectedTo = (node: FakeNode) =>
  node.connect.mock.calls.map((call) => (call[0] as { name: string }).name);

describe('createTabMediaStream', () => {
  it('plays the tab audio back to the speakers and records it', async () => {
    await createTabMediaStream(1, true);

    expect(connectedTo(sourceNamed('tab'))).toEqual(
      expect.arrayContaining(['recordingMix', 'speakers']),
    );
  });

  it('records the microphone through a gain, without playing it back', async () => {
    await createTabMediaStream(1, true);

    expect(connectedTo(sourceNamed('mic'))).toEqual(['micGain']);
    expect(connectedTo(gains[0])).toEqual(['recordingMix']);
  });

  it('still plays the tab audio when the microphone is disabled', async () => {
    await createTabMediaStream(1, false);

    expect(sources.map((s) => s.name)).toEqual(['tab']);
    expect(connectedTo(sourceNamed('tab'))).toContain('speakers');
  });

  it('returns the mixed audio track and the tab video track', async () => {
    const result = (await createTabMediaStream(1, true))!;

    expect((result.stream as unknown as FakeMediaStream).tracks).toEqual([
      mixedTrack,
      tabVideoTrack,
    ]);
  });

  describe('microphone mute', () => {
    it('lowers the microphone gain to 0 and leaves the mixed track enabled', async () => {
      const result = (await createTabMediaStream(1, true))!;

      result.setMicMuted(true);

      expect(gains[0].gain!.value).toBe(0);
      expect(mixedTrack.enabled).toBe(true);
      expect(tabAudioTrack.enabled).toBe(true);
      // The tab audio branch is untouched, so it keeps recording.
      expect(connectedTo(sourceNamed('tab'))).toContain('recordingMix');
    });

    it('restores the gain to 1 on unmute', async () => {
      const result = (await createTabMediaStream(1, true))!;

      result.setMicMuted(true);
      result.setMicMuted(false);

      expect(gains[0].gain!.value).toBe(1);
      expect(mixedTrack.enabled).toBe(true);
    });

    it('does nothing without a microphone', async () => {
      const result = (await createTabMediaStream(1, false))!;

      expect(() => result.setMicMuted(true)).not.toThrow();
      expect(mixedTrack.enabled).toBe(true);
    });
  });

  describe('dispose', () => {
    it('closes the context and stops the mic, tab audio, tab video and mixed tracks', async () => {
      const result = (await createTabMediaStream(1, true))!;

      result.dispose();

      expect(audioContext.close).toHaveBeenCalledTimes(1);
      [micTrack, tabAudioTrack, tabVideoTrack, mixedTrack].forEach((track) =>
        expect(track.stop).toHaveBeenCalledTimes(1),
      );
      sources.concat(gains).forEach((node) => {
        expect(node.disconnect).toHaveBeenCalled();
      });
    });

    it('is idempotent', async () => {
      const result = (await createTabMediaStream(1, true))!;

      result.dispose();
      expect(() => result.dispose()).not.toThrow();

      expect(audioContext.close).toHaveBeenCalledTimes(1);
      expect(micTrack.stop).toHaveBeenCalledTimes(1);
    });

    it('does not throw when the context is already closed', async () => {
      const result = (await createTabMediaStream(1, true))!;
      audioContext.state = 'closed';

      expect(() => result.dispose()).not.toThrow();
      expect(audioContext.close).not.toHaveBeenCalled();
      expect(tabAudioTrack.stop).toHaveBeenCalled();
    });

    it('does not throw when closing the context rejects or throws', async () => {
      const result = (await createTabMediaStream(1, true))!;
      audioContext.close.mockImplementation(async () => {
        throw new Error('already closed');
      });
      expect(() => result.dispose()).not.toThrow();

      const second = (await createTabMediaStream(1, true))!;
      audioContext.close.mockImplementation(() => {
        throw new Error('closed synchronously');
      });
      expect(() => second.dispose()).not.toThrow();
    });
  });

  it('releases the microphone and the context when capturing the tab fails', async () => {
    setGetUserMedia(
      jest.fn(async (constraints: any) => {
        if (constraints.video) throw new Error('tab capture refused');
        return micStream;
      }),
    );

    await expect(createTabMediaStream(1, true)).rejects.toThrow(
      'tab capture refused',
    );

    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(audioContext.close).toHaveBeenCalledTimes(1);
  });
});
