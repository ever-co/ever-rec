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
import {
  FakeNode,
  FakeTrack,
  IFakeAudio,
  connectedTo,
  installFakeAudio,
  makeTrack,
  setGetUserMedia,
  tracksOf,
} from './fakeAudioGraph';

let screenAudioTrack: FakeTrack;
let screenVideoTrack: FakeTrack;
let screenStream: unknown;
let fake: IFakeAudio;
let mixedTrack: FakeTrack;
let micTrack: FakeTrack;
let micStream: unknown;
let gains: FakeNode[];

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
  fake = installFakeAudio();
  ({ mixedTrack, micTrack, gains, micStream } = fake);
  screenAudioTrack = makeTrack('system-audio');
  screenVideoTrack = makeTrack('video');
  screenStream = {
    name: 'screen',
    getVideoTracks: () => [screenVideoTrack],
    getTracks: () => [screenAudioTrack, screenVideoTrack],
  };
  shareWithAudio();

  setGetUserMedia(
    jest.fn(async (constraints: any) =>
      constraints.video ? screenStream : micStream,
    ),
  );
});

const sourceNamed = (name: string) =>
  fake.sources.find((s) => s.name === name)!;

describe('createDesktopMediaStream', () => {
  it('records the microphone through a gain and the system audio directly', async () => {
    await createDesktopMediaStream(false, true);

    expect(connectedTo(sourceNamed('mic'))).toEqual(['micGain']);
    expect(connectedTo(gains[0])).toEqual(['recordingMix']);
    expect(connectedTo(sourceNamed('screen'))).toEqual(['recordingMix']);
  });

  it('returns the mixed audio track and the screen video track', async () => {
    const result = (await createDesktopMediaStream(false, true))!;

    expect(tracksOf(result.stream)).toEqual([mixedTrack, screenVideoTrack]);
  });

  it('returns only the video track when there is no audio source at all', async () => {
    shareWithoutAudio();
    const result = (await createDesktopMediaStream(false, false))!;

    expect(tracksOf(result.stream)).toEqual([screenVideoTrack]);
  });

  it('returns null and releases the microphone when the picker is dismissed', async () => {
    mockChooseResult = { streamId: '', options: {} };

    expect(await createDesktopMediaStream(false, true)).toBeNull();

    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(fake.audioContext.close).toHaveBeenCalledTimes(1);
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
      expect(fake.sources.map((s) => s.name)).toEqual(['mic']);
      // The mixed track carries the microphone alone, so it is part of the recording.
      expect(tracksOf(result.stream)).toEqual([mixedTrack, screenVideoTrack]);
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

      expect(fake.audioContext.close).toHaveBeenCalledTimes(1);
      [micTrack, screenAudioTrack, screenVideoTrack, mixedTrack].forEach(
        (track) => expect(track.stop).toHaveBeenCalledTimes(1),
      );
      fake.sources.concat(gains).forEach((node) => {
        expect(node.disconnect).toHaveBeenCalled();
      });
    });

    it('releases nothing before it is called', async () => {
      await createDesktopMediaStream(false, true);

      expect(fake.audioContext.close).not.toHaveBeenCalled();
      expect(micTrack.stop).not.toHaveBeenCalled();
    });

    it('is idempotent', async () => {
      const result = (await createDesktopMediaStream(false, true))!;

      result.dispose();
      expect(() => result.dispose()).not.toThrow();

      expect(fake.audioContext.close).toHaveBeenCalledTimes(1);
      expect(micTrack.stop).toHaveBeenCalledTimes(1);
    });

    it('does not throw when the context is already closed', async () => {
      const result = (await createDesktopMediaStream(false, true))!;
      fake.audioContext.state = 'closed';

      expect(() => result.dispose()).not.toThrow();
      expect(fake.audioContext.close).not.toHaveBeenCalled();
      expect(screenAudioTrack.stop).toHaveBeenCalled();
    });

    it('does not throw when closing the context rejects or throws', async () => {
      const result = (await createDesktopMediaStream(false, true))!;
      fake.audioContext.close.mockImplementation(async () => {
        throw new Error('already closed');
      });
      expect(() => result.dispose()).not.toThrow();

      const second = (await createDesktopMediaStream(false, true))!;
      fake.audioContext.close.mockImplementation(() => {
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
    expect(fake.audioContext.close).toHaveBeenCalledTimes(1);
  });
});
