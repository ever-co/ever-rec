/**
 * A tab or screen recording keeps the AudioContext, the microphone and the capture open. They must
 * be released when the recording stops, is cancelled, is discarded or fails, otherwise Chrome keeps
 * the tab muted and the microphone indicator stays on. Muting the microphone must go through the
 * microphone gain, not through the mixed track, so the tab or system audio stays in the recording.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { fireEvent, screen } from '@testing-library/dom';
import { act } from 'react-dom/test-utils';
import ReactDOM from 'react-dom';
import { render } from '@/test/render';

const mockGetStorageItems = jest.fn<(keys: string[]) => Promise<any>>();
const mockCreateTabMediaStream = jest.fn<(...args: any[]) => Promise<any>>();
const mockCreateDesktopMediaStream =
  jest.fn<(...args: any[]) => Promise<any>>();
const mockStopRecording = jest.fn();
const mockMuteAudio = jest.fn();
const mockUnMuteAudio = jest.fn();
let mockRecorderOptions: any;
let mockRecorderStatus = 'recording';

jest.mock('@/app/services/localStorage', () => ({
  getStorageItems: (keys: string[]) => mockGetStorageItems(keys),
}));
jest.mock('@/app/utilities/browser', () => ({
  __esModule: true,
  default: {
    windows: {
      getCurrent: async () => ({ id: 1 }),
      update: async () => undefined,
    },
    runtime: {
      onMessage: {
        addListener: () => undefined,
        removeListener: () => undefined,
      },
    },
  },
}));
jest.mock('@/content/components/containers/appSpinner/AppSpinner', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/content/utilities/hooks/useReactMediaRecorder', () => ({
  transformBlobURLs: jest.fn(),
  useReactMediaRecorder: (options: any) => {
    mockRecorderOptions = options;
    return {
      status: mockRecorderStatus,
      customMediaStreamStatus: 'not_set',
      previewStream: null,
      startRecording: jest.fn(),
      stopRecording: mockStopRecording,
      muteAudio: mockMuteAudio,
      unMuteAudio: mockUnMuteAudio,
      pauseRecording: jest.fn(),
      resumeRecording: jest.fn(),
      setRecordingDelay: jest.fn(),
    };
  },
}));
jest.mock('@/content/utilities/scripts/hideController', () => ({
  __esModule: true,
  default: async () => undefined,
}));
jest.mock('@/content/utilities/scripts/sendRuntimeMessage', () => ({
  sendRuntimeMessage: jest.fn(),
}));
jest.mock('../../../helpers/createDesktopMediaStream', () => ({
  __esModule: true,
  default: (...args: any[]) => mockCreateDesktopMediaStream(...args),
}));
jest.mock('../../../helpers/createTabMediaStream', () => ({
  __esModule: true,
  default: (...args: any[]) => mockCreateTabMediaStream(...args),
}));
jest.mock('../../../helpers/sendMsgToController', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('../../../helpers/modifyRecordingStatus', () => ({
  __esModule: true,
  default: jest.fn(async () => undefined),
}));
jest.mock('../../../helpers/clearStorage', () => ({
  __esModule: true,
  default: jest.fn(async () => undefined),
}));
jest.mock('../../../components/VideoPreviewStream/VideoPreviewStream', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../../components/RecordingHeader/RecordingHeader', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock(
  '../../../components/RecordingActionFooter/RecordingActionFooter',
  () => ({
    __esModule: true,
    default: (props: any) => {
      const { createElement } =
        jest.requireActual<typeof import('react')>('react');
      const button = (label: string, onClick: () => void) =>
        createElement('button', { key: label, onClick }, label);
      return createElement(
        'div',
        null,
        button('stop', () => props.stopRecording()),
        button('cancel', () => props.cancelRecording()),
        button('mute', () => props.muteOrUnmute(true)),
        button('unmute', () => props.muteOrUnmute(false)),
      );
    },
  }),
);
jest.mock('@/app/services/videos', () => ({
  getExplorerDataVideo: jest.fn(),
  uploadVideo: jest.fn(),
}));
jest.mock('fix-webm-duration', () => ({
  __esModule: true,
  default: jest.fn(),
}));

import DesktopCaptureScreen from '../DesktopCaptureScreen';

const makeTabMedia = () => ({
  stream: { name: 'mixed' },
  setMicMuted: jest.fn(),
  dispose: jest.fn(),
});

const settings = (overrides: Record<string, unknown> = {}) => ({
  videoType: 'tabScreen',
  selectedMic: 'default',
  microphoneMuted: false,
  countdownState: false,
  countdownTime: 0,
  winId: 1,
  activeTabId: 5,
  fromEditor: false,
  ...overrides,
});

const flush = () => act(async () => undefined);

const renderScreen = async () => {
  const container = render(<DesktopCaptureScreen />);
  await flush();
  return container;
};

let closeSpy: jest.SpiedFunction<typeof window.close>;

beforeEach(() => {
  jest.clearAllMocks();
  mockRecorderStatus = 'recording';
  mockGetStorageItems.mockResolvedValue(settings());
  closeSpy = jest.spyOn(window, 'close').mockImplementation(() => undefined);
});

afterEach(() => {
  closeSpy.mockRestore();
});

describe('DesktopCaptureScreen tab recording', () => {
  it('releases the tab media when the recording stops', async () => {
    const tabMedia = makeTabMedia();
    mockCreateTabMediaStream.mockResolvedValue(tabMedia);
    await renderScreen();
    expect(tabMedia.dispose).not.toHaveBeenCalled();

    await act(async () => {
      await mockRecorderOptions.onStop(
        'blob:url',
        new Blob(),
        ['blob:chunk'],
        1500,
      );
    });

    expect(tabMedia.dispose).toHaveBeenCalledTimes(1);
  });

  it('releases the tab media when the recording is cancelled', async () => {
    const tabMedia = makeTabMedia();
    mockCreateTabMediaStream.mockResolvedValue(tabMedia);
    await renderScreen();

    fireEvent.click(screen.getByText('cancel'));
    await flush();

    expect(mockStopRecording).toHaveBeenCalled();
    expect(tabMedia.dispose).toHaveBeenCalledTimes(1);
  });

  it('releases the tab media when the recording is discarded before any data', async () => {
    const tabMedia = makeTabMedia();
    mockCreateTabMediaStream.mockResolvedValue(tabMedia);
    await renderScreen();

    await act(async () => {
      mockRecorderOptions.onDiscard();
    });

    expect(tabMedia.dispose).toHaveBeenCalledTimes(1);
  });

  it('releases the tab media when the window unmounts without a stop', async () => {
    const tabMedia = makeTabMedia();
    mockCreateTabMediaStream.mockResolvedValue(tabMedia);
    const container = await renderScreen();

    act(() => {
      ReactDOM.unmountComponentAtNode(container);
    });

    expect(tabMedia.dispose).toHaveBeenCalledTimes(1);
  });

  it('releases once when stop, cancel and unmount all happen', async () => {
    const tabMedia = makeTabMedia();
    mockCreateTabMediaStream.mockResolvedValue(tabMedia);
    const container = await renderScreen();

    await act(async () => {
      await mockRecorderOptions.onStop(
        'blob:url',
        new Blob(),
        ['blob:chunk'],
        1500,
      );
    });
    fireEvent.click(screen.getByText('cancel'));
    await flush();
    act(() => {
      ReactDOM.unmountComponentAtNode(container);
    });

    expect(tabMedia.dispose).toHaveBeenCalledTimes(1);
  });

  it('closes the window instead of hanging when capturing the tab fails', async () => {
    mockCreateTabMediaStream.mockRejectedValue(new Error('capture refused'));
    await renderScreen();

    expect(closeSpy).toHaveBeenCalled();
  });

  it('closes the window when there is no tab stream', async () => {
    mockCreateTabMediaStream.mockResolvedValue(null);
    await renderScreen();

    expect(closeSpy).toHaveBeenCalled();
  });

  it('mutes through the microphone gain, not through the mixed track', async () => {
    const tabMedia = makeTabMedia();
    mockCreateTabMediaStream.mockResolvedValue(tabMedia);
    await renderScreen();
    tabMedia.setMicMuted.mockClear();

    expect(mockRecorderOptions.customMute(true)).toBe(true);
    expect(tabMedia.setMicMuted).toHaveBeenLastCalledWith(true);
    expect(mockRecorderOptions.customMute(false)).toBe(true);
    expect(tabMedia.setMicMuted).toHaveBeenLastCalledWith(false);
  });

  it('lets the hook mute the tracks again once the tab media is released', async () => {
    const tabMedia = makeTabMedia();
    mockCreateTabMediaStream.mockResolvedValue(tabMedia);
    await renderScreen();

    await act(async () => {
      await mockRecorderOptions.onStop(
        'blob:url',
        new Blob(),
        ['blob:chunk'],
        1500,
      );
    });
    tabMedia.setMicMuted.mockClear();

    expect(mockRecorderOptions.customMute(true)).toBe(false);
    expect(tabMedia.setMicMuted).not.toHaveBeenCalled();
  });

  it('starts muted when the microphone was muted before recording', async () => {
    const tabMedia = makeTabMedia();
    mockCreateTabMediaStream.mockResolvedValue(tabMedia);
    mockGetStorageItems.mockResolvedValue(settings({ microphoneMuted: true }));
    await renderScreen();

    expect(tabMedia.setMicMuted).toHaveBeenCalledWith(true);
  });
});

describe('DesktopCaptureScreen screen recording', () => {
  const screenSettings = (overrides: Record<string, unknown> = {}) =>
    settings({ videoType: 'fullScreen', ...overrides });

  it('mutes through the microphone gain, so system audio keeps recording', async () => {
    const media = makeTabMedia();
    mockGetStorageItems.mockResolvedValue(screenSettings());
    mockCreateDesktopMediaStream.mockResolvedValue(media);
    await renderScreen();
    media.setMicMuted.mockClear();

    expect(mockCreateTabMediaStream).not.toHaveBeenCalled();
    expect(mockRecorderOptions.customMute(true)).toBe(true);
    expect(media.setMicMuted).toHaveBeenLastCalledWith(true);
    expect(mockRecorderOptions.customMute(false)).toBe(true);
    expect(media.setMicMuted).toHaveBeenLastCalledWith(false);
  });

  it('starts muted when the microphone was muted before recording', async () => {
    const media = makeTabMedia();
    mockGetStorageItems.mockResolvedValue(
      screenSettings({ microphoneMuted: true }),
    );
    mockCreateDesktopMediaStream.mockResolvedValue(media);
    await renderScreen();

    expect(media.setMicMuted).toHaveBeenCalledWith(true);
  });

  it('records the editor recording through the microphone gain', async () => {
    // The editor stores videoType 'tabScreen' but records through createDesktopMediaStream.
    const media = makeTabMedia();
    mockGetStorageItems.mockResolvedValue(
      settings({ videoType: 'tabScreen', fromEditor: true }),
    );
    mockCreateDesktopMediaStream.mockResolvedValue(media);
    await renderScreen();
    media.setMicMuted.mockClear();

    expect(mockCreateTabMediaStream).not.toHaveBeenCalled();
    expect(mockCreateDesktopMediaStream).toHaveBeenCalled();
    expect(mockRecorderOptions.customMute(true)).toBe(true);
    expect(media.setMicMuted).toHaveBeenLastCalledWith(true);
  });

  it('lets the hook mute the tracks again once the media is released', async () => {
    const media = makeTabMedia();
    mockGetStorageItems.mockResolvedValue(screenSettings());
    mockCreateDesktopMediaStream.mockResolvedValue(media);
    await renderScreen();

    await act(async () => {
      await mockRecorderOptions.onStop('blob:url', new Blob(), ['blob:c'], 10);
    });
    media.setMicMuted.mockClear();

    expect(mockRecorderOptions.customMute(true)).toBe(false);
    expect(media.setMicMuted).not.toHaveBeenCalled();
  });

  it('releases only from onStop, which the hook calls after the recorder stopped', async () => {
    const media = makeTabMedia();
    mockGetStorageItems.mockResolvedValue(screenSettings());
    mockCreateDesktopMediaStream.mockResolvedValue(media);
    await renderScreen();

    fireEvent.click(screen.getByText('stop'));
    await flush();
    // stopRecording only asks the recorder to stop; its onstop has not run yet.
    expect(mockStopRecording).toHaveBeenCalled();
    expect(media.dispose).not.toHaveBeenCalled();

    await act(async () => {
      await mockRecorderOptions.onStop('blob:url', new Blob(), ['blob:c'], 10);
    });
    expect(media.dispose).toHaveBeenCalledTimes(1);
  });

  it('releases when the recording is cancelled', async () => {
    const media = makeTabMedia();
    mockGetStorageItems.mockResolvedValue(screenSettings());
    mockCreateDesktopMediaStream.mockResolvedValue(media);
    await renderScreen();

    fireEvent.click(screen.getByText('cancel'));
    await flush();

    expect(media.dispose).toHaveBeenCalledTimes(1);
  });

  it('releases when the recording is discarded before any data', async () => {
    const media = makeTabMedia();
    mockGetStorageItems.mockResolvedValue(screenSettings());
    mockCreateDesktopMediaStream.mockResolvedValue(media);
    await renderScreen();

    await act(async () => {
      mockRecorderOptions.onDiscard();
    });

    expect(media.dispose).toHaveBeenCalledTimes(1);
  });

  it('releases when the window unmounts, and only once after a stop', async () => {
    const media = makeTabMedia();
    mockGetStorageItems.mockResolvedValue(screenSettings());
    mockCreateDesktopMediaStream.mockResolvedValue(media);
    const container = await renderScreen();

    await act(async () => {
      await mockRecorderOptions.onStop('blob:url', new Blob(), ['blob:c'], 10);
    });
    act(() => {
      ReactDOM.unmountComponentAtNode(container);
    });

    expect(media.dispose).toHaveBeenCalledTimes(1);
  });

  it('releases on unmount when no stop happened', async () => {
    const media = makeTabMedia();
    mockGetStorageItems.mockResolvedValue(screenSettings());
    mockCreateDesktopMediaStream.mockResolvedValue(media);
    const container = await renderScreen();

    act(() => {
      ReactDOM.unmountComponentAtNode(container);
    });

    expect(media.dispose).toHaveBeenCalledTimes(1);
  });

  it('closes the window instead of hanging when capturing the screen fails', async () => {
    mockGetStorageItems.mockResolvedValue(screenSettings());
    mockCreateDesktopMediaStream.mockRejectedValue(new Error('refused'));
    await renderScreen();

    expect(closeSpy).toHaveBeenCalled();
  });

  it('closes the window when the share picker is dismissed', async () => {
    mockGetStorageItems.mockResolvedValue(screenSettings());
    mockCreateDesktopMediaStream.mockResolvedValue(null);
    await renderScreen();

    expect(closeSpy).toHaveBeenCalled();
  });
});
