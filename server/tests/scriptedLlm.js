/**
 * A scripted stand-in for Gemini. Each step is either a reply ({ text, toolCalls }) or a function
 * that receives the conversation so far (including tool results) and returns a reply.
 * Lets the tests drive the agent loop exactly, with no network and no randomness.
 */
export function scriptedLlm(steps) {
  const calls = [];
  return {
    name: 'scripted-test-model',
    calls,
    async generate({ system, history, tools }) {
      calls.push({ system, history: [...history], tools });
      const step = steps[calls.length - 1];
      if (!step) throw new Error(`Scripted LLM has no step ${calls.length}`);
      const reply = typeof step === 'function' ? step(history) : step;
      return {
        text: reply.text ?? '',
        toolCalls: (reply.toolCalls ?? []).map((c, i) => ({ id: `call-${calls.length}-${i}`, args: {}, ...c })),
        raw: { role: 'model', parts: [] },
      };
    },
  };
}

/** The output the model received from the most recent tool call(s). */
export const lastToolOutputs = (history) => history.at(-1).results.map((r) => r.response);
export const lastToolOutput = (history) => lastToolOutputs(history)[0].output;
