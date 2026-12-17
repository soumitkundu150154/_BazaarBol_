import AppError from '../../utils/AppError.js';
import { extractJsonFromAiText } from '../prompts.js';

const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

export const createGeminiAdapter = ({
  apiKey,
  model,
  fetchFn = fetch,
  timeoutMs = 25000,
}) => {
  return {
    name: 'gemini',
    model,
    async generateMealPlan({ systemPrompt, userPrompt }) {
      if (!apiKey) {
        throw new AppError('Gemini API key is not configured on the server.', 503);
      }

      const endpoint = `${GEMINI_API_BASE_URL}/${encodeURIComponent(model)}:generateContent`;

      let response;
      try {
        response = await fetchFn(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemPrompt }],
            },
            contents: [
              {
                role: 'user',
                parts: [{ text: userPrompt }],
              },
            ],
            generationConfig: {
              temperature: 0.4,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
          throw new AppError('Gemini request timed out. Please try again.', 504);
        }
        throw new AppError('Failed to reach Gemini AI provider.', 502);
      }

      if (!response.ok) {
        if (response.status === 429) {
          throw new AppError('Gemini rate limit exceeded. Please try again shortly.', 429);
        }
        if (response.status === 401 || response.status === 403) {
          throw new AppError('Gemini API authentication failed.', 502);
        }
        throw new AppError(`Gemini provider error (status ${response.status}).`, 502);
      }

      const payload = await response.json().catch(() => null);
      const rawContent = payload?.candidates?.[0]?.content?.parts?.[0]?.text;

      return {
        provider: 'gemini',
        model,
        rawJson: extractJsonFromAiText(rawContent),
      };
    },
  };
};
