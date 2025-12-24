package com.awesomeproject3

import android.media.MediaPlayer
import android.util.Log
import com.facebook.react.bridge.*
import java.io.File

/**
 * Simple native audio player module for playing WAV files.
 * Fixes compatibility issues with react-native-sound on newer RN versions.
 */
class AudioPlayerModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "AudioPlayer"
        private const val MODULE_NAME = "AudioPlayer"
    }

    private var mediaPlayer: MediaPlayer? = null

    override fun getName(): String = MODULE_NAME

    /**
     * Play an audio file from a file path.
     * 
     * @param filePath Absolute path to the audio file
     * @param promise Promise that resolves when playback starts
     */
    @ReactMethod
    fun play(filePath: String, promise: Promise) {
        try {
            // Stop any current playback
            stop()

            // Validate file exists
            val file = File(filePath)
            if (!file.exists()) {
                promise.reject("FILE_NOT_FOUND", "Audio file not found: $filePath")
                return
            }

            // Create and configure MediaPlayer
            mediaPlayer = MediaPlayer().apply {
                setDataSource(filePath)
                prepare()
                
                setOnCompletionListener {
                    Log.d(TAG, "Playback completed")
                    release()
                    mediaPlayer = null
                }
                
                setOnErrorListener { mp, what, extra ->
                    Log.e(TAG, "MediaPlayer error: what=$what, extra=$extra")
                    release()
                    mediaPlayer = null
                    true
                }
                
                start()
            }

            Log.d(TAG, "Playing audio: $filePath")
            promise.resolve(null)

        } catch (e: Exception) {
            Log.e(TAG, "Failed to play audio", e)
            promise.reject("PLAYBACK_FAILED", "Failed to play audio: ${e.message}", e)
        }
    }

    /**
     * Stop current playback.
     */
    @ReactMethod
    fun stop(promise: Promise) {
        try {
            stop()
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("STOP_FAILED", "Failed to stop playback: ${e.message}", e)
        }
    }

    /**
     * Internal stop method.
     */
    private fun stop() {
        mediaPlayer?.let {
            try {
                if (it.isPlaying) {
                    it.stop()
                }
                it.release()
            } catch (e: Exception) {
                Log.w(TAG, "Error stopping MediaPlayer", e)
            }
            mediaPlayer = null
        }
    }

    /**
     * Check if audio is currently playing.
     */
    @ReactMethod
    fun isPlaying(promise: Promise) {
        promise.resolve(mediaPlayer?.isPlaying ?: false)
    }

    /**
     * Clean up on module destruction.
     */
    override fun onCatalystInstanceDestroy() {
        super.onCatalystInstanceDestroy()
        stop()
    }
}
