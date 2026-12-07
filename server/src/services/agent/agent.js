import { ZodError } from 'zod';
import { buildSystemPrompt } from './prompt.js';
import { TOOL_DECLARATIONS, TOOLS } from './tools.js';
import { resolveCitations } from './citations.js';

/**
 * The agent loop: ask the model, run the tools it asks for, feed the results back, and repeat
 * until it answers (or gives up after `maxRounds`). Then validate its citations against the
 * sources the tools actually returned.
 */

const MAX_HISTORY = 12;

function localDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function runTool(call, ctx) {
  const tool = TOOLS.find((t) => t.name === call.name);
  if (!tool) return { response: { error: `Unknown tool "${call.name}".` } };
  try {
    const args = tool.schema.parse(call.args ?? {});
    const { output, sources = [], pendingAction } = await tool.run(args, ctx);
    for (const source of sources) ctx.sources.set(source.id, source);
    if (pendingAction) ctx.pendingActions.push(pendingAction);
    return { response: { output } };
  } catch (err) {
    if (err instanceof ZodError) {
      return { response: { error: `Invalid arguments: ${err.issues.map((i) => `${i.path.join('.') || 'args'} ${i.message}`).join('; ')}` } };
    }
    console.error(`Tool ${call.name} failed:`, err);
    return { response: { error: 'The tool failed. Tell the user you could not look this up.' } };
  }
}

/**
 * @param {object} p
 * @param {object} p.user       the logged-in user (permissions are always theirs)
 * @param {{role: 'user'|'assistant', text: string}[]} p.messages  the conversation so far (text only)
 * @param {object} p.llm        { generate } (see llm.js)
 * @param {object} p.embedder   used by the policy search tool
 */
export async function runAgent({ user, messages, llm, embedder, maxRounds = 6, now = new Date() }) {
  // Only plain text from the client: earlier tool results are never trusted from the browser.
  const history = messages.slice(-MAX_HISTORY).map((m) => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text }));
  const system = buildSystemPrompt({ user, today: localDate(now) });
  const ctx = { user, embedder, sources: new Map(), pendingActions: [] };
  const toolCalls = [];
  let answer = null;

  for (let round = 0; round < maxRounds && answer === null; round++) {
    const reply = await llm.generate({ system, history, tools: TOOL_DECLARATIONS });
    history.push({ role: 'model', text: reply.text, raw: reply.raw });

    if (!reply.toolCalls.length) {
      answer = reply.text;
      break;
    }
    const results = [];
    for (const call of reply.toolCalls) {
      const { response } = await runTool(call, ctx);
      toolCalls.push({ name: call.name, args: call.args, ok: !response.error });
      results.push({ id: call.id, name: call.name, response });
    }
    history.push({ role: 'tool', results });
  }

  if (!answer) {
    answer = "I don't know. I couldn't finish looking this up; try asking a narrower question.";
  }

  const { text, sources, droppedCitations } = resolveCitations(answer, ctx.sources);
  return {
    answer: text,
    sources,
    pendingActions: ctx.pendingActions,
    toolCalls,
    droppedCitations,
    grounded: sources.length > 0,
  };
}
