# IndicTrans2 Offline Translation - Quick Start Guide

## Setup

### 1. Export Models (One-time setup)

```bash
cd ml-export

# Install Python dependencies
pip install torch transformers onnx onnxruntime sentencepiece

# Export and quantize models
python export_indictrans2.py --validate
python quantize_models.py --test-accuracy
python extract_tokenizer.py
```

### 2. Copy Models to Android Assets

```bash
# Create assets directory
mkdir -p android/app/src/main/assets/models

# Copy quantized models and tokenizer files
cp ml-export/models/encoder_int8.onnx android/app/src/main/assets/models/
cp ml-export/models/decoder_int8.onnx android/app/src/main/assets/models/
cp ml-export/models/vocab.json android/app/src/main/assets/models/
cp ml-export/models/special_tokens.json android/app/src/main/assets/models/
```

### 3. Install Dependencies

```bash
cd android
./gradlew clean build
```

## Usage

### Basic Translation

```typescript
import TranslationService from './TranslationService';

// Translate Hindi to English
const result = await TranslationService.translate('नमस्ते', 'hin');
console.log(result); // "Hello"
```

### Integration with ASR

```typescript
// After getting transcription from ASR
const hindiTranscription = await TranscriptionService.transcribe(
  audioChunk,
  'hindi',
);

// Translate to English
const englishTranslation = await TranslationService.translate(
  hindiTranscription,
  'hin',
);
```

### Warm-up for Faster Performance

```typescript
// In your App.tsx or main component
useEffect(() => {
  // Warm up translation system on app start
  TranslationService.warmup()
    .then(() => console.log('Translation ready!'))
    .catch(err => console.error('Warmup failed:', err));
}, []);
```

## Supported Languages

| Code | Language  | Example Input | Example Output |
| ---- | --------- | ------------- | -------------- |
| hin  | Hindi     | नमस्ते दुनिया | Hello world    |
| mar  | Marathi   | नमस्कार       | Greetings      |
| tam  | Tamil     | வணக்கம்       | Hello          |
| tel  | Telugu    | నమస్కారం      | Hello          |
| ben  | Bengali   | নমস্কার       | Greetings      |
| guj  | Gujarati  | નમસ્તે        | Hello          |
| kan  | Kannada   | ನಮಸ್ಕಾರ       | Greetings      |
| mal  | Malayalam | നമസ്കാരം      | Hello          |

## Example Integration

### Complete Translation Flow

```typescript
import React, { useState, useEffect } from 'react';
import { View, TextInput, Button, Text, ActivityIndicator } from 'react-native';
import TranslationService, {
  SupportedLanguage,
  LANGUAGE_NAMES,
} from './TranslationService';

export function TranslationDemo() {
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [selectedLang, setSelectedLang] = useState<SupportedLanguage>('hin');
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);

  // Warm up on mount
  useEffect(() => {
    TranslationService.warmup()
      .then(() => setReady(true))
      .catch(err => console.error(err));
  }, []);

  const handleTranslate = async () => {
    if (!inputText.trim()) return;

    setLoading(true);
    try {
      const result = await TranslationService.translate(
        inputText,
        selectedLang,
      );
      setOutputText(result);
    } catch (error) {
      console.error('Translation failed:', error);
      setOutputText('Translation failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={{ padding: 20 }}>
      <Text>Translate from {LANGUAGE_NAMES[selectedLang]} to English</Text>

      <TextInput
        value={inputText}
        onChangeText={setInputText}
        placeholder="Enter text in Indic language"
        multiline
        style={{ borderWidth: 1, padding: 10, marginVertical: 10 }}
      />

      <Button
        title={ready ? 'Translate' : 'Loading...'}
        onPress={handleTranslate}
        disabled={loading || !ready}
      />

      {loading && <ActivityIndicator />}

      {outputText && (
        <Text style={{ marginTop: 20, fontSize: 16 }}>
          English: {outputText}
        </Text>
      )}
    </View>
  );
}
```

## Performance Tips

1. **Warm-up early**: Call `warmup()` on app start, not when user opens translation screen
2. **Batch translations**: If translating multiple texts, wait for warmup once, then translate all
3. **Keep text short**: Longer inputs (>50 words) may take 5+ seconds
4. **Monitor memory**: Translation uses ~200MB RAM, ensure device has sufficient memory

## Troubleshooting

### Models not found error

**Error**: `Failed to load model from assets`

**Solution**:

```bash
# Verify models exist
ls -lh android/app/src/main/assets/models/

# Should show:
# encoder_int8.onnx (~50-70 MB)
# decoder_int8.onnx (~50-70 MB)
# vocab.json
# special_tokens.json
```

### Translation is too slow

**Symptoms**: Takes >10 seconds for short text

**Solutions**:

- Ensure models are quantized (INT8, not FP32)
- Check device CPU - translation requires decent processor
- Verify warmup completed successfully
- Test on physical device (emulator is slower)

### Out of memory crashes

**Symptoms**: App crashes during translation

**Solutions**:

- Close background apps to free RAM
- Test on device with ≥3GB RAM
- Avoid translating very long texts (>200 words)

### Translation quality is poor

**Symptoms**: Nonsensical or word-by-word output

**Notes**:

- Uses heuristic SentencePiece tokenizer with full vocabulary (128k tokens) for improved accuracy
- IndicTrans2 works best with complete sentences
- Some language-specific idioms may not translate well

## Next Steps

After implementing basic translation:

1. **Integrate with existing ASR**: Connect transcription output to translation input
2. **Add UI**: Create user-facing translation interface
3. **Test thoroughly**: Try various inputs in all supported languages
4. **Optimize**: Profile memory and CPU usage on target devices
5. **Production**: Consider implementing full SentencePiece tokenizer for better quality

## Reference

- [Implementation Details](./TRANSLATION_IMPLEMENTATION.md)
- [Model Export Guide](./ml-export/README.md)
- [IndicTrans2 Paper](https://arxiv.org/abs/2305.16307)
- [Hugging Face Model](https://huggingface.co/ai4bharat/indictrans2-indic-en-dist-200M)
