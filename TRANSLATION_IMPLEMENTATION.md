# IndicTrans2 Offline Translation Implementation Details

This document describes the implementation of the offline translation system in the React Native application.

## Architecture

The system consists of three main layers:

1. **React Native JS Layer** (`TranslationService.ts`): Provides a clean Promise-based API for the UI.
2. **React Native Bridge** (`TranslationModule.kt`): Handles communication between JS and Native Android code.
3. **Core Logic (Kotlin)**:
   - `IndicTransTokenizer.kt`: Custom tokenizer implementation.
   - `OnnxInferenceEngine.kt`: Wraps ONNX Runtime for model inference.

```mermaid
graph TD
    UI[React Native UI] --> Service[TranslationService]
    Service --> Bridge[TranslationModule (Kotlin)]
    Bridge --> Tokenizer[IndicTransTokenizer]
    Bridge --> Inference[OnnxInferenceEngine]
    Tokenizer --> Vocab[JSON Vocabularies]
    Inference --> Models[ONNX INT8 Models]
```

## 1. Tokenization (`IndicTransTokenizer.kt`)

Since we cannot easily use the C++ SentencePiece library on Android without complex NDK setup, we implemented a **Heuristic SentencePiece Tokenizer** in pure Kotlin.

### How it works:

1. **Vocabulary Loading**: Loads `dict.SRC.json` (Source mapping) and `dict.TGT.json` (Target mapping).
2. **Encoding Strategy**:
   - **Script Unification**: Automatically maps characters from Indic scripts (Kannada, Tamil, Telugu, etc.) to Devanagari using Unicode offsets (e.g. `char - 0x380` for Kannada). This is required because the distilled model uses a unified Devanagari vocabulary to efficiently support 22+ languages.
   - Splits unified text into words.
   - Prepend `\u2581` (SentencePiece space marker) to each word.
   - Checks if the word exists in the vocabulary.
   - **Fallback**: If the full word isn't found, it uses a greedy maximum match strategy to decompose the word into subwords (prefixes) available in the vocabulary.
   - **Input Format**: Constructs the sequence `[src_lang, tgt_lang, tokens..., eos]`.
3. **Decoding Strategy**:
   - Mapping IDs back to tokens using `dict.TGT.json`.
   - Merges tokens handling the `\u2581` marker to reconstruct sentences.

## 2. Model Inference (`OnnxInferenceEngine.kt`)

We use `onnxruntime-android` to run the quantized models.

- **Encoder**: `encoder_int8.onnx` (Distilled 200M model).
  - Input: `input_ids` (Long), `attention_mask` (Long).
  - Output: `hidden_states`.
- **Decoder**: `decoder_int8.onnx` (Distilled 200M model).
  - Input: `input_ids` (Decoder input), `encoder_hidden_states`, `encoder_attention_mask`.
  - Output: `logits` (vocabulary probability distribution).

### Greedy Decoding

We implemented a custom greedy decoding loop in `TranslationModule.kt`:

1. Start with `EOS` token (ID 2).
2. Run Decoder step.
3. Pick token with highest probability (argmax).
4. Append to sequence.
5. Repeat until `EOS` generated or max length reached.

## 3. Data Flow

1. **Input**: "नमस्ते" (Hindi)
2. **Tokenization**:
   - `src_lang` (hin_Deva) -> 8
   - `tgt_lang` (eng_Latn) -> 4
   - "नमस्ते" -> 41881
   - `EOS` -> 2
   - IDs: `[8, 4, 41881, 2]`
3. **Encoder**: Processes IDs -> Hidden States.
4. **Decoder**:
   - Step 0 Input: `[2]` (EOS) -> Output `7926` ("Hello")
   - Step 1 Input: `[2, 7926]` -> Output `2` (EOS)
5. **Detokenization**: `[7926]` -> "Hello"

## 4. Performance

- **Initialization**: ~2000ms (Loading large models into RAM).
- **Inference**: ~100-300ms per sentence on modern Android devices.
- **Memory**: ~200-300MB RAM usage.

## Files

- `android/app/src/main/java/com/awesomeproject3/TranslationModule.kt`: Bridge & Orchestration.
- `android/app/src/main/java/com/awesomeproject3/IndicTransTokenizer.kt`: Tokenizer logic.
- `android/app/src/main/java/com/awesomeproject3/OnnxInferenceEngine.kt`: ONNX runtime wrapper.
- `TranslationService.ts`: TypeScript singleton service.
