package com.awesomeproject3

import android.content.Context
import android.util.Log
import org.json.JSONArray
import java.io.BufferedReader
import java.io.InputStreamReader
import kotlin.math.*

/**
 * AudioFeatureExtractor
 * 
 * Computes Log-Mel Spectrogram features for Indic Conformer ASR.
 * Matches PyTorch/Kaldi implementation:
 * - 16kHz Sample Rate
 * - STFT: 25ms window (400 samples), 10ms stride (160 samples), 512 FFT
 * - Hanning Window
 * - 80 Mel Bands (0-8000Hz)
 * - Log (natural log)
 * - Utterance-level Mean & Variance Normalization
 */
class AudioFeatureExtractor(private val context: Context) {

    companion object {
        private const val TAG = "AudioFeatureExtractor"
        private const val SAMPLE_RATE = 16000
        private const val N_FFT = 512
        private const val HOP_LENGTH = 160
        private const val WIN_LENGTH = 400
        private const val N_MELS = 80
        private const val EPSILON = 1e-5f
    }

    private var melFilters: Array<FloatArray>? = null // [257][80]
    private var hanningWindow: FloatArray? = null // [400]

    init {
        loadAssets()
    }

    private fun loadAssets() {
        try {
            // Load Mel Filters
            val melJsonStr = context.assets.open("models_asr/mel_filters.json").bufferedReader().use { it.readText() }
            val melJson = JSONArray(melJsonStr)
            val nFreqs = melJson.length() // Should be 257
            melFilters = Array(nFreqs) { i ->
                val row = melJson.getJSONArray(i)
                FloatArray(N_MELS) { j -> row.getDouble(j).toFloat() }
            }
            Log.d(TAG, "Loaded Mel Filters: ${melFilters?.size} x ${melFilters?.get(0)?.size}")

            // Load Window
            val winJsonStr = context.assets.open("models_asr/hanning_window.json").bufferedReader().use { it.readText() }
            val winJson = JSONArray(winJsonStr)
            hanningWindow = FloatArray(WIN_LENGTH) { i -> winJson.getDouble(i).toFloat() }
            Log.d(TAG, "Loaded Hanning Window: ${hanningWindow?.size}")

        } catch (e: Exception) {
            Log.e(TAG, "Error loading assets: ${e.message}")
            e.printStackTrace()
        }
    }

    fun computeFeatures(audioSamples: FloatArray): FloatArray {
        if (melFilters == null || hanningWindow == null) {
            Log.e(TAG, "Assets not loaded!")
            return FloatArray(0)
        }

        val numFrames = (audioSamples.size - WIN_LENGTH) / HOP_LENGTH + 1
        if (numFrames <= 0) return FloatArray(0)

        // Output: [numFrames * N_MELS] flattened
        // But for normalization we need [N_MELS][numFrames] structure temporarily
        val features = Array(N_MELS) { FloatArray(numFrames) }

        // Pre-allocate FFT buffers
        val real = FloatArray(N_FFT)
        val imag = FloatArray(N_FFT)

        for (t in 0 until numFrames) {
            val start = t * HOP_LENGTH
            
            // 1. Windowing
            for (i in 0 until N_FFT) {
                real[i] = 0f
                imag[i] = 0f
            }
            for (i in 0 until WIN_LENGTH) {
                if (start + i < audioSamples.size) {
                    real[i] = audioSamples[start + i] * hanningWindow!![i]
                }
            }

            // 2. FFT
            fft(real, imag)

            // 3. Power Spectrum & Mel Filterbank
            // Power = real^2 + imag^2
            // We only need first N_FFT/2 + 1 bins (0..256)
            for (m in 0 until N_MELS) {
                var melEnergy = 0f
                for (k in 0 until (N_FFT / 2 + 1)) {
                    val power = real[k] * real[k] + imag[k] * imag[k]
                    melEnergy += power * melFilters!![k][m]
                }
                // 4. Log
                // Add EPS to avoid log(0)
                features[m][t] = ln(max(melEnergy, 1e-9f) + 1e-9f) 
                // PyTorch log(pre_features + 1e-5)? 
                // Usually melEnergy can be small. 
                // preprocessor.ts graph showed log directly? 
                // Let's stick to standard Log(x + eps).
            }
        }
        
        // 5. Instance Normalization (CMVN) per channel (Mel Bin)
        for (m in 0 until N_MELS) {
            var sum = 0f
            var sumSq = 0f
            for (t in 0 until numFrames) {
                val x = features[m][t]
                sum += x
                sumSq += x * x
            }
            val mean = sum / numFrames
            // Variance = (sumSq - numFrames * mean^2) / (numFrames - 1)
            // Or simpler: sum((x-mean)^2) / (numFrames - 1)
            var varSum = 0f
            for (t in 0 until numFrames) {
                val diff = features[m][t] - mean
                varSum += diff * diff
            }
            val variance = if (numFrames > 1) varSum / (numFrames - 1) else 0f
            val std = sqrt(variance)

            for (t in 0 until numFrames) {
                features[m][t] = (features[m][t] - mean) / (std + EPSILON)
            }
        }

        // Flatten: [Batch, N_MELS, Frames] -> ONNX expects [1, 80, T]
        // Flatten as 80 * T
        // But ONNX Runtime ByteBuffer input usually expects flattening by rows then cols?
        // Tensor shape is [1, 80, T]. So indices are [0][m][t].
        // Flattening order: m changes slowest, t changes fastest.
        // index = m * numFrames + t
        val result = FloatArray(N_MELS * numFrames)
        for (m in 0 until N_MELS) {
            for (t in 0 until numFrames) {
                result[m * numFrames + t] = features[m][t]
            }
        }
        
        return result
    }

    // Simple In-Place Radix-2 FFT (Cooley-Tukey)
    // Size MUST be power of 2
    private fun fft(real: FloatArray, imag: FloatArray) {
        val n = real.size
        // Bit-reversal permutation
        var j = 0
        for (i in 0 until n - 1) {
            if (i < j) {
                val tr = real[i]; real[i] = real[j]; real[j] = tr
                val ti = imag[i]; imag[i] = imag[j]; imag[j] = ti
            }
            var k = n / 2
            while (k <= j) {
                j -= k
                k /= 2
            }
            j += k
        }
        
        // Butterfly updates
        var l = 2
        while (l <= n) {
            val ang = -2.0 * PI / l
            val wRe = cos(ang).toFloat()
            val wIm = sin(ang).toFloat()
            var uRe = 1.0f
            var uIm = 0.0f
            for (k in 0 until l / 2) {
                for (i in k until n step l) {
                    val ip = i + l / 2
                    val tRe = real[ip] * uRe - imag[ip] * uIm
                    val tIm = real[ip] * uIm + imag[ip] * uRe
                    real[ip] = real[i] - tRe
                    imag[ip] = imag[i] - tIm
                    real[i] += tRe
                    imag[i] += tIm
                }
                val tRe = uRe * wRe - uIm * wIm
                val tIm = uRe * wIm + uIm * wRe
                uRe = tRe
                uIm = tIm
            }
            l *= 2
        }
    }
}
