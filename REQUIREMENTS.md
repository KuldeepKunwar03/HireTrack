# Requirements

Everything HireTrack needs to run, and what the brief asked for.

> This is a Node.js project, so the install list that npm actually reads is `package.json` (one at the root, one in `server/`, one in `client/`), and `npm install` installs all of it. This file explains that list in plain words; there is no `requirements.txt` because that is a Python convention.

## 1. Software to install

| What | Version | Why |
| --- | --- | --- |
| **Node.js** | 22 or newer (built and tested on 24.18) | Runs the API, the dev server and the tests. Uses Node's built-in `.env` loader and `--watch`. |
| **npm** | 10 or newer (comes with Node) | Installs packages for both workspaces. |
| **MongoDB** | 7 or newer (built and tested on 8.2) | The database. A local install, `docker compose up -d`, or a free MongoDB Atlas cluster all work. |
| **Docker** | optional | Only if you'd rather not install MongoDB: `docker-compose.yml` starts one. |
| **Gemini API key** | free tier is enough | Powers the chat assistant. Everything else works without it. Get one at <https://aistudio.google.com/apikey>. |

**Internet access on first use**

- `npm install`: about 790 MB of packages.
- `npm run seed`: downloads the local embedding model once (about 23 MB, cached afterwards).
- `npm test`: downloads a MongoDB binary for the in-memory test database once (about 780 MB, cached in your user folder).

## 2. Settings (`server/.env`)

Copy `server/.env.example` to `server/.env` and fill it in.

| Variable | Required | Default | What it does |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | for the chat | (empty) | Your Gemini key. Without it the chat says it isn't configured; the rest works. |
| `GEMINI_MODEL` | no | `gemini-3.8-flash` | Which Gemini model the assistant uses. |
| `MONGO_URI` | no | `mongodb://127.0.0.1:27017/hiretrack` | Where the database is. |
| `JWT_SECRET` | yes in production | a dev-only value | Signs login tokens. Use a long random string. |
| `PORT` | no | `4000` | API port. |
| `CLIENT_ORIGIN` | no | `http://localhost:5173` | The web app's address, allowed by CORS. |
| `DOC_MIN_SCORE` | no | `0.3` | How similar a policy passage must be (0 to 1) to count as relevant. Higher means more "I don't know". |

## 3. Packages (installed by `npm install`)

### Server (`server/package.json`)

| Package | Version | Used for |
| --- | --- | --- |
| `express` | ^5.3.0 | The web server and REST API. Version 5 passes errors from async routes to one error handler. |
| `mongoose` | ^9.13.2 | Talks to MongoDB, defines the data models and validates them. |
| `zod` | ^4.6.7 | Checks every request body and query (and the AI's tool arguments) before use. |
| `jsonwebtoken` | ^9.0.3 | Creates and verifies login tokens. |
| `bcryptjs` | ^3.0.3 | Hashes passwords. |
| `cors` | ^2.8.6 | Lets the web app on :5173 call the API on :4000 in development. |
| `multer` | ^2.5.0 | Receives uploaded files (CSV imports, policy documents). |
| `papaparse` | ^5.7.1 | Reads CSV files reliably (quotes, commas inside cells, odd line endings). |
| `unpdf` | ^2.2.3 | Extracts text from uploaded PDF policy documents. |
| `@huggingface/transformers` | ^4.3.2 | Runs the small embedding model (all-MiniLM-L6-v2) on your CPU for policy search. No API key needed. |
| `@google/genai` | ^3.7.0 | Calls Gemini for the assistant (function calling). |

**Server, for tests only**

| Package | Version | Used for |
| --- | --- | --- |
| `vitest` | ^5.1.2 | Test runner. |
| `supertest` | ^7.3.2 | Sends real HTTP requests to the API inside tests. |
| `mongodb-memory-server` | ^11.4.0 | A throwaway MongoDB for each test file, so tests never touch your data. |

### Client (`client/package.json`)

| Package | Version | Used for |
| --- | --- | --- |
| `react`, `react-dom` | ^19.3.1 | The user interface. |
| `react-router-dom` | ^7.18.7 | Page navigation (jobs, candidates, import, policy docs). |
| `react-markdown` | ^10.1.0 | Shows the assistant's answers with lists and bold text, safely. |

**Client, for building only**

| Package | Version | Used for |
| --- | --- | --- |
| `vite` | ^8.4.1 | Dev server with instant reload, and the production build. |
| `@vitejs/plugin-react` | ^6.3.1 | Lets Vite build React code. |
| `tailwindcss`, `@tailwindcss/vite` | ^4.3.5 | Styling with utility classes. |

### Root (`package.json`)

| Package | Version | Used for |
| --- | --- | --- |
| `concurrently` | ^10.1.0 | `npm run dev` starts the API and the web app together in one terminal. |

## 4. What the brief required, and where it's met

From *Agentic AI Full Stack Developer Intern*: "build the smallest working product that fixes messy recruiting spreadsheets".

| # | Requirement | How HireTrack meets it |
| --- | --- | --- |
| 01 | Create, view and update jobs and candidates | Jobs page, candidate pages, add/edit forms; REST API under `/api/jobs` and `/api/candidates` |
| 01 | Move candidates through hiring stages | Pipeline board per job and a stage mover on each candidate. Every move is recorded in the stage history and audit log. |
| 01 | Load a deliberately messy CSV and clean it on purpose | *Import CSV*: preview shows every fix and assumption, then you import. The rules are in `server/src/services/csvCleaner.js`; the sample is `server/src/seed/data/messy_candidates.csv`. |
| 02 | Chatbot answers questions like "who can join soon?" from live data | Assistant tools query the live database (`search_candidates` with "available within N days") |
| 02 | Answers from an uploaded policy document | Admins upload PDF/Markdown/text; it is split into passages, embedded, and searched (`search_policy_documents`) |
| 02 | Names its sources | Every fact is cited; the server keeps only citations the tools really returned; the UI links each one |
| 02 | Admits when it does not know | Prompt rule, plus a relevance floor so unrelated questions retrieve nothing, so the answer is "I don't know" |
| 03 | The chatbot can make simple updates | It can propose a stage move or a note |
| 03 | Only what the user may change | `permissions/policy.js` is checked when proposing and again when approving |
| 03 | Only after they approve | An Approve button calls the API; the model has no way to apply a change |
| (also) | Tests, real commit history, README with run steps | 166 tests (`npm test`), a live eval (`npm run eval`), step-by-step git history, `README.md` |

## 5. Roles (who can do what)

| Action | Admin | Recruiter | Viewer |
| --- | --- | --- | --- |
| See everything, use the assistant | ✓ | ✓ | ✓ |
| Create jobs | ✓ | ✓ (becomes owner) | ✗ |
| Edit a job | ✓ | own jobs only | ✗ |
| Add, edit, move stage, add notes | ✓ | candidates on own jobs only | ✗ |
| Move someone out of *Hired*, delete a candidate | ✓ | ✗ | ✗ |
| Import a CSV | ✓ | rows for own jobs only | ✗ |
| Upload or delete policy documents | ✓ | ✗ | ✗ |
| Approve an assistant proposal | only the person who asked for it | only the person who asked for it | never gets one |
