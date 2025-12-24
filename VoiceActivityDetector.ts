import {
  NativeModules,
  NativeEventEmitter,
  EmitterSubscription,
} from 'react-native';

/**
 * Audio chunk emitted when speech segment is detected
 */
export interface AudioChunk {
  /** Base64-encoded PCM audio data (16-bit, mono, 16kHz) */
  pcmBase64: string;
  /** Sample rate in Hz (always 16000) */
  sampleRate: number;
  /** Duration of the audio chunk in milliseconds */
  durationMs: number;
  /** Size of the PCM data in bytes */
  sizeBytes: number;
}

/**
 * Configuration options for VAD
 */
export interface VADConfig {
  /** Duration of silence (in ms) before finalizing a speech chunk. Default: 500ms */
  silenceThresholdMs?: number;
  /** VAD sensitivity threshold (0.0 - 1.0, higher = more strict). Default: 0.5 */
  vadThreshold?: number;
}

/**
 * Event listener types
 */
export type SpeechStartListener = () => void;
export type SpeechEndListener = () => void;
export type AudioChunkListener = (chunk: AudioChunk) => void;
export type ErrorListener = (error: { message: string }) => void;

interface VoiceActivityDetectorNativeModule {
  startVAD(silenceThresholdMs: number, vadThreshold: number): Promise<void>;
  stopVAD(): Promise<void>;
  setSilenceThreshold(thresholdMs: number): Promise<void>;
}

const { VoiceActivityDetector: NativeVAD } = NativeModules;

if (!NativeVAD) {
  throw new Error(
    'VoiceActivityDetector native module is not available. ' +
      'Make sure the native module is properly linked and the app is rebuilt.',
  );
}

const VADModule = NativeVAD as VoiceActivityDetectorNativeModule;
const eventEmitter = new NativeEventEmitter(NativeVAD);

/**
 * Voice Activity Detector module for React Native.
 *
 * Provides continuous real-time voice activity detection using Silero VAD.
 * Automatically detects speech segments and emits audio chunks when silence is detected.
 *
 * @example
 * ```typescript
 * import VoiceActivityDetector from './VoiceActivityDetector';
 *
 * // Start VAD
 * await VoiceActivityDetector.start({
 *   silenceThresholdMs: 500,
 *   vadThreshold: 0.5
 * });
 *
 * // Listen for events
 * const subscription = VoiceActivityDetector.addAudioChunkListener((chunk) => {
 *   console.log('Received audio chunk:', chunk.durationMs, 'ms');
 *   // Process chunk (e.g., send to ASR)
 * });
 *
 * // Stop VAD
 * await VoiceActivityDetector.stop();
 * subscription.remove();
 * ```
 */
class VoiceActivityDetector {
  /**
   * Start continuous voice activity detection.
   *
   * @param config Configuration options
   * @returns Promise that resolves when VAD starts successfully
   * @throws Error if VAD is already running or fails to start
   */
  static async start(config: VADConfig = {}): Promise<void> {
    const silenceThresholdMs = config.silenceThresholdMs ?? 500;
    const vadThreshold = config.vadThreshold ?? 0.5;

    return VADModule.startVAD(silenceThresholdMs, vadThreshold);
  }

  /**
   * Stop voice activity detection and release all resources.
   *
   * @returns Promise that resolves when VAD stops successfully
   */
  static async stop(): Promise<void> {
    return VADModule.stopVAD();
  }

  /**
   * Update silence threshold dynamically without restarting VAD.
   *
   * @param thresholdMs New silence threshold in milliseconds
   * @returns Promise that resolves when threshold is updated
   */
  static async setSilenceThreshold(thresholdMs: number): Promise<void> {
    return VADModule.setSilenceThreshold(thresholdMs);
  }

  /**
   * Add listener for speech start events.
   *
   * @param listener Callback invoked when speech is detected
   * @returns Subscription object with remove() method
   */
  static addSpeechStartListener(
    listener: SpeechStartListener,
  ): EmitterSubscription {
    return eventEmitter.addListener('onSpeechStart', listener);
  }

  /**
   * Add listener for speech end events.
   *
   * @param listener Callback invoked when speech ends (silence detected)
   * @returns Subscription object with remove() method
   */
  static addSpeechEndListener(
    listener: SpeechEndListener,
  ): EmitterSubscription {
    return eventEmitter.addListener('onSpeechEnd', listener);
  }

  /**
   * Add listener for audio chunk events.
   *
   * @param listener Callback invoked when an audio chunk is ready
   * @returns Subscription object with remove() method
   */
  static addAudioChunkListener(
    listener: AudioChunkListener,
  ): EmitterSubscription {
    return eventEmitter.addListener('onAudioChunk', listener);
  }

  /**
   * Add listener for error events.
   *
   * @param listener Callback invoked when an error occurs
   * @returns Subscription object with remove() method
   */
  static addErrorListener(listener: ErrorListener): EmitterSubscription {
    return eventEmitter.addListener('onError', listener);
  }

  /**
   * Remove all event listeners.
   * Call this when unmounting components to prevent memory leaks.
   */
  static removeAllListeners(): void {
    eventEmitter.removeAllListeners('onSpeechStart');
    eventEmitter.removeAllListeners('onSpeechEnd');
    eventEmitter.removeAllListeners('onAudioChunk');
    eventEmitter.removeAllListeners('onError');
  }
}

export default VoiceActivityDetector;
