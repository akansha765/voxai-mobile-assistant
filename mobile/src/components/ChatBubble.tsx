import { StyleSheet, Text, View } from 'react-native';
import type { ChatItem } from '../lib/assistantReducer';
import { formatMs } from '../lib/audioLevel';
import { colors, radius } from '../theme';

export function ChatBubble({ item }: { item: ChatItem }) {
  const isUser = item.role === 'user';
  return (
    <View style={[styles.row, isUser ? styles.rowUser : styles.rowAssistant]}>
      <View style={[styles.bubble, isUser ? styles.user : styles.assistant]}>
        <Text style={styles.text}>
          {item.text}
          {item.streaming ? <Text style={styles.cursor}> ▍</Text> : null}
        </Text>
        {item.interrupted ? <Text style={styles.meta}>Interrupted</Text> : null}
        {item.latency ? (
          <Text style={styles.meta} accessibilityLabel="Latency">
            first word {formatMs(item.latency.firstTokenMs)} · first audio {formatMs(item.latency.firstAudioMs)}
            {item.latency.sttMs ? ` · speech-to-text ${formatMs(item.latency.sttMs)}` : ''}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginVertical: 5 },
  rowUser: { justifyContent: 'flex-end' },
  rowAssistant: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '84%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.md },
  user: { backgroundColor: colors.accent, borderBottomRightRadius: 4 },
  assistant: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  text: { color: colors.text, fontSize: 16, lineHeight: 22 },
  cursor: { color: colors.accent },
  meta: { color: colors.textMuted, fontSize: 11, marginTop: 6 },
});
