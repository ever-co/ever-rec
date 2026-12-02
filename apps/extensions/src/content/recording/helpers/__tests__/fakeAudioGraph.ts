/**
 * Fakes for the recording helper tests: jsdom has no MediaStream and no Web Audio. Every audio
 * node records what it is connected to, so a test can check how the mix is wired.
 */
import { jest } from '@jest/globals';

export type FakeTrack = { kind: string; enabled: boolean; stop: jest.Mock };

export type FakeNode = {
  name: string;
  connect: jest.Mock;
  disconnect: jest.Mock;
  gain?: { value: number };
};

export const makeTrack = (kind: string): FakeTrack => ({
  kind,
  enabled: true,
  stop: jest.fn(),
});

export class FakeMediaStream {
  tracks: unknown[] = [];
  addTrack(track: unknown) {
    this.tracks.push(track);
  }
}

/** The tracks a helper put in the stream it returned. */
export const tracksOf = (stream: MediaStream) =>
  (stream as unknown as FakeMediaStream).tracks;

export interface IFakeAudio {
  /** The single track of the recording mix (the MediaStreamAudioDestinationNode). */
  mixedTrack: FakeTrack;
  micTrack: FakeTrack;
  micStream: { name: string; getTracks: () => FakeTrack[] };
  /** Source nodes, named after the stream they read. */
  sources: FakeNode[];
  gains: FakeNode[];
  /** The last AudioContext created. */
  audioContext: { state: string; close: jest.Mock };
}

/** Installs fresh MediaStream and AudioContext fakes. Call it from beforeEach. */
export const installFakeAudio = (): IFakeAudio => {
  const mixedTrack = makeTrack('mixed-audio');
  const micTrack = makeTrack('mic-audio');
  const fake = {
    mixedTrack,
    micTrack,
    micStream: { name: 'mic', getTracks: () => [micTrack] },
    sources: [],
    gains: [],
  } as unknown as IFakeAudio;
  const recordingMix = {
    name: 'recordingMix',
    stream: {
      getAudioTracks: () => [mixedTrack],
      getTracks: () => [mixedTrack],
    },
  };
  const makeNode = (name: string): FakeNode => ({
    name,
    connect: jest.fn(),
    disconnect: jest.fn(),
  });

  (globalThis as any).MediaStream = FakeMediaStream;
  (globalThis as any).AudioContext = jest.fn(() => {
    const context = {
      state: 'running',
      close: jest.fn(async () => {
        context.state = 'closed';
      }),
    };
    fake.audioContext = context;
    return Object.assign(context, {
      destination: { name: 'speakers' },
      createMediaStreamDestination: () => recordingMix,
      createMediaStreamSource: (stream: { name: string }) => {
        const node = makeNode(stream.name);
        fake.sources.push(node);
        return node;
      },
      createGain: () => {
        const node = { ...makeNode('micGain'), gain: { value: 1 } };
        fake.gains.push(node);
        return node;
      },
    });
  });
  return fake;
};

export const setGetUserMedia = (fn: unknown) => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: fn },
  });
};

/** The names of the nodes a node is connected to, in order. */
export const connectedTo = (node: FakeNode) =>
  node.connect.mock.calls.map((call) => (call[0] as { name: string }).name);
