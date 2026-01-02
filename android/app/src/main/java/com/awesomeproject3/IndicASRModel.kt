package com.awesomeproject3

import android.content.Context
import android.util.Log
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.OnnxTensor
import org.json.JSONObject
import org.json.JSONArray
import java.nio.FloatBuffer
import java.nio.LongBuffer
import java.util.Collections

/**
 * IndicASRModel
 * 
 * Orchestrates Offline ASR:
 * 1. Audio Feature Extraction (Log-Mel Spectrogram)
 * 2. ONNX Encoder Inference
 * 3. ONNX CTC Decoder Inference
 * 4. Greedy Decoding with Language-Specific Masking
 */
class IndicASRModel(private val context: Context) {

    companion object {
        private const val TAG = "IndicASRModel"
        private const val ENCODER_PATH = "models_asr/encoder_int8.onnx"
        private const val DECODER_PATH = "models_asr/ctc_decoder_int8.onnx"
        private const val VOCAB_FILE = "models_asr/vocab.json"
        private const val INDICES_FILE = "models_asr/language_indices.json"
        
        // Config from Python inspector
        private const val BLANK_ID = 256
        private const val SAMPLE_RATE = 16000
    }

    private val env: OrtEnvironment = OrtEnvironment.getEnvironment()
    private var encoderSession: OrtSession? = null
    private var decoderSession: OrtSession? = null
    private var featureExtractor: AudioFeatureExtractor? = null
    
    // Maps lang code to vocab list
    private val vocab: MutableMap<String, List<String>> = mutableMapOf()
    // Maps lang code to column indices [0..5632]
    private val languageIndices: MutableMap<String, IntArray> = mutableMapOf()
    
    @Volatile
    private var isInitialized = false
    private val initLock = Any()

    /**
     * Initialize models and assets lazily
     * This is called on first transcription to avoid blocking app startup
     */
    private fun ensureInitialized() {
        if (isInitialized) return
        
        synchronized(initLock) {
            if (isInitialized) return
            
            try {
                Log.d(TAG, "Initializing IndicASRModel (first use)...")
                val startTime = System.currentTimeMillis()
                
                // 1. Load Sessions
                Log.d(TAG, "Loading encoder model...")
                // CRITICAL: encoder_int8.onnx is 622MB - too large for readBytes()
                // Copy to cache and load from file path to avoid OutOfMemoryError
                // Use unique filename to avoid collision with translation encoder cache
                val encoderCacheFile = java.io.File(context.cacheDir, "asr_encoder_int8.onnx")
                if (!encoderCacheFile.exists()) {
                    Log.d(TAG, "Copying ASR encoder to cache (first time, ~622MB)...")
                    context.assets.open(ENCODER_PATH).use { input ->
                        encoderCacheFile.outputStream().use { output ->
                            input.copyTo(output)
                        }
                    }
                }
                encoderSession = env.createSession(encoderCacheFile.absolutePath, OrtSession.SessionOptions())
                Log.d(TAG, "Encoder loaded (${System.currentTimeMillis() - startTime}ms)")
                
                Log.d(TAG, "Loading decoder model...")
                val decoderBytes = context.assets.open(DECODER_PATH).readBytes()
                decoderSession = env.createSession(decoderBytes, OrtSession.SessionOptions())
                Log.d(TAG, "Decoder loaded")
                
                // 2. Load Feature Extractor
                featureExtractor = AudioFeatureExtractor(context)
                
                // 3. Load Vocab
                val vocabStr = context.assets.open(VOCAB_FILE).bufferedReader().use { it.readText() }
                val vocabJson = JSONObject(vocabStr)
                val iterator = vocabJson.keys()
                while (iterator.hasNext()) {
                    val key = iterator.next()
                    val list = ArrayList<String>()
                    val arr = vocabJson.getJSONArray(key)
                    for (i in 0 until arr.length()) {
                        list.add(arr.getString(i))
                    }
                    vocab[key] = list
                }
                Log.d(TAG, "Loaded Vocab for ${vocab.size} languages")
                
                // 4. Load Indices
                val indicesStr = context.assets.open(INDICES_FILE).bufferedReader().use { it.readText() }
                val indicesJson = JSONObject(indicesStr)
                val indIterator = indicesJson.keys()
                while (indIterator.hasNext()) {
                    val key = indIterator.next()
                    val arr = indicesJson.getJSONArray(key)
                    val intArray = IntArray(arr.length())
                    for (i in 0 until arr.length()) {
                        intArray[i] = arr.getInt(i)
                    }
                    languageIndices[key] = intArray
                }
                Log.d(TAG, "Loaded Indices for ${languageIndices.size} languages")
                
                isInitialized = true
                val duration = System.currentTimeMillis() - startTime
                Log.d(TAG, "IndicASRModel initialized successfully in ${duration}ms")
                
            } catch (e: Exception) {
                Log.e(TAG, "Error initializing ASR model: ${e.message}")
                e.printStackTrace()
                throw RuntimeException("Failed to initialize ASR model: ${e.message}")
            }
        }
    }

    fun transcribe(audioSamples: FloatArray, language: String): String {
        try {
            // Ensure models are loaded (lazy init on first call)
            ensureInitialized()
            
            if (encoderSession == null || decoderSession == null) {
                return "Error: Models not loaded"
            }
            
            // 1. Feature Extraction
            Log.d(TAG, "Extracting features...")
            val featuresFlattened = featureExtractor?.computeFeatures(audioSamples) ?: return "Error: Feature extraction failed"
            val numFrames = featuresFlattened.size / 80
            
            if (numFrames == 0) return ""

            Log.d(TAG, "Features: [1, 80, $numFrames]")

            // 2. Encoder Inference
            // Input: audio_signal [1, 80, T], length [1]
            val shape = longArrayOf(1, 80, numFrames.toLong())
            val audioTensor = OnnxTensor.createTensor(env, FloatBuffer.wrap(featuresFlattened), shape)
            
            val lenTensor = OnnxTensor.createTensor(env, LongBuffer.wrap(longArrayOf(numFrames.toLong())), longArrayOf(1))
            
            val encoderInputs = mapOf(
                "audio_signal" to audioTensor,
                "length" to lenTensor
            )
            
            val encoderOutputs = encoderSession?.run(encoderInputs)
            // Output: outputs [1, 1024, T], encoded_lengths [1]
            val encodedTensor = encoderOutputs?.get(0) as OnnxTensor
            val encodedData = encodedTensor.floatBuffer
            val encodedShape = encodedTensor.info.shape // [1, 1024, T_sub]
            // CRITICAL: Encoder outputs [batch, features, time] - time is LAST dimension
            val subFrames = encodedShape[2].toInt()
            
            Log.d(TAG, "Encoder output: shape=[${encodedShape[0]}, ${encodedShape[1]}, ${encodedShape[2]}], subFrames=$subFrames")
            
            // 3. Decoder Inference
            // Input: encoder_output [1, T_sub, 1024]
            // We need to re-wrap the data into a new tensor?
            // Actually encoderOutputs content is already a tensor, but ONNX Java doesn't easily allow passing output tensor as input tensor directly across sessions without re-creating or using same environment allocs.
            // Safe bet: Copy to buffer.
            
            // Wait, createTensor can take the buffer from the output?
            // Yes, if we didn't close it.
            // But let's verify Decoder Input Name. Step 989: 'encoder_output'. 
            
            // Re-wrap buffer:
            // Since we read from it to debug, we might need to rewind?
            // encodedData.rewind()
            
            // Actually, we can just pass the tensor object if sessions share env? No, create new tensor from buffer.
            // Or just pass the float array.
            
            val decoderInputTensor = OnnxTensor.createTensor(env, encodedData, encodedShape)
            val decoderInputs = mapOf("encoder_output" to decoderInputTensor)
            
            val decoderOutputs = decoderSession?.run(decoderInputs)
            // Output: logprobs [1, T_sub, 5633]
            val logprobsTensor = decoderOutputs?.get(0) as OnnxTensor
            val logprobs = logprobsTensor.floatBuffer // Flattened
            val logprobsShape = logprobsTensor.info.shape
            
            Log.d(TAG, "Decoder output: shape=[${logprobsShape[0]}, ${logprobsShape[1]}, ${logprobsShape[2]}], buffer size=${logprobs.remaining()}")
            
            // 4. Greedy Decoding with Masking
            // Determine active indices for language
            val activeIndices = languageIndices[language] ?: languageIndices["hi"]!! // Default to Hindi
            val vocabList = vocab[language] ?: vocab["hi"]!!

            val decodedSB = StringBuilder()
            var lastTokenIdx = -1
            
            // Iterate over time steps
            // Logprobs shape: [1, T_sub, 5633]
            val vocabSize = 5633
            
            for (t in 0 until subFrames) {
                // Find argmax among ACTIVE indices
                var maxVal = Float.NEGATIVE_INFINITY
                var maxIdx = -1 // This will be index into activeIndices list (0..256)
                
                // Offset in flattened buffer
                val offset = t * vocabSize
                
                for (i in activeIndices.indices) {
                    val globalIdx = activeIndices[i]
                    val score = logprobs.get(offset + globalIdx)
                    if (score > maxVal) {
                        maxVal = score
                        maxIdx = i
                    }
                }
                
                // CTC Logic
                // BLANK_ID is 256 in the SUBSET (vocabList size is 257, so index 256 is last)
                if (maxIdx != BLANK_ID) {
                    if (maxIdx != lastTokenIdx) {
                        val token = vocabList[maxIdx]
                        decodedSB.append(token)
                    }
                }
                lastTokenIdx = maxIdx
            }
            
            // Cleanup
            audioTensor.close()
            lenTensor.close()
            encoderOutputs?.close()
            
            decoderInputTensor.close()
            decoderOutputs?.close()
            
            // Post-process: Replace special char and trim
            return decodedSB.toString().replace("▁", " ").trim()
            
        } catch (e: Exception) {
            Log.e(TAG, "Transcription failed: ${e.message}")
            e.printStackTrace()
            return "Error: ${e.message}"
        }
    }
    
    fun close() {
        encoderSession?.close()
        decoderSession?.close()
    }
}
