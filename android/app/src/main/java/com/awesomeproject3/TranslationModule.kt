package com.awesomeproject3

import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlin.math.exp

/**
 * Translation Module for React Native
 * 
 * Exposes IndicTrans2 translation functionality to React Native.
 * Implements greedy decoding for Indic→English translation.
 * 
 * Usage from JavaScript:
 *   const result = await TranslationModule.translateText("नमस्ते", "hin");
 */
class TranslationModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {
    
    companion object {
        private const val TAG = "TranslationModule"
        private const val MAX_GENERATION_LENGTH = 256
        private const val MODULE_NAME = "TranslationModule"
    }
    
    private var tokenizer: IndicTransTokenizer? = null
    private var inferenceEngine: OnnxInferenceEngine? = null
    private var isInitialized = false
    
    override fun getName(): String = MODULE_NAME
    
    /**
     * Initialize tokenizer and inference engine (lazy initialization)
     */
    private fun ensureInitialized() {
        if (isInitialized) return
        
        synchronized(this) {
            if (isInitialized) return
            
            try {
                Log.i(TAG, "Initializing translation system...")
                val startTime = System.currentTimeMillis()
                
                // Initialize tokenizer
                tokenizer = IndicTransTokenizer(reactApplicationContext)
                
                // Initialize ONNX inference engine
                inferenceEngine = OnnxInferenceEngine(reactApplicationContext)
                inferenceEngine?.initialize()
                
                isInitialized = true
                
                val duration = System.currentTimeMillis() - startTime
                Log.i(TAG, "Translation system initialized in ${duration}ms")
                
            } catch (e: Exception) {
                Log.e(TAG, "Failed to initialize translation system", e)
                throw RuntimeException("Translation initialization failed: ${e.message}")
            }
        }
    }
    
    /**
     * Translate text from Indic language to English
     *
     * @param text Input text in Indic script
     * @param sourceLang Source language code (hin, tam, tel, etc.)
     * @param promise Promise to resolve with translated text or reject with error
     */
    @ReactMethod
    fun translateText(text: String, sourceLang: String, promise: Promise) {
        try {
            Log.i(TAG, "Translating from $sourceLang: $text")
            
            // Ensure system is initialized
            ensureInitialized()
            
            val tokenizer = this.tokenizer ?: throw IllegalStateException("Tokenizer not initialized")
            val engine = this.inferenceEngine ?: throw IllegalStateException("Inference engine not initialized")
            
            // 1. Tokenize input
            val inputIds = tokenizer.encode(text, sourceLang)
            Log.d(TAG, "Input tokens: ${inputIds.size} tokens")
            
            // 2. Run encoder
            val encoderHiddenStates = engine.encodeInput(inputIds)
            
            // Perform greedy decoding
            // IndicTrans2 uses EOS token (ID 2) as decoder start token
            val translatedTokens = greedyDecode(
                engine,
                encoderHiddenStates,
                LongArray(inputIds.size) { 1 },  // Attention mask (all ones)
                tokenizer.getEosTokenId(),      // Start with EOS token (ID 2)
                tokenizer.getEosTokenId()
            )
            
            // 4. Decode to text
            val translatedText = tokenizer.decode(translatedTokens)
            Log.i(TAG, "Translation result: $translatedText")
            
            // Clean up encoder hidden states
            encoderHiddenStates.close()
            
            promise.resolve(translatedText)
            
        } catch (e: Exception) {
            Log.e(TAG, "Translation error", e)
            promise.reject("TRANSLATION_ERROR", "Failed to translate: ${e.message}", e)
        }
    }
    
    /**
     * Greedy decoding algorithm
     * 
     * Generates tokens one by one, always picking the highest probability token.
     * More sophisticated approaches (beam search) could be added later.
     */
    private fun greedyDecode(
        engine: OnnxInferenceEngine,
        encoderHiddenStates: ai.onnxruntime.OnnxTensor,
        encoderAttentionMask: LongArray,
        startTokenId: Long,  // Changed from bosTokenId to startTokenId
        eosTokenId: Long
    ): LongArray {
        val generatedTokens = mutableListOf<Long>()
        
        // Start with the provided start token (target language token for IndicTrans2)
        var currentSequence = longArrayOf(startTokenId)
        Log.d(TAG, "Starting decoding with token ID: $startTokenId, EOS ID: $eosTokenId")
        
        // Generate tokens until EOS or max length
        for (step in 0 until MAX_GENERATION_LENGTH) {
            // Run decoder for current sequence
            val logits = engine.decodeStep(
                currentSequence,
                encoderHiddenStates,
                encoderAttentionMask
            )
            
            // Get logits for the last position
            // logits shape: [batch_size, sequence_length, vocab_size]
            val vocabSize = logits.size / currentSequence.size
            val lastPosLogits = logits.sliceArray(
                (logits.size - vocabSize) until logits.size
            )
            
            // Get argmax (greedy selection)
            val nextTokenId = argmax(lastPosLogits)
            Log.d(TAG, "Step $step: Generated token ID: $nextTokenId (EOS=$eosTokenId)")
            
            // Check for EOS
            if (nextTokenId == eosTokenId) {
                Log.d(TAG, "Generated EOS at step $step")
                break
            }
            
            // Add to generated sequence
            generatedTokens.add(nextTokenId)
            
            // Update current sequence for next iteration
            currentSequence = currentSequence + nextTokenId
            
            if (step % 20 == 0) {
                Log.d(TAG, "Generation step $step, current length: ${generatedTokens.size}")
            }
        }
        
        Log.i(TAG, "Generated ${generatedTokens.size} tokens")
        return generatedTokens.toLongArray()
    }
    
    /**
     * Find index of maximum value in array (argmax)
     */
    private fun argmax(array: FloatArray): Long {
        var maxIdx = 0
        var maxVal = array[0]
        
        for (i in 1 until array.size) {
            if (array[i] > maxVal) {
                maxVal = array[i]
                maxIdx = i
            }
        }
        
        return maxIdx.toLong()
    }
    
    /**
     * Get list of supported source languages
     */
    @ReactMethod
    fun getSupportedLanguages(promise: Promise) {
        try {
            ensureInitialized()
            val tokenizer = this.tokenizer ?: throw IllegalStateException("Tokenizer not initialized")
            
            val languages = tokenizer.getSupportedLanguages()
            val array = Arguments.createArray()
            languages.forEach { array.pushString(it) }
            
            promise.resolve(array)
            
        } catch (e: Exception) {
            Log.e(TAG, "Error getting supported languages", e)
            promise.reject("ERROR", "Failed to get supported languages: ${e.message}", e)
        }
    }
    
    /**
     * Warm up the translation system (preload models)
     * Call this on app start for faster first translation
     */
    @ReactMethod
    fun warmup(promise: Promise) {
        try {
            Log.i(TAG, "Warming up translation system...")
            val startTime = System.currentTimeMillis()
            
            ensureInitialized()
            
            val duration = System.currentTimeMillis() - startTime
            Log.i(TAG, "Warmup completed in ${duration}ms")
            
            promise.resolve(true)
            
        } catch (e: Exception) {
            Log.e(TAG, "Warmup failed", e)
            promise.reject("WARMUP_ERROR", "Failed to warm up: ${e.message}", e)
        }
    }
    
    /**
     * Clean up resources when module is destroyed
     */
    override fun onCatalystInstanceDestroy() {
        super.onCatalystInstanceDestroy()
        Log.i(TAG, "Cleaning up translation module")
        inferenceEngine?.cleanup()
        tokenizer = null
        inferenceEngine = null
        isInitialized = false
    }
}
