import { NativeModules } from 'react-native';

interface AudioPlayerNativeModule {
  play(filePath: string): Promise<void>;
  stop(): Promise<void>;
  isPlaying(): Promise<boolean>;
}

const { AudioPlayer: NativeAudioPlayer } = NativeModules;

if (!NativeAudioPlayer) {
  throw new Error(
    'AudioPlayer native module is not available. ' +
      'Make sure the native module is properly linked and the app is rebuilt.',
  );
}

const AudioPlayerModule = NativeAudioPlayer as AudioPlayerNativeModule;

/**
 * Simple audio player for playing WAV files.
 * Uses native MediaPlayer for compatibility with React Native New Architecture.
 */
class AudioPlayer {
  /**
   * Play an audio file from a file path.
   *
   * @param filePath Absolute path to the audio file
   * @returns Promise that resolves when playback starts
   */
  static async play(filePath: string): Promise<void> {
    return AudioPlayerModule.play(filePath);
  }

  /**
   * Stop current playback.
   *
   * @returns Promise that resolves when playback stops
   */
  static async stop(): Promise<void> {
    return AudioPlayerModule.stop();
  }

  /**
   * Check if audio is currently playing.
   *
   * @returns Promise that resolves with playing state
   */
  static async isPlaying(): Promise<boolean> {
    return AudioPlayerModule.isPlaying();
  }
}

export default AudioPlayer;
