import Anthropic from '@anthropic-ai/sdk';

/**
 * Dünne Hülle um die Claude API. Der API-Schlüssel bleibt auf dem Server
 * (Umgebungsvariable ANTHROPIC_API_KEY) und wird nie an den Browser geschickt.
 */
export class ClaudeClient {
  private client: Anthropic | null;
  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    this.client = apiKey ? new Anthropic({ apiKey }) : null;
  }

  get enabled() {
    return this.client !== null;
  }

  async text(system: string, prompt: string, maxTokens = 2000): Promise<string> {
    if (!this.client) throw new Error('KI ist nicht eingerichtet: ANTHROPIC_API_KEY fehlt auf dem Server.');
    const msg = await this.client.messages.create({
      model: this.model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: prompt }],
    });
    return msg.content
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('')
      .trim();
  }

  /** Fragt nach JSON und holt es robust aus der Antwort heraus */
  async json<T>(system: string, prompt: string, maxTokens = 4000): Promise<T> {
    const raw = await this.text(
      system + '\n\nAntworte ausschliesslich mit gültigem JSON, ohne Erklärtext und ohne Codeblock-Markierungen.',
      prompt,
      maxTokens,
    );
    return parseJsonLoose<T>(raw);
  }
}

export function parseJsonLoose<T>(raw: string): T {
  const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1)) as T;
    throw new Error('Die KI hat kein lesbares JSON geliefert. Bitte nochmals versuchen.');
  }
}
