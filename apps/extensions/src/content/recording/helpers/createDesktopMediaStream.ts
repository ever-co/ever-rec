import browser from '@/app/utilities/browser';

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
  const audioCtx = new AudioContext();
  const destination = audioCtx.createMediaStreamDestination();

  const capturedStreams: MediaStream[] = [];
  const nodes: AudioNode[] = [];
  let micGain: GainNode | null = null;
  let disposed = false;

  const dispose = () => {
    if (disposed) return;
    disposed = true;

    nodes.forEach((node) => {
      try {
        node.disconnect();
      } catch (error) {
        console.log(error);
      }
    });

    capturedStreams.forEach((captured) => {
      captured.getTracks().forEach((track) => track.stop());
    });
    // The mixed track belongs to the destination node and is not part of a captured stream.
    destination.stream.getTracks().forEach((track) => track.stop());

    if (audioCtx.state !== 'closed') {
      // close() rejects when the context is already closed. Inside the async function a
      // synchronous throw becomes a rejection too, so both end in the catch.
      const closeContext = async () => audioCtx.close();
      closeContext().catch((error) => console.log(error));
    }
  };

  const setMicMuted = (muted: boolean) => {
    if (micGain) micGain.gain.value = muted ? 0 : 1;
  };

  try {
    if (audio) {
      try {
        const micScream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        capturedStreams.push(micScream);
        const micSource = audioCtx.createMediaStreamSource(micScream);
        // Mic mute lowers this gain instead of disabling the mixed track, which would also
        // silence the system audio in the recording.
        micGain = audioCtx.createGain();
        micSource.connect(micGain);
        micGain.connect(destination);
        nodes.push(micSource, micGain);
      } catch (error) {
        console.log(error);
      }
    }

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
    capturedStreams.push(stream);

    if (options.canRequestAudioTrack) {
      const sysSource = audioCtx.createMediaStreamSource(stream);
      sysSource.connect(destination);
      nodes.push(sysSource);
    }

    // if there is no connected audio source we connect an empty audio source that bugs the recording
    if (options.canRequestAudioTrack || micGain) {
      mainOutput.addTrack(destination.stream.getAudioTracks()[0]);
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
