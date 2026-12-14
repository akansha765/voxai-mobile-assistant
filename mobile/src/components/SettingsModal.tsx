import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, radius } from '../theme';

interface Props {
  visible: boolean;
  serverUrl: string;
  providers?: { llm: string; stt: string; tts: string };
  onSave: (url: string) => void;
  onClose: () => void;
}

export function SettingsModal({ visible, serverUrl, providers, onSave, onClose }: Props) {
  const [url, setUrl] = useState(serverUrl);
  const valid = /^wss?:\/\/.+/.test(url.trim());

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Settings</Text>
          <Text style={styles.label}>Server WebSocket URL</Text>
          <TextInput
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="ws://192.168.1.20:8787/v1/stream"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
          />
          {!valid ? <Text style={styles.error}>Must start with ws:// or wss://</Text> : null}
          {providers ? (
            <Text style={styles.info}>
              Model: {providers.llm}
              {'\n'}Speech-to-text: {providers.stt}
              {'\n'}Voice: {providers.tts}
            </Text>
          ) : null}
          <View style={styles.row}>
            <Pressable onPress={onClose} style={[styles.btn, styles.secondary]}>
              <Text style={styles.btnText}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={!valid}
              onPress={() => onSave(url.trim())}
              style={[styles.btn, styles.primary, !valid && { opacity: 0.4 }]}
            >
              <Text style={styles.btnText}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    backgroundColor: colors.surface,
    padding: 22,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    gap: 10,
  },
  title: { color: colors.text, fontSize: 20, fontWeight: '700', marginBottom: 6 },
  label: { color: colors.textMuted, fontSize: 13 },
  input: {
    color: colors.text,
    backgroundColor: colors.bg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: 12,
    fontSize: 15,
  },
  error: { color: colors.listening, fontSize: 12 },
  info: { color: colors.textMuted, fontSize: 13, lineHeight: 20, marginTop: 6 },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: { flex: 1, paddingVertical: 13, borderRadius: radius.sm, alignItems: 'center' },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.surfaceAlt },
  btnText: { color: colors.text, fontWeight: '700' },
});
