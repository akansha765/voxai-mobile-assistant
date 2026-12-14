import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ChatBubble } from './src/components/ChatBubble';
import { MicButton } from './src/components/MicButton';
import { SettingsModal } from './src/components/SettingsModal';
import { TopBar } from './src/components/TopBar';
import { DEFAULT_SERVER_URL } from './src/config';
import { useVoiceAssistant } from './src/hooks/useVoiceAssistant';
import { colors, radius } from './src/theme';

function VoiceScreen() {
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const listRef = useRef<FlatList>(null);
  const { state, metering, startListening, stopListening, sendText, interrupt, reset } = useVoiceAssistant(serverUrl);

  useEffect(() => {
    if (state.items.length) listRef.current?.scrollToEnd({ animated: true });
  }, [state.items]);

  const connected = state.connection === 'open';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar style="light" />
      <TopBar
        connection={state.connection}
        status={state.status}
        model={state.providers?.llm}
        onReset={reset}
        onSettings={() => setSettingsOpen(true)}
      />

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          ref={listRef}
          style={styles.flex}
          contentContainerStyle={styles.list}
          data={state.items}
          keyExtractor={(i) => i.id}
          renderItem={({ item }) => <ChatBubble item={item} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Hold the mic and ask anything</Text>
              <Text style={styles.emptyText}>
                Answers stream back as text and speech, sentence by sentence. Tap while it speaks to interrupt.
              </Text>
            </View>
          }
        />

        {state.speakingText ? (
          <Text style={styles.caption} numberOfLines={2}>
            “{state.speakingText}”
          </Text>
        ) : null}
        {state.error ? <Text style={styles.error}>{state.error}</Text> : null}

        <MicButton
          status={state.status}
          metering={metering}
          disabled={!connected}
          onPressIn={startListening}
          onPressOut={stopListening}
          onInterrupt={interrupt}
        />

        <View style={styles.inputRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="…or type a message"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            returnKeyType="send"
            onSubmitEditing={() => {
              void sendText(draft);
              setDraft('');
            }}
          />
          <Pressable
            disabled={!connected || !draft.trim()}
            onPress={() => {
              void sendText(draft);
              setDraft('');
            }}
            style={[styles.send, (!connected || !draft.trim()) && { opacity: 0.4 }]}
          >
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <SettingsModal
        key={serverUrl}
        visible={settingsOpen}
        serverUrl={serverUrl}
        providers={state.providers}
        onClose={() => setSettingsOpen(false)}
        onSave={(url) => {
          setServerUrl(url);
          setSettingsOpen(false);
        }}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <VoiceScreen />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  list: { paddingHorizontal: 16, paddingBottom: 12, flexGrow: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36, paddingTop: 80 },
  emptyTitle: { color: colors.text, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  emptyText: { color: colors.textMuted, fontSize: 14, textAlign: 'center', marginTop: 10, lineHeight: 20 },
  caption: { color: colors.speaking, textAlign: 'center', paddingHorizontal: 28, fontSize: 14, fontStyle: 'italic' },
  error: { color: colors.listening, textAlign: 'center', paddingHorizontal: 24, marginTop: 6 },
  inputRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 10, paddingTop: 4 },
  input: {
    flex: 1,
    color: colors.text,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
  },
  send: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 18, justifyContent: 'center' },
  sendText: { color: colors.text, fontWeight: '700' },
});
