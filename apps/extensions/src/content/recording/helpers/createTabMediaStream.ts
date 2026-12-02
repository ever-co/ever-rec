import createRecordingAudioMix from './createRecordingAudioMix';

export interface ITabMediaStream {
  /** The stream to record: the mixed audio track and the tab video track. */
  stream: MediaStream;
  /**
   * Mutes or unmutes the microphone only. The tab audio stays in the recording, because the
   * mute acts on the microphone branch of the mix, not on the mixed track.
   */
  setMicMuted: (muted: boolean) => void;
  /**
   * Releases the audio graph and every captured track, so Chrome stops muting the tab and the
   * microphone indicator goes off. Safe to call more than once.
   */
  dispose: () => void;
}

const createTabMediaStream = async (
  activeTabId: number,
  audio = true,
): Promise<ITabMediaStream | null> => {
  const mainOutput = new MediaStream();
  const mix = createRecordingAudioMix();
  const { setMicMuted, dispose } = mix;

  try {
    if (audio) await mix.addMicrophone();

    const streamId = await new Promise<string>((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId(
        { targetTabId: activeTabId },
        (streamId) => {
          resolve(streamId);
        },
      );
    });
    //@ts-ignore
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
        },
      },
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
          echoCancellation: true,
        },
      },
    });

    if (!stream) {
      dispose();
      return null;
    }
    mix.keepStream(stream);

    //Connect system mic stream with tab audio stream in one main stream.
    // Capturing a tab silences it for the person recording. Playing the tab audio
    // back out keeps it audible. The microphone is deliberately not played back,
    // otherwise the speaker would hear their own voice.
    mix.mixStream(stream, true);

    mainOutput.addTrack(mix.mixedTrack());
    mainOutput.addTrack(stream.getVideoTracks()[0]);

    return { stream: mainOutput, setMicMuted, dispose };
  } catch (error) {
    // Do not leave the microphone live or the context open when capturing the tab failed.
    dispose();
    throw error;
  }
};

export default createTabMediaStream;
