import { LlmAdapter, LlmRequest } from './types.js';

interface AnthropicResponse {
  content: { type: string; text?: string }[];
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number };
  error?: { type: string; message: string };
}

export class AnthropicAdapter implements LlmAdapter {
  readonly name = 'anthropic';
  constructor(
    readonly model: string,
    private readonly apiKey: string,
  ) {}

  async complete(req: LlmRequest): Promise<string> {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: req.maxTokens ?? 16384,
        system: req.system,
        messages: [{ role: 'user', content: req.user }],
      }),
    });

    const body = (await res.json()) as AnthropicResponse;
    if (!res.ok) {
      throw new Error(
        `Anthropic API ${res.status}: ${body.error?.message ?? JSON.stringify(body)}`,
      );
    }
    const text = body.content
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('');
    if (!text) throw new Error('Anthropic returned no text content.');
    return text;
  }
}
