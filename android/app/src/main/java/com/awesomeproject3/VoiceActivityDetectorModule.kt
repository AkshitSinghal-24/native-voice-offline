package com.awesomeproject3

import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Base64
import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.konovalov.vad.silero.Vad
import com.konovalov.vad.silero.VadSilero
import com.konovalov.vad.silero.config.FrameSize
import com.konovalov.vad.silero.config.Mode
import com.konovalov.vad.silero.config.SampleRate
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicBoolean

/**
 * React Native module for continuous real-time Voice Activity Detection using Silero VAD.
 * 
 * This module continuously listens to the microphone and automatically detects speech segments.
 * When silence is detected after speech, it emits audio chunks to JavaScript for further processing.
 * 
 * Key Features:
 * - Continuous background listening
 * - Automatic speech/silence detection
 * - Configurable silence threshold
 * - Memory-safe buffer management
 * - Thread-safe operation
 */
class VoiceActivityDetectorModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "VoiceActivityDetector"
        private const val MODULE_NAME = "VoiceActivityDetector"
        
        // Audio configuration constants
        private const val SAMPLE_RATE = 16000
        private const val CHANNEL_CONFIG = AudioFormat.CHANNEL_IN_MONO
        private const val AUDIO_FORMAT = AudioFormat.ENCODING_PCM_16BIT
        private const val FRAME_SIZE_SAMPLES = 512 // 32ms at 16kHz
        private const val BYTES_PER_SAMPLE = 2 // 16-bit PCM
        
        // Default configuration
        private const val DEFAULT_SILENCE_THRESHOLD_MS = 500
        private const val DEFAULT_VAD_THRESHOLD = 0.5f
        
        // Buffer limits to prevent memory leaks
        private const val MAX_BUFFER_SIZE_BYTES = 10 * 1024 * 1024 // 10MB max per chunk
    }

    private var audioRecord: AudioRecord? = null
    private var vad: VadSilero? = null
    private var recordingThread: Thread? = null
    
    private val isRecording = AtomicBoolean(false)
    private val isSpeechActive = AtomicBoolean(false)
    
    // Speech segment buffer
    private var speechBuffer = ByteArrayOutputStream()
    
    // Configuration
    private var silenceThresholdMs = DEFAULT_SILENCE_THRESHOLD_MS
    private var vadThreshold = DEFAULT_VAD_THRESHOLD
    
    // Silence tracking
    private var silenceStartTime = 0L
    private var speechStartTime = 0L

    override fun getName(): String = MODULE_NAME

    /**
     * Start continuous voice activity detection.
     * 
     * @param silenceThresholdMs Duration of silence (in ms) before finalizing a speech chunk
     * @param vadThreshold VAD sensitivity threshold (0.0 - 1.0, higher = more strict)
     */
    @ReactMethod
    fun startVAD(silenceThresholdMs: Int, vadThreshold: Double, promise: Promise) {
        if (isRecording.get()) {
            promise.reject("ALREADY_RUNNING", "VAD is already running")
            return
        }

        try {
            // Update configuration
            this.silenceThresholdMs = if (silenceThresholdMs > 0) silenceThresholdMs else DEFAULT_SILENCE_THRESHOLD_MS
            this.vadThreshold = vadThreshold.toFloat().coerceIn(0.0f, 1.0f)
            
            // Initialize VAD engine
            initializeVAD()
            
            // Initialize AudioRecord
            initializeAudioRecord()
            
            // Start recording
            audioRecord?.startRecording()
            isRecording.set(true)
            
            // Start processing thread
            startRecordingThread()
            
            Log.d(TAG, "VAD started successfully (silence: ${this.silenceThresholdMs}ms, threshold: ${this.vadThreshold})")
            promise.resolve(null)
            
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start VAD", e)
            cleanup()
            promise.reject("START_FAILED", "Failed to start VAD: ${e.message}", e)
        }
    }

    /**
     * Stop voice activity detection and release all resources.
     */
    @ReactMethod
    fun stopVAD(promise: Promise) {
        try {
            if (!isRecording.get()) {
                promise.resolve(null)
                return
            }
            
            // Finalize any ongoing speech segment
            if (isSpeechActive.get() && speechBuffer.size() > 0) {
                emitAudioChunk()
            }
            
            cleanup()
            
            Log.d(TAG, "VAD stopped successfully")
            promise.resolve(null)
            
        } catch (e: Exception) {
            Log.e(TAG, "Error stopping VAD", e)
            promise.reject("STOP_FAILED", "Failed to stop VAD: ${e.message}", e)
        }
    }

    /**
     * Update silence threshold dynamically without restarting VAD.
     */
    @ReactMethod
    fun setSilenceThreshold(thresholdMs: Int, promise: Promise) {
        try {
            silenceThresholdMs = if (thresholdMs > 0) thresholdMs else DEFAULT_SILENCE_THRESHOLD_MS
            Log.d(TAG, "Silence threshold updated to ${silenceThresholdMs}ms")
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("UPDATE_FAILED", "Failed to update threshold: ${e.message}", e)
        }
    }

    /**
     * Initialize the Silero VAD engine.
     */
    private fun initializeVAD() {
        vad = VadSilero(
            context = reactApplicationContext,
            sampleRate = SampleRate.SAMPLE_RATE_16K,
            frameSize = FrameSize.FRAME_SIZE_512,
            mode = Mode.NORMAL,
            silenceDurationMs = silenceThresholdMs,
            speechDurationMs = 0 // Detect speech immediately
        )
    }

    /**
     * Initialize AudioRecord for microphone capture.
     */
    private fun initializeAudioRecord() {
        val bufferSize = AudioRecord.getMinBufferSize(
            SAMPLE_RATE,
            CHANNEL_CONFIG,
            AUDIO_FORMAT
        ).coerceAtLeast(FRAME_SIZE_SAMPLES * BYTES_PER_SAMPLE * 2)

        audioRecord = AudioRecord(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            SAMPLE_RATE,
            CHANNEL_CONFIG,
            AUDIO_FORMAT,
            bufferSize
        )

        if (audioRecord?.state != AudioRecord.STATE_INITIALIZED) {
            throw IllegalStateException("AudioRecord initialization failed")
        }
    }

    /**
     * Start the background thread for continuous audio processing.
     */
    private fun startRecordingThread() {
        recordingThread = Thread {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO)
            processAudioStream()
        }.apply {
            name = "VAD-Recording-Thread"
            start()
        }
    }

    /**
     * Main audio processing loop.
     * Continuously reads PCM frames, runs VAD, and manages speech segments.
     */
    private fun processAudioStream() {
        val frameBuffer = ShortArray(FRAME_SIZE_SAMPLES)
        val byteBuffer = ByteArray(FRAME_SIZE_SAMPLES * BYTES_PER_SAMPLE)
        
        Log.d(TAG, "Audio processing thread started")
        
        try {
            while (isRecording.get()) {
                // Read audio frame
                val samplesRead = audioRecord?.read(frameBuffer, 0, FRAME_SIZE_SAMPLES) ?: 0
                
                if (samplesRead <= 0) {
                    Log.w(TAG, "No audio samples read: $samplesRead")
                    continue
                }
                
                // Run VAD on the frame
                val isSpeech = vad?.isSpeech(frameBuffer) ?: false
                
                // Handle speech/silence transitions
                handleVADResult(isSpeech, frameBuffer, byteBuffer)
            }
            
        } catch (e: Exception) {
            Log.e(TAG, "Error in audio processing thread", e)
            sendEvent("onError", Arguments.createMap().apply {
                putString("message", e.message ?: "Unknown error")
            })
        } finally {
            Log.d(TAG, "Audio processing thread stopped")
        }
    }

    /**
     * Handle VAD result and manage speech segment buffer.
     * 
     * Logic:
     * - On speech detected: Start/continue buffering
     * - On silence detected: Track silence duration
     * - On silence threshold exceeded: Finalize and emit chunk
     */
    private fun handleVADResult(isSpeech: Boolean, frameBuffer: ShortArray, byteBuffer: ByteArray) {
        val currentTime = System.currentTimeMillis()
        
        if (isSpeech) {
            // Speech detected
            if (!isSpeechActive.get()) {
                // Speech started
                isSpeechActive.set(true)
                speechStartTime = currentTime
                speechBuffer.reset()
                
                Log.d(TAG, "Speech started")
                sendEvent("onSpeechStart", Arguments.createMap())
            }
            
            // Reset silence tracking
            silenceStartTime = 0
            
            // Append frame to buffer
            appendFrameToBuffer(frameBuffer, byteBuffer)
            
        } else {
            // Silence detected
            if (isSpeechActive.get()) {
                // We're in a speech segment, track silence duration
                if (silenceStartTime == 0L) {
                    silenceStartTime = currentTime
                }
                
                val silenceDuration = currentTime - silenceStartTime
                
                if (silenceDuration >= silenceThresholdMs) {
                    // Silence threshold exceeded, finalize chunk
                    Log.d(TAG, "Speech ended (silence: ${silenceDuration}ms)")
                    
                    isSpeechActive.set(false)
                    sendEvent("onSpeechEnd", Arguments.createMap())
                    
                    // Emit the audio chunk
                    if (speechBuffer.size() > 0) {
                        emitAudioChunk()
                    }
                    
                    // Reset for next segment
                    speechBuffer.reset()
                    silenceStartTime = 0
                } else {
                    // Still within silence threshold, keep buffering
                    appendFrameToBuffer(frameBuffer, byteBuffer)
                }
            }
        }
    }

    /**
     * Append PCM frame to the speech buffer.
     * Includes safety check to prevent unbounded memory growth.
     */
    private fun appendFrameToBuffer(frameBuffer: ShortArray, byteBuffer: ByteArray) {
        // Check buffer size limit
        if (speechBuffer.size() >= MAX_BUFFER_SIZE_BYTES) {
            Log.w(TAG, "Buffer size limit reached, forcing chunk emission")
            emitAudioChunk()
            speechBuffer.reset()
            return
        }
        
        // Convert short[] to byte[] (little-endian)
        for (i in frameBuffer.indices) {
            val sample = frameBuffer[i].toInt()
            byteBuffer[i * 2] = (sample and 0xFF).toByte()
            byteBuffer[i * 2 + 1] = ((sample shr 8) and 0xFF).toByte()
        }
        
        // Append to buffer
        speechBuffer.write(byteBuffer, 0, frameBuffer.size * BYTES_PER_SAMPLE)
    }

    /**
     * Emit the current speech buffer as an audio chunk to JavaScript.
     */
    private fun emitAudioChunk() {
        try {
            val pcmData = speechBuffer.toByteArray()
            val durationMs = (pcmData.size / BYTES_PER_SAMPLE / SAMPLE_RATE.toFloat() * 1000).toInt()
            
            // Encode to Base64
            val base64Data = Base64.encodeToString(pcmData, Base64.NO_WRAP)
            
            val payload = Arguments.createMap().apply {
                putString("pcmBase64", base64Data)
                putInt("sampleRate", SAMPLE_RATE)
                putInt("durationMs", durationMs)
                putInt("sizeBytes", pcmData.size)
            }
            
            Log.d(TAG, "Emitting audio chunk: ${pcmData.size} bytes, ${durationMs}ms")
            sendEvent("onAudioChunk", payload)
            
        } catch (e: Exception) {
            Log.e(TAG, "Failed to emit audio chunk", e)
        }
    }

    /**
     * Send event to JavaScript.
     */
    private fun sendEvent(eventName: String, params: WritableMap) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    /**
     * Clean up all resources.
     */
    private fun cleanup() {
        isRecording.set(false)
        isSpeechActive.set(false)
        
        // Stop recording thread
        recordingThread?.interrupt()
        recordingThread?.join(1000)
        recordingThread = null
        
        // Release AudioRecord
        try {
            audioRecord?.stop()
        } catch (e: Exception) {
            Log.w(TAG, "Error stopping AudioRecord", e)
        }
        
        try {
            audioRecord?.release()
        } catch (e: Exception) {
            Log.w(TAG, "Error releasing AudioRecord", e)
        }
        audioRecord = null
        
        // Release VAD
        try {
            vad?.close()
        } catch (e: Exception) {
            Log.w(TAG, "Error closing VAD", e)
        }
        vad = null
        
        // Clear buffer
        speechBuffer.reset()
        
        Log.d(TAG, "Cleanup completed")
    }

    /**
     * Clean up on module destruction.
     */
    override fun onCatalystInstanceDestroy() {
        super.onCatalystInstanceDestroy()
        cleanup()
    }
}
