import browser from '@/app/utilities/browser';
import createRecordingAudioMix from './createRecordingAudioMix';

interface IDesktopMedia {
  streamId: string;
  options: chrome.desktopCapture.StreamOptions;
}

export interface IDesktopMediaStream {
  /** The stream to record: the mixed audio track (when there is any audio) and the video track. */
  stream: MediaStream;
  /**
   * Mutes or unmutes the microphone only. System audio shared with the screen stays in the
   * recording, because the mute acts on the microphone branch of the mix, not on the mixed track.
   * Does nothing when there is no microphone.
   */
  setMicMuted: (muted: boolean) => void;
  /**
   * Releases the audio graph and every captured track, so the microphone indicator goes off.
   * Safe to call more than once.
   */
  dispose: () => void;
}

const createDesktopMediaStream = async (
  fromEditor: boolean | undefined,
  audio = true,
): Promise<IDesktopMediaStream | null> => {
  const mainOutput = new MediaStream();
  const mix = createRecordingAudioMix();
  const { setMicMuted, dispose } = mix;

  try {
    if (audio) await mix.addMicrophone();

    const { streamId, options } = await new Promise<IDesktopMedia>(
      (resolve) => {
        browser.desktopCapture.chooseDesktopMedia(
          [!fromEditor ? 'screen' : 'tab', 'audio'],
          (streamId, options) => {
            resolve({
              streamId,
              options,
            });
          },
        );
      },
    );

    if (!streamId) {
      // The picker was dismissed: do not leave the microphone live.
      dispose();
      return null;
    }

    let audioConstraint;
    if (!options.canRequestAudioTrack) {
      audioConstraint = false;
    } else {
      audioConstraint = {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: streamId,
        },
      };
    }

    // @ts-ignore
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        //@ts-ignore
        mandatory: {
          chromeMediaSource: 'screen',
          chromeMediaSourceId: streamId,
        },
      },
      audio: audioConstraint,
    });

    if (!stream) {
      dispose();
      return null;
    }
    mix.keepStream(stream);

    if (options.canRequestAudioTrack) mix.mixStream(stream);

    // if there is no connected audio source we connect an empty audio source that bugs the recording
    if (options.canRequestAudioTrack || mix.hasMicrophone()) {
      mainOutput.addTrack(mix.mixedTrack());
    }
    mainOutput.addTrack(stream.getVideoTracks()[0]);

    return { stream: mainOutput, setMicMuted, dispose };
  } catch (error) {
    // Do not leave the microphone live or the context open when capturing the screen failed.
    dispose();
    throw error;
  }
};

export default createDesktopMediaStream;
