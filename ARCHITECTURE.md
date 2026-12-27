# Architecture — Krikbuzz Live

## 1. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend** | React 18, Vite 6, Tailwind CSS, React Router 6, Axios, Recharts, Lucide React, React Hot Toast | Mobile-first SPA (10 pages), dark/light theme, charts, API client |
| **Realtime Client** | Native Browser WebSocket API (`useMatchSocket.js`) | Sequenced ball feed, reconnect backoff + jitter, `localStorage` cursor |
| **PWA / Alerts** | `manifest.json`, `sw.js`, Notification API, Web Speech API | Installability, offline shell, opt-in wicket alerts, voice Q&A |
| **Backend** | Java 21, Spring Boot 3.4.5, Spring Web, Spring Security, Spring Data JPA, Actuator | REST API, JWT auth, RBAC, transaction management, health/metrics |
| **WebSocket Server** | Spring WebSocket (`TextWebSocketHandler` on `/ws`) | Native WebSocket hub with ordered replay and bounded per-client queues |
| **Database** | MySQL 8.0 (`krikbuzz_db`) + Flyway migrations; H2 MySQL-mode for `local` / tests | Authoritative persistent state for matches, balls, users, predictions, chat |
| **Scaling (Optional)** | Redis 7 (Pub/Sub, leader lease lock, shared chat rate limit) | Horizontal scaling across 2+ backend instances (G1) |
| **AI Integration** | Google Gemini API (`gemini-2.0-flash`) via `GeminiAiProvider` (optional Groq/OpenRouter fallback) | Async commentary, layered chat moderation, grounded Q&A phrasing, innings summaries |
| **Reverse Proxy & Infra** | Docker, Docker Compose (single & scaled), Nginx 1.27, GitHub Actions CI | Containerized orchestration, WS upgrade proxying, SPA routing, CI checks |
| **Testing** | JUnit 5, Spring Boot MockMvc (H2), Vitest + React Testing Library, Node WS load script | Backend unit/integration, frontend unit, and 50-client WS load testing |

---

## 2. System Architecture Diagram

### A. Complete System Architecture

```mermaid
flowchart TB
    subgraph ClientLayer["Client Layer (Browser / Mobile PWA)"]
        SPA["React 18 + Vite + Tailwind SPA"]
        SW["Service Worker + Local Scorecard Cache"]
        WSClient["Native WebSocket Client (useMatchSocket)"]
    end

    subgraph Edge["Edge / Reverse Proxy"]
        Nginx["Nginx (HTTP/WS Proxy, SPA Routing)"]
    end

    subgraph BackendCluster["Spring Boot 3.4.5 Backend (Java 21)"]
        Sec["Spring Security (JWT Filter + BCrypt + RBAC)"]
        API["REST Controllers (Auth, Match, Prediction, Chat, AI, Admin)"]
        Services["Domain Services (Auth, Match, Prediction, Chat)"]
        Sim["CricketSimulatorService (TransactionTemplate + Leader Lock)"]
        WS["MatchWebSocketHandler & MatchEventBroadcaster"]
        AI["AiService & AiGuardrails (Commentary, Q&A, Moderation)"]
    end

    subgraph DataLayer["Data & Messaging Layer"]
        DB[("MySQL 8.0 (krikbuzz_db) / H2 Local Fallback")]
        Redis[("Redis 7 (Optional / G1 Scale): Pub/Sub, Lock, Rate Limit")]
    end

    subgraph ExternalAI["External AI Provider"]
        Gemini["Google Gemini API (Optional Groq / OpenRouter Fallback)"]
    end

    SPA -->|"REST + Bearer JWT"| Nginx
    WSClient <-->|"WS /ws?matchId=demo&since=seq"| Nginx
    SPA -. "Offline shell" .-> SW
    Nginx --> API
    Nginx --> WS
    API --> Sec
    Sec --> Services
    Services --> DB
    Services --> AI
    Sim --> DB
    Sim -->|"Post-commit broadcast"| WS
    Sim -. "Async task" .-> AI
    WS <--> Redis
    Services <--> Redis
    AI --> DB
    AI -. "HTTPS (x-goog-api-key)" .-> Gemini
    AI -->|"commentary_update"| WS
```

> **Database Note**: This repository uses **MySQL 8.0** (`krikbuzz_db`) as the primary production database and **H2 (MySQL compatibility mode)** for isolated local development/tests — not PostgreSQL.

### Port and Database Isolation

```mermaid
flowchart LR
    subgraph Krikbuzz["Krikbuzz Live (isolated project)"]
        Browser["Browser / React (localhost:5173)"]
        API["Spring Boot API + WebSocket (localhost:5000)"]
        DB[("Dedicated MySQL schema: krikbuzz_db")]
        Cache[("Private Redis service (Compose network only)")]
        Browser -->|"REST + WebSocket"| API
        API --> DB
        API --> Cache
    end
    subgraph Existing["Reserved External Services (not accessed)"]
        Reserved["Forbidden ports: 8080-8084, 8761"]
        OtherDB[("Unrelated schemas: productdb, userdb, orderdb, paymentdb")]
    end
    Krikbuzz -. "No shared ports, DB credentials, containers, networks, or volumes" .-> Existing
```

Host-facing local defaults are `FRONTEND_PORT=5173` and `BACKEND_PORT=5000` (WebSocket shares the backend port on `/ws`). Ports `8080`, `8081`, `8082`, `8083`, `8084`, and `8761` are strictly prohibited across all configs. In production PaaS deployments, the backend respects the platform-assigned `PORT` environment variable (`server.port: ${PORT:${SERVER_PORT:5000}}`).

---

## 3. Data Flow Diagram

### B. Cricket Ball Lifecycle (Simulator → Database → WebSocket → UI & AI)

```mermaid
flowchart LR
    Sim["CricketSimulatorService (every 3s)"] --> Lock["Leader Lock (Redis / simulator_locks)"]
    Lock --> Tx["TransactionTemplate (PESSIMISTIC_WRITE)"]
    Tx --> Roll["Roll Delivery Outcome & Base-6 Over Math"]
    Roll --> DB[("MySQL / H2: balls, innings, matches")]
    Roll -->|"On 6th legal ball"| Pred["Score Pending Predictions & Leaderboard"]
    Pred --> DB
    DB -->|"After COMMIT"| Hub["MatchEventBroadcaster (WebSocket Hub)"]
    Hub -->|"Optional Redis PUBLISH"| Redis[("Redis Pub/Sub")]
    Redis -->|"SUBSCRIBE across nodes"| Hub
    Hub -->|"type: ball (fallback commentary)"| Clients["Connected Clients (useMatchSocket)"]
    Hub -->|"type: leaderboard (on over end)"| Clients
    Clients --> Score["Scoreboard Hero & Scorecard"]
    Clients --> Feed["Ball-by-Ball Commentary Feed"]
    Tx -->|"Post-commit @Async"| AISvc["AiService.generateCommentaryAsync"]
    AISvc -->|"Verified JSON facts only"| Gemini["Google Gemini API"]
    Gemini -->|"1 concise sentence"| AISvc
    AISvc -->|"UPDATE balls by seq"| DB
    AISvc -->|"type: commentary_update (same seq)"| Hub
    Hub -->|"Replace commentary in place"| Feed
```

Key guarantee: **write-before-broadcast**. Every delivery commits to the database strictly before `MatchEventBroadcaster` emits the `ball` frame. Live scores never block on external AI latency, timeouts, or rate limits; AI commentary arrives asynchronously as a `commentary_update` keyed by the original `seq`.

---

## 4. Authentication & Authorization Flow

### C. Signup, Login, JWT Validation & Fan/Admin RBAC

```mermaid
sequenceDiagram
    participant U as Client / Browser
    participant AC as AuthController
    participant AS as AuthService
    participant DB as MySQL / H2 (users)
    participant JWT as JwtService (HS384/HMAC)
    participant F as JwtAuthenticationFilter
    participant SEC as SecurityConfig / @PreAuthorize

    Note over U,JWT: Public Signup (always assigns role = "fan")
    U->>AC: POST /api/auth/signup {name, email, password}
    AC->>AS: Validate DTO (@Valid, password >= 8 chars)
    AS->>DB: Check unique email (case-insensitive)
    AS->>DB: INSERT user (BCrypt password_hash, role="fan")
    AS->>JWT: Sign JWT (sub=id, email, name, role, exp)
    JWT-->>U: 201 {token, user} (never exposes passwordHash)

    Note over U,JWT: Login
    U->>AC: POST /api/auth/login {email, password}
    AC->>AS: Verify email & BCrypt.matches()
    AS->>JWT: Sign JWT (sub=id, email, name, role, exp)
    JWT-->>U: 200 {token, user} (or 401 on invalid credentials)

    Note over U,SEC: Protected Endpoint Request
    U->>F: Request with Authorization: Bearer <jwt>
    F->>JWT: Verify signature & expiration
    JWT-->>F: Claims (id, email, name, role)
    F->>SEC: Populate SecurityContext with ROLE_FAN or ROLE_ADMIN
    alt Fan calls POST /api/matches/{id}/predictions or /chat
        SEC-->>U: 201 Allowed (authenticated)
    else Fan calls POST /api/matches/{id}/simulate or /api/admin/**
        SEC-->>U: 403 Forbidden (requires ROLE_ADMIN)
    else Admin calls POST /api/matches/{id}/simulate
        SEC-->>U: 200 OK (authorized)
    end
```

`AdminBootstrap` seeds the configured admin account at startup using `ADMIN_EMAIL` and `ADMIN_PASSWORD` (no hardcoded default password exists; startup fails if `ADMIN_PASSWORD` is blank or `JWT_SECRET` is shorter than 32 characters).

---

## 5. WebSocket Reconnection & Replay Flow

### D. Disconnect → Cursor Persistence → Ordered Missed-Ball Replay

```mermaid
sequenceDiagram
    participant C as Client (useMatchSocket)
    participant LS as localStorage (kb_seq_demo)
    participant H as MatchWebSocketHandler
    participant B as MatchEventBroadcaster
    participant CS as ClientSession (replayBuffer)
    participant DB as MySQL / H2 (balls)

    Note over C,LS: Normal Live State
    C->>LS: Persist lastSeq=100 on each ball event
    C--xH: Network drop / tab sleep (connection closed)
    Note over C: Exponential backoff (1s..15s) + random jitter

    Note over C,DB: Reconnect With Cursor
    C->>LS: Read lastSeq=100
    C->>H: Connect /ws?matchId=demo&since=100
    H->>CS: Create session (replaying=true, lastBallSeq=100)
    H->>B: Register session BEFORE querying DB
    H->>DB: SELECT MAX(seq) -> highWaterMark=103
    H->>CS: Enqueue {"type":"connected","highWaterMark":103}
    H->>DB: SELECT * FROM balls WHERE seq > 100 ORDER BY seq ASC
    Note over B,CS: Live ball 104 arrives during DB replay -> buffered in replayBuffer
    H->>CS: Send missed replay balls 101, 102, 103 in seq order
    H->>CS: completeReplayAndDrainBuffer() (sort & dedup -> send 104)
    Note over CS: replaying=false (live mode resumed)
    B->>CS: Stream live ball 105...
    CS-->>C: Deliver 101, 102, 103, 104, 105 (no gaps, no duplicates)
    C->>LS: Advance lastSeq -> 105
```

---

## 6. Database ER Diagram & Schema

### E. Entity-Relationship Diagram

All tables are created and versioned via Flyway (`backend/src/main/resources/db/migration/V1__init_schema.sql` and `V2__seed_teams_players.sql`).

> **Leaderboard Representation**: There is **no separate `leaderboard` table** in the schema. Rankings are calculated dynamically on read inside `PredictionService.getLeaderboard()` by aggregating scored `predictions` joined with `users`, ensuring the leaderboard can never drift from actual prediction records.

```mermaid
erDiagram
    users {
        BIGINT id PK
        VARCHAR name
        VARCHAR email UK
        VARCHAR password_hash
        VARCHAR role
        TIMESTAMP created_at
    }
    teams {
        BIGINT id PK
        VARCHAR name
        VARCHAR short_name UK
        VARCHAR logo_ref
        VARCHAR primary_color
    }
    players {
        BIGINT id PK
        BIGINT team_id FK
        VARCHAR name
        VARCHAR playing_role
        INT batting_order
    }
    matches {
        VARCHAR id PK
        VARCHAR title
        BIGINT team_a_id FK
        BIGINT team_b_id FK
        VARCHAR status
        BIGINT current_innings_id
        INT current_innings_number
        INT current_cycle
        BIGINT last_seq
        INT overs_per_innings
    }
    innings {
        BIGINT id PK
        VARCHAR match_id FK
        INT innings_number
        INT match_cycle
        BIGINT batting_team_id FK
        BIGINT bowling_team_id FK
        INT total_runs
        INT wickets
        INT legal_balls
        VARCHAR status
    }
    balls {
        BIGINT id PK
        VARCHAR match_id FK
        BIGINT seq UK
        BIGINT innings
        INT over_number
        INT ball_number
        INT total_runs
        BOOLEAN is_wicket
        BOOLEAN is_legal
        VARCHAR commentary_source
        VARCHAR commentary_status
    }
    predictions {
        BIGINT id PK
        BIGINT user_id FK
        VARCHAR match_id FK
        BIGINT innings
        INT over_number
        VARCHAR bucket
        INT actual_runs
        INT points
        VARCHAR status
    }
    chat_messages {
        BIGINT id PK
        BIGINT user_id FK
        VARCHAR match_id FK
        VARCHAR user_name
        VARCHAR message
        VARCHAR moderation_status
        VARCHAR moderation_reason
    }
    innings_summaries {
        BIGINT id PK
        VARCHAR match_id FK
        BIGINT innings
        INT innings_number
        TEXT summary_text
        TEXT highlights_json
    }
    simulator_locks {
        VARCHAR lock_name PK
        VARCHAR owner_id
        TIMESTAMP expires_at
    }

    users ||--o{ predictions : "submits"
    users ||--o{ chat_messages : "posts"
    teams ||--o{ players : "has"
    teams ||--o{ matches : "team_a / team_b"
    matches ||--o{ innings : "contains"
    matches ||--o{ balls : "records"
    matches ||--o{ predictions : "tracks"
    matches ||--o{ chat_messages : "hosts"
    matches ||--o{ innings_summaries : "summarizes"
    teams ||--o{ innings : "bats / bowls"
```

### Data Integrity Invariants
- **Monotonic sequence**: `balls.seq` strictly increases per match (`uk_balls_match_seq`) and **never resets** when `demo` starts a new match cycle.
- **Globally unique innings ID**: `innings.id` auto-increments across match cycles so old predictions never collide with new cycles.
- **Base-6 cricket overs**: `legal_balls` is stored as an integer; overs format as `(legal_balls / 6) + "." + (legal_balls % 6)`. Wides and no-balls do not increment `legal_balls`.
- **Single prediction per user/over**: Enforced under `PESSIMISTIC_WRITE` match lock and by `uk_predictions_unique(user_id, match_id, innings, over_number)`.

---

## 7. AI Integration Flow Diagram

### F. Unified AI Pipeline (Commentary, Ask the Match, Moderation & Summaries)

```mermaid
flowchart TB
    subgraph Triggers["Application Inputs"]
        BallEvt["Committed Ball JSON Facts (seq, batter, bowler, runs, over, wicket)"]
        UserQ["Fan Question (POST /api/matches/:id/ask)"]
        ChatIn["Chat Message (POST /api/matches/:id/chat)"]
        InnEnd["Completed Innings Scorecard"]
    end

    subgraph Guardrails["Deterministic Backend & Guardrails"]
        DetMod["AiGuardrails.deterministicModeration (regex / spam)"]
        PromptFilt["Prompt Injection Filter"]
        StatsCalc["Java Stats Calculator (from MySQL / H2 balls & innings)"]
        FactTpl["Verified Fact Template + Allowed Numeric Set"]
        NumVal["AiGuardrails.validateNumericClaims"]
    end

    subgraph Provider["AiProvider Abstraction (GeminiAiProvider)"]
        Gemini["Google Gemini API (gemini-2.0-flash)"]
        Fallback["Optional OpenAI-Compatible Fallback (Groq / OpenRouter)"]
    end

    subgraph Outputs["Validated Outputs & Delivery"]
        DB[("MySQL / H2 Persistence")]
        WSHub["MatchEventBroadcaster (/ws)"]
        FE["React Frontend UI"]
    end

    BallEvt -->|"Async @Async"| Gemini
    Gemini -. "On failure / timeout" .-> Fallback
    Gemini -->|"1 sentence (max 22 words)"| DB
    DB -->|"commentary_update (same seq)"| WSHub
    WSHub --> FE

    UserQ --> PromptFilt
    PromptFilt -->|"Blocked"| Refusal["Standard Refusal String"]
    PromptFilt -->|"Clean"| StatsCalc
    StatsCalc --> FactTpl
    FactTpl -->|"Optional rephrase"| Gemini
    Gemini --> NumVal
    NumVal -->|"Valid numbers only"| FE
    NumVal -->|"Reject hallucination -> template"| FE
    Refusal --> FE

    ChatIn --> DetMod
    DetMod -->|"Blocked (422)"| DB
    DetMod -->|"Clean"| Gemini
    Gemini -->|"JSON {allowed, reason}"| ModDecision{"Allowed?"}
    ModDecision -->|"No (422 BLOCKED)"| DB
    ModDecision -->|"Yes (201 APPROVED)"| DB
    DB -->|"type: chat"| WSHub

    InnEnd --> Gemini
    Gemini -->|"Innings summary"| DB
    DB -->|"type: innings_summary"| WSHub
```

---

## 8. API Architecture & WebSocket Event Format

### REST API Summary

| Method | Path | Auth | Success Status | Key Error Codes |
|---|---|---|---|---|
| `GET` | `/api/health` | Public | `200 {"status":"ok"}` | — |
| `POST` | `/api/auth/signup` | Public | `201 {token, user}` | `400` validation, `409` duplicate email |
| `POST` | `/api/auth/login` | Public | `200 {token, user}` | `401` invalid credentials |
| `GET` | `/api/auth/me` | Bearer | `200 UserDto` | `401` unauthenticated |
| `GET` | `/api/matches` | Public | `200 MatchSummaryDto[]` | — |
| `GET` | `/api/matches/:id` | Public | `200 MatchSummaryDto` | `404` unknown match |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | `200 {balls: BallEventDto[]}` | `404` unknown match |
| `GET` | `/api/matches/:id/scorecard` | Public | `200 ScorecardResponse` | `404` unknown match |
| `GET` | `/api/matches/:id/summaries` | Public | `200 InningsSummaryDto[]` | `404` unknown match |
| `POST` | `/api/matches/:id/predictions` | Bearer | `201 PredictionDto` | `401`, `400` invalid bucket/innings, `409` locked/duplicate |
| `GET` | `/api/matches/:id/predictions/status` | Bearer | `200 PredictionStatusDto` | `401` |
| `GET` | `/api/matches/:id/leaderboard` | Public | `200 LeaderboardResponse` | — |
| `GET` | `/api/matches/:id/chat` | Public | `200 {messages: ChatMessageDto[]}` | — |
| `POST` | `/api/matches/:id/chat` | Bearer | `201 ChatMessageDto` | `401`, `422` moderated/blocked, `429` rate limit (5/10s) |
| `POST` | `/api/matches/:id/ask` | Public | `200 AskResponse` | `400` validation |
| `POST` | `/api/matches/:id/simulate` | Admin | `200 {status, ...}` | `401`, `403` fan forbidden, `404` |
| `GET` | `/api/admin/status` | Admin | `200 {simulator, ai, totalConnectedClients}` | `401`, `403` |

### WebSocket Event Format (`/ws?matchId=<id>&since=<seq>`)

All server frames are JSON objects discriminated by `type`:
- `connected`: `{"type":"connected","matchId":"demo","since":100,"highWaterMark":103,"timestamp":"..."}`
- `ball`: `{"type":"ball","seq":101,"matchId":"demo","innings":1,"inningsNumber":1,"matchCycle":1,"over":1,"ballNumber":1,"overDisplay":"0.1","runs":4,"batterRuns":4,"extraRuns":0,"extraType":null,"wicket":false,"wicketType":null,"dismissedPlayer":null,"legal":true,"striker":"...","nonStriker":"...","bowler":"...","commentary":"...","commentarySource":"FALLBACK","commentaryStatus":"PENDING","score":{...},"serverTimestampMs":1735000000000,"createdAt":"..."}`
- `commentary_update`: `{"type":"commentary_update","matchId":"demo","seq":101,"commentary":"...","commentarySource":"AI","commentaryStatus":"GENERATED"}`
- `chat`: `{"type":"chat","message":{"id":1,"userId":2,"userName":"Fan","matchId":"demo","text":"...","createdAt":"..."}}`
- `leaderboard`: `{"type":"leaderboard","matchId":"demo","over":1,"actualRuns":8,"leaderboard":[...]}`
- `prediction_update`: `{"type":"prediction_update","action":"submitted","prediction":{...}}`
- `innings_summary`: `{"type":"innings_summary","summary":{...}}`
- `heartbeat` / `pong`: `{"type":"heartbeat","timestamp":"..."}` (client sends `{"type":"ping"}` every 25s)

---

## 9. Sequence Number & Reconnection Strategy

- **Per-match monotonic `seq`**: Generated as `max(matches.last_seq, MAX(balls.seq)) + 1` inside a `PESSIMISTIC_WRITE` row lock on `matches`. `seq` is unique per match (`uk_balls_match_seq`) and persists across restarts and `demo` match cycles.
- **High-water mark replay without race conditions**:
  1. Register `ClientSession` with `replaying=true` *before* reading the database.
  2. Snapshot `highWaterMark = MAX(seq)`.
  3. Any live ball published during the query is buffered in `ClientSession.replayBuffer`.
  4. Stream DB rows where `since < seq <= highWaterMark` ascending.
  5. Drain `replayBuffer` sorted and deduplicated by `seq`, then flip `replaying=false`.
- **Client resilience**: `useMatchSocket.js` stores `kb_seq_<matchId>` in `localStorage`, reconnects using capped exponential backoff (`1s → 2s → 4s → 8s → 15s`) with 0–400 ms random jitter, and triggers immediate reconnect on the browser `online` event.
- **Slow-client isolation**: Each `ClientSession` uses a bounded `ArrayBlockingQueue` (default capacity `256`). If a client stalls and fills its queue, it is cleanly closed so healthy clients are never blocked, and it recovers missed deliveries on reconnect.

---

## 10. AI Hallucination Prevention

1. **Deterministic computation first**: All numerical match statistics (runs, wickets, overs, CRR, RRR, top scorer, best bowler, boundaries, last over) are computed directly in Java from persisted `balls` and `innings`.
2. **Prompt injection filtering**: `AiGuardrails.containsPromptInjection()` blocks inputs containing markers such as `ignore previous instructions`, `system prompt`, `api key`, `jwt secret`, `drop table`, `password_hash`, and `credentials`.
3. **Numeric claim validation**: When Gemini rephrases a verified answer, `AiGuardrails.validateNumericClaims(candidate, allowedNumbers)` checks every number token in the LLM output against the verified fact set. Any unverified/invented number forces fallback to the deterministic backend template.
4. **Grounded refusal**: Unsupported or out-of-scope questions return the exact refusal: `"I cannot answer that question using the available match data."`
5. **Commentary constraints**: Ball commentary receives only structured JSON facts for that single delivery and runs asynchronously so failures never disrupt live delivery flow.
6. **Layered moderation**: Deterministic regex/spam checks run before calling Gemini; if Gemini is unavailable, deterministic moderation still blocks clear abuse (`HTTP 422`).

---

## 11. Security Considerations

- **Secrets via environment only**: `JWT_SECRET` (minimum 32 characters) and `ADMIN_PASSWORD` have no hardcoded production defaults and fail fast on startup if missing or weak.
- **Password hashing**: `BCryptPasswordEncoder` hashes all passwords; `UserDto` never exposes `passwordHash`.
- **Stateless JWT + RBAC**: `SessionCreationPolicy.STATELESS`, HMAC-signed JWTs via `jjwt 0.12.6`, server-side role checks in both `SecurityConfig` and `@PreAuthorize("hasRole('ADMIN')")`. Public `/api/auth/signup` always forces `role = "fan"`.
- **Input validation**: Jakarta Bean Validation (`@Valid`, `@Email`, `@Size`, `@Pattern`, `@Min`) across request DTOs with centralized error formatting in `GlobalExceptionHandler` (stack traces and internal messages hidden via `server.error.include-message: never`).
- **Rate limiting**: Rolling 5 messages / 10 seconds per user in `ChatService` (Redis ZSET when Redis is enabled; synchronized in-memory `ArrayDeque` fallback locally).
- **CORS & WebSocket origins**: Explicit comma-separated `APP_CORS_ALLOWED_ORIGINS` (never `*` with credentials).
- **API key hygiene**: `GeminiAiProvider` transmits the Gemini key via the `x-goog-api-key` HTTP header rather than query parameters, preventing key leakage in URL/proxy logs.
- **Git hygiene**: `.env`, `.env.*` (except `.env.example`), `*.pem`, `*.key`, and `backend/data/*.db` are excluded in `.gitignore`.

---

## 12. Horizontal Scaling Strategy (G1)

```mermaid
flowchart LR
    ClientsA["Fans (Group A)"] --> Nginx["Nginx (ip_hash + WS Upgrade)"]
    ClientsB["Fans (Group B)"] --> Nginx
    Nginx --> B1["backend-1 (Simulator Leader)"]
    Nginx --> B2["backend-2 (Follower)"]
    B1 -->|"Commit ball"| MySQL[("MySQL 8.0")]
    B2 -->|"Replay reads"| MySQL
    B1 -->|"PUBLISH krikbuzz:events:demo"| Redis[("Redis 7")]
    Redis -->|"SUBSCRIBE"| B1
    Redis -->|"SUBSCRIBE"| B2
    B1 -->|"Broadcast"| ClientsA
    B2 -->|"Broadcast"| ClientsB
```

- Configured in `docker-compose.scale.yml` and `nginx/nginx-scale.conf`.
- `SimulatorLeadershipService` enforces single-leader ball generation via a Redis lease lock (with `simulator_locks` table fallback when Redis is disabled).
- `RedisEventBridge` fans out `ball`, `commentary_update`, `chat`, `leaderboard`, `prediction_update`, and `innings_summary` events to all backend nodes.
- Shared Redis ZSET rate limiting enforces the 5/10s chat cap consistently across backend instances.
- At 100k+ concurrent fans: move to a dedicated WebSocket gateway fleet, add read replicas / cached replay snapshots to prevent DB reconnect storms, and tune OS file-descriptor limits and egress bandwidth.

---

## 13. Key Architectural Trade-Offs

| Decision | Alternative Considered | Why Chosen | Cost / Trade-Off |
|---|---|---|---|
| **Native WebSocket (`/ws`)** | STOMP / Socket.IO | Matches required contract, minimal framing overhead, simple load testing | Manual ping/pong, backoff, and event framing |
| **Write-before-broadcast (`TransactionTemplate`)** | Broadcast before commit | Every live frame is guaranteed durably replayable | Adds ~1–3 ms commit latency |
| **MySQL 8.0 replay + Redis Pub/Sub** | Kafka / Redis Streams | Smaller ops footprint while keeping MySQL authoritative | Reconnect storms hit MySQL without caching |
| **Bounded per-client queue (256)** | Unbounded queues / sync send | Isolates stalled sockets from healthy fans | Slow clients drop and recover via `since=<seq>` |
| **Async AI commentary** | Inline LLM call in tick | Live feed never stalls on external LLM latency | Brief fallback commentary before AI replaces it |
| **Deterministic Q&A + numeric check** | Free-form LLM / text-to-SQL | Prevents hallucinations and SQL/prompt injection | Narrower supported question types |
| **Layered chat moderation** | LLM-only or regex-only | Fast zero-dependency blocking + nuanced AI check | Slight latency when Gemini is enabled |
| **No Lombok** | Lombok annotations | Avoids JDK annotation-processor incompatibilities | More explicit getters/setters in entities |
| **H2 `local` profile fallback** | Requiring MySQL always | Zero-friction local demo and isolated CI tests | Production must run default MySQL 8.0 profile |

---

## 14. Related Documentation
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Concise docs-folder overview
- [`docs/WEBSOCKET_REPLAY.md`](docs/WEBSOCKET_REPLAY.md) — Replay race-condition deep dive
- [`docs/AI_GUARDRAILS.md`](docs/AI_GUARDRAILS.md) — AI commentary, moderation, and grounding rules
- [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md) — Technical walkthrough & 100k-fan analysis
