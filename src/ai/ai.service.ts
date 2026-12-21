import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-oss-120b';
const UNFINISHED = "The AI service didn't finish. Please try again.";

/** Writes text with Groq's free API. */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(private readonly config: ConfigService) {}

  /** Answers `input` following `rules`, as plain text. */
  write(rules: string, input: unknown): Promise<string> {
    return this.ask(rules, input);
  }

  /** Like `write`, but returns the JSON object the rules ask for. Check its fields: the AI may leave some out. */
  async writeObject(
    rules: string,
    input: unknown,
  ): Promise<Record<string, unknown>> {
    const text = await this.ask(rules, input, {
      response_format: { type: 'json_object' },
      temperature: 0.2,
    });
    try {
      const value: unknown = JSON.parse(text);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      // handled below
    }
    throw new BadGatewayException(UNFINISHED);
  }

  private async ask(
    rules: string,
    input: unknown,
    options: Record<string, unknown> = {},
  ): Promise<string> {
    const key = this.config.get<string>('GROQ_API_KEY');
    if (!key) {
      throw new ServiceUnavailableException(
        'AI writing is not set up: add GROQ_API_KEY to the backend .env and restart it',
      );
    }

    let res: Response;
    try {
      res = await fetch(GROQ_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.config.get<string>('GROQ_MODEL') || DEFAULT_MODEL,
          messages: [
            { role: 'system', content: rules },
            { role: 'user', content: JSON.stringify(input) },
          ],
          temperature: 0.5,
          max_completion_tokens: 2000,
          ...options,
        }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      this.logger.error(`Groq unreachable: ${(err as Error).message}`);
      throw new BadGatewayException(
        "Couldn't reach the AI service. Please try again.",
      );
    }

    if (!res.ok) {
      this.logger.error(`Groq responded ${res.status}`);
      if (res.status === 401) {
        throw new BadGatewayException(
          'Groq rejected the API key. Check GROQ_API_KEY.',
        );
      }
      if (res.status === 429) {
        throw new HttpException(
          'The free AI limit is reached for now. Please try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new BadGatewayException(
        "The AI service couldn't write this. Please try again.",
      );
    }

    const data = (await res.json().catch(() => null)) as {
      choices?: {
        finish_reason?: string;
        message?: { content?: string | null };
      }[];
    } | null;
    const choice = data?.choices?.[0];
    const text = choice?.message?.content?.trim();
    if (!text || choice?.finish_reason === 'length') {
      throw new BadGatewayException(UNFINISHED);
    }
    return text;
  }
}
