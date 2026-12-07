import { GoogleGenAI } from '@google/genai';
import { HttpError } from '../../utils/httpError.js';

/**
 * A thin wrapper around Gemini function calling, behind a provider-neutral interface:
 *
 *   generate({ system, history, tools }) → { text, toolCalls: [{ id, name, args }], raw }
 *
 * history turns:  { role: 'user', text }
 *                 { role: 'model', text, raw }            raw = the model's original content
 *                 { role: 'tool', results: [{ id, name, response }] }
 *
 * The agent loop and the tests only know this interface, so the provider can be swapped and
 * tests can script a fake model.
 */

function toGeminiContent(turn) {
  if (turn.role === 'user') return { role: 'user', parts: [{ text: turn.text }] };
  if (turn.role === 'model') {
    // Send the model's own turn back untouched: Gemini 3 needs its thought signatures preserved.
    return turn.raw ?? { role: 'model', parts: [{ text: turn.text || ' ' }] };
  }
  return {
    role: 'user',
    parts: turn.results.map(({ id, name, response }) => ({
      functionResponse: { ...(id ? { id } : {}), name, response },
    })),
  };
}

function friendlyError(err) {
  const status = err?.status ?? err?.code;
  if (status === 429) return new HttpError(503, 'The AI service is rate-limiting requests. Please try again in a minute.');
  if (status === 400 && /api key/i.test(err.message)) return new HttpError(503, 'The Gemini API key was rejected. Check GEMINI_API_KEY in server/.env.');
  if (status === 401 || status === 403) return new HttpError(503, 'The Gemini API key was rejected. Check GEMINI_API_KEY in server/.env.');
  if (status === 404) return new HttpError(503, 'The configured Gemini model was not found. Check GEMINI_MODEL in server/.env.');
  console.error('Gemini error:', err);
  return new HttpError(502, 'The AI service failed to respond. Please try again.');
}

export function createGeminiLlm({ apiKey, model }) {
  let client;
  return {
    name: model,
    async generate({ system, history, tools }) {
      if (!apiKey) {
        throw new HttpError(503, 'The assistant is not configured yet: set GEMINI_API_KEY in server/.env and restart the API.');
      }
      client ??= new GoogleGenAI({ apiKey });

      let response;
      try {
        response = await client.models.generateContent({
          model,
          contents: history.map(toGeminiContent),
          config: {
            systemInstruction: system,
            tools: [
              {
                functionDeclarations: tools.map((t) => ({
                  name: t.name,
                  description: t.description,
                  parametersJsonSchema: t.parameters,
                })),
              },
            ],
          },
        });
      } catch (err) {
        throw friendlyError(err);
      }

      const raw = response.candidates?.[0]?.content ?? { role: 'model', parts: [] };
      const parts = raw.parts ?? [];
      const text = parts
        .filter((p) => typeof p.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('')
        .trim();
      const toolCalls = parts
        .filter((p) => p.functionCall)
        .map(({ functionCall }) => ({ id: functionCall.id, name: functionCall.name, args: functionCall.args ?? {} }));

      return { text, toolCalls, raw: { ...raw, role: 'model' } };
    },
  };
}
