package com.awesomeproject3

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader

/**
 * IndicTrans2 Tokenizer (Kotlin Implementation)
 * 
 * Implements a heuristic-based SentencePiece tokenizer using the full vocabulary.
 * This avoids the need for native libraries while providing better accuracy than
 * character-level tokenization.
 */
class IndicTransTokenizer(private val context: Context) {
    
    companion object {
        private const val TAG = "IndicTransTokenizer"
        private const val SPECIAL_TOKENS_FILE = "models/special_tokens.json"
        
        // Full vocabulary files
        private const val SRC_DICT_FILE = "models/dict.SRC.json"
        private const val TGT_DICT_FILE = "models/dict.TGT.json"
        
        // SentencePiece special character (Lower One Eighth Block)
        private const val SP_SPACE = "\u2581"
    }
    
    // Vocabulary maps
    private val srcTokenToId = mutableMapOf<String, Long>()
    private val tgtIdToToken = mutableMapOf<Long, String>()
    
    // Special tokens
    private var bosTokenId: Long = 0
    private var eosTokenId: Long = 2
    private var unkTokenId: Long = 3
    private var padTokenId: Long = 1
    
    // Language mappings
    private val langToTokenId = mutableMapOf<String, Long>()
    private var targetLangTokenId: Long = 4
    
    init {
        loadVocabularies()
        loadSpecialTokens()
    }
    
    private fun loadVocabularies() {
        try {
            Log.i(TAG, "Loading vocabularies...")
            val startTime = System.currentTimeMillis()
            
            // Load Source Vocabulary
            val srcInputStream = context.assets.open(SRC_DICT_FILE)
            val srcReader = BufferedReader(InputStreamReader(srcInputStream))
            val srcJson = srcReader.readText()
            srcReader.close()
            
            val srcDict = JSONObject(srcJson)
            val srcKeys = srcDict.keys()
            while (srcKeys.hasNext()) {
                val token = srcKeys.next()
                val id = srcDict.getLong(token)
                srcTokenToId[token] = id
            }
            
            // Load Target Vocabulary (for decoding)
            val tgtInputStream = context.assets.open(TGT_DICT_FILE)
            val tgtReader = BufferedReader(InputStreamReader(tgtInputStream))
            val tgtJson = tgtReader.readText()
            tgtReader.close()
            
            val tgtDict = JSONObject(tgtJson)
            val tgtKeys = tgtDict.keys()
            while (tgtKeys.hasNext()) {
                val token = tgtKeys.next()
                val id = tgtDict.getLong(token)
                // We mainly need ID -> Token for decoding
                tgtIdToToken[id] = token
            }
            
            val duration = System.currentTimeMillis() - startTime
            Log.i(TAG, "Loaded vocabularies in ${duration}ms (SRC: ${srcTokenToId.size}, TGT: ${tgtIdToToken.size})")
            
        } catch (e: Exception) {
            Log.e(TAG, "Error loading vocabularies", e)
            throw RuntimeException("Failed to load vocabularies: ${e.message}")
        }
    }
    
    private fun loadSpecialTokens() {
        try {
            val inputStream = context.assets.open(SPECIAL_TOKENS_FILE)
            val reader = BufferedReader(InputStreamReader(inputStream))
            val tokensJson = reader.readText()
            reader.close()
            
            val tokensObject = JSONObject(tokensJson)
            
            // Load special tokens
            bosTokenId = tokensObject.optLong("bos_token_id", 0)
            eosTokenId = tokensObject.optLong("eos_token_id", 2)
            unkTokenId = tokensObject.optLong("unk_token_id", 3)
            padTokenId = tokensObject.optLong("pad_token_id", 1)
            
            // Load target language token (always English)
            targetLangTokenId = 4 // eng_Latn
            
            // Load source language tokens
            val sourceLangs = tokensObject.getJSONObject("source_languages")
            val langKeys = sourceLangs.keys()
            
            while (langKeys.hasNext()) {
                val langCode = langKeys.next()
                val langInfo = sourceLangs.getJSONObject(langCode)
                val langToken = langInfo.getString("token")
                
                // Try to find ID in loaded vocab, or use token_id from special_tokens
                // Note: special_tokens.json IDs generated earlier are correct
                val tokenId = langInfo.optLong("token_id", -1)
                
                if (tokenId != -1L) {
                    langToTokenId[langCode] = tokenId
                } else {
                    // Fallback to vocab lookup
                    val vocabId = srcTokenToId[langToken]
                    if (vocabId != null) {
                        langToTokenId[langCode] = vocabId
                    }
                }
            }
            
            Log.i(TAG, "Loaded special tokens. Support languages: ${langToTokenId.keys}")
            
        } catch (e: Exception) {
            Log.e(TAG, "Error loading special tokens", e)
            throw RuntimeException("Failed to load special tokens: ${e.message}")
        }
    }
    
    /**
     * Encode text to token IDs
     * Using heuristic WordPiece-like matching with SentencePiece prefix
     * 
     * IndicTrans2 Input Format: [src_lang, tgt_lang, tokens..., eos]
     */
    fun encode(text: String, sourceLang: String): LongArray {
        val srcLangTokenId = langToTokenId[sourceLang]
            ?: throw IllegalArgumentException("Unsupported language: $sourceLang")
            
        val tokens = mutableListOf<Long>()
        
        // Add source language token
        tokens.add(srcLangTokenId)
        
        // Add target language token (always English for this app)
        // IndicTrans2 requires [src, tgt, text...]
        tokens.add(targetLangTokenId)
        
        // Unified Script: Convert Indic scripts to Devanagari
        // The distilled model shares vocabulary across scripts via Devanagari mapping
        val unifiedText = unifyScript(text)
        
        // Simple tokenization: split by spaces
        val words = unifiedText.trim().split(Regex("\\s+"))
        
        for (word in words) {
            if (word.isEmpty()) continue
            
            // 1. Try with SentencePiece space prefix (standard for start of word)
            val spWord = SP_SPACE + word
            if (srcTokenToId.containsKey(spWord)) {
                tokens.add(srcTokenToId[spWord]!!)
                continue
            }
            
            // 2. Try exact word (sometimes words exist without space prefix)
            if (srcTokenToId.containsKey(word)) {
                tokens.add(srcTokenToId[word]!!)
                continue
            }
            
            // 3. Fallback: try to match common suffixes/prefixes or chars
            var remaining = spWord
            var matched = false
            
            while (remaining.isNotEmpty()) {
                var foundPrefix = false
                // Greedy match: try longest possible prefix
                for (len in remaining.length downTo 1) {
                    val sub = remaining.substring(0, len)
                    if (srcTokenToId.containsKey(sub)) {
                        tokens.add(srcTokenToId[sub]!!)
                        remaining = remaining.substring(len)
                        foundPrefix = true
                        break
                    }
                }
                
                if (!foundPrefix) {
                    // fall back to UNK or skip
                    tokens.add(unkTokenId)
                    remaining = remaining.substring(1)
                }
            }
        }
        
        // Add EOS token at the end
        tokens.add(eosTokenId)
        
        return tokens.toLongArray()
    }
    
    /**
     * Convert Indic scripts to Devanagari (Script Unification)
     */
    private fun unifyScript(text: String): String {
        val sb = StringBuilder()
        for (char in text) {
            val code = char.code
            val unifiedChar = when (code) {
                // Tamil (0B80-0BFF) -> Offset 0280
                in 0x0B80..0x0BFF -> (code - 0x0280).toChar()
                // Telugu (0C00-0C7F) -> Offset 0300
                in 0x0C00..0x0C7F -> (code - 0x0300).toChar()
                // Kannada (0C80-0CFF) -> Offset 0380
                in 0x0C80..0x0CFF -> (code - 0x0380).toChar()
                // Malayalam (0D00-0D7F) -> Offset 0400
                in 0x0D00..0x0D7F -> (code - 0x0400).toChar()
                // Bengali/Assamese (0980-09FF) -> Offset 0080
                in 0x0980..0x09FF -> (code - 0x0080).toChar()
                // Gujarati (0A80-0AFF) -> Offset 0180
                in 0x0A80..0x0AFF -> (code - 0x0180).toChar()
                // Oriya (0B00-0B7F) -> Offset 0200
                in 0x0B00..0x0B7F -> (code - 0x0200).toChar()
                // Gurmukhi (0A00-0A7F) -> Offset 0100
                in 0x0A00..0x0A7F -> (code - 0x0100).toChar()
                else -> char
            }
            sb.append(unifiedChar)
        }
        return sb.toString()
    }
    
    /**
     * Decode token IDs back to text
     */
    fun decode(tokens: LongArray): String {
        val StringBuilder = StringBuilder()
        
        for (tokenId in tokens) {
            // Skip special tokens
            if (tokenId == bosTokenId || tokenId == eosTokenId || 
                tokenId == padTokenId || tokenId == targetLangTokenId ||
                langToTokenId.values.contains(tokenId)) {
                continue
            }
            
            val token = tgtIdToToken[tokenId] ?: ""
            if (token.isEmpty()) continue
            
            // Handle SentencePiece underscores (word boundaries)
            if (token.startsWith(SP_SPACE)) {
                StringBuilder.append(" ")
                StringBuilder.append(token.substring(1))
            } else {
                StringBuilder.append(token)
            }
        }
        
        return StringBuilder.toString().trim()
    }
    
    fun getBosTokenId(): Long = bosTokenId
    fun getEosTokenId(): Long = eosTokenId
    fun getPadTokenId(): Long = padTokenId
    fun getTargetLangTokenId(): Long = targetLangTokenId
    fun getSupportedLanguages(): List<String> = langToTokenId.keys.toList()
}
