# Module contracts

`packages/shared/src/index.ts` defines the Zod command union and public state/detail payloads. Runtime input validation runs on the server. Shared types are not authorization checks.

| Boundary | Contract |
| --- | --- |
| Browser → API | Bearer access token, JSON inputs with strict length/UUID/enum validation |
| Auth adapter → API | Verified `{ id, name }` or null; no anonymous account |
| Social service → PostgreSQL | Parameterized queries; mutations share one transaction/lock |
| API → VoiceProvider | Verified account UUID, display label and authorized room ID |
| VoiceEngine → UI | Actual connection state, participant identities and microphone/speaking state |

## Endpoints

- `GET /api/config`: public Supabase URL/publishable key and configuration flags.
- `GET /api/health`: liveness and configuration state; not a database/voice readiness assertion.
- `GET /api/state`: caller profile, friends, pending requests, joined rooms, targeted invitations, own blocks.
- `GET /api/search?q=...`: at most 20 public account projections, no emails, blocked pairs excluded.
- `GET /api/rooms/:id`: member-only detail; invitation metadata restricted to authorized managers/issuers, never raw link secrets.
- `POST /api/commands`: the discriminated command union; all authorization uses the verified caller.
- `POST /api/voice/join`: authorized room + per-tab session UUID → short-lived microphone-only token.
- `POST /api/voice/heartbeat`: checks both membership and the exact voice session.
- `POST /api/voice/leave`: invalidates that caller's exact session and queues voice removal.

## Future guild UI import

`GuildImportProposal` contains a source tag, observed character names and observation time. No code consumes it in the MVP. A future adapter may suggest account matches for human confirmation. It must not infer ownership, authorize roles, add/remove membership automatically, or use uncertain OCR as account identity. Changes must still pass the ordinary authenticated API rules.
