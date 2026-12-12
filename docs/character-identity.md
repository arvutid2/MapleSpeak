# Character association implementation — 2026-12-12

Public names come from a stable native character reading and an explicit first confirmation for that name and World. The account ID never changes. A saved character activates automatically when recognized again, including after reload. A new character is shown as detected, with a Confirm character button; the server resolves that button's account/session-bound observation nonce. The confirmation request cannot supply a replacement name. Rescan is the available correction path.

## Existing implementation reused

- Supabase PKCE login, logout and session restoration, plus server `auth.getUser(token)` authentication. No new auth flow, keys or provider settings.
- Native character HUD OCR, its independent stabilization, corrected descender crop and existing helper WebSocket adapter. Map localization/recognition, cache, asynchronous recovery and 300 ms audio fade are unchanged.
- Existing account, friend, request, block, invitation, room, membership and voice-session tables; existing account-based permissions and LiveKit token grants.
- LiveKit participant name/metadata events and existing native overlay bridge, volume/mute/block controls. No portrait/avatar or account form was added to the overlay.

## Audit findings and changes

Previously, `accounts.display_name` was populated from Google metadata and was freely editable alongside an unqualified `characters text[]` alias list. Voice tokens initially used that profile name. The prior active-character patch allowed client-supplied manual replacement names and did not store character/World confirmation. Friends and member lists still queried raw account names. The native overlay also overwrote a browser-confirmed identity with raw OCR and failed to clear an explicit null identity.

The new service-only `public_people` projection supplies the safe character name, World, detection state, duplicate-claim flag and confirmed search aliases. Google/private legacy names are excluded. Unassociated users display `Player <account tag>`. The same projection is used for account menus and social/member views. LiveKit uses the authenticated UUID as identity, and only the server's stored association as its public name. Metadata contains a safe account tag, character, World, detection state and conflict flag.

The original two-reading character gate now requires distinct captured observations; repeated snapshots of one frame do not count twice. Server observation sequences/revisions prevent late updates from replacing newer state, and identical cached source frames do not renew live freshness indefinitely. Starting a new session requires a fresh native reading. Within an established session, brief pending/unavailable OCR preserves the association while clearly labelling its detection state. Stable unknown text clears the public active identity until confirmed; it never silently transfers the old name.

## Schema and ownership

Applied migration: `supabase/migrations/20261212200000_confirmed_character_associations.sql`.

- Adds one `maple_voice.character_associations` table, with name, World, account owner and confirmation timestamp. The legacy alias array has neither World nor confirmation, so it is not suitable as the canonical association record.
- Adds an account-owned active association reference, observation nonce/state, last-observed timestamp and monotonic revision to the existing accounts table.
- A composite foreign key prevents an account from activating another account's association.
- Character and block owner policies compare the stored account owner with `auth.uid()`. Existing browser ACL denial remains in force: normal reads/writes go through the verified-account API. Owner RLS is additional protection if grants are extended.
- Uniqueness is scoped to account + World + case-insensitive name. Multiple accounts may claim a name; neither overwrites the other. The UI discloses the conflict. No external/Nexon verification or exclusive ownership is implied.
- The earlier `20261212163000_active_voice_character.sql` voice-session columns are reused. Existing friendships, blocks, memberships and permissions are untouched. Old aliases/nicknames are retained privately and not trusted automatically.

Supabase connector access does not include this project. The migration and live security probe used the already configured server-only PostgreSQL connection. No deployment or paid service was enabled. Policy reference: [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Files changed

| Area | Files |
|---|---|
| Identity contracts | `packages/shared/src/index.ts` |
| Server | `services/api/src/characters.ts`, `errors.ts`, `social.ts`, `app.ts`, `voice.ts` |
| Browser | `apps/web/src/useCharacterIdentity.ts`, `CharacterIdentityPanel.tsx`, `App.tsx`, `gameDetection.ts`, `MapCapturePanel.tsx`, `styles.css` |
| Audio display | `packages/voice-engine/src/index.ts` |
| Native overlay | `external/mpl-ocr/crates/mapleocr-overlay/src/main.rs`, `overlay_ui.rs` |
| Migration | `supabase/migrations/20261212200000_confirmed_character_associations.sql` |
| Tests | `tests/character-associations.test.ts`, `social.test.ts`, `native-map-state.test.ts`, `voice-identity.test.ts`, `support/database.ts`, `support/characters.ts`, `e2e/active-character.spec.ts`, `e2e/social.spec.ts` |
| Diagnostics | `scripts/check-character-security.ts`, `scripts/overlay-visual-check.ps1` |
| Documentation | This report, `docs/CURRENT_STATE.md`, `docs/known-limitations.md` |

## Tests and evidence

| Check | Actual result |
|---|---|
| `npm test` | 60/60 pass. New/returning users, saved A→B→A, unknown name, temporary incorrect/unavailable OCR, stale/duplicate events, cross-account nonce/identity overrides, duplicate claims, real PostgreSQL-engine RLS and active-owner FK; existing social/authorization tests retained. |
| `npm run build` | Pass; existing large-bundle advisory remains. |
| `cargo test -p mapleocr-overlay --locked` | 9/9 pass, including authoritative browser identity, clearing stale identity and local guest OCR. |
| `cargo build --release --locked -p mapleocr-overlay` | Pass; updated executable rebuilt. |
| `npx tsx --env-file-if-exists=.env scripts/check-character-security.ts` | Configured PostgreSQL: both RLS flags/policies present; direct authenticated-role access denied; attempted cross-account insert rejected by RLS; temporary grants rolled back and denial rechecked. No test accounts/associations persisted. |
| Active-character Playwright integration | Pass with real initial native WGC ProudGay/Sleepywood, explicit confirmation, two isolated fixture-authenticated browsers, real local LiveKit and native overlay bridge. Later switches are controlled protocol fixtures. |
| LiveKit invariants | Same audio track and one join across character switches. Local mute, 40% individual volume (effective 0.32 at 80% master) and account block survived name changes. Reload reused a saved confirmation. Duplicate claims showed a warning and did not overwrite the other account. |
| Native overlay | Same participant names as website; 24-character visual fixture ellipsized without moving controls. Explicit PrintWindow captures below. No automatic screenshot logging. |
| Existing Party browser flow | Pass: link entry, authentication fixture, membership and removal/rejoin denial. |
| Existing real audio browser flow | Pass: audio reception, mute, deafen, local mute, blocking after reconnect and removal. |
| Existing Friends/Guild browser flow | Functional steps pass through search/request/call, persistent invitation, revoked-link denial and moderator promotion. Final existing Axe assertion fails on unchanged green-button contrast, 4.42 vs 4.5; therefore the full test is not reported as passing. |

PowerShell integration invocation, with a temporary local LiveKit server and an isolated overlay bridge already running:

```powershell
$env:TEST_LIVEKIT='1'
$env:TEST_NATIVE='1'
$env:OVERLAY_TEST_BRIDGE_PORT='18770'
npx playwright test tests/e2e/active-character.spec.ts --reporter=line
```

Images from the actual integration run:

- `artifacts/character-associated-native.png`: real initial WGC name, account menu and real LiveKit participant list.
- `artifacts/character-associated-overlay.png`: native window rendering with the same participants.
- `artifacts/character-associated-overlay-long.png`: actual native rendering of a controlled 24-character participant label.

Authentication in these browser tests is a fixture, not a real new Google OAuth sign-in. The initial OCR reading is real, while subsequent character changes are explicitly protocol fixtures. A physical in-game logout/login cycle remains manual. Ordinary desktop capture did not include the overlay over the fullscreen game; PrintWindow proves native rendering and state synchronization, not exclusive-fullscreen foreground composition.

## User flow and remaining limits

Refresh the website, connect MapleStory, choose the correct World and confirm the detected character once. Channel is not part of character confirmation. Future sessions with that saved name/World do not prompt again. World and Channel still control Map Voice room grouping independently. Rescan clears only the local character proposal and leaves map detection running. Local OCR/overlay testing remains available without sign-in.

OCR and browser-relayed observations cannot prove ownership or resist an adversarial client forging evidence. They grant no account or guild permissions. Duplicate claims are warnings, not exclusive reservations. Names not yet saved need confirmation even if the spelling is a stable OCR error. Associations are capped at 30 per account. Existing button contrast and large-bundle advisories remain separate issues. No new production Google sign-in or physical character-switch cycle was claimed.
