import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  StatusBar,
  PermissionsAndroid,
  Platform,
  Animated,
  Easing,
  ScrollView,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Sound from 'react-native-nitro-sound';
import VoiceActivityDetector, { AudioChunk } from './VoiceActivityDetector';

const BG = '#0b0b0f';
const CARD = '#15151c';
const PRIMARY = '#6366f1';
const DANGER = '#ef4444';
const SUCCESS = '#22c55e';
const MUTED = '#9ca3af';

const BAR_COUNT = 24;

const App = () => {
  const isRecordingRef = useRef(false);
  const isPlayingRef = useRef(false);

  const [isRecording, setIsRecording] = useState(false);
  const [chunks, setChunks] = useState<string[]>([]);
  const [playingChunk, setPlayingChunk] = useState<string | null>(null);

  // VAD state
  const [isVADActive, setIsVADActive] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [vadChunks, setVadChunks] = useState<AudioChunk[]>([]);
  const [vadStatus, setVadStatus] = useState('Idle');

  /** ------------------ WAVEFORM ------------------ */
  const bars = useRef(
    [...Array(BAR_COUNT)].map(() => new Animated.Value(10)),
  ).current;

  const animateWaveform = () => {
    bars.forEach(bar => {
      Animated.loop(
        Animated.sequence([
          Animated.timing(bar, {
            toValue: Math.random() * 70 + 10,
            duration: 250,
            easing: Easing.linear,
            useNativeDriver: false,
          }),
          Animated.timing(bar, {
            toValue: 10,
            duration: 250,
            easing: Easing.linear,
            useNativeDriver: false,
          }),
        ]),
      ).start();
    });
  };

  const resetWaveform = () => {
    bars.forEach(bar => {
      bar.stopAnimation();
      bar.setValue(10);
    });
  };

  /** ------------------ PERMISSION ------------------ */
  const requestMicPermission = async () => {
    if (Platform.OS !== 'android') return true;

    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    );

    return granted === PermissionsAndroid.RESULTS.GRANTED;
  };

  /** ------------------ RECORD ------------------ */
  const startRecording = async () => {
    if (isRecordingRef.current) return;

    const ok = await requestMicPermission();
    if (!ok) return;

    try {
      isRecordingRef.current = true;
      setIsRecording(true);
      await Sound.startRecorder();
      animateWaveform();
    } catch {
      isRecordingRef.current = false;
      setIsRecording(false);
    }
  };

  const stopRecording = async () => {
    if (!isRecordingRef.current) return;

    try {
      const finalPath = await Sound.stopRecorder();
      setChunks(prev => [...prev, finalPath]);
    } finally {
      isRecordingRef.current = false;
      setIsRecording(false);
      resetWaveform();
    }
  };

  /** ------------------ CHUNK ------------------ */
  const chunkRecording = async () => {
    if (!isRecordingRef.current) return;

    try {
      const chunkPath = await Sound.stopRecorder();
      setChunks(prev => [...prev, chunkPath]);
      await Sound.startRecorder();
    } catch {}
  };

  /** ------------------ PLAYBACK ------------------ */
  const toggleChunkPlayback = async (path: string) => {
    if (playingChunk === path) {
      await Sound.stopPlayer();
      isPlayingRef.current = false;
      setPlayingChunk(null);
      return;
    }

    if (isPlayingRef.current) {
      await Sound.stopPlayer();
    }

    try {
      isPlayingRef.current = true;
      setPlayingChunk(path);
      await Sound.startPlayer(path);
    } catch {
      isPlayingRef.current = false;
      setPlayingChunk(null);
    }
  };

  /** ------------------ VAD ------------------ */
  const startVAD = async () => {
    if (isVADActive) return;

    const ok = await requestMicPermission();
    if (!ok) return;

    try {
      await VoiceActivityDetector.start({
        silenceThresholdMs: 500,
        vadThreshold: 0.5,
      });
      setIsVADActive(true);
      setVadStatus('Listening...');
    } catch (error) {
      console.error('Failed to start VAD:', error);
      setVadStatus('Error');
    }
  };

  const stopVAD = async () => {
    if (!isVADActive) return;

    try {
      await VoiceActivityDetector.stop();
      setIsVADActive(false);
      setIsSpeaking(false);
      setVadStatus('Idle');
    } catch (error) {
      console.error('Failed to stop VAD:', error);
    }
  };

  /** ------------------ LIFECYCLE ------------------ */
  useEffect(() => {
    requestMicPermission();

    // VAD event listeners
    const speechStartSub = VoiceActivityDetector.addSpeechStartListener(() => {
      setIsSpeaking(true);
      setVadStatus('Speaking...');
    });

    const speechEndSub = VoiceActivityDetector.addSpeechEndListener(() => {
      setIsSpeaking(false);
      setVadStatus('Listening...');
    });

    const audioChunkSub = VoiceActivityDetector.addAudioChunkListener(chunk => {
      console.log(
        `Received VAD chunk: ${chunk.durationMs}ms, ${chunk.sizeBytes} bytes`,
      );
      setVadChunks(prev => [...prev, chunk]);
    });

    const errorSub = VoiceActivityDetector.addErrorListener(error => {
      console.error('VAD Error:', error.message);
      setVadStatus('Error');
    });

    return () => {
      Sound.stopPlayer?.();
      VoiceActivityDetector.stop();
      speechStartSub.remove();
      speechEndSub.remove();
      audioChunkSub.remove();
      errorSub.remove();
    };
  }, []);

  /** ------------------ UI ------------------ */
  return (
    <SafeAreaProvider style={styles.safe}>
      <StatusBar barStyle="light-content" />

      <ScrollView style={styles.container}>
        <Text style={styles.title}>Voice Recorder + VAD</Text>

        {/* ========== VAD SECTION ========== */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🎙️ Voice Activity Detection</Text>
          <Text
            style={[styles.status, { color: isVADActive ? SUCCESS : MUTED }]}
          >
            {vadStatus}
          </Text>

          {/* VAD Indicator */}
          <View style={styles.vadIndicator}>
            <View style={[styles.vadDot, isSpeaking && styles.vadDotActive]} />
            <Text style={styles.vadText}>
              {isSpeaking ? 'Speech Detected' : 'Waiting for speech...'}
            </Text>
          </View>

          {/* VAD Controls */}
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[styles.vadButton, isVADActive && styles.vadButtonActive]}
              onPress={isVADActive ? stopVAD : startVAD}
            >
              <Text style={styles.vadButtonText}>
                {isVADActive ? 'Stop VAD' : 'Start VAD'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* VAD Chunks */}
          <View style={styles.chunkList}>
            <Text style={styles.chunkTitle}>
              VAD Chunks ({vadChunks.length})
            </Text>
            {vadChunks.length === 0 && (
              <Text style={styles.emptyText}>
                Start VAD and speak to see chunks
              </Text>
            )}
            {vadChunks
              .slice(-5)
              .reverse()
              .map((chunk, index) => (
                <View key={index} style={styles.vadChunkItem}>
                  <Text style={styles.vadChunkText}>
                    Chunk {vadChunks.length - index}
                  </Text>
                  <Text style={styles.vadChunkMeta}>
                    {chunk.durationMs}ms • {(chunk.sizeBytes / 1024).toFixed(1)}
                    KB
                  </Text>
                </View>
              ))}
          </View>
        </View>

        {/* ========== MANUAL RECORDING SECTION ========== */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🎵 Manual Recording</Text>
          <Text
            style={[styles.status, { color: isRecording ? DANGER : SUCCESS }]}
          >
            {isRecording ? 'Recording…' : 'Idle'}
          </Text>

          {/* Waveform */}
          <View style={styles.waveContainer}>
            {bars.map((bar, i) => (
              <Animated.View
                key={i}
                style={[
                  styles.waveBar,
                  { height: bar },
                  isRecording && styles.waveActive,
                ]}
              />
            ))}
          </View>

          {/* Record Button */}
          <TouchableOpacity
            style={[
              styles.recordButton,
              isRecording ? styles.recording : styles.recordIdle,
            ]}
            onPress={isRecording ? stopRecording : startRecording}
          >
            <Text style={styles.recordText}>
              {isRecording ? 'STOP' : 'RECORD'}
            </Text>
          </TouchableOpacity>

          {/* Chunk Button */}
          <TouchableOpacity
            style={[styles.chunkButton, !isRecording && styles.disabled]}
            disabled={!isRecording}
            onPress={chunkRecording}
          >
            <Text style={styles.chunkText}>✂️ Add Chunk</Text>
          </TouchableOpacity>

          {/* Chunk List */}
          <View style={styles.chunkList}>
            <Text style={styles.chunkTitle}>Recorded Chunks</Text>

            {chunks.length === 0 && (
              <Text style={styles.emptyText}>
                Start recording and add chunks
              </Text>
            )}

            {chunks.map((chunk, index) => {
              const active = playingChunk === chunk;

              return (
                <TouchableOpacity
                  key={chunk}
                  style={[styles.chunkItem, active && styles.chunkActive]}
                  onPress={() => toggleChunkPlayback(chunk)}
                >
                  <Text style={styles.chunkLabel}>Chunk {index + 1}</Text>
                  <Text style={styles.chunkIcon}>{active ? '⏹' : '▶'}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </SafeAreaProvider>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: BG,
  },

  container: {
    padding: 20,
  },

  title: {
    fontSize: 26,
    color: '#fff',
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 20,
  },

  section: {
    marginBottom: 30,
  },

  sectionTitle: {
    fontSize: 18,
    color: '#fff',
    fontWeight: '600',
    marginBottom: 8,
  },

  status: {
    textAlign: 'center',
    marginVertical: 6,
    fontSize: 14,
  },

  // VAD styles
  vadIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CARD,
    borderRadius: 14,
    padding: 16,
    marginVertical: 12,
  },

  vadDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#6b7280',
    marginRight: 10,
  },

  vadDotActive: {
    backgroundColor: SUCCESS,
  },

  vadText: {
    color: '#fff',
    fontSize: 15,
  },

  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginBottom: 12,
  },

  vadButton: {
    backgroundColor: PRIMARY,
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 14,
  },

  vadButtonActive: {
    backgroundColor: DANGER,
  },

  vadButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },

  vadChunkItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 6,
    backgroundColor: '#1c1c25',
  },

  vadChunkText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },

  vadChunkMeta: {
    color: MUTED,
    fontSize: 12,
  },

  waveContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 90,
    backgroundColor: CARD,
    borderRadius: 14,
    padding: 12,
    marginVertical: 20,
  },

  waveBar: {
    width: 4,
    backgroundColor: '#3f3f46',
    borderRadius: 2,
  },

  waveActive: {
    backgroundColor: SUCCESS,
  },

  recordButton: {
    alignSelf: 'center',
    width: 150,
    height: 150,
    borderRadius: 75,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },

  recordIdle: {
    backgroundColor: PRIMARY,
  },

  recording: {
    backgroundColor: DANGER,
    transform: [{ scale: 1.06 }],
  },

  recordText: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '700',
  },

  chunkButton: {
    backgroundColor: '#7c3aed',
    paddingVertical: 12,
    borderRadius: 14,
    marginBottom: 16,
  },

  chunkText: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '600',
  },

  disabled: {
    opacity: 0.4,
  },

  chunkList: {
    backgroundColor: CARD,
    borderRadius: 14,
    padding: 12,
  },

  chunkTitle: {
    color: MUTED,
    fontSize: 13,
    marginBottom: 8,
  },

  emptyText: {
    color: '#6b7280',
    textAlign: 'center',
    paddingVertical: 16,
  },

  chunkItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 10,
    marginBottom: 6,
    backgroundColor: '#1c1c25',
  },

  chunkActive: {
    backgroundColor: DANGER,
  },

  chunkLabel: {
    color: '#fff',
    fontSize: 15,
  },

  chunkIcon: {
    fontSize: 18,
    color: '#fff',
  },
});

export default App;
