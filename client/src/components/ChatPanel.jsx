import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import ActionCard from './ActionCard.jsx';
import { Button } from './ui.jsx';

const SUGGESTIONS = [
  'Who can join within 30 days?',
  'What does our policy say about buying out notice periods?',
  'Which candidates in interview have a notice period over 60 days, and what does the policy say about offering them?',
  'Move Priya Sharma to offer',
  "What is the CEO's salary?",
];

const TOOL_LABEL = {
  search_candidates: 'searched candidates',
  get_candidate: 'opened a candidate',
  list_jobs: 'listed jobs',
  search_policy_documents: 'searched policy documents',
  propose_stage_change: 'proposed a stage change',
  propose_add_note: 'proposed a note',
};

const storageKey = (userId) => `hiretrack.chat.${userId}`;
function loadConversation(userId) {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey(userId))) ?? [];
  } catch {
    return [];
  }
}
function saveConversation(userId, messages) {
  try {
    sessionStorage.setItem(storageKey(userId), JSON.stringify(messages.slice(-30)));
  } catch {
    // storage unavailable: the conversation just won't survive a reload
  }
}

function SourceList({ sources, highlighted }) {
  const [open, setOpen] = useState(null);
  return (
    <ol className="mt-2 space-y-1 border-t border-slate-200 pt-2">
      {sources.map((s) => (
        <li key={s.n} id={`source-${s.n}`} className={`rounded px-1 text-xs ${highlighted === s.n ? 'bg-indigo-50' : ''}`}>
          <span className="mr-1 inline-block min-w-4 rounded bg-slate-200 px-1 text-center font-medium text-slate-700">{s.n}</span>
          {s.type === 'candidate' && (
            <Link to={`/candidates/${s.candidateId}`} className="text-indigo-700 hover:underline">
              {s.label}
            </Link>
          )}
          {s.type === 'job' && (
            <Link to={`/jobs/${s.jobId}`} className="text-indigo-700 hover:underline">
              Job: {s.label}
            </Link>
          )}
          {s.type === 'document' && (
            <>
              <button type="button" className="text-left text-indigo-700 hover:underline" onClick={() => setOpen(open === s.n ? null : s.n)}>
                {s.label} (passage #{s.index})
              </button>
              {open === s.n && <blockquote className="mt-1 whitespace-pre-wrap border-l-2 border-indigo-200 pl-2 text-slate-600">{s.snippet}</blockquote>}
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

function AssistantMessage({ message, onActionChange }) {
  const [highlighted, setHighlighted] = useState(null);
  const saysIDontKnow = /^i don.t know/i.test(message.text);
  // A proposal (or a refusal to propose) is about an action, not a factual claim needing sources.
  const aboutAnAction = message.toolCalls?.some((t) => t.name.startsWith('propose_'));
  // Turn [1] markers into links so they can render as clickable citation chips.
  const markdown = message.text.replace(/\[(\d+)\](?!\()/g, '[$1](#source-$1)');

  return (
    <div className="rounded-lg bg-white p-3 text-sm text-slate-800 shadow-xs ring-1 ring-slate-200">
      <div className="prose-chat space-y-2">
        <ReactMarkdown
          components={{
            a: ({ href, children }) =>
              href?.startsWith('#source-') ? (
                <button
                  type="button"
                  className="mx-0.5 rounded bg-indigo-100 px-1 align-super text-[10px] font-semibold text-indigo-800 hover:bg-indigo-200"
                  onClick={() => setHighlighted(Number(href.slice(8)))}
                  title="Show source"
                >
                  {children}
                </button>
              ) : (
                <a href={href} className="text-indigo-700 underline">
                  {children}
                </a>
              ),
            ul: (props) => <ul className="list-disc space-y-0.5 pl-5" {...props} />,
            ol: (props) => <ol className="list-decimal space-y-0.5 pl-5" {...props} />,
          }}
        >
          {markdown}
        </ReactMarkdown>
      </div>

      {message.pendingActions?.map((action) => (
        <ActionCard key={action._id} action={action} onChange={(updated) => onActionChange(message.id, updated)} />
      ))}

      {message.sources?.length > 0 && <SourceList sources={message.sources} highlighted={highlighted} />}

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400">
        {saysIDontKnow && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">No answer in the data or policy</span>}
        {!message.grounded && !saysIDontKnow && !aboutAnAction && (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">No sources cited: double-check this</span>
        )}
        {message.droppedCitations > 0 && (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800" title="The model cited a record it never looked up, so that citation was removed.">
            Removed {message.droppedCitations} unverifiable citation{message.droppedCitations === 1 ? '' : 's'}
          </span>
        )}
        {message.toolCalls?.length > 0 && <span>Checked: {[...new Set(message.toolCalls.map((t) => TOOL_LABEL[t.name] ?? t.name))].join(', ')}</span>}
      </div>
    </div>
  );
}

export default function ChatPanel({ open, onClose }) {
  const { user } = useAuth();
  const [messages, setMessages] = useState(() => loadConversation(user._id));
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);

  // Block bodies on purpose: an effect must return nothing or a cleanup function, and in newer
  // browsers scrollIntoView() returns a Promise.
  useEffect(() => {
    saveConversation(user._id, messages);
  }, [user._id, messages]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  async function send(text) {
    const question = text.trim();
    if (!question || busy) return;
    const next = [...messages, { id: crypto.randomUUID(), role: 'user', text: question }];
    setMessages(next);
    setInput('');
    setBusy(true);
    try {
      const history = next.filter((m) => !m.error).map(({ role, text: t }) => ({ role, text: t }));
      const reply = await api('/chat', { method: 'POST', body: { messages: history } });
      setMessages((m) => [
        ...m,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: reply.answer,
          sources: reply.sources,
          pendingActions: reply.pendingActions,
          toolCalls: reply.toolCalls,
          grounded: reply.grounded,
          droppedCitations: reply.droppedCitations,
        },
      ]);
    } catch (err) {
      setMessages((m) => [...m, { id: crypto.randomUUID(), role: 'assistant', text: err.message, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  function updateAction(messageId, updated) {
    setMessages((m) =>
      m.map((msg) =>
        msg.id === messageId ? { ...msg, pendingActions: msg.pendingActions.map((a) => (a._id === updated._id ? { ...a, ...updated } : a)) } : msg,
      ),
    );
  }

  return (
    <aside
      aria-label="Assistant"
      className={`fixed inset-y-0 right-0 z-30 flex w-full flex-col border-l border-slate-200 bg-slate-50 shadow-xl transition-transform sm:w-[420px] ${
        open ? 'translate-x-0' : 'translate-x-full'
      }`}
    >
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Assistant</h2>
          <p className="text-xs text-slate-500">Answers from live data and policy documents, with sources.</p>
        </div>
        <div className="flex gap-1">
          {messages.length > 0 && (
            <Button variant="ghost" onClick={() => setMessages([])}>
              Clear
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} aria-label="Close assistant">
            ✕
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">Try asking:</p>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => send(s)}
                className="block w-full rounded-md bg-white px-3 py-2 text-left text-sm text-slate-700 ring-1 ring-slate-200 hover:ring-indigo-300"
              >
                {s}
              </button>
            ))}
            <p className="pt-2 text-xs text-slate-500">
              It can propose simple changes (move a stage, add a note), but nothing changes until you approve, and only if your role allows it.
            </p>
          </div>
        )}
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="ml-8 rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white">
              {m.text}
            </div>
          ) : m.error ? (
            <div key={m.id} role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-200">
              {m.text}
            </div>
          ) : (
            <AssistantMessage key={m.id} message={m} onActionChange={updateAction} />
          ),
        )}
        {busy && <p className="text-sm text-slate-400">Looking it up…</p>}
        <div ref={endRef} />
      </div>

      <form
        className="border-t border-slate-200 bg-white p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <div className="flex gap-2">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder="Ask about candidates, jobs or policy…"
            className="flex-1 resize-none rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          <Button type="submit" disabled={busy || !input.trim()}>
            Send
          </Button>
        </div>
      </form>
    </aside>
  );
}
