import { LlmAdapter, LlmRequest } from './types.js';

interface OpenAIResponse {
  choices: { message: { content: string | null } }[];
  usage: { prompt_tokens: number; completion_tokens: number };
  error?: { message: string };
}

export class OpenAIAdapter implements LlmAdapter {
  readonly name = 'openai';
  constructor(
    readonly model: string,
    private readonly apiKey: string,
  ) {}

  async complete(req: LlmRequest): Promise<string> {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: req.maxTokens ?? 16384,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content: req.user },
        ],
      }),
    });

    const body = (await res.json()) as OpenAIResponse;
    if (!res.ok) {
      throw new Error(`OpenAI API ${res.status}: ${body.error?.message ?? JSON.stringify(body)}`);
    }
    const text = body.choices[0]?.message?.content ?? '';
    if (!text) throw new Error('OpenAI returned no text content.');
    return text;
  }
}
