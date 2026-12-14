import Anthropic from '@anthropic-ai/sdk';
import type { LlmProvider, LlmStreamRequest } from './types.js';

export class AnthropicLlm implements LlmProvider {
  readonly name = 'anthropic-llm';
  constructor(
    private readonly client: Anthropic,
    private readonly model: string,
    private readonly maxTokens = 1024,
  ) {}

  async *stream(req: LlmStreamRequest): AsyncIterable<string> {
    const stream = await this.client.messages.create(
      {
        model: this.model,
        max_tokens: this.maxTokens,
        system: req.system,
        messages: req.messages,
        stream: true,
      },
      { signal: req.signal },
    );
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield event.delta.text;
      }
    }
  }
}
