/**
 * The audio graph of a tab or screen recording: every audio source goes into one mixed track.
 * The microphone goes through its own gain, so muting it keeps the tab or system audio in the
 * recording. dispose releases the graph and every captured track, once.
 */
export interface IRecordingAudioMix {
  /** The mixed track to record. */
  mixedTrack: () => MediaStreamTrack;
  /** True when a microphone is connected to the mix. */
  hasMicrophone: () => boolean;
  /**
   * Captures the microphone and connects it to the mix through its gain. When the microphone is
   * denied or missing, the recording goes on without it.
   */
  addMicrophone: () => Promise<void>;
  /** Keeps a captured stream, so dispose stops its tracks. */
  keepStream: (stream: MediaStream) => void;
  /** Connects the audio of a captured stream to the mix, and to the speakers when playBack is set. */
  mixStream: (stream: MediaStream, playBack?: boolean) => void;
  /** Mutes or unmutes the microphone only. Does nothing when there is no microphone. */
  setMicMuted: (muted: boolean) => void;
  /** Releases the audio graph and every kept track. Safe to call more than once. */
  dispose: () => void;
}

const createRecordingAudioMix = (): IRecordingAudioMix => {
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

  const addMicrophone = async () => {
    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      capturedStreams.push(micStream);
      const micSource = audioCtx.createMediaStreamSource(micStream);
      // Mic mute lowers this gain instead of disabling the mixed track, which would also
      // silence the tab or system audio in the recording.
      micGain = audioCtx.createGain();
      micSource.connect(micGain);
      micGain.connect(destination);
      nodes.push(micSource, micGain);
    } catch (error) {
      console.log(error);
    }
  };

  const keepStream = (stream: MediaStream) => {
    capturedStreams.push(stream);
  };

  const mixStream = (stream: MediaStream, playBack = false) => {
    const source = audioCtx.createMediaStreamSource(stream);
    source.connect(destination);
    if (playBack) source.connect(audioCtx.destination);
    nodes.push(source);
  };

  return {
    mixedTrack: () => destination.stream.getAudioTracks()[0],
    hasMicrophone: () => micGain !== null,
    addMicrophone,
    keepStream,
    mixStream,
    setMicMuted,
    dispose,
  };
};

export default createRecordingAudioMix;
