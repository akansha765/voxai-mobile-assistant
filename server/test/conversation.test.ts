import { describe, expect, it } from 'vitest';
import { Conversation } from '../src/session/conversation.js';

describe('Conversation', () => {
  it('keeps only the last N turns and always starts with a user message', () => {
    const c = new Conversation(2);
    for (let i = 0; i < 5; i++) {
      c.addUser(`q${i}`);
      c.addAssistant(`a${i}`);
    }
    expect(c.history().map((m) => m.content)).toEqual(['q3', 'a3', 'q4', 'a4']);
    expect(c.history()[0]?.role).toBe('user');
  });

  it('drops a dangling user message after a cancelled turn', () => {
    const c = new Conversation(5);
    c.addUser('hello');
    c.dropDanglingUser();
    expect(c.history()).toEqual([]);
  });

  it('ignores empty assistant replies', () => {
    const c = new Conversation(5);
    c.addUser('hello');
    c.addAssistant('   ');
    expect(c.history()).toHaveLength(1);
  });
});
