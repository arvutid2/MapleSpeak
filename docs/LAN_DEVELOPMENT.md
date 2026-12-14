# Maple Voice LAN development

LAN mode is an opt-in development convenience. Normal `npm run dev` behaviour
is unchanged and continues to bind the web server to `127.0.0.1`.

## Start on the MapleStory computer

From `E:\Maplespeak`, run:

```powershell
npm run dev:lan
```

The launcher selects the first private IPv4 address and prints it, for example:

```text
[web] starting Vite on 0.0.0.0:5173 (LAN: http://192.168.1.242:5173/)
```

Open that printed URL on the second computer. Both computers must be on the
same private network. The address can change after reconnecting to Wi-Fi, so
use the address printed by the current run.

If Windows Firewall asks about Node/Vite, allow it only on **Private
networks**. Do not create a Public-network rule. If the page is not reachable,
check that TCP 5173 is allowed on the Private profile and that the network is
not marked Public.

## What is and is not exposed

- Vite listens on `0.0.0.0:5173` only in `dev:lan` mode.
- The API remains on `127.0.0.1:3001`; Vite proxies `/api` locally, so the API
  port is not exposed to the LAN.
- Native `mapleocr` (8765) and the overlay control (8770) remain loopback-only.
  The second computer should select **Browser Detection**, not Native
  Detection. Native detection and the Windows overlay continue to run on the
  MapleStory computer.
- On the second computer, **Open overlay** opens the same Browser Mode state in
  a separate browser window. The host's native Windows overlay cannot be
  opened remotely by design. On LAN HTTP, Document Picture-in-Picture may be
  unavailable because the origin is not secure; the regular popup is the
  fallback. If it does not appear, allow popups for the LAN address.
- No server secrets are sent to the browser. The public Supabase publishable
  key is the only Supabase value used by the frontend.

## Google/Supabase redirects

The frontend uses its current browser origin for OAuth. When opened from the
LAN computer that is `http://192.168.1.242:5173/`, so add that exact URL (or a
carefully scoped `http://192.168.1.242:5173/**` entry) to Supabase Auth's
allowed redirect URLs. Keep Google's OAuth client callback set to Supabase's
callback URL:

```text
https://<project-ref>.supabase.co/auth/v1/callback
```

To print the current LAN redirect address and check the public Supabase
settings, run this on the MapleStory computer:

```powershell
npm run supabase:check -- --lan
```

The public Supabase settings endpoint may not expose the redirect allow-list;
when it says `not reported`, verify the URL manually in Dashboard →
Authentication → URL Configuration → Redirect URLs.

Do not put the Google client secret, LiveKit secret, database URL or service
role key in frontend code.

## Browser capture and microphone limitations

The page itself can load over plain LAN HTTP, but Chrome/Edge may reject
`getDisplayMedia()` and `getUserMedia()` from a non-secure LAN origin. In that
case authentication/page loading can work while screen or microphone capture
is blocked. For a real two-computer browser test, use HTTPS for the LAN origin
(a locally trusted certificate/reverse proxy), or temporarily use a dedicated
test browser profile with the browser's insecure-origin-as-secure development
flag. Do not use that flag for normal browsing.

`localhost`/`127.0.0.1` are treated as secure-context exceptions by browsers;
the LAN address is not. This is a browser security limitation, not an OCR or
LiveKit failure.

## Opt-in LAN OCR diagnostics

Normal LAN mode does not save screen frames. To mirror a small, bounded set of
Browser Detection failure samples from the second computer into the host
checkout, start the host with:

```powershell
npm run dev:lan:diagnostics
```

Then enable Browser Detection and **Keep failed detection samples on this
device** (or use **Save diagnostic now**) on the second computer. The files are
written by the host Vite process to:

```text
E:\Maplespeak\.local\ocr-failures
```

The mirror is development-only, opt-in, limited to five samples / 20 MB with a
one-minute failure cooldown, and is not sent to Supabase or any cloud service.
Stop and restart with ordinary `npm run dev:lan` to disable LAN frame
mirroring.

Each mirrored sample contains the selected game-window frame, the exact map
and character crops, and JSON describing the source dimensions, scale, layout,
anchor scores, ROI coordinates, raw OCR, normalized/validated values and the
reason recognition was accepted or rejected. It does not capture every frame.

Game graphics options are useful context, but they are not read automatically
from the game UI. The detector primarily needs the native delivered frame
size, UI scale/layout and capture settings. If a failure depends on a custom
UI-size or fullscreen setting, record that setting in the report or capture a
second normal gameplay frame; leave the Options dialog closed when collecting
the primary regression frame so it does not obscure the HUD.
