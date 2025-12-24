import React, { useEffect, useState } from 'react';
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
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import VoiceActivityDetector, { AudioChunk } from './VoiceActivityDetector';
import { pcmToWav, formatDuration, formatSize } from './audioUtils';
import { writeWavToTempFile } from './helper';
import AudioPlayer from './AudioPlayer';

const BG = '#0b0b0f';
const CARD = '#15151c';
const PRIMARY = '#6366f1';
const DANGER = '#ef4444';
const SUCCESS = '#22c55e';
const MUTED = '#9ca3af';
const WARNING = '#f59e0b';

type VADStatus = 'idle' | 'listening' | 'speaking';

const App = () => {
  // VAD state
  const [vadStatus, setVadStatus] = useState<VADStatus>('idle');
  const [vadChunks, setVadChunks] = useState<AudioChunk[]>([]);
  const [playingChunkIndex, setPlayingChunkIndex] = useState<number | null>(
    null,
  );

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

  /** ------------------ CHUNK PLAYBACK ------------------ */
  const playChunk = async (chunk: AudioChunk, index: number) => {
    // Stop current playback
    if (playingChunkIndex !== null) {
      try {
        await AudioPlayer.stop();
      } catch (error) {
        console.error('Failed to stop playback:', error);
      }
      setPlayingChunkIndex(null);
    }

    // If clicking the same chunk, just stop
    if (playingChunkIndex === index) {
      return;
    }

    try {
      // Convert PCM to WAV
      const wavBase64 = pcmToWav(chunk.pcmBase64, chunk.sampleRate);

      // Write to temp file (required for native playback)
      const filePath = await writeWavToTempFile(
        wavBase64,
        `vad_chunk_${Date.now()}.wav`,
      );

      console.log('Playing WAV file:', filePath);

      // Play using native AudioPlayer
      await AudioPlayer.play(filePath);
      setPlayingChunkIndex(index);

      // Reset playing state after chunk duration
      setTimeout(() => {
        setPlayingChunkIndex(null);
      }, chunk.durationMs + 100);
    } catch (error) {
      console.error('Failed to play chunk:', error);
      setPlayingChunkIndex(null);
    }
  };

  /** ------------------ LIFECYCLE ------------------ */
  useEffect(() => {
    requestMicPermission();

    // VAD event listeners
    const speechStartSub = VoiceActivityDetector.addSpeechStartListener(() => {
      setVadStatus('speaking');
    });

    const speechEndSub = VoiceActivityDetector.addSpeechEndListener(() => {
      setVadStatus('listening');
    });

    const audioChunkSub = VoiceActivityDetector.addAudioChunkListener(chunk => {
      console.log(
        `Received VAD chunk: ${chunk.durationMs}ms, ${chunk.sizeBytes} bytes`,
      );
      setVadChunks(prev => [...prev, chunk]);
    });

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
      AudioPlayer.stop();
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
    <SafeAreaProvider style={styles.safe}>
      <StatusBar barStyle="light-content" />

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

        {/* Chunk List */}
        <View style={styles.chunkSection}>
          <View style={styles.chunkHeader}>
            <Text style={styles.chunkTitle}>
              Audio Chunks ({vadChunks.length})
            </Text>
            {vadChunks.length > 0 && (
              <TouchableOpacity
                onPress={() => setVadChunks([])}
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
            const isPlaying = playingChunkIndex === index;
            return (
              <TouchableOpacity
                key={index}
                style={[styles.chunkItem, isPlaying && styles.chunkItemPlaying]}
                onPress={() => playChunk(chunk, index)}
              >
                <View style={styles.chunkInfo}>
                  <Text style={styles.chunkNumber}>Chunk {index + 1}</Text>
                  <Text style={styles.chunkMeta}>
                    {formatDuration(chunk.durationMs)} •{' '}
                    {formatSize(chunk.sizeBytes)}
                  </Text>
                </View>
                <View style={styles.chunkPlayButton}>
                  <Text style={styles.chunkPlayIcon}>
                    {isPlaying ? '⏹' : '▶'}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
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
    flexDirection: 'row',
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
});

export default App;
