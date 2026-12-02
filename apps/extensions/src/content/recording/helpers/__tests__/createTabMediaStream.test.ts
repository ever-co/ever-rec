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

let fake: IFakeAudio;
let mixedTrack: FakeTrack;
let micTrack: FakeTrack;
let gains: FakeNode[];
let tabAudioTrack: FakeTrack;
let tabVideoTrack: FakeTrack;
let micStream: unknown;

beforeEach(() => {
  fake = installFakeAudio();
  ({ mixedTrack, micTrack, gains, micStream } = fake);
  tabAudioTrack = makeTrack('tab-audio');
  tabVideoTrack = makeTrack('video');
  const tabStream = {
    name: 'tab',
    getVideoTracks: () => [tabVideoTrack],
    getTracks: () => [tabAudioTrack, tabVideoTrack],
  };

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

const sourceNamed = (name: string) =>
  fake.sources.find((s) => s.name === name)!;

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

    expect(fake.sources.map((s) => s.name)).toEqual(['tab']);
    expect(connectedTo(sourceNamed('tab'))).toContain('speakers');
  });

  it('returns the mixed audio track and the tab video track', async () => {
    const result = (await createTabMediaStream(1, true))!;

    expect(tracksOf(result.stream)).toEqual([mixedTrack, tabVideoTrack]);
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

      expect(fake.audioContext.close).toHaveBeenCalledTimes(1);
      [micTrack, tabAudioTrack, tabVideoTrack, mixedTrack].forEach((track) =>
        expect(track.stop).toHaveBeenCalledTimes(1),
      );
      fake.sources.concat(gains).forEach((node) => {
        expect(node.disconnect).toHaveBeenCalled();
      });
    });

    it('is idempotent', async () => {
      const result = (await createTabMediaStream(1, true))!;

      result.dispose();
      expect(() => result.dispose()).not.toThrow();

      expect(fake.audioContext.close).toHaveBeenCalledTimes(1);
      expect(micTrack.stop).toHaveBeenCalledTimes(1);
    });

    it('does not throw when the context is already closed', async () => {
      const result = (await createTabMediaStream(1, true))!;
      fake.audioContext.state = 'closed';

      expect(() => result.dispose()).not.toThrow();
      expect(fake.audioContext.close).not.toHaveBeenCalled();
      expect(tabAudioTrack.stop).toHaveBeenCalled();
    });

    it('does not throw when closing the context rejects or throws', async () => {
      const result = (await createTabMediaStream(1, true))!;
      fake.audioContext.close.mockImplementation(async () => {
        throw new Error('already closed');
      });
      expect(() => result.dispose()).not.toThrow();

      const second = (await createTabMediaStream(1, true))!;
      fake.audioContext.close.mockImplementation(() => {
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
    expect(fake.audioContext.close).toHaveBeenCalledTimes(1);
  });
});
