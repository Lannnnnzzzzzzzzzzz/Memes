# ✨ Memes

[![TypeScript](https://img.shields.io/badge/Language-TypeScript-blue.svg)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Framework-Next.js-black.svg)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-18.x-61dafb.svg)](https://react.dev/)
[![Docker](https://img.shields.io/badge/Deployment-Docker-2496ed.svg)](https://www.docker.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

> Memes - ur harness favorite. Harness chat AI serverless: import /models otomatis, search web, baca URL, preset bebas, multi-endpoint. Deploy Vercel.

---

## ✨ Key Features

- **Automated Model Discovery:** Automatically fetches and synchronizes model lists from any configured OpenAI-compatible endpoint with a 5-minute caching layer and built-in fallbacks.
- **Web Search Tool Call:** The model is plain; Memes sets the tools. With Search ON and a provider configured (self-hosted SearXNG, Exa, or Tavily, with automatic fallback), Memes sends `web_search`/`read_url` tool definitions, the model requests a tool call, Memes executes it against SearXNG and returns the result to the model (max 4 tool rounds, sources shown clickable). Search OFF or no provider configured means no tools are sent and the model has no web access. If an endpoint rejects tools or the model never calls one for a web question, Memes falls back to context injection and says so in the status line.
- **Terminal Tool Call (Altare Sandbox):** With the Terminal toggle ON (default OFF) and the `MEMES_AGENT_SSH_*` env configured, Memes also offers `run_command(command, purpose)`. The tool loop stops at every command: an approval card shows the exact command and its purpose, and nothing runs until the user taps **Izinkan sekali** (Tolak returns a rejection tool result and the model continues without executing). Approved commands SSH to Altare and always run through `/home/memes-agent/run-sandboxed.sh` (30s timeout, output truncated to 8,000 chars, exit code returned, audit-logged). A hard server-side blocklist refuses touching other Altare services (9router, blast, CloudPanel wrapper, ZeroClaw, muwan-assistant, SearXNG, service config/token/password/secret, kill/systemctl/sudo, local service ports, metadata IP, fork bombs, `rm -rf /`) even after approval; everything else is free. Web and terminal tools share the same max 4 tool rounds.
- **Secure Server-Side URL Reader:** Parses and extracts content from linked URLs server-side (up to 3 URLs, 200 KB, 8,000 characters) protected by robust SSRF guards that block private IPs, localhost, and unsafe redirects.
- **"Memes Bebas" Custom Presets:** Pre-configured with Indonesian localized system prompts and flexible model handling aligned with global and default parameters.
- **Multi-Endpoint Management:** Configure and switch between multiple API endpoints (name, base URL, API key) dynamically stored locally in your browser.
- **WebDAV History Synchronization:** Synchronize chat histories effortlessly across clients using standard WebDAV storage providers (such as Nextcloud or InfiniCloud) without needing a custom centralized backend.
- **Endpoint Connectivity Testing:** Built-in connection verification utilities embedded directly into the settings dashboard.
- **Automatic Endpoint Fallback:** When the active endpoint fails (e.g. 502 / Failed to fetch) before answering, Memes automatically switches to the next saved endpoint and tells you which one answered.
- **Download Files from Answers:** Every code block has a save-as-file button with a filename inferred from the language/content.
- **Photo Upload + Clipboard Paste (Vision):** Attach or paste photos/screenshots; images are compressed in the browser and sent directly to the model — nothing is stored on the server.
- **Token Counter:** Per-session token usage from the endpoint's reported usage when available, otherwise a clearly labelled estimate. Remaining pool quota is never invented.
- **Long-Term Memory:** Facts saved locally in your browser (type "ingat ..." in chat), viewable/deletable in the Memory panel, sent only as context to your chosen endpoint.
- **Continue Button:** One click continues a cut-off answer without retyping.
- **Document Reading:** Attach PDF/Word/text files; text is extracted in the browser and sent as context, never stored server-side.
- **Code Canvas:** Long code blocks open in an editable side panel with download.
- **Clickable Web Sources:** Search/URL answers list their sources as clickable links.
- **Follow-Up Suggestions:** Three suggested next questions under each answer, one click to send.
- **Ink + Lime Identity:** Custom logo, dark Ink theme with lime/violet accents, minimal empty start screen, collapsible sidebar (closed by default).

---

## 🛠️ Technology Stack

| Category | Technology | Notes |
| :--- | :--- | :--- |
| **Language** | TypeScript / Rust | Primary application logic written in TypeScript with Tauri/Rust hooks available |
| **Framework** | Next.js / React | Full-stack serverless framework powering UI and API routes |
| **Styling** | Sass | Modular CSS architecture for styling components |
| **State & Validation** | Zustand / Zod | Robust client-side state management and schema validation |
| **Testing & Tooling** | Jest / ESLint / Prettier / Husky | Unit testing suite, strict linting, code formatting, and git hooks |
| **Deployment** | Docker / Vercel | Containerized execution environment and optimized serverless deployment |

---

## 🏛️ Architecture Overview

Memes is built on a modern **Full-stack Serverless Architecture** leveraging **Next.js API Routes** and client-driven state management:

- **Frontend Tier:** Built with React 18, Zustand for state management, and Sass modules. It provides rich markdown rendering, real-time chat components, custom tool panels (Web Search, TTS, Voice Print, Stable Diffusion), and local storage persistence (`idb-keyval`).
- **Backend/API Tier:** Next.js serverless functions acting as secure API proxies and handlers. It manages upstream integrations with major AI providers (OpenAI, Anthropic, Google, DeepSeek, Alibaba, etc.), implements SSRF-guarded Web fetching, and handles WebDAV data synchronization.
- **Client-Side Platform Clients:** Unified API abstraction layers mapping provider-specific schemas to a standardized chat interface.

---

## 🚀 Getting Started

Follow these steps to set up the project locally on your machine.

### Prerequisites

Ensure you have **Yarn** and **Node.js** (v18+) installed.

### Setup Steps

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Lannnnnzzzzzzzzzzz/Memes.git
   cd Memes
   ```

2. **Install dependencies:**
   ```bash
   yarn install
   ```

3. **Configure environment variables:**
   The only required env is `CODE` (page password). Web search is
   optional: use self-hosted SearXNG with `SEARCH_PROVIDER=searxng` and
   `SEARXNG_URL=https://search.ubs.ai.id` (plus optional `SEARXNG_TOKEN`,
   sent as a Bearer header), or Exa/Tavily with `SEARCH_API_KEY`
   (`SEARCH_PROVIDER=exa|tavily`, default exa). If SearXNG is primary
   and `SEARCH_API_KEY` is also set, search falls back to Exa (or Tavily
   with `SEARCH_FALLBACK_PROVIDER=tavily`) when SearXNG fails.
   `BASE_URL` / `OPENAI_API_KEY` / `DEFAULT_MODEL` /
   `CUSTOM_MODELS` are optional — API keys and endpoints are configured
   in the in-app Settings and stored locally in your browser
   (multi-endpoint supported). For local dev you can start from the
   Terminal tool (optional): set `MEMES_AGENT_SSH_HOST`,
   `MEMES_AGENT_SSH_PORT` (default 22), `MEMES_AGENT_SSH_USER`,
   `MEMES_AGENT_SSH_KEY` (PEM with literal `\n`, or base64 of the PEM),
   and `MEMES_AGENT_HOST_KEY` (`SHA256:...` host-key fingerprint pinning)
   to enable `run_command` on the Altare sandbox; it still needs the
   in-app Terminal toggle ON plus per-command user approval.
   template:
   ```bash
   cp .env.template .env
   ```

4. **Start the development server:**
   ```bash
   yarn dev
   ```

---

## 📂 File Structure

```
/
├── .babelrc
├── .dockerignore
├── .env.template
├── .eslintignore
├── .eslintrc.json
├── .github
│   ├── ISSUE_TEMPLATE
│   └── PULL_REQUEST_TEMPLATE.md
├── .gitignore
├── .gitpod.yml
├── .husky
├── .lintstagedrc.json
├── .prettierrc.js
├── Dockerfile
├── README.md
├── README_MEMES.md
├── app
│   ├── api          # Serverless API routes and AI provider proxies
│   ├── client       # Client-side core logic and platform wrappers
│   ├── command.ts
│   ├── components   # Reusable UI components, chat interfaces, and panels
│   ├── config       # Build, server, and client environment configurations
│   ├── constant.ts
│   ├── global.d.ts
│   └── icons        # SVG asset library
```

### Directory Breakdown
- `app/api`: Contains all serverless backend routes, handling AI provider integrations, proxy logic, web-scraping security guards, and WebDAV endpoints.
- `app/client`: Houses frontend service layers, API wrappers, and multi-provider platform adapters.
- `app/components`: Comprehensive collection of UI modules, including chat lists, settings, markdown renderers, and auxiliary feature widgets.
- `app/config`: Global configuration files governing server-side and client-side compilation behaviors.
