import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  StatusBar,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Sound from 'react-native-nitro-sound';

const App = () => {
  const isRecordingRef = useRef(false);
  const isPlayingRef = useRef(false);

  const [isRecording, setIsRecording] = useState(false);
  const [audioPath, setAudioPath] = useState<string | null>(null);
  const [log, setLog] = useState('Ready.\n');

  const appendLog = (msg: string) => {
    setLog(prev => prev + `> ${msg}\n`);
    console.log('[LOG]', msg);
  };

  /** ------------------ PERMISSION ------------------ */
  const requestMicPermission = async () => {
    if (Platform.OS !== 'android') return true;

    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    );

    appendLog(`Mic permission: ${granted}`);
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

      const path = await Sound.startRecorder();
      setAudioPath(path);

      appendLog('Recording started');
      appendLog(`File: ${path}`);
    } catch {
      isRecordingRef.current = false;
      setIsRecording(false);
      appendLog('Recorder start failed');
    }
  };

  const stopRecording = async () => {
    if (!isRecordingRef.current) return;

    try {
      const path = await Sound.stopRecorder();
      isRecordingRef.current = false;
      setIsRecording(false);

      setAudioPath(path);
      appendLog('Recording stopped');
      appendLog(`Saved at: ${path}`);
    } catch {
      appendLog('Recorder stop failed');
    }
  };

  /** ------------------ PLAYBACK ------------------ */
  const playRecording = async () => {
    if (!audioPath || isPlayingRef.current) return;

    try {
      isPlayingRef.current = true;
      appendLog('Playing audio...');
      await Sound.startPlayer(audioPath);
    } catch {
      appendLog('Playback failed');
      isPlayingRef.current = false;
    }
  };

  const stopPlayback = async () => {
    if (!isPlayingRef.current) return;

    try {
      await Sound.stopPlayer();
      isPlayingRef.current = false;
      appendLog('Playback stopped');
    } catch {
      appendLog('Stop playback failed');
    }
  };

  /** ------------------ LIFECYCLE ------------------ */
  useEffect(() => {
    requestMicPermission();
    return () => {
      Sound.stopPlayer?.();
    };
  }, []);

  /** ------------------ UI ------------------ */
  return (
    <SafeAreaProvider style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <View style={styles.container}>
        <Text style={styles.title}>Recorder + Player</Text>

        <TouchableOpacity
          style={styles.button}
          disabled={isRecording}
          onPress={startRecording}
        >
          <Text style={styles.buttonText}>Start Recording</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, styles.stop]}
          disabled={!isRecording}
          onPress={stopRecording}
        >
          <Text style={styles.buttonText}>Stop Recording</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, styles.play]}
          disabled={!audioPath}
          onPress={playRecording}
        >
          <Text style={styles.buttonText}>Play Recording</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, styles.stop]}
          onPress={stopPlayback}
        >
          <Text style={styles.buttonText}>Stop Playback</Text>
        </TouchableOpacity>

        <View style={styles.logBox}>
          <Text style={styles.log}>{log}</Text>
        </View>
      </View>
    </SafeAreaProvider>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },
  container: { flex: 1, padding: 20 },
  title: { color: '#fff', fontSize: 20, marginBottom: 20 },
  button: {
    backgroundColor: '#2563eb',
    padding: 14,
    borderRadius: 8,
    marginBottom: 10,
  },
  stop: { backgroundColor: '#dc2626' },
  play: { backgroundColor: '#16a34a' },
  buttonText: { color: '#fff', textAlign: 'center' },
  logBox: {
    flex: 1,
    backgroundColor: '#111',
    padding: 10,
    marginTop: 10,
  },
  log: { color: '#0f0', fontFamily: 'monospace' },
});

export default App;
