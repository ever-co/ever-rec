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
        // silence the tab audio in the recording.
        micGain = audioCtx.createGain();
        micSource.connect(micGain);
        micGain.connect(destination);
        nodes.push(micSource, micGain);
      } catch (error) {
        console.log(error);
      }
    }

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
    capturedStreams.push(stream);

    //Connect system mic stream with tab audio stream in one main stream
    const sysSource = audioCtx.createMediaStreamSource(stream);
    sysSource.connect(destination);
    // Capturing a tab silences it for the person recording. Playing the tab audio
    // back out keeps it audible. The microphone is deliberately not played back,
    // otherwise the speaker would hear their own voice.
    sysSource.connect(audioCtx.destination);
    nodes.push(sysSource);

    mainOutput.addTrack(destination.stream.getAudioTracks()[0]);
    mainOutput.addTrack(stream.getVideoTracks()[0]);

    return { stream: mainOutput, setMicMuted, dispose };
  } catch (error) {
    // Do not leave the microphone live or the context open when capturing the tab failed.
    dispose();
    throw error;
  }
};

export default createTabMediaStream;
