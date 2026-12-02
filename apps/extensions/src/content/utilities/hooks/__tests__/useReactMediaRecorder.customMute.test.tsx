/**
 * A custom stream can mix the microphone and other audio into one track. Muting such a stream by
 * disabling its audio tracks would silence everything, so the caller supplies `customMute` and the
 * hook uses it instead. Without it, or when it reports that it did not mute (no tab stream), the
 * hook keeps disabling the audio tracks.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react-dom/test-utils';
import { render } from '@/test/render';
import {
  ReactMediaRecorderRenderProps,
  useReactMediaRecorder,
} from '../useReactMediaRecorder';

class FakeMediaRecorder {
  state = 'inactive';
  ondataavailable: unknown;
  onstop: unknown;
  onstart: unknown;
  onerror: unknown;
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
  }
}

const makeStream = () => {
  const audio = { enabled: true, readyState: 'live', stop: jest.fn() };
  const video = {
    enabled: true,
    readyState: 'live',
    stop: jest.fn(),
    addEventListener: jest.fn(),
  };
  return {
    audio,
    stream: {
      active: true,
      getAudioTracks: () => [audio],
      getVideoTracks: () => [video],
      getTracks: () => [audio, video],
    } as unknown as MediaStream,
  };
};

let api: ReactMediaRecorderRenderProps;

const Harness = (props: {
  stream: MediaStream;
  customMute?: ((mute: boolean) => boolean) | null;
}) => {
  api = useReactMediaRecorder({
    audio: true,
    customMediaStreamProp: props.stream,
    customMute: props.customMute,
  });
  return null;
};

// jsdom has no MediaStream; the hook builds its preview streams with it once it holds a stream.
class FakeMediaStream {
  constructor(public tracks: unknown[] = []) {}
}

beforeEach(() => {
  (window as any).MediaRecorder = FakeMediaRecorder;
  (globalThis as any).MediaRecorder = FakeMediaRecorder;
  (globalThis as any).MediaStream = FakeMediaStream;
});

describe('useReactMediaRecorder customMute', () => {
  it('mutes and unmutes through customMute and leaves the audio track enabled', async () => {
    const { stream, audio } = makeStream();
    const customMute = jest.fn((_mute: boolean) => true);
    render(<Harness stream={stream} customMute={customMute} />);

    // Start first so the hook holds the stream: a mute that wrongly disabled the
    // tracks would only show once there is a stream to disable.
    await act(async () => {
      await api.startRecording(false);
    });

    act(() => api.muteAudio());
    expect(customMute).toHaveBeenLastCalledWith(true);
    expect(audio.enabled).toBe(true);
    act(() => api.unMuteAudio());
    expect(customMute).toHaveBeenLastCalledWith(false);
    expect(audio.enabled).toBe(true);
  });

  it('applies the initial mute through customMute when recording starts', async () => {
    const { stream, audio } = makeStream();
    const customMute = jest.fn((_mute: boolean) => true);
    render(<Harness stream={stream} customMute={customMute} />);

    await act(async () => {
      await api.startRecording(true);
    });

    expect(customMute).toHaveBeenCalledWith(true);
    expect(audio.enabled).toBe(true);
  });

  it('disables the audio tracks when customMute did not mute (no tab stream)', async () => {
    const { stream, audio } = makeStream();
    const customMute = jest.fn((_mute: boolean) => false);
    render(<Harness stream={stream} customMute={customMute} />);

    await act(async () => {
      await api.startRecording(true);
    });
    expect(customMute).toHaveBeenCalledWith(true);
    expect(audio.enabled).toBe(false);

    act(() => api.unMuteAudio());
    expect(audio.enabled).toBe(true);
    act(() => api.muteAudio());
    expect(audio.enabled).toBe(false);
  });

  it('still disables the audio tracks without customMute', async () => {
    const { stream, audio } = makeStream();
    render(<Harness stream={stream} />);

    await act(async () => {
      await api.startRecording(false);
    });
    act(() => api.muteAudio());
    expect(audio.enabled).toBe(false);

    act(() => api.unMuteAudio());
    expect(audio.enabled).toBe(true);
  });
});
