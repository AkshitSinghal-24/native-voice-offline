# Voice Activity Detection (VAD) Usage Guide

This document provides comprehensive usage instructions for the Silero VAD integration in your React Native Android app.

## Overview

The Voice Activity Detector automatically detects speech segments in real-time and emits audio chunks when silence is detected. This is ideal for:

- Automatic Speech Recognition (ASR) pipelines
- Voice command detection
- Conversation analysis
- Audio segmentation

## Quick Start

```typescript
import VoiceActivityDetector from './VoiceActivityDetector';

// Start VAD
await VoiceActivityDetector.start({
  silenceThresholdMs: 500, // Emit chunk after 500ms of silence
  vadThreshold: 0.5, // VAD sensitivity (0.0 - 1.0)
});

// Listen for audio chunks
const subscription = VoiceActivityDetector.addAudioChunkListener(chunk => {
  console.log('Audio chunk received:', chunk);
  // Process the chunk (e.g., send to ASR service)
});

// Stop VAD when done
await VoiceActivityDetector.stop();
subscription.remove();
```

## API Reference

### Methods

#### `start(config?: VADConfig): Promise<void>`

Start continuous voice activity detection.

**Parameters:**

- `config.silenceThresholdMs` (optional): Duration of silence in milliseconds before finalizing a speech chunk. Default: `500`
- `config.vadThreshold` (optional): VAD sensitivity threshold (0.0 - 1.0). Higher values are more strict. Default: `0.5`

**Throws:**

- `ALREADY_RUNNING`: VAD is already active
- `START_FAILED`: Failed to initialize VAD or AudioRecord

**Example:**

```typescript
await VoiceActivityDetector.start({
  silenceThresholdMs: 300, // More responsive
  vadThreshold: 0.7, // More strict (less false positives)
});
```

---

#### `stop(): Promise<void>`

Stop voice activity detection and release all resources.

**Example:**

```typescript
await VoiceActivityDetector.stop();
```

---

#### `setSilenceThreshold(thresholdMs: number): Promise<void>`

Update silence threshold dynamically without restarting VAD.

**Parameters:**

- `thresholdMs`: New silence threshold in milliseconds

**Example:**

```typescript
await VoiceActivityDetector.setSilenceThreshold(1000); // 1 second
```

---

### Event Listeners

#### `addSpeechStartListener(listener: () => void): EmitterSubscription`

Called when speech is first detected.

**Example:**

```typescript
const sub = VoiceActivityDetector.addSpeechStartListener(() => {
  console.log('User started speaking');
});
```

---

#### `addSpeechEndListener(listener: () => void): EmitterSubscription`

Called when speech ends (silence threshold exceeded).

**Example:**

```typescript
const sub = VoiceActivityDetector.addSpeechEndListener(() => {
  console.log('User stopped speaking');
});
```

---

#### `addAudioChunkListener(listener: (chunk: AudioChunk) => void): EmitterSubscription`

Called when an audio chunk is ready (after silence threshold).

**AudioChunk Interface:**

```typescript
interface AudioChunk {
  pcmBase64: string; // Base64-encoded PCM audio (16-bit, mono, 16kHz)
  sampleRate: number; // Always 16000
  durationMs: number; // Duration in milliseconds
  sizeBytes: number; // Size of PCM data in bytes
}
```

**Example:**

```typescript
const sub = VoiceActivityDetector.addAudioChunkListener(chunk => {
  console.log(`Chunk: ${chunk.durationMs}ms, ${chunk.sizeBytes} bytes`);

  // Decode Base64 to binary if needed
  const pcmData = Buffer.from(chunk.pcmBase64, 'base64');

  // Send to ASR service
  sendToASR(pcmData);
});
```

---

#### `addErrorListener(listener: (error: { message: string }) => void): EmitterSubscription`

Called when an error occurs during VAD processing.

**Example:**

```typescript
const sub = VoiceActivityDetector.addErrorListener(error => {
  console.error('VAD Error:', error.message);
});
```

---

#### `removeAllListeners(): void`

Remove all event listeners. Call this when unmounting components.

**Example:**

```typescript
useEffect(() => {
  // Setup listeners...

  return () => {
    VoiceActivityDetector.removeAllListeners();
  };
}, []);
```

---

## Configuration Guide

### Silence Threshold

Controls how long to wait after speech ends before emitting a chunk.

| Value  | Use Case                                  |
| ------ | ----------------------------------------- |
| 300ms  | Quick responses, short commands           |
| 500ms  | **Default** - Balanced for most use cases |
| 1000ms | Long sentences, natural pauses            |
| 2000ms | Conversations with thinking pauses        |

### VAD Threshold

Controls sensitivity of speech detection.

| Value | Behavior                                     |
| ----- | -------------------------------------------- |
| 0.3   | Very sensitive - may detect background noise |
| 0.5   | **Default** - Balanced sensitivity           |
| 0.7   | Strict - only clear speech                   |
| 0.9   | Very strict - may miss soft speech           |

---

## Complete Example

```typescript
import React, { useEffect, useState } from 'react';
import { View, Button, Text } from 'react-native';
import VoiceActivityDetector, { AudioChunk } from './VoiceActivityDetector';

function VoiceRecorder() {
  const [isActive, setIsActive] = useState(false);
  const [chunks, setChunks] = useState<AudioChunk[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    // Setup event listeners
    const speechStartSub = VoiceActivityDetector.addSpeechStartListener(() => {
      setIsSpeaking(true);
    });

    const speechEndSub = VoiceActivityDetector.addSpeechEndListener(() => {
      setIsSpeaking(false);
    });

    const chunkSub = VoiceActivityDetector.addAudioChunkListener(chunk => {
      console.log('Received chunk:', chunk.durationMs, 'ms');
      setChunks(prev => [...prev, chunk]);

      // Process chunk (e.g., send to ASR)
      processAudioChunk(chunk);
    });

    const errorSub = VoiceActivityDetector.addErrorListener(error => {
      console.error('VAD Error:', error.message);
    });

    // Cleanup
    return () => {
      VoiceActivityDetector.stop();
      speechStartSub.remove();
      speechEndSub.remove();
      chunkSub.remove();
      errorSub.remove();
    };
  }, []);

  const toggleVAD = async () => {
    if (isActive) {
      await VoiceActivityDetector.stop();
      setIsActive(false);
    } else {
      await VoiceActivityDetector.start({
        silenceThresholdMs: 500,
        vadThreshold: 0.5,
      });
      setIsActive(true);
    }
  };

  return (
    <View>
      <Button title={isActive ? 'Stop VAD' : 'Start VAD'} onPress={toggleVAD} />
      <Text>Status: {isSpeaking ? 'Speaking' : 'Waiting'}</Text>
      <Text>Chunks: {chunks.length}</Text>
    </View>
  );
}

function processAudioChunk(chunk: AudioChunk) {
  // Example: Send to ASR service
  fetch('https://your-asr-service.com/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audio: chunk.pcmBase64,
      sampleRate: chunk.sampleRate,
      encoding: 'PCM_16',
    }),
  })
    .then(res => res.json())
    .then(result => {
      console.log('Transcription:', result.text);
    });
}
```

---

## Best Practices

### 1. Microphone Permissions

Always request microphone permissions before starting VAD:

```typescript
import { PermissionsAndroid, Platform } from 'react-native';

async function requestMicPermission() {
  if (Platform.OS !== 'android') return true;

  const granted = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  );

  return granted === PermissionsAndroid.RESULTS.GRANTED;
}

// Use before starting VAD
const hasPermission = await requestMicPermission();
if (hasPermission) {
  await VoiceActivityDetector.start();
}
```

### 2. Resource Management

Always clean up listeners and stop VAD when unmounting:

```typescript
useEffect(() => {
  const subs = [
    VoiceActivityDetector.addSpeechStartListener(...),
    VoiceActivityDetector.addAudioChunkListener(...)
  ];

  return () => {
    VoiceActivityDetector.stop();
    subs.forEach(sub => sub.remove());
  };
}, []);
```

### 3. Microphone Conflict

**Important:** VAD requires exclusive microphone access. It cannot run simultaneously with other audio recording (e.g., `react-native-nitro-sound`).

```typescript
// ❌ Don't do this
await Sound.startRecorder();
await VoiceActivityDetector.start(); // Will fail!

// ✅ Do this instead
await Sound.stopRecorder();
await VoiceActivityDetector.start();
```

### 4. Error Handling

Always handle errors gracefully:

```typescript
try {
  await VoiceActivityDetector.start();
} catch (error) {
  console.error('Failed to start VAD:', error);
  // Show user-friendly error message
}
```

### 5. Memory Management

The native module automatically limits buffer size to prevent memory leaks. However, in JavaScript, make sure to:

```typescript
// Limit stored chunks
const MAX_CHUNKS = 100;
setChunks(prev => {
  const newChunks = [...prev, chunk];
  return newChunks.slice(-MAX_CHUNKS); // Keep only last 100
});
```

---

## Troubleshooting

### VAD doesn't start

**Possible causes:**

- Microphone permission not granted
- Another app/module is using the microphone
- Device doesn't support required audio format

**Solution:**

```typescript
const hasPermission = await requestMicPermission();
if (!hasPermission) {
  console.error('Microphone permission denied');
  return;
}

// Ensure no other audio recording is active
await Sound.stopRecorder();
await VoiceActivityDetector.start();
```

### Speech not detected

**Possible causes:**

- VAD threshold too high
- Microphone volume too low
- Background noise

**Solution:**

```typescript
// Lower threshold for more sensitivity
await VoiceActivityDetector.start({
  vadThreshold: 0.3, // More sensitive
});
```

### Too many false positives

**Possible causes:**

- VAD threshold too low
- Background noise detected as speech

**Solution:**

```typescript
// Raise threshold for stricter detection
await VoiceActivityDetector.start({
  vadThreshold: 0.7, // More strict
});
```

### Chunks too short/long

**Solution:**

```typescript
// Adjust silence threshold
await VoiceActivityDetector.start({
  silenceThresholdMs: 1000, // Wait longer before chunking
});

// Or update dynamically
await VoiceActivityDetector.setSilenceThreshold(300);
```

---

## Technical Details

### Audio Format

- **Sample Rate:** 16,000 Hz
- **Encoding:** PCM 16-bit (signed little-endian)
- **Channels:** Mono
- **Frame Size:** 512 samples (32ms)

### Processing

- VAD runs on a background thread (does not block UI)
- Audio is processed in real-time (no file I/O)
- Buffer is automatically managed to prevent memory leaks
- Maximum buffer size: 10MB per chunk

### Performance

- CPU usage: ~2-5% on modern devices
- Memory: ~5-10MB baseline + chunk buffers
- Latency: <50ms from speech to detection

---

## Integration with ASR

Example integration with Whisper or other ASR services:

```typescript
VoiceActivityDetector.addAudioChunkListener(async chunk => {
  // Decode Base64 to binary
  const pcmBuffer = Buffer.from(chunk.pcmBase64, 'base64');

  // Option 1: Send to cloud ASR
  const response = await fetch('https://asr-api.com/transcribe', {
    method: 'POST',
    body: JSON.stringify({
      audio: chunk.pcmBase64,
      sampleRate: 16000,
      encoding: 'LINEAR16',
    }),
  });
  const { text } = await response.json();

  // Option 2: Use local Whisper
  // const text = await whisper.transcribe(pcmBuffer);

  console.log('Transcription:', text);
});
```

---

## License

This implementation uses [android-vad](https://github.com/gkonovalov/android-vad) by gkonovalov, which includes the Silero VAD model.
