export interface OllamaChatOptions {
  prompt: string;
  schema: Record<string, unknown>;
  temperature?: number;
}
