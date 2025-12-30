/**
 * Transcription service for communicating with the Indic Conformer backend
 */

import { AudioChunk } from './VoiceActivityDetector';
import { config, SUPPORTED_LANGUAGES, LanguageOption } from './config';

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
    const startTime = Date.now();
    console.log('🔍 [TranscriptionService] Checking backend health...');
    console.log(`   Backend URL: ${this.baseUrl}`);

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(),
        config.TRANSCRIPTION_TIMEOUT,
      );

      console.log(`   Timeout set to ${config.TRANSCRIPTION_TIMEOUT}ms`);

      const response = await fetch(`${this.baseUrl}/`, {
        method: 'GET',
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const elapsed = Date.now() - startTime;

      if (!response.ok) {
        console.log(`❌ [TranscriptionService] Health check failed!`);
        console.log(`   Status: ${response.status} ${response.statusText}`);
        console.log(`   Time: ${elapsed}ms`);
        return false;
      }

      const data: HealthCheckResponse = await response.json();
      console.log(`✅ [TranscriptionService] Backend is healthy!`);
      console.log(`   Supported languages: ${data.supported_languages.length}`);
      console.log(
        `   Decoding strategies: ${data.decoding_strategies.join(', ')}`,
      );
      console.log(`   Response time: ${elapsed}ms`);
      return data.supported_languages.length > 0;
    } catch (error) {
      const elapsed = Date.now() - startTime;
      console.log(`❌ [TranscriptionService] Health check error!`);
      console.log(`   Error: ${(error as Error).message}`);
      console.log(`   Time: ${elapsed}ms`);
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
    console.log('🎤 [TranscriptionService] NEW TRANSCRIPTION REQUEST');
    console.log(`   Language: ${language}`);
    console.log(`   Strategy: ${decodingStrategy}`);
    console.log(`   Sample rate: ${chunk.sampleRate}Hz`);
    console.log(`   Duration: ${chunk.durationMs}ms`);
    console.log(`   Size: ${chunk.sizeBytes} bytes`);
    console.log(`   Base64 length: ${chunk.pcmBase64.length} chars`);
    console.log('='.repeat(60));

    const request: TranscriptionRequest = {
      pcm_base64: chunk.pcmBase64,
      sample_rate: chunk.sampleRate,
      language,
      decoding_strategy: decodingStrategy,
    };

    let lastError: Error | null = null;

    // Retry logic
    for (let attempt = 0; attempt <= config.MAX_RETRIES; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(
          () => controller.abort(),
          config.TRANSCRIPTION_TIMEOUT,
        );

        console.log(
          `📡 Attempt ${attempt + 1}/${
            config.MAX_RETRIES + 1
          }: Sending request to ${this.baseUrl}/transcribe`,
        );
        const requestStartTime = Date.now();

        const response = await fetch(`${this.baseUrl}/transcribe`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(request),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        const requestTime = Date.now() - requestStartTime;
        console.log(`⏱️  Request completed in ${requestTime}ms`);

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          const errorMsg =
            errorData.detail ||
            `HTTP ${response.status}: ${response.statusText}`;
          console.log(`❌ Response error: ${errorMsg}`);
          throw new Error(errorMsg);
        }

        const data: TranscriptionResponse = await response.json();
        console.log(`✅ TRANSCRIPTION SUCCESSFUL!`);
        console.log(`   Text: "${data.text}"`);
        console.log(`   Length: ${data.text.length} chars`);
        console.log(`   Total time: ${Date.now() - requestStartTime}ms`);
        console.log('='.repeat(60) + '\n');
        return data.text;
      } catch (error) {
        lastError = error as Error;
        console.log(
          `❌ Attempt ${attempt + 1} failed: ${(error as Error).message}`,
        );

        // Don't retry on the last attempt
        if (attempt < config.MAX_RETRIES) {
          const waitTime = Math.pow(2, attempt) * 1000;
          console.log(`⏳ Waiting ${waitTime}ms before retry...`);
          await new Promise(resolve =>
            setTimeout(() => resolve(undefined), waitTime),
          );
        }
      }
    }

    // All retries failed
    const errorMsg = `Transcription failed after ${
      config.MAX_RETRIES + 1
    } attempts: ${lastError?.message || 'Unknown error'}`;
    console.log(`❌ FINAL FAILURE: ${errorMsg}`);
    console.log('='.repeat(60) + '\n');
    throw new Error(errorMsg);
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
