import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AssistantStatus } from '../lib/assistantReducer';
import type { ConnectionState } from '../lib/VoxClient';
import { colors, radius } from '../theme';

const CONNECTION: Record<ConnectionState, { label: string; color: string }> = {
  idle: { label: 'Offline', color: colors.textMuted },
  connecting: { label: 'Connecting…', color: colors.warning },
  reconnecting: { label: 'Reconnecting…', color: colors.warning },
  open: { label: 'Connected', color: colors.speaking },
  closed: { label: 'Disconnected', color: colors.listening },
};

const STATUS: Record<AssistantStatus, string> = {
  idle: 'Ready',
  listening: 'Listening',
  transcribing: 'Transcribing',
  thinking: 'Thinking',
  speaking: 'Speaking',
};

interface Props {
  connection: ConnectionState;
  status: AssistantStatus;
  model?: string;
  onReset: () => void;
  onSettings: () => void;
}

export function TopBar({ connection, status, model, onReset, onSettings }: Props) {
  const c = CONNECTION[connection];
  return (
    <View style={styles.bar}>
      <View>
        <Text style={styles.title}>VoxAI</Text>
        <View style={styles.pillRow}>
          <View style={[styles.dot, { backgroundColor: c.color }]} />
          <Text style={styles.sub}>
            {c.label}
            {connection === 'open' ? ` · ${STATUS[status]}` : ''}
            {model ? ` · ${model}` : ''}
          </Text>
        </View>
      </View>
      <View style={styles.actions}>
        <Pressable onPress={onReset} style={styles.action} accessibilityLabel="New conversation">
          <Text style={styles.actionText}>New</Text>
        </Pressable>
        <Pressable onPress={onSettings} style={styles.action} accessibilityLabel="Settings">
          <Text style={styles.actionText}>⚙︎</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 12 },
  title: { color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: 0.5 },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sub: { color: colors.textMuted, fontSize: 12 },
  actions: { flexDirection: 'row', gap: 8 },
  action: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionText: { color: colors.text, fontSize: 13, fontWeight: '600' },
});
