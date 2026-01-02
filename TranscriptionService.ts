/**
 * Transcription service for communicating with the Indic Conformer backend
 */

import { AudioChunk } from './VoiceActivityDetector';
import { config, SUPPORTED_LANGUAGES, LanguageOption } from './config';
import TranslationService from './TranslationService';

/**
 * Request payload for transcription API
 */
interface TranscriptionRequest {
  pcm_base64: string;
  sample_rate: number;
  language: string;
  decoding_strategy?: 'ctc' | 'rnnt';
}

/**
 * Response from transcription API
 */
interface TranscriptionResponse {
  text: string;
  language: string;
  decoding_strategy: string;
}

/**
 * Backend health check response
 */
interface HealthCheckResponse {
  message: string;
  supported_languages: string[];
  decoding_strategies: string[];
}

/**
 * Service for transcribing audio using the Indic Conformer backend
 */
class TranscriptionService {
  private static baseUrl = config.BACKEND_URL;

  /**
   * Check if the backend is reachable
   * @returns Promise resolving to true if backend is healthy
   */
  static async checkHealth(): Promise<boolean> {
    console.log('🔍 [TranscriptionService] Checking offline system status...');
    try {
      // Offline system is "healthy" if TranslationService is instantiated
      // We can also trigger a warmup here if needed, but App.tsx calls checkHealth periodically.
      // Let's just return true if the module serves language list.
      const langs = await TranslationService.getSupportedLanguages();
      console.log(
        `✅ [TranscriptionService] System is healthy. Supported languages: ${langs.length}`,
      );
      return true;
    } catch (e) {
      console.error('❌ [TranscriptionService] System check failed', e);
      return false;
    }
  }

  /**
   * Transcribe an audio chunk
   *
   * @param chunk Audio chunk from VAD
   * @param language Language code (e.g., 'hi', 'ta', 'ml')
   * @param decodingStrategy Decoding strategy ('ctc' or 'rnnt')
   * @returns Promise resolving to transcribed text
   * @throws Error if transcription fails
   */
  static async transcribe(
    chunk: AudioChunk,
    language: string,
    decodingStrategy: 'ctc' | 'rnnt' = 'ctc',
  ): Promise<string> {
    console.log('\n' + '='.repeat(60));
    console.log('🎤 [TranscriptionService] OFFLINE TRANSCRIPTION REQUEST');
    console.log(`   Language: ${language}`);
    console.log(`   Sample rate: ${chunk.sampleRate}Hz`);
    console.log(`   Duration: ${chunk.durationMs}ms`);
    console.log('='.repeat(60));

    try {
      // Use Offline ASR via TranslationService (which wraps the native module)
      const text = await TranslationService.transcribeOffline(
        chunk.pcmBase64,
        language,
      );

      console.log(`✅ TRANSCRIPTION SUCCESSFUL!`);
      console.log(`   Text: "${text}"`);
      return text;
    } catch (error) {
      console.error(`❌ Offline Transcription failed:`, error);
      throw error;
    }
  }

  /**
   * Get list of supported languages
   * @returns Array of language options
   */
  static getSupportedLanguages(): LanguageOption[] {
    return SUPPORTED_LANGUAGES;
  }

  /**
   * Get language option by code
   * @param code Language code
   * @returns Language option or undefined
   */
  static getLanguageByCode(code: string): LanguageOption | undefined {
    return SUPPORTED_LANGUAGES.find(lang => lang.code === code);
  }
}

export default TranscriptionService;
