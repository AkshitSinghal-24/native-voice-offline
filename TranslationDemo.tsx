import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  SafeAreaView,
  Alert,
} from 'react-native';
import TranslationService, {
  SupportedLanguage,
  LANGUAGE_NAMES,
} from './TranslationService';

const SAMPLE_TEXTS: Record<SupportedLanguage, string> = {
  hin: 'नमस्ते दुनिया',
  tam: 'வணக்கம் உலகம்',
  tel: 'హలో ప్రపంచం',
  mar: 'नमस्कार जग',
  ben: 'নমস্কার বিশ্ব',
  guj: 'નમસ્તે વિશ્વ',
  kan: 'ನಮಸ್ಕಾರ ಪ್ರಪಂಚ',
  mal: 'ഹലോ ലോകം',
  ori: 'ନମସ୍କାର ବିଶ୍ବ',
  pan: 'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ਦੁਨੀਆਂ',
  asm: 'নমস্কাৰ পৃথিৱী',
  san: 'नमस्ते जगत्',
};

export default function TranslationDemo() {
  const [selectedLang, setSelectedLang] = useState<SupportedLanguage>('hin');
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [warmedUp, setWarmedUp] = useState(false);
  const [warmingUp, setWarmingUp] = useState(false);

  useEffect(() => {
    // Auto-select sample text when language changes
    setInputText(SAMPLE_TEXTS[selectedLang]);
  }, [selectedLang]);

  const handleWarmup = async () => {
    setWarmingUp(true);
    try {
      await TranslationService.warmup();
      setWarmedUp(true);
      console.log('Translation system is ready!');
    } catch (error) {
      console.error('Warmup failed:', error);
      Alert.alert(
        'Warmup failed',
        `${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    } finally {
      setWarmingUp(false);
    }
  };

  const handleTranslate = async () => {
    if (!inputText.trim()) {
      Alert.alert('Empty Input', 'Please enter some text');
      return;
    }

    setLoading(true);
    setOutputText('');
    try {
      const result = await TranslationService.translate(
        inputText,
        selectedLang,
      );
      setOutputText(result);
    } catch (error) {
      console.error('Translation failed:', error);
      setOutputText(
        `Error: ${
          error instanceof Error ? error.message : 'Translation failed'
        }`,
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView style={styles.scrollView}>
        <Text style={styles.title}>IndicTrans2 Translation</Text>
        <Text style={styles.subtitle}>Offline Indic → English</Text>

        {/* Warmup Section */}
        {!warmedUp && (
          <View style={styles.warmupCard}>
            <Text style={styles.warmupTitle}>⚡ First-time Setup</Text>
            <Text style={styles.warmupText}>
              Models need to be loaded into memory (takes 2-5 seconds)
            </Text>
            <TouchableOpacity
              style={styles.warmupButton}
              onPress={handleWarmup}
              disabled={warmingUp}
            >
              {warmingUp ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.warmupButtonText}>Load Models</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {warmedUp && (
          <>
            {/* Language Selector */}
            <View style={styles.card}>
              <Text style={styles.label}>Source Language</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.langScroll}
              >
                {Object.keys(LANGUAGE_NAMES).map(lang => (
                  <TouchableOpacity
                    key={lang}
                    style={[
                      styles.langButton,
                      selectedLang === lang && styles.langButtonActive,
                    ]}
                    onPress={() => setSelectedLang(lang as SupportedLanguage)}
                  >
                    <Text
                      style={[
                        styles.langButtonText,
                        selectedLang === lang && styles.langButtonTextActive,
                      ]}
                    >
                      {LANGUAGE_NAMES[lang as SupportedLanguage]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            {/* Input */}
            <View style={styles.card}>
              <Text style={styles.label}>
                {LANGUAGE_NAMES[selectedLang]} Text
              </Text>
              <TextInput
                style={styles.input}
                value={inputText}
                onChangeText={setInputText}
                placeholder={`Enter text in ${LANGUAGE_NAMES[selectedLang]}...`}
                multiline
                numberOfLines={4}
              />
            </View>

            {/* Translate Button */}
            <TouchableOpacity
              style={styles.translateButton}
              onPress={handleTranslate}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.translateButtonText}>
                  Translate to English
                </Text>
              )}
            </TouchableOpacity>

            {/* Output */}
            {outputText && (
              <View style={styles.card}>
                <Text style={styles.label}>English Translation</Text>
                <View style={styles.output}>
                  <Text style={styles.outputText}>{outputText}</Text>
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0b0b0f',
  },
  scrollView: {
    flex: 1,
    padding: 20,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#fff',
    textAlign: 'center',
    marginTop: 10,
  },
  subtitle: {
    fontSize: 14,
    color: '#9ca3af',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 24,
  },
  warmupCard: {
    backgroundColor: '#15151c',
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
    borderWidth: 2,
    borderColor: '#6366f1',
  },
  warmupTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 8,
  },
  warmupText: {
    fontSize: 14,
    color: '#9ca3af',
    marginBottom: 16,
  },
  warmupButton: {
    backgroundColor: '#6366f1',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  warmupButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#15151c',
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 12,
  },
  langScroll: {
    maxHeight: 120,
  },
  langButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#1c1c25',
    marginRight: 8,
    marginBottom: 8,
  },
  langButtonActive: {
    backgroundColor: '#6366f1',
  },
  langButtonText: {
    color: '#9ca3af',
    fontSize: 14,
    fontWeight: '500',
  },
  langButtonTextActive: {
    color: '#fff',
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#1c1c25',
    borderRadius: 12,
    padding: 12,
    color: '#fff',
    fontSize: 16,
    minHeight: 100,
    textAlignVertical: 'top',
  },
  translateButton: {
    backgroundColor: '#22c55e',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 16,
  },
  translateButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  output: {
    backgroundColor: '#1c1c25',
    borderRadius: 12,
    padding: 16,
    minHeight: 80,
  },
  outputText: {
    color: '#fff',
    fontSize: 16,
    lineHeight: 24,
  },
});
