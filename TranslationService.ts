import { NativeModules } from 'react-native';

/**
 * Supported Indic languages for translation
 */
export type SupportedLanguage =
  | 'hin' // Hindi
  | 'mar' // Marathi
  | 'tam' // Tamil
  | 'tel' // Telugu
  | 'ben' // Bengali
  | 'guj' // Gujarati
  | 'kan' // Kannada
  | 'mal' // Malayalam
  | 'ori' // Odia
  | 'pan' // Punjabi
  | 'asm' // Assamese
  | 'san'; // Sanskrit

/**
 * Native module interface
 */
interface ITranslationModule {
  translateText(text: string, sourceLang: SupportedLanguage): Promise<string>;
  transcribeOffline(base64Pcm: string, language: string): Promise<string>;
  getSupportedLanguages(): Promise<SupportedLanguage[]>;
  warmup(): Promise<void>;
}

const { TranslationModule } = NativeModules;

/**
 * Translation Service
 *
 * Singleton service for offline Indic-to-English translation using IndicTrans2.
 * Handles model initialization, caching, and provides a clean API for translation.
 *
 * Usage:
 *   import TranslationService from './TranslationService';
 *   const result = await TranslationService.translate("नमस्ते", "hin");
 */
export class TranslationService {
  private static instance: TranslationService;
  private isWarmedUp = false;
  private nativeModule: ITranslationModule;

  private constructor() {
    if (!TranslationModule) {
      throw new Error(
        'TranslationModule is not available. Make sure it is properly linked.',
      );
    }
    this.nativeModule = TranslationModule;
  }

  /**
   * Get singleton instance
   */
  static getInstance(): TranslationService {
    if (!TranslationService.instance) {
      TranslationService.instance = new TranslationService();
    }
    return TranslationService.instance;
  }

  /**
   * Translate text from Indic language to English
   *
   * @param text Text in Indic script
   * @param sourceLang Source language code
   * @returns Translated English text
   */
  async translate(
    text: string,
    sourceLang: SupportedLanguage,
  ): Promise<string> {
    if (!text || text.trim().length === 0) {
      throw new Error('Text cannot be empty');
    }

    // Ensure models are warmed up for faster translation
    if (!this.isWarmedUp) {
      await this.warmup();
    }

    try {
      const result = await this.nativeModule.translateText(text, sourceLang);
      return result;
    } catch (error) {
      console.error('Translation error:', error);
      throw new Error(
        `Translation failed: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }

  /**
   * Transcribe offline audio (ASR)
   *
   * @param base64Pcm Base64 encoded 16-bit PCM audio (16kHz, Mono)
   * @param language Language code (hin, tam, etc.)
   * @returns Transcribed text
   */
  async transcribeOffline(
    base64Pcm: string,
    language: SupportedLanguage | string,
  ): Promise<string> {
    try {
      console.log(`Transcribing offline audio (${language})...`);
      const result = await this.nativeModule.transcribeOffline(
        base64Pcm,
        language,
      );
      return result;
    } catch (error) {
      console.error('Offline transcription error:', error);
      throw new Error(
        `Transcription failed: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }

  /**
   * Warm up the translation system
   *
   * Preloads models to reduce latency on first translation.
   * Call this on app start or when user navigates to translation screen.
   *
   * @returns Promise that resolves when warmup is complete
   */
  async warmup(): Promise<void> {
    if (this.isWarmedUp) {
      console.log('Translation system already warmed up');
      return;
    }

    try {
      console.log('Warming up translation system...');
      const startTime = Date.now();

      await this.nativeModule.warmup();

      const duration = Date.now() - startTime;
      console.log(`Translation system warmed up in ${duration}ms`);

      this.isWarmedUp = true;
    } catch (error) {
      console.error('Warmup failed:', error);
      throw new Error(
        `Warmup failed: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }

  /**
   * Get list of supported source languages
   *
   * @returns Array of language codes
   */
  async getSupportedLanguages(): Promise<SupportedLanguage[]> {
    try {
      return await this.nativeModule.getSupportedLanguages();
    } catch (error) {
      console.error('Error getting supported languages:', error);
      throw new Error(
        `Failed to get languages: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }

  /**
   * Check if translation system is ready
   */
  isReady(): boolean {
    return this.isWarmedUp;
  }
}

// Export singleton instance as default
export default TranslationService.getInstance();

// Export language helper
export const LANGUAGE_NAMES: Record<SupportedLanguage, string> = {
  hin: 'Hindi',
  mar: 'Marathi',
  tam: 'Tamil',
  tel: 'Telugu',
  ben: 'Bengali',
  guj: 'Gujarati',
  kan: 'Kannada',
  mal: 'Malayalam',
  ori: 'Odia',
  pan: 'Punjabi',
  asm: 'Assamese',
  san: 'Sanskrit',
};
