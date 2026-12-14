import type { ChatMessage } from '../providers/types.js';

/** Rolling chat history, trimmed to the last N user/assistant turns. */
export class Conversation {
  private messages: ChatMessage[] = [];

  constructor(private readonly maxTurns: number) {}

  addUser(content: string): void {
    this.messages.push({ role: 'user', content });
    this.trim();
  }

  addAssistant(content: string): void {
    if (!content.trim()) return;
    this.messages.push({ role: 'assistant', content });
    this.trim();
  }

  /** Removes a trailing user message whose answer was cancelled before any text arrived. */
  dropDanglingUser(): void {
    if (this.messages.at(-1)?.role === 'user') this.messages.pop();
  }

  history(): ChatMessage[] {
    return [...this.messages];
  }

  reset(): void {
    this.messages = [];
  }

  private trim(): void {
    const max = this.maxTurns * 2;
    if (this.messages.length > max) this.messages = this.messages.slice(-max);
    // Both providers expect the conversation to start with a user message.
    while (this.messages[0]?.role === 'assistant') this.messages.shift();
  }
}
