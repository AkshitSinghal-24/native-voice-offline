/**
 * Configuration for the application
 */

// Determine if we're in development mode
const isDevelopment = __DEV__;

export const config = {
  /**
   * Backend URL
   * - Development: Use your Mac's local IP address for physical devices
   * - Production: Use your production server URL
   */
  BACKEND_URL: isDevelopment
    ? 'http://10.20.3.205:8000' // Your Mac's local IP address
    : 'https://your-production-url.com',

  /**
   * Default language for transcription
   * Available languages: as, bn, brx, doi, gu, hi, kn, kok, ks, mai,
   *                     ml, mni, mr, ne, or, pa, sa, sat, sd, ta, te, ur
   */
  DEFAULT_LANGUAGE: 'hi', // Hindi

  /**
   * Default decoding strategy
   * - 'ctc': Faster, suitable for real-time
   * - 'rnnt': More accurate, slower
   */
  DEFAULT_DECODING_STRATEGY: 'ctc' as const,

  /**
   * Request timeout in milliseconds
   */
  TRANSCRIPTION_TIMEOUT: 15000, // 15 seconds

  /**
   * Maximum number of retry attempts for failed requests
   */
  MAX_RETRIES: 2,
};

/**
 * Language options for the UI picker
 */
export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
}

/**
 * List of supported languages with their native names
 */
export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'auto', name: 'Auto-detect', nativeName: '🔍 Auto' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'ta', name: 'Tamil', nativeName: 'த ழ்' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردু' },
  { code: 'brx', name: 'Bodo', nativeName: 'बड़ो' },
  { code: 'doi', name: 'Dogri', nativeName: 'डोगरी' },
  { code: 'kok', name: 'Konkani', nativeName: 'कोंकणी' },
  { code: 'ks', name: 'Kashmiri', nativeName: 'کٲشُر' },
  { code: 'mai', name: 'Maithili', nativeName: 'मैथिली' },
  { code: 'mni', name: 'Manipuri', nativeName: 'মৈতৈলোন্' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली' },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्' },
  { code: 'sat', name: 'Santali', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ' },
  { code: 'sd', name: 'Sindhi', nativeName: 'سنڌي' },
];
