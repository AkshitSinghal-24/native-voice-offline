package com.awesomeproject3

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader

/**
 * IndicTrans2 Tokenizer using SentencePiece models
 * 
 * Loads and uses the actual SentencePiece models from IndicTrans2
 * for proper tokenization of Indic languages.
 */
class IndicTransSentencePieceTokenizer(private val context: Context) {
    
    companion object {
        private const val TAG = "IndicTransSPTokenizer"
        private const val SRC_MODEL_FILE = "models/model.SRC"
        private const val TGT_MODEL_FILE = "models/model.TGT"
        private const val SPECIAL_TOKENS_FILE = "models/special_tokens.json"
        
        init {
            try {
                System.loadLibrary("sentencepiece")
                System.loadLibrary("sentencepiece_jni")
            } catch (e: UnsatisfiedLinkError) {
                Log.e(TAG, "Failed to load SentencePiece native libraries", e)
            }
        }
    }
    
    private var srcProcessor: SentencePieceProcessor? = null
    private var tgtProcessor: SentencePieceProcessor? = null
    
    // Special tokens
    private var bosTokenId: Long = 0
    private var eosTokenId: Long = 2
    private var unkTokenId: Long = 3
    private var padTokenId: Long = 1
    
    // Language-specific tokens  
    private val langToTokenId = mutableMapOf<String, Long>()
    private var targetLangTokenId: Long = 4
    
    init {
        loadSentencePieceModels()
        loadSpecialTokens()
    }
    
    /**
     * Load SentencePiece models from assets
     */
    private fun loadSentencePieceModels() {
        try {
            // Copy models to cache for SentencePiece to load
            val srcModelFile = copyAssetToCache(SRC_MODEL_FILE)
            val tgtModelFile = copyAssetToCache(TGT_MODEL_FILE)
            
            // Load SentencePiece processors
            srcProcessor = SentencePieceProcessor()
            srcProcessor?.load(srcModelFile.absolutePath)
            
            tgtProcessor = SentencePieceProcessor()
            tgtProcessor?.load(tgtModelFile.absolutePath)
            
            Log.i(TAG, "Loaded SentencePiece models successfully")
            Log.i(TAG, "  SRC vocab size: ${srcProcessor?.getPieceSize()}")
            Log.i(TAG, "  TGT vocab size: ${tgtProcessor?.getPieceSize()}")
            
        } catch (e: Exception) {
            Log.e(TAG, "Error loading SentencePiece models", e)
            throw RuntimeException("Failed to load SentencePiece models: ${e.message}")
        }
    }
    
    /**
     * Copy asset file to cache directory
     */
    private fun copyAssetToCache(assetPath: String): File {
        val fileName = assetPath.substringAfterLast("/")
        val cacheFile = File(context.cacheDir, fileName)
        
        if (!cacheFile.exists()) {
            context.assets.open(assetPath).use { input ->
                cacheFile.outputStream().use { output ->
                    input.copyTo(output)
                }
            }
        }
        
        return cacheFile
    }
    
    /**
     * Load special tokens from JSON file
     */
    private fun loadSpecialTokens() {
        try {
            val inputStream = context.assets.open(SPECIAL_TOKENS_FILE)
            val reader = BufferedReader(InputStreamReader(inputStream))
            val tokensJson = reader.readText()
            reader.close()
            
            val tokensObject = JSONObject(tokensJson)
            
            // Load basic special tokens
            bosTokenId = tokensObject.optLong("bos_token_id", 0)
            eosTokenId = tokensObject.optLong("eos_token_id", 2)
            unkTokenId = tokensObject.optLong("unk_token_id", 3)
            padTokenId = tokensObject.optLong("pad_token_id", 1)
            
            // Load target language token
            targetLangTokenId = 4  // eng_Latn
            
            // Load source language tokens
            val sourceLangs = tokensObject.getJSONObject("source_languages")
            val langKeys = sourceLangs.keys()
            
            while (langKeys.hasNext()) {
                val langCode = langKeys.next()
                val langInfo = sourceLangs.getJSONObject(langCode)
                val tokenId = langInfo.getLong("token_id")
                langToTokenId[langCode] = tokenId
            }
            
            Log.i(TAG, "Loaded special tokens")
            Log.i(TAG, "  Supported languages: ${langToTokenId.keys}")
            
        } catch (e: Exception) {
            Log.e(TAG, "Error loading special tokens", e)
            throw RuntimeException("Failed to load special tokens: ${e.message}")
        }
    }
    
    /**
     * Encode text using SentencePiece
     */
    fun encode(text: String, sourceLang: String): LongArray {
        val srcLangTokenId = langToTokenId[sourceLang]
            ?: throw IllegalArgumentException("Unsupported language: $sourceLang")
        
        val processor = srcProcessor ?: throw IllegalStateException("SRC processor not loaded")
        
        // Encode with SentencePiece
        val pieces = processor.encode(text)
        
        // Build token sequence: [src_lang, ...tokens..., tgt_lang]
        val tokens = mutableListOf<Long>()
        tokens.add(srcLangTokenId)
        
        for (piece in pieces) {
            tokens.add(piece.id.toLong())
        }
        
        tokens.add(targetLangTokenId)
        
        Log.d(TAG, "Encoded '$text' to ${tokens.size} tokens")
        return tokens.toLongArray()
    }
    
    /**
     * Decode tokens using SentencePiece
     */
    fun decode(tokens: LongArray): String {
        val processor = tgtProcessor ?: throw IllegalStateException("TGT processor not loaded")
        
        // Filter out special tokens
        val filteredTokens = tokens.filter { tokenId ->
            tokenId != bosTokenId && tokenId != eosTokenId && 
            tokenId != padTokenId && tokenId != targetLangTokenId &&
            !langToTokenId.values.contains(tokenId)
        }
        
        // Convert to int array for SentencePiece
        val intTokens = filteredTokens.map { it.toInt() }.toIntArray()
        
        // Decode with SentencePiece
        val text = processor.decode(intTokens)
        
        return text.trim()
    }
    
    fun getBosTokenId(): Long = bosTokenId
    fun getEosTokenId(): Long = eosTokenId
    fun getPadTokenId(): Long = padTokenId
    fun getTargetLangTokenId(): Long = targetLangTokenId
    fun getSupportedLanguages(): List<String> = langToTokenId.keys.toList()
}

/**
 * Placeholder for SentencePiece JNI wrapper
 * This will be replaced with actual SentencePiece library
 */
class SentencePieceProcessor {
    external fun load(modelPath: String): Boolean
    external fun getPieceSize(): Int
    external fun encode(text: String): Array<SentencePiecePiece>
    external fun decode(tokens: IntArray): String
}

data class SentencePiecePiece(
    val id: Int,
    val piece: String
)
