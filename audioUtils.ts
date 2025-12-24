/**
 * Audio utility functions for VAD chunk playback.
 * These are temporary helpers for verification and will be removed
 * when chunks are forwarded to ASR/NLP pipeline.
 */

import { Buffer } from 'buffer';

/**
 * Convert PCM audio data to WAV format for playback.
 *
 * @param pcmBase64 Base64-encoded PCM data (16-bit, mono, 16kHz)
 * @param sampleRate Sample rate in Hz (default: 16000)
 * @returns Base64-encoded WAV file
 */
export function pcmToWav(
  pcmBase64: string,
  sampleRate: number = 16000,
): string {
  // Decode Base64 to binary
  const pcmBytes = Buffer.from(pcmBase64, 'base64');

  // WAV file parameters
  const numChannels = 1; // Mono
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmBytes.length;
  const fileSize = 44 + dataSize; // 44 bytes for WAV header

  // Create WAV file buffer
  const wavBuffer = Buffer.alloc(fileSize);

  // Write WAV header
  // "RIFF" chunk descriptor
  wavBuffer.write('RIFF', 0);
  wavBuffer.writeUInt32LE(fileSize - 8, 4); // File size - 8
  wavBuffer.write('WAVE', 8);

  // "fmt " sub-chunk
  wavBuffer.write('fmt ', 12);
  wavBuffer.writeUInt32LE(16, 16); // Subchunk1Size (16 for PCM)
  wavBuffer.writeUInt16LE(1, 20); // AudioFormat (1 for PCM)
  wavBuffer.writeUInt16LE(numChannels, 22); // NumChannels
  wavBuffer.writeUInt32LE(sampleRate, 24); // SampleRate
  wavBuffer.writeUInt32LE(byteRate, 28); // ByteRate
  wavBuffer.writeUInt16LE(blockAlign, 32); // BlockAlign
  wavBuffer.writeUInt16LE(bitsPerSample, 34); // BitsPerSample

  // "data" sub-chunk
  wavBuffer.write('data', 36);
  wavBuffer.writeUInt32LE(dataSize, 40); // Subchunk2Size

  // Write PCM data
  pcmBytes.copy(wavBuffer, 44);

  // Convert to Base64
  return wavBuffer.toString('base64');
}

/**
 * Get a data URI for a WAV file
 *
 * @param wavBase64 Base64-encoded WAV data
 * @returns Data URI for audio playback
 */
export function getWavDataUri(wavBase64: string): string {
  return `data:audio/wav;base64,${wavBase64}`;
}

/**
 * Format duration in milliseconds to human-readable string
 *
 * @param durationMs Duration in milliseconds
 * @returns Formatted string (e.g., "1.5s", "250ms")
 */
export function formatDuration(durationMs: number): string {
  if (durationMs >= 1000) {
    return `${(durationMs / 1000).toFixed(1)}s`;
  }
  return `${durationMs}ms`;
}

/**
 * Format file size in bytes to human-readable string
 *
 * @param sizeBytes Size in bytes
 * @returns Formatted string (e.g., "1.2 KB", "500 B")
 */
export function formatSize(sizeBytes: number): string {
  if (sizeBytes >= 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`;
  }
  return `${sizeBytes} B`;
}
