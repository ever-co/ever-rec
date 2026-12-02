/**
 * Muting the microphone must not silence the system audio shared with the screen, and everything
 * captured (microphone, screen, audio context) must be released when the recording ends.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let mockChooseResult: { streamId: string; options: any };
jest.mock('@/app/utilities/browser', () => ({
  __esModule: true,
  default: {
    desktopCapture: {
      chooseDesktopMedia: (_sources: unknown, cb: (...a: any[]) => void) =>
        cb(mockChooseResult.streamId, mockChooseResult.options),
    },
  },
}));

import createDesktopMediaStream from '../createDesktopMediaStream';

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

let screenAudioTrack = makeTrack('system-audio');
let screenVideoTrack = makeTrack('video');
let micTrack = makeTrack('mic-audio');
let screenStream: any;
let micStream: any;

const setGetUserMedia = (fn: unknown) => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: fn },
  });
};

const shareWithAudio = () => {
  mockChooseResult = {
    streamId: 'screen-id',
    options: { canRequestAudioTrack: true },
  };
};
const shareWithoutAudio = () => {
  mockChooseResult = {
    streamId: 'screen-id',
    options: { canRequestAudioTrack: false },
  };
};

beforeEach(() => {
  sources.length = 0;
  gains.length = 0;
  mixedTrack = makeTrack('mixed-audio');
  screenAudioTrack = makeTrack('system-audio');
  screenVideoTrack = makeTrack('video');
  micTrack = makeTrack('mic-audio');
  screenStream = {
    name: 'screen',
    getVideoTracks: () => [screenVideoTrack],
    getTracks: () => [screenAudioTrack, screenVideoTrack],
  };
  micStream = { name: 'mic', getTracks: () => [micTrack] };
  recordingMix = {
    name: 'recordingMix',
    stream: {
      getAudioTracks: () => [mixedTrack],
      getTracks: () => [mixedTrack],
    },
  };
  shareWithAudio();

  (globalThis as any).MediaStream = FakeMediaStream;
  (globalThis as any).AudioContext = jest.fn(() => {
    audioContext = {
      state: 'running',
      close: jest.fn(async () => {
        audioContext.state = 'closed';
      }),
    };
    return Object.assign(audioContext, {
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
  setGetUserMedia(
    jest.fn(async (constraints: any) =>
      constraints.video ? screenStream : micStream,
    ),
  );
});

const sourceNamed = (name: string) => sources.find((s) => s.name === name)!;
const connectedTo = (node: FakeNode) =>
  node.connect.mock.calls.map((call) => (call[0] as { name: string }).name);

describe('createDesktopMediaStream', () => {
  it('records the microphone through a gain and the system audio directly', async () => {
    await createDesktopMediaStream(false, true);

    expect(connectedTo(sourceNamed('mic'))).toEqual(['micGain']);
    expect(connectedTo(gains[0])).toEqual(['recordingMix']);
    expect(connectedTo(sourceNamed('screen'))).toEqual(['recordingMix']);
  });

  it('returns the mixed audio track and the screen video track', async () => {
    const result = (await createDesktopMediaStream(false, true))!;

    expect((result.stream as unknown as FakeMediaStream).tracks).toEqual([
      mixedTrack,
      screenVideoTrack,
    ]);
  });

  it('returns only the video track when there is no audio source at all', async () => {
    shareWithoutAudio();
    const result = (await createDesktopMediaStream(false, false))!;

    expect((result.stream as unknown as FakeMediaStream).tracks).toEqual([
      screenVideoTrack,
    ]);
  });

  it('returns null and releases the microphone when the picker is dismissed', async () => {
    mockChooseResult = { streamId: '', options: {} };

    expect(await createDesktopMediaStream(false, true)).toBeNull();

    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(audioContext.close).toHaveBeenCalledTimes(1);
  });

  describe('microphone mute', () => {
    it('lowers the microphone gain and keeps the system audio in the recording', async () => {
      const result = (await createDesktopMediaStream(false, true))!;

      result.setMicMuted(true);

      expect(gains[0].gain!.value).toBe(0);
      expect(mixedTrack.enabled).toBe(true);
      expect(screenAudioTrack.enabled).toBe(true);
      expect(connectedTo(sourceNamed('screen'))).toContain('recordingMix');
    });

    it('restores the gain to 1 on unmute', async () => {
      const result = (await createDesktopMediaStream(false, true))!;

      result.setMicMuted(true);
      result.setMicMuted(false);

      expect(gains[0].gain!.value).toBe(1);
      expect(mixedTrack.enabled).toBe(true);
    });

    it('still mutes the microphone when the share has no system audio', async () => {
      shareWithoutAudio();
      const result = (await createDesktopMediaStream(false, true))!;

      result.setMicMuted(true);

      expect(gains[0].gain!.value).toBe(0);
      expect(sources.map((s) => s.name)).toEqual(['mic']);
      // The mixed track carries the microphone alone, so it is part of the recording.
      expect((result.stream as unknown as FakeMediaStream).tracks).toEqual([
        mixedTrack,
        screenVideoTrack,
      ]);
    });

    it('does nothing without a microphone', async () => {
      const result = (await createDesktopMediaStream(false, false))!;

      expect(() => result.setMicMuted(true)).not.toThrow();
      expect(gains).toHaveLength(0);
      expect(mixedTrack.enabled).toBe(true);
    });

    it('keeps recording the system audio when the microphone is denied', async () => {
      setGetUserMedia(
        jest.fn(async (constraints: any) => {
          if (constraints.video) return screenStream;
          throw new Error('mic denied');
        }),
      );
      const result = (await createDesktopMediaStream(false, true))!;

      expect(() => result.setMicMuted(true)).not.toThrow();
      expect(connectedTo(sourceNamed('screen'))).toEqual(['recordingMix']);
    });
  });

  describe('dispose', () => {
    it('closes the context and stops the mic, screen audio, screen video and mixed tracks', async () => {
      const result = (await createDesktopMediaStream(false, true))!;

      result.dispose();

      expect(audioContext.close).toHaveBeenCalledTimes(1);
      [micTrack, screenAudioTrack, screenVideoTrack, mixedTrack].forEach(
        (track) => expect(track.stop).toHaveBeenCalledTimes(1),
      );
      sources.concat(gains).forEach((node) => {
        expect(node.disconnect).toHaveBeenCalled();
      });
    });

    it('releases nothing before it is called', async () => {
      await createDesktopMediaStream(false, true);

      expect(audioContext.close).not.toHaveBeenCalled();
      expect(micTrack.stop).not.toHaveBeenCalled();
    });

    it('is idempotent', async () => {
      const result = (await createDesktopMediaStream(false, true))!;

      result.dispose();
      expect(() => result.dispose()).not.toThrow();

      expect(audioContext.close).toHaveBeenCalledTimes(1);
      expect(micTrack.stop).toHaveBeenCalledTimes(1);
    });

    it('does not throw when the context is already closed', async () => {
      const result = (await createDesktopMediaStream(false, true))!;
      audioContext.state = 'closed';

      expect(() => result.dispose()).not.toThrow();
      expect(audioContext.close).not.toHaveBeenCalled();
      expect(screenAudioTrack.stop).toHaveBeenCalled();
    });

    it('does not throw when closing the context rejects or throws', async () => {
      const result = (await createDesktopMediaStream(false, true))!;
      audioContext.close.mockImplementation(async () => {
        throw new Error('already closed');
      });
      expect(() => result.dispose()).not.toThrow();

      const second = (await createDesktopMediaStream(false, true))!;
      audioContext.close.mockImplementation(() => {
        throw new Error('closed synchronously');
      });
      expect(() => second.dispose()).not.toThrow();
    });
  });

  it('releases the microphone and the context when capturing the screen fails', async () => {
    setGetUserMedia(
      jest.fn(async (constraints: any) => {
        if (constraints.video) throw new Error('screen capture refused');
        return micStream;
      }),
    );

    await expect(createDesktopMediaStream(false, true)).rejects.toThrow(
      'screen capture refused',
    );

    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(audioContext.close).toHaveBeenCalledTimes(1);
  });
});
