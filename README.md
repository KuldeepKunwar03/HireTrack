# HireTrack

A small recruiting tracker that replaces the messy spreadsheet, plus an AI assistant that answers from live data and the company's hiring policy, says where each answer came from, and never changes anything without a yes.

Built with **MongoDB, Express, React and Node** (plain JavaScript), **Gemini** for the assistant, and a **local embedding model** for policy search.

| The brief asked for | Where it lives |
| --- | --- |
| **01 CRUD:** jobs and candidates, move candidates through stages, clean a messy CSV on purpose | Jobs, pipeline board, candidate pages; *Import CSV* (preview → review → import) |
| **02 AI chatbot:** answers from live data and an uploaded policy, names its sources, admits when it doesn't know | *Ask the assistant* panel, available on every page; *Policy docs* page |
| **03 Safe actions:** simple updates, only what the user may change, only after they approve | The assistant *proposes*; an Approve button applies it; the server re-checks permissions |

---

## Run it

**You need:** Node 22+ · MongoDB (a local install, or Docker) · a free Gemini API key from <https://aistudio.google.com/apikey>

```bash
npm install                          # installs the server and client workspaces
cp server/.env.example server/.env   # then put your key in GEMINI_API_KEY
docker compose up -d                 # only if MongoDB isn't installed locally
npm run seed                         # demo users, jobs, candidates + indexes the sample policy
npm run dev                          # API on :4000, web app on http://localhost:5173
```

The first `npm run seed` downloads the embedding model (~23 MB, cached afterwards). Everything except the chat works without a Gemini key.

**Demo logins** (password `password123`; the login page has one-click buttons):

| Account | Role | Can |
| --- | --- | --- |
| `admin@hiretrack.dev` | admin | everything |
| `riya@hiretrack.dev` | recruiter | change candidates on *Frontend Engineer* and *Product Designer* (her jobs) |
| `arjun@hiretrack.dev` | recruiter | change candidates on *Backend Engineer* and *Data Analyst* |
| `viewer@hiretrack.dev` | viewer | read only |

**Production:** `npm run build && npm start` serves the API and the built React app from one process on `PORT`.

### A five-minute tour

1. Sign in as **Riya**. Open *Import CSV* → **Try the sample messy CSV**. Every cleaned cell is highlighted; hover to see the original value. Rows for Arjun's jobs are blocked, because they aren't hers. Pick a job for the "UX Designer" row, then import.
2. Open *Candidates* → filter "Can join within 30 days".
3. Open **Ask the assistant** and try:
   - *Who can join soon?* (cites candidates)
   - *What does our policy say about buying out notice periods?* (cites a policy passage; click the number to see it)
   - *What is the CEO's salary?* → "I don't know"
   - *Move Priya Sharma to offer* → a proposal card. Nothing changes until you click **Approve**. Then check Priya's stage history and audit log: "via assistant (approved)".
   - *Move Rahul Verma to interview* → refused, because Rahul is on Arjun's job.
4. Sign in as the **viewer** and ask it to change something → refused: read-only.

---

## How it works

```
React (Vite)  ──/api──▶  Express routes ──▶ candidateService ──▶ MongoDB
                              │                 ▲  (the ONLY write path:
                              │                 │   permission check, stage
                              ▼                 │   history, audit log)
                        policy.can()  ◀─────────┤
                        (the ONLY place that    │
                         decides who may do     │
                         what)                  │
                              ▲                 │
POST /api/chat ──▶ agent loop ──▶ Gemini (function calling)
                     │   read tools: search_candidates, get_candidate,
                     │               list_jobs, search_policy_documents
                     │   propose tools: propose_stage_change, propose_add_note
                     │                  (create a PendingAction, change nothing)
                     └─▶ citation check: keep only ids the tools returned

POST /api/actions/:id/approve ──▶ re-check owner, expiry, permission, stale data
                                   ──▶ candidateService (via: 'agent')
```

### The assistant (02)

- **Tool calling, with a hand-written loop** ([agent.js](server/src/services/agent/agent.js)). The loop asks Gemini, runs the tools it calls, feeds the results back, and stops after at most 6 rounds. I didn't use an agent framework: the loop is short and every step is visible.
- **Live data:** the read tools use the same query builder as the REST API ([candidateService.js](server/src/services/candidateService.js)), so the chat and the Candidates page can't disagree.
- **Policy documents (RAG)** ([documentService.js](server/src/services/docs/documentService.js)):
  - An uploaded PDF or Markdown file is split into heading-aware passages of about 600 characters, with one sentence of overlap.
  - Each passage is embedded locally with `all-MiniLM-L6-v2` via transformers.js.
  - Search is cosine similarity with a **relevance floor** (`DOC_MIN_SCORE`, default 0.3). An unrelated question returns *no* passages, rather than the least-bad one.
  - The *Policy docs* page has a retrieval tester that shows exactly what the assistant would get.
- **Naming sources:**
  - Every record a tool returns carries a `sourceId` (`cand:<id>`, `job:<id>`, `doc:<id>#<passage>`), and the model must cite them inline.
  - The server then **checks every citation against the ids the tools actually returned in this turn**. A citation the model invented is removed, and the UI says so ([citations.js](server/src/services/agent/citations.js)).
  - The numbered chips link to the candidate or job, or open the policy passage.
- **Saying "I don't know":** the prompt requires it when the tools return nothing relevant, and the relevance floor makes "nothing relevant" a real outcome. The UI marks answers with no sources.
- **Only plain text history is accepted from the browser.** The client can't inject fake tool results; facts are re-fetched each turn.

### Safe actions (03)

1. The assistant has **no tool that changes data**. `propose_stage_change` and `propose_add_note` check the permission policy first:
   - if the user isn't allowed, the model gets `not_permitted` plus the reason, and explains it;
   - otherwise a `PendingAction` is stored with a readable summary ("Move Priya Sharma from Interview to Offer") and a snapshot of the candidate. **Nothing changes yet.**
2. The chat shows an **Approve / Reject** card. Approving is an authenticated `POST /api/actions/:id/approve` from the user's click. The model can't approve; typing "yes" in the chat only reaches the model, which has no approve tool.
3. Before writing, the server checks again ([actionService.js](server/src/services/actionService.js)):
   - **Same user:** only the person who asked can approve. Not even an admin can approve someone else's proposal.
   - **Still pending:** the proposal is claimed atomically, so a double click can't apply it twice.
   - **Not expired:** proposals expire after 15 minutes.
   - **Permission still holds:** the user is loaded fresh on every request, so a role change in between is respected.
   - **Data not stale:** if the candidate was edited after the proposal, approval is refused, so a decision isn't applied to data the user didn't see.
4. The change goes through the same `candidateService` as the UI, and is recorded in stage history and the audit log as **via assistant (approved)**.

### Permissions

One module, [policy.js](server/src/permissions/policy.js), answers `can(user, action, context)` and gives a reason with every refusal. REST routes, the CSV import (row by row), assistant proposals and approvals all call it. The UI hides buttons using a `can` block that the server computes with the same function, but the server checks every request regardless.

| Action | admin | recruiter | viewer |
| --- | --- | --- | --- |
| Read everything, use the assistant | ✓ | ✓ | ✓ |
| Create jobs / edit a job | ✓ | ✓ / own jobs | ✗ |
| Add, edit, move stage, add note | ✓ | candidates on own jobs | ✗ |
| Move someone out of *Hired*, delete a candidate | ✓ | ✗ | ✗ |
| Import CSV | ✓ | rows for own jobs | ✗ |
| Upload or delete policy documents | ✓ | ✗ | ✗ |

### Cleaning the messy CSV (01)

The import runs in two steps. **Preview** cleans the file and saves nothing. **Commit** re-validates every row on the server, checks permission row by row, and imports through the normal service; one bad row doesn't stop the rest. Each rule is a small pure function in [csvCleaner.js](server/src/services/csvCleaner.js) with tests. Each change is reported as one of:
- *fixed*: confident and mechanical;
- *warning*: an assumption was made, or a value was dropped;
- *error*: the row can't be imported.

| Mess | Example → result | Why this way |
| --- | --- | --- |
| Header variants | `E-mail `, `Phone No.`, `Applied For` → email, phone, job | Unknown columns are listed as ignored, never guessed |
| Name casing and order | `  AMIT KUMAR `, `sharma, kavya` → Amit Kumar, Kavya Sharma | Only ALL CAPS or all-lowercase names are re-cased, so "McDonald" survives |
| Emails | `Amit.Kumar@Example.com `, `x[at]y.com`, `mailto:…` → normalised | An invalid email is left blank with a warning; it's never kept as garbage |
| Phones | `98765 43210`, `09123456789`, `+91-99887-76655` → `+919876543210` | 10 digits are assumed to be Indian. `9.87654E+09` (Excel damage) is refused, because the digits are lost |
| Notice period | `Immediate`, `15d`, `2 months`, `6 wks`, `30-45 days`, `3` | In days. A range takes the upper bound (conservative). A bare number ≤ 6 is read as months, with a warning |
| Experience | `2y 6m`, `18 months`, `5+`, `fresher` → 2.5, 1.5, 5, 0 | A range takes the lower bound |
| Salary | `12 LPA`, `₹9,50,000`, `18L`, `85k/month` → INR per year | A bare `20` is read as lakhs (warning). `$40k` is refused rather than guessing an exchange rate |
| Dates | `15/01/2027`, `Jan 5, 2027`, `46400` (Excel serial) | Ambiguous `03/04/2027` is read as DD/MM with a warning. `31/02` is rejected, not rolled over |
| Stages | `Phone Screen`, `R1`, `offer declined`, `On Hold` | Mapped by synonyms. "Offer declined" means rejected. Unknown values become Applied, with a warning |
| Job titles | `FE Engineer`, `Backend Engg`, `Sr. Data Analyst` | Matched to existing jobs; a job is never invented. An unmatched row can be assigned a job in the preview |
| Duplicates | Same email, or same phone | Merged into the most complete row, with gaps filled from the others |
| Already in the system | An email that already exists | Skipped and reported, not overwritten |

**Availability.** `availableFrom` is an explicit date if the sheet has one; otherwise it is *today + notice period*, meaning "if we made an offer today". This is what makes "who can join soon?" a real query. Hired and rejected people are excluded from it.

---

## Tests

```bash
npm test          # 166 tests: Vitest + Supertest against an in-memory MongoDB, no API key needed
npm run eval      # live check against Gemini on seeded data (run `npm run seed` first)
node server/scripts/eval.js --verbose   # the same, printing every answer and the tools it used
```

- **Cleaning rules:** each rule has its own cases, and the whole sample file is checked end to end.
- **Permissions:** the full role × action matrix, plus refusals through the API (a viewer can't write; a recruiter can't touch another recruiter's job).
- **Assistant:** a **scripted fake model** drives the real loop, tools and database. The tests cover:
  - candidates are cited, and invented citations are removed;
  - a policy passage is cited;
  - an unrelated question gets no passages, so the answer is "I don't know";
  - bad tool arguments are handled;
  - the loop gives up after 6 rounds;
  - only text history is accepted from the browser.
- **Safe actions:**
  - a proposal changes nothing, and is refused up front when not allowed;
  - approval works only for the person who asked;
  - approval is applied once, even on a double click;
  - proposals expire;
  - approval fails if the user's permission was revoked in between, or if the data changed since the proposal;
  - a rejected proposal can't be approved later.
- **Live evaluation:** [server/scripts/eval.js](server/scripts/eval.js) asks 11 questions as different users and checks the answers against the database:
  - answerable from data, or from the policy;
  - not answerable, so it must say "I don't know";
  - change requests, which must be proposed, never applied.

## Project layout

```
server/src/
  permissions/policy.js         who may do what (single source of truth)
  services/candidateService.js  the only code that writes candidates
  services/csvCleaner.js        cleaning rules (pure functions)
  services/actionService.js     propose / approve / reject
  services/agent/               llm.js (Gemini), tools.js, agent.js (loop), citations.js, prompt.js
  services/docs/                chunker.js, embedder.js (local), documentService.js (ingest + search)
  routes/  models/  seed/  validation/schemas.js (Zod)
server/tests/                   unit + API tests, fake embedder, scripted fake model
client/src/
  pages/                        jobs, pipeline board, candidates, candidate, import, policy docs
  components/ChatPanel.jsx      the assistant, sources, ActionCard (approve/reject)
```

## Decisions and trade-offs

- **Plain JavaScript and few libraries.** The brief says "small and understood beats large and borrowed". Zod validates input; there is no state library (a `useFetch` hook plus a "data changed" event keeps pages fresh), and no agent framework.
- **One permission function and one write path.** Most authorization bugs come from a check that one code path forgets. Here every path calls the same `can()` through the same service.
- **Local embeddings instead of a vector database.** There are hundreds of passages, not millions, so a linear scan takes milliseconds and needs no extra service or key. For scale, I'd switch to MongoDB Atlas Vector Search behind the same `searchDocuments()` function.
- **Approval is a button, not a word.** If "yes" in the chat applied changes, the model (or text inside a document) could produce that "yes". Keeping approval outside the model means a prompt injection can, at worst, create a proposal the user sees and rejects.
- **Proposals snapshot the data.** Approving later must not apply a decision made on information that has since changed.
- **Gemini's turns are passed back untouched**, which Gemini 3 needs for its thought signatures. The provider sits behind a small `generate()` interface, so tests use a scripted fake and switching providers touches one file.
- **JWT in `localStorage`.** It's simple for a demo. For production I'd use an httpOnly cookie with CSRF protection, plus login rate limiting.

## Limitations and next steps

- **Prompt injection** from uploaded documents or candidate notes is contained, not eliminated. The model is told tool text is data, it can't write, and every proposal needs a human click. It could still be tricked into a misleading *answer*, which is why sources are always shown.
- **One job per candidate.** A person applying to two roles is two applications; a separate Application model would fix that.
- **No pagination or streaming.** Lists are capped at 500 and chat replies arrive whole. Both are fine at demo scale.
- **Dates use the server's local timezone**, so "soon" is computed in server time.
- **Model choice:** set `GEMINI_MODEL` in `server/.env` (default `gemini-3.8-flash`). Free-tier rate limits apply; the eval script waits and retries when it is rate-limited.
