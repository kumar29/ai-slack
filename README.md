# 🤖 Prodbot: AI Production Support Slack Bot

Prodbot is an AI-powered Slack chatbot designed to help SRE and DevOps teams identify and resolve production issues faster by leveraging historical incident data and Google's Gemini LLM.

## 🚀 Core Features

### 1. Automated Issue Suggestion
When a user posts a new production issue in the designated `#prod-issues` channel, the bot automatically:
- Generates a **3072-dimensional vector embedding** of the issue description.
- Performs a **Semantic Vector Search** in PostgreSQL to find the most similar historical incidents.
- Uses **Gemini 1.5 Flash** to synthesize a suggested fix based on that historical context and replies directly in a Slack thread.

### 2. Continuous Learning Loop
The bot gets smarter over time without manual data entry:
- Reacting with a ✅ (`:white_check_mark:`) to any message in a resolved thread triggers the learning flow.
- The bot fetches the **entire conversation history** of that thread.
- Gemini extracts the core **Issue** and the final **Fix**.
- The result is embedded and saved into the Postgres Vector Database for future reference.

### 3. Thread-Aware Conversation
Prodbot isn't just a one-shot responder. Users can ask follow-up questions within the Slack thread (e.g., "Which logs should I check?" or "Can you explain the SQL fix?"), and the bot maintains context to provide conversational assistance.

---

## 🛠️ Tech Stack

- **Runtime:** Node.js (with `tsx` for TypeScript execution)
- **Framework:** `@slack/bolt` (Socket Mode)
- **AI/LLM:** Google Gemini API (`gemini-1.5-flash` & `gemini-embedding-001`)
- **Database:** PostgreSQL with `pgvector` extension
- **Language:** TypeScript

---

## 🏗️ Architecture

```mermaid
graph TD
    User[Slack User] -->|Posts Issue| Slack[Slack API]
    Slack -->|Socket Mode| Bot[Prodbot Node.js App]
    Bot -->|getEmbedding| Gemini[Gemini Embedding API]
    Gemini -->|Vector| Bot
    Bot -->|Cosine Similarity Search| DB[(Postgres + pgvector)]
    DB -->|Historical Context| Bot
    Bot -->|Summarize + Answer| LLM[Gemini 1.5 Flash]
    LLM -->|Suggested Fix| Bot
    Bot -->|Reply in Thread| Slack
```

---

## ⚙️ Setup & Installation

### 1. Prerequisites
- Node.js installed.
- PostgreSQL 14+ with `pgvector` installed (`brew install pgvector`).
- A Slack App with Socket Mode enabled and proper scopes (`chat:write`, `channels:history`, `reactions:read`).
- A Google Gemini API Key.

### 2. Environment Variables
Create a `.env` file in the root directory:
```bash
SLACK_BOT_TOKEN=xoxb-...
SLACK_SIGNING_SECRET=...
SLACK_APP_TOKEN=xapp-...
GEMINI_API_KEY=...
ENV_PROD_CHANNEL_ID=C072Z... # The ID of your production issues channel
DATABASE_URL=postgres://localhost/ai_slack
```

### 3. Installation
```bash
npm install
```

### 4. Database Initialization
The bot will automatically create the `incidents` table and enable `pgvector` on the first run. To seed it with sample data:
```bash
npx tsx src/scripts/ingestSamples.ts
```

### 5. Run the Bot
```bash
npm run dev
```

---

## 📝 Configuration Details

- **Embedding Dimensions:** 3072 (Gemini default).
- **Metric:** Cosine Distance (`<=>` operator in pgvector).
- **Model:** `gemini-1.5-flash` for high-speed, cost-effective reasoning.
