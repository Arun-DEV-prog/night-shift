# Night Watch — Real-Time Banking Fraud Detection Engine

Deterministic, event-driven banking fraud detection engine built for **RUET CSE Fest 2K27 BYTE CITY AI Hackathon — Mission 01: Night Watch**.

## Architecture

```
src/
  app.ts                      # Express application wiring
  server.ts                   # HTTP server + graceful shutdown
  routes/                     # GET /health, POST /decide
  controllers/                # Request validation & session dispatch
  middleware/                 # JSON syntax & global error handling
  schemas/                    # Zod event & session schemas
  core/                       # SessionManager, SessionLockManager, Idempotency, EventOrderingEngine
  rules/                      # Lexer, Parser, AST, Compiler, Evaluator, Keyword & Rule Registries
  features/                   # FeatureRegistry, FeatureEngine, FactResolver
  banking/                    # Ledger (BigInt), HoldManager, FreezeManager, AnalystManager, DecisionPipeline
  events/                     # EventProcessor, EventHistory
  utils/                      # Dhaka timestamp helpers, deepEqual, response builders
  types/                      # TypeScript domain types
```

### Key Guarantees
- **Session Isolation**: Each `session_id` has isolated balances, holds, freezes, confirmed fraud payees, ruleset, and history inside a `Map`.
- **Per-Session Concurrency**: `SessionLockManager` serializes state transitions per session while allowing independent sessions to run concurrently.
- **Out-of-Order & Gap Handling**: `EventOrderingEngine` buffers ahead-of-sequence events up to `config.gap_timeout_ms`, drains buffered events in ascending `seq` order, and rejects late arrivals for given-up sequences with `409 STALE_SEQ`.
- **Idempotency**: Duplicate `(session_id, seq)` with identical payload returns the exact cached response; differing payload returns `409 PAYLOAD_MISMATCH`.
- **Deterministic Rule Compiler**: Translates natural English rules (`Rule Language §1.7`) into ASTs using the complete `§2` Keyword Table, cached by full ruleset content.
- **Exact Whole-Number Accounting**: `BigInt` balances prevent floating-point drift across debits, hold reservations, releases, captures, internal transfers, and credits.

## Setup & Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

## Testing

```bash
# Run unit and integration tests (Vitest + Supertest)
npm test

# Run official Night 0 regression replay
npm run test:night-zero
```

## Production Build & Start

```bash
npm run build
npm start
```

## Deployment (Render / Railway)

- **Build Command**: `npm install && npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/health` (returns `200 {"status":"ok"}`)
- **Port**: Reads `process.env.PORT` (defaults to `3000`)
- **Single-Instance**: Deploy as a single web service instance so in-memory session state remains consistent across requests.

## API Examples

### Health Check
```bash
curl https://your-service.onrender.com/health
# {"status":"ok"}
```

### Decide Event
```bash
curl -X POST https://your-service.onrender.com/decide \
  -H "Content-Type: application/json" \
  -d '{"session_id":"S-1","seq":1,"type":"SESSION_START","ts":"2026-12-10T22:00:00+06:00","received_at":"2026-12-10T22:00:00+06:00","config":{...}}'
```
