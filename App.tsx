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
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Sound from 'react-native-nitro-sound';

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

  /** ------------------ LIFECYCLE ------------------ */
  useEffect(() => {
    requestMicPermission();
    return () => {
      Sound.stopPlayer?.();
    };
  }, []);

  const statusText = isRecording ? 'Recording…' : 'Idle';

  /** ------------------ UI ------------------ */
  return (
    <SafeAreaProvider style={styles.safe}>
      <StatusBar barStyle="light-content" />

      <View style={styles.container}>
        <Text style={styles.title}>Voice Recorder</Text>
        <Text
          style={[styles.status, { color: isRecording ? DANGER : SUCCESS }]}
        >
          {statusText}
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
            <Text style={styles.emptyText}>Start recording and add chunks</Text>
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
  },

  status: {
    textAlign: 'center',
    marginVertical: 6,
    fontSize: 14,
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
