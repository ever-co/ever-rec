/**
 * Chrome silences a tab while it is captured. The tab audio is mixed into the recording and must
 * also be played back to the speakers, otherwise the person recording cannot hear their own tab.
 * The microphone is mixed into the recording only: playing it back would echo the speaker's voice.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import createTabMediaStream from '../createTabMediaStream';

type FakeNode = { name: string; connect: jest.Mock };

const speakers = { name: 'speakers' };
const recordingMix = {
  name: 'recordingMix',
  stream: { getAudioTracks: () => [{ kind: 'mixed-audio' }] },
};
const sources: FakeNode[] = [];

class FakeMediaStream {
  tracks: unknown[] = [];
  addTrack(track: unknown) {
    this.tracks.push(track);
  }
}

const tabStream = {
  name: 'tab',
  getVideoTracks: () => [{ kind: 'video' }],
};
const micStream = { name: 'mic' };

const setGetUserMedia = (fn: unknown) => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: fn },
  });
};

beforeEach(() => {
  sources.length = 0;
  (globalThis as any).MediaStream = FakeMediaStream;
  (globalThis as any).AudioContext = jest.fn(() => ({
    destination: speakers,
    createMediaStreamDestination: () => recordingMix,
    createMediaStreamSource: (stream: { name: string }) => {
      const node = { name: stream.name, connect: jest.fn() };
      sources.push(node);
      return node;
    },
  }));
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

  it('records the microphone without playing it back', async () => {
    await createTabMediaStream(1, true);

    expect(connectedTo(sourceNamed('mic'))).toEqual(['recordingMix']);
  });

  it('still plays the tab audio when the microphone is disabled', async () => {
    await createTabMediaStream(1, false);

    expect(sources.map((s) => s.name)).toEqual(['tab']);
    expect(connectedTo(sourceNamed('tab'))).toContain('speakers');
  });

  it('returns the mixed audio track and the tab video track', async () => {
    const output = (await createTabMediaStream(1, true)) as unknown as {
      tracks: unknown[];
    };

    expect(output.tracks).toEqual([
      { kind: 'mixed-audio' },
      { kind: 'video' },
    ]);
  });
});
