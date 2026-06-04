export interface LlmRequest {
  system: string;
  user: string;
  maxTokens?: number;
}

export interface LlmAdapter {
  readonly name: string;
  readonly model: string;
  complete(req: LlmRequest): Promise<string>;
}
