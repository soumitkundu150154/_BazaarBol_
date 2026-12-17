import AppError from '../../utils/AppError.js';
import { extractJsonFromAiText } from '../prompts.js';

const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

export const createGroqAdapter = ({
  apiKey,
  model,
  fetchFn = fetch,
  timeoutMs = 25000,
}) => {
  return {
    name: 'groq',
    model,
    async generateMealPlan({ systemPrompt, userPrompt }) {
      if (!apiKey) {
        throw new AppError('Groq API key is not configured on the server.', 503);
      }

      let response;
      try {
        response = await fetchFn(GROQ_CHAT_COMPLETIONS_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.4,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
          throw new AppError('Groq request timed out. Please try again.', 504);
        }
        throw new AppError('Failed to reach Groq AI provider.', 502);
      }

      if (!response.ok) {
        if (response.status === 429) {
          throw new AppError('Groq rate limit exceeded. Please try again shortly.', 429);
        }
        if (response.status === 401 || response.status === 403) {
          throw new AppError('Groq API authentication failed.', 502);
        }
        throw new AppError(`Groq provider error (status ${response.status}).`, 502);
      }

      const payload = await response.json().catch(() => null);
      const rawContent = payload?.choices?.[0]?.message?.content;

      return {
        provider: 'groq',
        model,
        rawJson: extractJsonFromAiText(rawContent),
      };
    },
  };
};
