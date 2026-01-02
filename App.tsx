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
import { formatDuration, formatSize } from './audioUtils';
import TranscriptionService from './TranscriptionService';
import TranslationService, { SupportedLanguage } from './TranslationService';
import { config, SUPPORTED_LANGUAGES } from './config';
import TranslationDemo from './TranslationDemo';

const BG = '#0b0b0f';
const CARD = '#15151c';
const PRIMARY = '#6366f1';
const DANGER = '#ef4444';
const SUCCESS = '#22c55e';
const MUTED = '#9ca3af';
const WARNING = '#f59e0b';

// Map config language codes (ISO 639-1) to TranslationService codes (IndicTrans2)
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
  // ur: 'urd', // Uncomment if/when Urdu is supported in TranslationService
};

type VADStatus = 'idle' | 'listening' | 'speaking';

const App = () => {
  // VAD state
  const [vadStatus, setVadStatus] = useState<VADStatus>('idle');
  const [vadChunks, setVadChunks] = useState<AudioChunk[]>([]);

  // Transcription state
  const [selectedLanguage, setSelectedLanguage] = useState(
    config.DEFAULT_LANGUAGE,
  );
  const [transcriptions, setTranscriptions] = useState<Map<number, string>>(
    new Map(),
  );
  const [transcribing, setTranscribing] = useState<Set<number>>(new Set());

  // Translation state
  const [translations, setTranslations] = useState<Map<number, string>>(
    new Map(),
  );
  const [translating, setTranslating] = useState<Set<number>>(new Set());

  const [backendHealthy, setBackendHealthy] = useState<boolean | null>(null);
  const [showLanguageSelector, setShowLanguageSelector] = useState(false);

  // Use ref to get current language value in callbacks (avoids stale closure)
  const selectedLanguageRef = useRef(selectedLanguage);

  // Track chunk index reliably
  const chunkCounter = useRef(0);

  // Update ref when language changes
  useEffect(() => {
    selectedLanguageRef.current = selectedLanguage;
    console.log(`🔄 Language ref updated to: ${selectedLanguage}`);
  }, [selectedLanguage]);

  /** ------------------ PERMISSION ------------------ */
  const requestMicPermission = async () => {
    if (Platform.OS !== 'android') return true;

    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    );

    return granted === PermissionsAndroid.RESULTS.GRANTED;
  };

  /** ------------------ VAD CONTROLS ------------------ */
  const startVAD = async () => {
    if (vadStatus !== 'idle') return;

    const ok = await requestMicPermission();
    if (!ok) {
      console.error('Microphone permission denied');
      return;
    }

    try {
      await VoiceActivityDetector.start({
        silenceThresholdMs: 500,
        vadThreshold: 0.5,
      });
      setVadStatus('listening');
    } catch (error) {
      console.error('Failed to start VAD:', error);
    }
  };

  const stopVAD = async () => {
    if (vadStatus === 'idle') return;

    try {
      await VoiceActivityDetector.stop();
      setVadStatus('idle');
    } catch (error) {
      console.error('Failed to stop VAD:', error);
    }
  };

  /** ------------------ LIFECYCLE ------------------ */
  useEffect(() => {
    // Check backend health on mount
    TranscriptionService.checkHealth().then(setBackendHealthy);
    // Warmup translation system
    TranslationService.warmup().catch(err =>
      console.warn('Translation warmup failed:', err),
    );
    requestMicPermission();

    // VAD event listeners
    const speechStartSub = VoiceActivityDetector.addSpeechStartListener(() => {
      setVadStatus('speaking');
    });

    const speechEndSub = VoiceActivityDetector.addSpeechEndListener(() => {
      setVadStatus('listening');
    });

    const audioChunkSub = VoiceActivityDetector.addAudioChunkListener(
      async chunk => {
        console.log(
          `Received VAD chunk: ${chunk.durationMs}ms, ${chunk.sizeBytes} bytes`,
        );

        // Add chunk to list
        const chunkIndex = chunkCounter.current;
        chunkCounter.current += 1;

        setVadChunks(prev => [...prev, chunk]);
        console.log(`📍 Processing chunk index: ${chunkIndex}`);

        // Automatically transcribe the chunk
        console.log(`🔄 Starting transcription for chunk ${chunkIndex}`);
        const currentLanguage = selectedLanguageRef.current;
        setTranscribing(prev => new Set(prev).add(chunkIndex));
        try {
          // 1. Transcribe audio
          const text = await TranscriptionService.transcribe(
            chunk,
            currentLanguage,
            config.DEFAULT_DECODING_STRATEGY,
          );
          console.log(`✅ Transcription ${chunkIndex} complete: "${text}"`);
          setTranscriptions(prev => new Map(prev).set(chunkIndex!, text));

          // 2. Translate text (if language is supported)
          const indicLang = LANGUAGE_MAPPING[currentLanguage];
          if (indicLang && text && !text.startsWith('❌')) {
            console.log(
              `🔄 Translating chunk ${chunkIndex} from ${indicLang}...`,
            );
            setTranslating(prev => new Set(prev).add(chunkIndex!));

            try {
              const translated = await TranslationService.translate(
                text,
                indicLang,
              );
              console.log(
                `✅ Translation ${chunkIndex} complete: "${translated}"`,
              );
              setTranslations(prev =>
                new Map(prev).set(chunkIndex!, translated),
              );
            } catch (trError) {
              console.error(`❌ Translation ${chunkIndex} failed:`, trError);
              setTranslations(prev =>
                new Map(prev).set(
                  chunkIndex!,
                  `Translation failed: ${
                    trError instanceof Error ? trError.message : 'Unknown'
                  }`,
                ),
              );
            } finally {
              setTranslating(prev => {
                const newSet = new Set(prev);
                newSet.delete(chunkIndex!);
                return newSet;
              });
            }
          }
        } catch (error) {
          console.error(`❌ Transcription ${chunkIndex} failed:`, error);
          // Store error message as transcription
          setTranscriptions(prev =>
            new Map(prev).set(
              chunkIndex!,
              `❌ Transcription failed: ${(error as Error).message}`,
            ),
          );
        } finally {
          setTranscribing(prev => {
            const newSet = new Set(prev);
            newSet.delete(chunkIndex!);
            return newSet;
          });
        }
      },
    );

    const errorSub = VoiceActivityDetector.addErrorListener(error => {
      console.error('VAD Error:', error.message);
      setVadStatus('idle');
    });

    // Handle app state changes
    const appStateSubscription = AppState.addEventListener(
      'change',
      nextAppState => {
        if (nextAppState === 'background' || nextAppState === 'inactive') {
          // Stop VAD when app goes to background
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

  /** ------------------ UI HELPERS ------------------ */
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

  const getStatusText = () => {
    switch (vadStatus) {
      case 'idle':
        return 'Idle';
      case 'listening':
        return 'Listening...';
      case 'speaking':
        return 'Speaking';
    }
  };

  const getStatusIcon = () => {
    switch (vadStatus) {
      case 'idle':
        return '⏸';
      case 'listening':
        return '🎙️';
      case 'speaking':
        return '🔴';
    }
  };

  /** ------------------ UI ------------------ */
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <TranslationDemo />

      <ScrollView style={styles.container}>
        {/* Header */}
        <Text style={styles.title}>Voice Activity Detection</Text>
        <Text style={styles.subtitle}>Continuous Listening System</Text>

        {/* Status Indicator */}
        <View style={styles.statusCard}>
          <View style={styles.statusHeader}>
            <Text style={styles.statusIcon}>{getStatusIcon()}</Text>
            <View style={styles.statusTextContainer}>
              <Text style={styles.statusLabel}>Status</Text>
              <Text style={[styles.statusText, { color: getStatusColor() }]}>
                {getStatusText()}
              </Text>
            </View>
          </View>

          <View style={styles.statusIndicator}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: getStatusColor() },
                vadStatus === 'speaking' && styles.statusDotPulse,
              ]}
            />
            <Text style={styles.statusDescription}>
              {vadStatus === 'idle' && 'Press Start to begin listening'}
              {vadStatus === 'listening' && 'Waiting for speech...'}
              {vadStatus === 'speaking' && 'Speech detected!'}
            </Text>
          </View>
        </View>

        {/* VAD Controls */}
        <View style={styles.controlsContainer}>
          {vadStatus === 'idle' ? (
            <TouchableOpacity
              style={[styles.controlButton, styles.startButton]}
              onPress={startVAD}
            >
              <Text style={styles.controlButtonText}>▶ Start VAD</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.controlButton, styles.stopButton]}
              onPress={stopVAD}
            >
              <Text style={styles.controlButtonText}>⏹ Stop VAD</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Info Card */}
        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>How it works</Text>
          <Text style={styles.infoText}>
            • VAD listens continuously until stopped{'\n'}• Speech is detected
            in real-time{'\n'}• Each silence gap creates a new chunk{'\n'}•
            Chunks can be played back for verification
          </Text>
        </View>

        {/* Language Selector */}
        <View style={styles.settingsCard}>
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingLabel}>Language</Text>
              <Text style={styles.settingValue}>
                {SUPPORTED_LANGUAGES.find(l => l.code === selectedLanguage)
                  ?.name || 'Hindi'}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.changeButton}
              onPress={() => setShowLanguageSelector(!showLanguageSelector)}
            >
              <Text style={styles.changeButtonText}>
                {showLanguageSelector ? '▲' : '▼'}
              </Text>
            </TouchableOpacity>
          </View>

          {showLanguageSelector && (
            <ScrollView
              style={styles.languagePicker}
              nestedScrollEnabled={true}
            >
              {SUPPORTED_LANGUAGES.map(lang => (
                <TouchableOpacity
                  key={lang.code}
                  style={[
                    styles.languageOption,
                    selectedLanguage === lang.code &&
                      styles.languageOptionSelected,
                  ]}
                  onPress={() => {
                    console.log(
                      `🌍 Language changed to: ${lang.code} (${lang.name})`,
                    );
                    setSelectedLanguage(lang.code);
                    setShowLanguageSelector(false);
                  }}
                >
                  <Text style={styles.languageName}>{lang.name}</Text>
                  <Text style={styles.languageNative}>{lang.nativeName}</Text>
                  {selectedLanguage === lang.code && (
                    <Text style={styles.languageCheck}>✓</Text>
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

        {/* Backend Status */}
        <View style={styles.backendStatusCard}>
          <Text style={styles.backendStatusLabel}>Backend Status</Text>
          <View style={styles.backendStatusRow}>
            <View
              style={[
                styles.backendStatusDot,
                {
                  backgroundColor:
                    backendHealthy === null
                      ? WARNING
                      : backendHealthy
                      ? SUCCESS
                      : DANGER,
                },
              ]}
            />
            <Text style={styles.backendStatusText}>
              {backendHealthy === null
                ? 'Checking...'
                : backendHealthy
                ? `Connected to ${config.BACKEND_URL}`
                : 'Disconnected - Check if backend is running'}
            </Text>
          </View>
          {backendHealthy === false && (
            <TouchableOpacity
              style={styles.retryButton}
              onPress={() =>
                TranscriptionService.checkHealth().then(setBackendHealthy)
              }
            >
              <Text style={styles.retryButtonText}>⟳ Retry</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Chunk List */}
        <View style={styles.chunkSection}>
          <View style={styles.chunkHeader}>
            <Text style={styles.chunkTitle}>
              Audio Chunks ({vadChunks.length})
            </Text>
            {vadChunks.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  setVadChunks([]);
                  setVadChunks([]);
                  setTranscriptions(new Map());
                  setTranslations(new Map());
                  setTranscribing(new Set());
                  setTranslating(new Set());
                  chunkCounter.current = 0;
                }}
                style={styles.clearButton}
              >
                <Text style={styles.clearButtonText}>Clear</Text>
              </TouchableOpacity>
            )}
          </View>

          {vadChunks.length === 0 && (
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>🎤</Text>
              <Text style={styles.emptyText}>No chunks yet</Text>
              <Text style={styles.emptySubtext}>
                Start VAD and speak to see chunks appear here
              </Text>
            </View>
          )}

          {vadChunks.map((chunk, index) => {
            const transcription = transcriptions.get(index);
            const isTranscribing = transcribing.has(index);

            return (
              <View key={index} style={styles.chunkItem}>
                <View style={styles.chunkHeader}>
                  <View style={styles.chunkInfo}>
                    <Text style={styles.chunkNumber}>Chunk {index + 1}</Text>
                    <Text style={styles.chunkMeta}>
                      {formatDuration(chunk.durationMs)} •{' '}
                      {formatSize(chunk.sizeBytes)}
                    </Text>
                    {isTranscribing && (
                      <View style={styles.transcriptionBox}>
                        <View style={styles.transcriptionHeader}>
                          <ActivityIndicator size="small" color={PRIMARY} />
                          <Text style={styles.transcriptionHeaderText}>
                            Transcribing...
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>

                  {!isTranscribing && transcription && (
                    <View style={styles.transcriptionContainer}>
                      <View
                        style={[
                          styles.transcriptionBox,
                          transcription.startsWith('❌') &&
                            styles.transcriptionBoxError,
                        ]}
                      >
                        <Text style={styles.transcriptionLabel}>
                          📝 Transcription
                        </Text>
                        <Text
                          style={[
                            styles.transcriptionText,
                            transcription.startsWith('❌') &&
                              styles.transcriptionError,
                          ]}
                        >
                          {transcription}
                        </Text>
                      </View>

                      {(translations.has(index) || translating.has(index)) && (
                        <View style={styles.translationBox}>
                          <Text style={styles.translationLabel}>
                            🌐 English Translation
                          </Text>
                          {translating.has(index) ? (
                            <View style={styles.row}>
                              <ActivityIndicator
                                size="small"
                                color={PRIMARY}
                                style={{ marginRight: 8 }}
                              />
                              <Text style={styles.metaText}>
                                Translating...
                              </Text>
                            </View>
                          ) : (
                            <Text style={styles.translationText}>
                              {translations.get(index)}
                            </Text>
                          )}
                        </View>
                      )}
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: BG,
    marginBottom: 20,
    marginTop: 20,
  },

  container: {
    flex: 1,
    padding: 20,
  },

  title: {
    fontSize: 28,
    color: '#fff',
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 10,
  },

  subtitle: {
    fontSize: 14,
    color: MUTED,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 24,
  },

  // Status Card
  statusCard: {
    backgroundColor: CARD,
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
  },

  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },

  statusIcon: {
    fontSize: 32,
    marginRight: 12,
  },

  statusTextContainer: {
    flex: 1,
  },

  statusLabel: {
    fontSize: 12,
    color: MUTED,
    marginBottom: 2,
  },

  statusText: {
    fontSize: 20,
    fontWeight: '600',
  },

  statusIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1c1c25',
    borderRadius: 12,
    padding: 14,
  },

  statusDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: 10,
  },

  statusDotPulse: {
    shadowColor: SUCCESS,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 8,
  },

  statusDescription: {
    flex: 1,
    color: '#fff',
    fontSize: 14,
  },

  // Controls
  controlsContainer: {
    marginBottom: 20,
  },

  controlButton: {
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center',
  },

  startButton: {
    backgroundColor: PRIMARY,
  },

  stopButton: {
    backgroundColor: DANGER,
  },

  controlButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },

  // Info Card
  infoCard: {
    backgroundColor: CARD,
    borderRadius: 14,
    padding: 16,
    marginBottom: 20,
  },

  infoTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },

  infoText: {
    color: MUTED,
    fontSize: 14,
    lineHeight: 22,
  },

  // Chunk Section
  chunkSection: {
    marginBottom: 20,
  },

  chunkHeader: {
    flexDirection: 'column',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },

  chunkTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },

  clearButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#1c1c25',
    borderRadius: 8,
  },

  clearButtonText: {
    color: DANGER,
    fontSize: 13,
    fontWeight: '600',
  },

  emptyState: {
    backgroundColor: CARD,
    borderRadius: 14,
    padding: 40,
    alignItems: 'center',
  },

  emptyIcon: {
    fontSize: 48,
    marginBottom: 12,
  },

  emptyText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },

  emptySubtext: {
    color: MUTED,
    fontSize: 13,
    textAlign: 'center',
  },

  chunkItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: CARD,
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
  },

  chunkItemPlaying: {
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: PRIMARY,
  },

  chunkInfo: {
    flex: 1,
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  chunkNumber: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 4,
  },

  chunkMeta: {
    color: MUTED,
    fontSize: 13,
  },

  chunkPlayButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: PRIMARY,
    alignItems: 'center',
    justifyContent: 'center',
  },

  chunkPlayIcon: {
    color: '#fff',
    fontSize: 16,
  },

  // Settings Card (Language Selector)
  settingsCard: {
    backgroundColor: CARD,
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
  },

  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  settingInfo: {
    flex: 1,
  },

  settingLabel: {
    fontSize: 12,
    color: MUTED,
    marginBottom: 4,
  },

  settingValue: {
    fontSize: 16,
    color: '#fff',
    fontWeight: '600',
  },

  changeButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#1c1c25',
    borderRadius: 8,
  },

  changeButtonText: {
    color: PRIMARY,
    fontSize: 14,
    fontWeight: '600',
  },

  languagePicker: {
    maxHeight: 200,
    marginTop: 12,
  },

  languageOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#1c1c25',
    borderRadius: 8,
    marginBottom: 8,
  },

  languageOptionSelected: {
    backgroundColor: '#252535',
    borderWidth: 1,
    borderColor: PRIMARY,
  },

  languageName: {
    flex: 1,
    fontSize: 15,
    color: '#fff',
    fontWeight: '600',
  },

  languageNative: {
    fontSize: 14,
    color: MUTED,
    marginRight: 8,
  },

  languageCheck: {
    fontSize: 18,
    color: SUCCESS,
  },

  // Backend Status Card
  backendStatusCard: {
    backgroundColor: CARD,
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
  },

  backendStatusLabel: {
    fontSize: 12,
    color: MUTED,
    marginBottom: 8,
  },

  backendStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  backendStatusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 10,
  },

  backendStatusText: {
    flex: 1,
    fontSize: 13,
    color: '#fff',
  },

  retryButton: {
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#1c1c25',
    borderRadius: 8,
    alignSelf: 'flex-start',
  },

  retryButtonText: {
    fontSize: 13,
    color: PRIMARY,
    fontWeight: '600',
  },

  // Chunk Item Updates
  chunkMain: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  // Play Button
  playButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: PRIMARY,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },

  playButtonActive: {
    backgroundColor: DANGER,
  },

  playButtonText: {
    fontSize: 20,
  },

  // Transcription Display
  transcriptionBox: {
    marginTop: 12,
    padding: 16,
    backgroundColor: '#1c1c25',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2a2a35',
  },

  transcriptionBoxError: {
    borderColor: DANGER,
    backgroundColor: '#2a1a1a',
  },

  transcriptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  transcriptionHeaderText: {
    fontSize: 14,
    color: MUTED,
    marginLeft: 8,
  },

  transcriptionLabel: {
    fontSize: 12,
    color: MUTED,
    marginBottom: 8,
    fontWeight: '600',
  },

  transcriptionText: {
    fontSize: 16,
    color: '#fff',
    lineHeight: 24,
  },

  transcriptionError: {
    color: DANGER,
  },

  // Translation Display
  transcriptionContainer: {
    marginTop: 12,
    gap: 12,
  },

  translationBox: {
    padding: 16,
    backgroundColor: '#1c1c25',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PRIMARY, // Highlight with primary color
  },

  translationLabel: {
    fontSize: 12,
    color: PRIMARY,
    marginBottom: 8,
    fontWeight: '600',
  },

  translationText: {
    fontSize: 16,
    color: '#fff',
    lineHeight: 24,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  metaText: {
    color: MUTED,
    fontSize: 14,
  },
});

export default App;
