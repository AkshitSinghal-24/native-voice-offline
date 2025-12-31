package com.awesomeproject3

import android.content.Context
import android.util.Log
import ai.onnxruntime.*
import java.io.File
import java.io.InputStream
import java.nio.LongBuffer
import java.util.*

/**
 * ONNX Runtime Inference Engine for IndicTrans2
 * 
 * Handles loading and running encoder/decoder ONNX models.
 * Uses ONNX Runtime Android to execute models on-device.
 */
class OnnxInferenceEngine(private val context: Context) {
    
    companion object {
        private const val TAG = "OnnxInferenceEngine"
        private const val ENCODER_MODEL = "models/encoder_int8.onnx"
        private const val DECODER_MODEL = "models/decoder_int8.onnx"
    }
    
    private var ortEnvironment: OrtEnvironment? = null
    private var encoderSession: OrtSession? = null
    private var decoderSession: OrtSession? = null
    
    private var isInitialized = false
    
    /**
     * Initialize ONNX Runtime and load models from assets
     */
    fun initialize() {
        if (isInitialized) {
            Log.i(TAG, "Already initialized")
            return
        }
        
        try {
            Log.i(TAG, "Initializing ONNX Runtime...")
            
            // Create ORT environment
            ortEnvironment = OrtEnvironment.getEnvironment()
            
            // Load encoder model
            Log.i(TAG, "Loading encoder model...")
            val encoderFile = copyAssetToCache(ENCODER_MODEL)
            val encoderOptions = OrtSession.SessionOptions()
            encoderOptions.setIntraOpNumThreads(2)  // Optimize for mobile
            encoderSession = ortEnvironment?.createSession(encoderFile.absolutePath, encoderOptions)
            Log.i(TAG, "Encoder loaded successfully")
            
            // Load decoder model
            Log.i(TAG, "Loading decoder model...")
            val decoderFile = copyAssetToCache(DECODER_MODEL)
            val decoderOptions = OrtSession.SessionOptions()
            decoderOptions.setIntraOpNumThreads(2)  // Optimize for mobile
            decoderSession = ortEnvironment?.createSession(decoderFile.absolutePath, decoderOptions)
            Log.i(TAG, "Decoder loaded successfully")
            
            isInitialized = true
            Log.i(TAG, "ONNX Runtime initialized successfully")
            
        } catch (e: Exception) {
            Log.e(TAG, "Failed to initialize ONNX Runtime", e)
            cleanup()
            throw RuntimeException("Failed to initialize ONNX Runtime: ${e.message}")
        }
    }
    
    /**
     * Copy model file from assets to cache directory
     * This avoids loading the entire model into memory
     */
    private fun copyAssetToCache(assetPath: String): File {
        val fileName = assetPath.substringAfterLast("/")
        val cacheFile = File(context.cacheDir, fileName)
        
        // Only copy if file doesn't exist or is outdated
        if (!cacheFile.exists()) {
            Log.i(TAG, "Copying $fileName to cache...")
            context.assets.open(assetPath).use { input ->
                cacheFile.outputStream().use { output ->
                    input.copyTo(output)
                }
            }
            Log.i(TAG, "Copied $fileName (${cacheFile.length() / 1024 / 1024}MB)")
        } else {
            Log.i(TAG, "Using cached $fileName")
        }
        
        return cacheFile
    }
    
    /**
     * Run encoder on input token IDs
     * 
     * @param inputIds Token IDs from tokenizer
     * @return Encoder hidden states as OnnxTensor
     */
    fun encodeInput(inputIds: LongArray): OnnxTensor {
        if (!isInitialized) {
            throw IllegalStateException("OnnxInferenceEngine not initialized")
        }
        
        try {
            val env = ortEnvironment ?: throw IllegalStateException("ORT environment is null")
            
            // Prepare input tensors
            val batchSize = 1L
            val seqLength = inputIds.size.toLong()
            val shape = longArrayOf(batchSize, seqLength)
            
            // Create input_ids tensor
            val inputIdsTensor = OnnxTensor.createTensor(
                env,
                LongBuffer.wrap(inputIds),
                shape
            )
            
            // Create attention_mask tensor (all ones)
            val attentionMask = LongArray(inputIds.size) { 1 }
            val attentionMaskTensor = OnnxTensor.createTensor(
                env,
                LongBuffer.wrap(attentionMask),
                shape
            )
            
            // Prepare inputs map
            val inputs = mapOf(
                "input_ids" to inputIdsTensor,
                "attention_mask" to attentionMaskTensor
            )
            
            // Run encoder
            val outputs = encoderSession?.run(inputs)
                ?: throw IllegalStateException("Encoder session is null")
            
            // Get last_hidden_state output - it's an OnnxValue, need to get the tensor
            val outputValue = outputs[0]
            val hiddenStates = if (outputValue.value is OnnxTensor) {
                outputValue.value as OnnxTensor
            } else {
                // If it's a raw array, we need to convert it to tensor
                val rawOutput = outputValue.value as Array<Array<FloatArray>>
                val hiddenSize = rawOutput[0][0].size
                val flatArray = FloatArray(rawOutput.size * rawOutput[0].size * hiddenSize)
                var idx = 0
                for (batch in rawOutput) {
                    for (seq in batch) {
                        for (hidden in seq) {
                            flatArray[idx++] = hidden
                        }
                    }
                }
                OnnxTensor.createTensor(
                    env,
                    java.nio.FloatBuffer.wrap(flatArray),
                    longArrayOf(batchSize, seqLength, hiddenSize.toLong())
                )
            }
            
            // Close input tensors (but keep output for decoder)
            inputIdsTensor.close()
            attentionMaskTensor.close()
            
            return hiddenStates
            
        } catch (e: Exception) {
            Log.e(TAG, "Error in encoder", e)
            throw RuntimeException("Encoder inference failed: ${e.message}")
        }
    }
    
    /**
     * Run single decoder step
     * 
     * @param decoderInputIds Current decoder token IDs
     * @param encoderHiddenStates Hidden states from encoder
     * @param encoderAttentionMask Attention mask for encoder (matches input sequence)
     * @return Logits for next token prediction
     */
    fun decodeStep(
        decoderInputIds: LongArray,
        encoderHiddenStates: OnnxTensor,
        encoderAttentionMask: LongArray
    ): FloatArray {
        if (!isInitialized) {
            throw IllegalStateException("OnnxInferenceEngine not initialized")
        }
        
        try {
            val env = ortEnvironment ?: throw IllegalStateException("ORT environment is null")
            
            // Prepare decoder input tensors
            val batchSize = 1L
            val decoderSeqLength = decoderInputIds.size.toLong()
            val decoderShape = longArrayOf(batchSize, decoderSeqLength)
            
            // Create decoder_input_ids tensor
            val decoderInputIdsTensor = OnnxTensor.createTensor(
                env,
                LongBuffer.wrap(decoderInputIds),
                decoderShape
            )
            
            // Create decoder_attention_mask tensor (all ones)
            val decoderAttentionMask = LongArray(decoderInputIds.size) { 1 }
            val decoderAttentionMaskTensor = OnnxTensor.createTensor(
                env,
                LongBuffer.wrap(decoderAttentionMask),
                decoderShape
            )
            
            // Create encoder_attention_mask tensor
            val encoderSeqLength = encoderAttentionMask.size.toLong()
            val encoderShape = longArrayOf(batchSize, encoderSeqLength)
            val encoderAttentionMaskTensor = OnnxTensor.createTensor(
                env,
                LongBuffer.wrap(encoderAttentionMask),
                encoderShape
            )
            
            // Prepare inputs map
            val inputs = mapOf(
                "decoder_input_ids" to decoderInputIdsTensor,
                "decoder_attention_mask" to decoderAttentionMaskTensor,
                "encoder_hidden_states" to encoderHiddenStates,
                "encoder_attention_mask" to encoderAttentionMaskTensor
            )
            
            // Run decoder
            val outputs = decoderSession?.run(inputs)
                ?: throw IllegalStateException("Decoder session is null")
            
            // Get logits output - handle both OnnxTensor and raw array
            val outputValue = outputs[0]
            val logits = if (outputValue.value is OnnxTensor) {
                val logitsTensor = outputValue.value as OnnxTensor
                val result = logitsTensor.floatBuffer.array()
                logitsTensor.close()
                result
            } else {
                // Raw array output - flatten it
                val rawOutput = outputValue.value as Array<Array<FloatArray>>
                val vocabSize = rawOutput[0][0].size
                val flatArray = FloatArray(rawOutput.size * rawOutput[0].size * vocabSize)
                var idx = 0
                for (batch in rawOutput) {
                    for (seq in batch) {
                        for (logit in seq) {
                            flatArray[idx++] = logit
                        }
                    }
                }
                flatArray
            }
            
            // Close tensors
            decoderInputIdsTensor.close()
            decoderAttentionMaskTensor.close()
            encoderAttentionMaskTensor.close()
            outputs.close()
            
            return logits
            
        } catch (e: Exception) {
            Log.e(TAG, "Error in decoder", e)
            throw RuntimeException("Decoder inference failed: ${e.message}")
        }
    }
    
    /**
     * Check if engine is initialized
     */
    fun isReady(): Boolean = isInitialized
    
    /**
     * Clean up resources
     */
    fun cleanup() {
        try {
            encoderSession?.close()
            decoderSession?.close()
            ortEnvironment?.close()
            
            encoderSession = null
            decoderSession = null
            ortEnvironment = null
            isInitialized = false
            
            Log.i(TAG, "Cleaned up ONNX Runtime resources")
        } catch (e: Exception) {
            Log.e(TAG, "Error during cleanup", e)
        }
    }
}
