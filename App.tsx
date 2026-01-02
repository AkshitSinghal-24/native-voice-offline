import React, { useEffect, useState, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  StatusBar,
  PermissionsAndroid,
  Platform,
  ScrollView,
  AppState,
  ActivityIndicator,
  SafeAreaView,
} from 'react-native';
import VoiceActivityDetector, { AudioChunk } from './VoiceActivityDetector';
import TranscriptionService from './TranscriptionService';
import TranslationService, { SupportedLanguage } from './TranslationService';
import { config, SUPPORTED_LANGUAGES } from './config';

// Light minimalistic theme
const BG = '#f8f9fa';
const CARD = '#ffffff';
const PRIMARY = '#6366f1';
const SUCCESS = '#10b981';
const MUTED = '#6b7280';
const TEXT = '#1f2937';
const BORDER = '#e5e7eb';

const LANGUAGE_MAPPING: Record<string, SupportedLanguage> = {
  hi: 'hin',
  mr: 'mar',
  ta: 'tam',
  te: 'tel',
  bn: 'ben',
  gu: 'guj',
  kn: 'kan',
  or: 'ori',
  pa: 'pan',
  ml: 'mal',
  as: 'asm',
  sa: 'san',
};

type VADStatus = 'idle' | 'listening' | 'speaking';

const App = () => {
  const [vadStatus, setVadStatus] = useState<VADStatus>('idle');
  const [vadChunks, setVadChunks] = useState<AudioChunk[]>([]);
  const [selectedLanguage, setSelectedLanguage] = useState(
    config.DEFAULT_LANGUAGE,
  );
  const [transcriptions, setTranscriptions] = useState<Map<number, string>>(
    new Map(),
  );
  const [transcribing, setTranscribing] = useState<Set<number>>(new Set());
  const [translations, setTranslations] = useState<Map<number, string>>(
    new Map(),
  );
  const [translating, setTranslating] = useState<Set<number>>(new Set());
  const [showLanguageSelector, setShowLanguageSelector] = useState(false);

  const selectedLanguageRef = useRef(selectedLanguage);
  const chunkCounter = useRef(0);

  // Chunk buffering for stitching small chunks
  const chunkBuffer = useRef<AudioChunk[]>([]);
  const MIN_AUDIO_DURATION_MS = 1000; // 3 seconds minimum

  useEffect(() => {
    selectedLanguageRef.current = selectedLanguage;
  }, [selectedLanguage]);

  const requestMicPermission = async () => {
    if (Platform.OS !== 'android') return true;
    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    );
    return granted === PermissionsAndroid.RESULTS.GRANTED;
  };

  // Helper to stitch audio chunks together
  // For simplicity, we concatenate the PCM data by decoding and re-encoding
  const stitchChunks = (chunks: AudioChunk[]): AudioChunk => {
    if (chunks.length === 1) return chunks[0];

    // For audio stitching, we'll decode each base64, concatenate bytes, and re-encode
    const allBytes: number[] = [];

    for (const chunk of chunks) {
      // Decode base64 manually
      const base64 = chunk.pcmBase64;
      const binary = base64.replace(/[^A-Za-z0-9+/=]/g, '');

      for (let i = 0; i < binary.length; i += 4) {
        const e1 =
          'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='.indexOf(
            binary[i],
          );
        const e2 =
          'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='.indexOf(
            binary[i + 1],
          );
        const e3 =
          'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='.indexOf(
            binary[i + 2],
          );
        const e4 =
          'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='.indexOf(
            binary[i + 3],
          );

        allBytes.push((e1 << 2) | (e2 >> 4));
        if (e3 !== 64) allBytes.push(((e2 & 15) << 4) | (e3 >> 2));
        if (e4 !== 64) allBytes.push(((e3 & 3) << 6) | e4);
      }
    }

    // Encode back to base64
    const b64chars =
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let result = '';

    for (let i = 0; i < allBytes.length; i += 3) {
      const b1 = allBytes[i];
      const b2 = i + 1 < allBytes.length ? allBytes[i + 1] : 0;
      const b3 = i + 2 < allBytes.length ? allBytes[i + 2] : 0;

      result += b64chars[b1 >> 2];
      result += b64chars[((b1 & 3) << 4) | (b2 >> 4)];
      result +=
        i + 1 < allBytes.length ? b64chars[((b2 & 15) << 2) | (b3 >> 6)] : '=';
      result += i + 2 < allBytes.length ? b64chars[b3 & 63] : '=';
    }

    const totalDurationMs = chunks.reduce(
      (sum, chunk) => sum + chunk.durationMs,
      0,
    );
    const totalSizeBytes = chunks.reduce(
      (sum, chunk) => sum + chunk.sizeBytes,
      0,
    );

    return {
      pcmBase64: result,
      sampleRate: chunks[0].sampleRate,
      durationMs: totalDurationMs,
      sizeBytes: totalSizeBytes,
    };
  };

  const startVAD = async () => {
    if (vadStatus !== 'idle') return;
    const ok = await requestMicPermission();
    if (!ok) {
      console.log('❌ Microphone permission denied');
      return;
    }

    try {
      await VoiceActivityDetector.start({
        silenceThresholdMs: 500, // Increased to 1.5s for longer natural pauses
        vadThreshold: 0.5,
      });
      setVadStatus('listening');
      console.log('✅ VAD started successfully');
    } catch (error) {
      console.error('❌ Failed to start VAD:', error);
    }
  };

  const stopVAD = async () => {
    try {
      await VoiceActivityDetector.stop();
      setVadStatus('idle');

      // Process any remaining buffered chunks
      if (chunkBuffer.current.length > 0) {
        console.log(
          `📦 Processing ${chunkBuffer.current.length} buffered chunks on stop`,
        );
        processBufferedChunks();
      }

      console.log('⏹ VAD stopped');
    } catch (error) {
      console.error('❌ Failed to stop VAD:', error);
    }
  };

  const processBufferedChunks = async () => {
    if (chunkBuffer.current.length === 0) return;

    const stitched = stitchChunks(chunkBuffer.current);
    const chunkIndex = chunkCounter.current;
    chunkCounter.current += 1;

    console.log(
      `🔗 Stitched ${chunkBuffer.current.length} chunks → ${(
        stitched.durationMs / 1000
      ).toFixed(2)}s`,
    );

    setVadChunks(prev => [...prev, stitched]);
    chunkBuffer.current = []; // Clear buffer

    // Process the stitched chunk
    await transcribeChunk(stitched, chunkIndex);
  };

  const transcribeChunk = async (chunk: AudioChunk, chunkIndex: number) => {
    const currentLanguage = selectedLanguageRef.current;
    setTranscribing(prev => new Set(prev).add(chunkIndex));

    try {
      const text = await TranscriptionService.transcribe(
        chunk,
        currentLanguage,
        config.DEFAULT_DECODING_STRATEGY,
      );
      console.log(`✅ Transcription ${chunkIndex} complete: "${text}"`);
      setTranscriptions(prev => new Map(prev).set(chunkIndex, text));

      const indicLang = LANGUAGE_MAPPING[currentLanguage];
      if (indicLang && text && !text.startsWith('❌')) {
        setTranslating(prev => new Set(prev).add(chunkIndex));
        try {
          const translated = await TranslationService.translate(
            text,
            indicLang,
          );
          console.log(`✅ Translation ${chunkIndex} complete: "${translated}"`);
          setTranslations(prev => new Map(prev).set(chunkIndex, translated));
        } catch (trError) {
          console.error(`❌ Translation ${chunkIndex} failed:`, trError);
          setTranslations(prev =>
            new Map(prev).set(
              chunkIndex,
              `Translation failed: ${
                trError instanceof Error ? trError.message : 'Unknown'
              }`,
            ),
          );
        } finally {
          setTranslating(prev => {
            const newSet = new Set(prev);
            newSet.delete(chunkIndex);
            return newSet;
          });
        }
      }
    } catch (error) {
      console.error(`❌ Transcription ${chunkIndex} failed:`, error);
      setTranscriptions(prev =>
        new Map(prev).set(
          chunkIndex,
          `❌ Transcription failed: ${(error as Error).message}`,
        ),
      );
    } finally {
      setTranscribing(prev => {
        const newSet = new Set(prev);
        newSet.delete(chunkIndex);
        return newSet;
      });
    }
  };

  const clearAll = () => {
    setVadChunks([]);
    setTranscriptions(new Map());
    setTranslations(new Map());
    chunkBuffer.current = [];
    chunkCounter.current = 0;
    console.log('🗑️ Cleared all transcriptions');
  };

  useEffect(() => {
    const speechStartSub = VoiceActivityDetector.addSpeechStartListener(() => {
      setVadStatus('speaking');
    });

    const speechEndSub = VoiceActivityDetector.addSpeechEndListener(() => {
      setVadStatus('listening');
    });

    const audioChunkSub = VoiceActivityDetector.addAudioChunkListener(
      async (chunk: AudioChunk) => {
        //  Add chunk to buffer
        chunkBuffer.current.push(chunk);
        console.log(
          `📦 Buffered chunk ${chunkBuffer.current.length} (${chunk.durationMs}ms)`,
        );

        // Calculate total buffered duration
        const totalBufferedDuration = chunkBuffer.current.reduce(
          (sum, c) => sum + c.durationMs,
          0,
        );

        console.log(
          `⏱️  Total buffered: ${(totalBufferedDuration / 1000).toFixed(2)}s`,
        );

        // If we have enough audio (>= 3 seconds), process it
        if (totalBufferedDuration >= MIN_AUDIO_DURATION_MS) {
          console.log(
            `✅ Reached ${
              MIN_AUDIO_DURATION_MS / 1000
            }s threshold, processing buffered chunks`,
          );
          await processBufferedChunks();
        }
      },
    );

    const errorSub = VoiceActivityDetector.addErrorListener(error => {
      console.error('VAD Error:', error.message);
      setVadStatus('idle');
    });

    const appStateSubscription = AppState.addEventListener(
      'change',
      nextAppState => {
        if (nextAppState === 'background' || nextAppState === 'inactive') {
          VoiceActivityDetector.stop().catch(console.error);
          setVadStatus('idle');
        }
      },
    );

    return () => {
      VoiceActivityDetector.stop();
      speechStartSub.remove();
      speechEndSub.remove();
      audioChunkSub.remove();
      errorSub.remove();
      appStateSubscription.remove();
    };
  }, []);

  const getStatusColor = () => {
    switch (vadStatus) {
      case 'idle':
        return MUTED;
      case 'listening':
        return PRIMARY;
      case 'speaking':
        return SUCCESS;
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" backgroundColor={BG} />

      <View style={styles.header}>
        <Text style={styles.appTitle}>🎙️ Voice Translator</Text>
        <Text style={styles.appSubtitle}>Offline • 23 Languages</Text>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
      >
        {/* Status Card */}
        <View style={styles.statusCard}>
          <View
            style={[styles.statusDot, { backgroundColor: getStatusColor() }]}
          />
          <Text style={styles.statusText}>
            {vadStatus === 'idle' && 'Ready to listen'}
            {vadStatus === 'listening' && 'Listening...'}
            {vadStatus === 'speaking' && 'Speaking detected'}
          </Text>
        </View>

        {/* Language Selector */}
        <View style={styles.languageCard}>
          <Text style={styles.sectionLabel}>Language</Text>
          <TouchableOpacity
            style={styles.languageButton}
            onPress={() => setShowLanguageSelector(!showLanguageSelector)}
          >
            <Text style={styles.languageButtonText}>
              {SUPPORTED_LANGUAGES.find(l => l.code === selectedLanguage)
                ?.name || 'Hindi'}
            </Text>
            <Text style={styles.languageButtonIcon}>
              {showLanguageSelector ? '▲' : '▼'}
            </Text>
          </TouchableOpacity>

          {showLanguageSelector && (
            <ScrollView
              style={styles.languageList}
              nestedScrollEnabled={true}
              showsVerticalScrollIndicator={true}
            >
              {SUPPORTED_LANGUAGES.map(lang => (
                <TouchableOpacity
                  key={lang.code}
                  style={[
                    styles.languageItem,
                    selectedLanguage === lang.code &&
                      styles.languageItemSelected,
                  ]}
                  onPress={() => {
                    setSelectedLanguage(lang.code);
                    setShowLanguageSelector(false);
                  }}
                >
                  <Text style={styles.languageItemName}>{lang.name}</Text>
                  <Text style={styles.languageItemNative}>
                    {lang.nativeName}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

        {/* Controls */}
        <View style={styles.controls}>
          {vadStatus === 'idle' ? (
            <TouchableOpacity style={styles.startButton} onPress={startVAD}>
              <Text style={styles.startButtonText}>Start Listening</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.stopButton} onPress={stopVAD}>
              <Text style={styles.stopButtonText}>Stop</Text>
            </TouchableOpacity>
          )}

          {vadChunks.length > 0 && (
            <TouchableOpacity style={styles.clearButton} onPress={clearAll}>
              <Text style={styles.clearButtonText}>Clear All</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Results */}
        {vadChunks.length > 0 && (
          <View style={styles.resultsContainer}>
            <Text style={styles.sectionLabel}>Transcriptions</Text>
            {Array.from(transcriptions.entries())
              .reverse()
              .map(([index, text]) => (
                <View key={index} style={styles.resultCard}>
                  {transcribing.has(index) ? (
                    <ActivityIndicator color={PRIMARY} />
                  ) : (
                    <>
                      <Text style={styles.resultText}>{text}</Text>
                      {translations.has(index) && (
                        <View style={styles.translationContainer}>
                          {translating.has(index) ? (
                            <ActivityIndicator size="small" color={PRIMARY} />
                          ) : (
                            <Text style={styles.translationText}>
                              {translations.get(index)}
                            </Text>
                          )}
                        </View>
                      )}
                    </>
                  )}
                </View>
              ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: BG,
    marginTop: 50,
  },
  header: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 20,
    backgroundColor: CARD,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },
  appTitle: {
    fontSize: 26,
    fontWeight: 'bold',
    color: TEXT,
    marginBottom: 4,
  },
  appSubtitle: {
    fontSize: 13,
    color: MUTED,
    fontWeight: '500',
  },
  container: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
  },
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: CARD,
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 12,
  },
  statusText: {
    fontSize: 15,
    color: TEXT,
    fontWeight: '500',
  },
  languageCard: {
    backgroundColor: CARD,
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
    zIndex: 10,
  },
  sectionLabel: {
    fontSize: 11,
    color: MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
    fontWeight: '600',
  },
  languageButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: BG,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: BORDER,
  },
  languageButtonText: {
    fontSize: 15,
    color: TEXT,
    fontWeight: '500',
  },
  languageButtonIcon: {
    fontSize: 12,
    color: MUTED,
  },
  languageList: {
    maxHeight: 300,
    backgroundColor: CARD,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 4,
  },
  languageItem: {
    padding: 12,
    borderRadius: 6,
    marginBottom: 2,
  },
  languageItemSelected: {
    backgroundColor: PRIMARY + '15',
  },
  languageItemName: {
    fontSize: 15,
    color: TEXT,
    marginBottom: 2,
    fontWeight: '500',
  },
  languageItemNative: {
    fontSize: 13,
    color: MUTED,
  },
  controls: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 24,
  },
  startButton: {
    flex: 1,
    backgroundColor: PRIMARY,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: PRIMARY,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  startButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  stopButton: {
    flex: 1,
    backgroundColor: '#ef4444',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#ef4444',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  stopButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  clearButton: {
    backgroundColor: CARD,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    minWidth: 100,
    borderWidth: 1,
    borderColor: BORDER,
  },
  clearButtonText: {
    fontSize: 15,
    fontWeight: '500',
    color: MUTED,
  },
  resultsContainer: {
    marginTop: 8,
  },
  resultCard: {
    backgroundColor: CARD,
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  resultText: {
    fontSize: 15,
    color: TEXT,
    lineHeight: 22,
    marginBottom: 8,
  },
  translationContainer: {
    borderTopWidth: 1,
    borderTopColor: BORDER,
    paddingTop: 10,
    marginTop: 4,
  },
  translationText: {
    fontSize: 14,
    color: MUTED,
    lineHeight: 20,
    fontStyle: 'italic',
  },
});

export default App;
