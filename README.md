# Orca Studio

Orca Studio is a growing collection of practical tools, playful experiments, and small helpers for everyday family life. The original web apps are currently organized under the **Baby App** section. The project is built with plain HTML, CSS, and vanilla JavaScript, and is hosted as a static site with GitHub Pages.

## Features

### Baby Color Tap

Entry point: [`baby-app/baby-tap.html`](baby-app/baby-tap.html)

- Tap or click the screen to change the background color.
- Supports multi-touch input.
- Displays colorful ripple effects at touch locations.
- Plays randomized musical tones with the Web Audio API.
- Supports mouse, touch, and stylus Pointer Events.

### Baby Slide

Entry point: [`baby-app/baby-slide.html`](baby-app/baby-slide.html)

- Drag the outlined circle to interact with it.
- Includes inertia, damping, and central gravity.
- The circle wraps around when it leaves the screen.
- Screen wrapping triggers an arpeggio and particle explosion.
- The circle gradually returns to the center after release.

### Baby Piano

Entry point: [`baby-app/baby-piano.html`](baby-app/baby-piano.html)

- Plays a seven-key C major scale: Do, Re, Mi, Fa, Sol, La, and Si (C4–B4).
- Supports multi-touch, mouse, stylus, and keyboard (Enter/Space) input; slide across keys to play a glissando.
- Rotates to landscape automatically when held in portrait.
- Provides colorful, large keys designed for little hands.

### Baby Guitar

Entry point: [`baby-app/baby-guitar.html`](baby-app/baby-guitar.html)

- Uses the safe C major pentatonic notes so random play stays harmonious.
- Provides five open strings tuned to C3, G3, C4, E4, and G4.
- Supports multi-touch pressing and sliding across large strings; held strings keep gently pulsing.
- Generates soft plucked-string tones with the Web Audio API.

### White Noise Cycle

Entry point: [`baby-app/white-noise.html`](baby-app/white-noise.html)

- Seven sound types: white, pink, and brown noise, fan, rain, air conditioner, and stream.
- Six volume points blended smoothly over an adjustable 1–10 second cycle.
- The volume cycle runs on the Web Audio thread, so it keeps going with the screen off or the tab in the background.
- Settings are saved in a cookie and can be shared as a URL (`?setting=period-v1-…-v6-playhead-sound`).

### Pocket Battle (Link Cable)

Entry point: [`child-app/pocket_battle.html`](child-app/pocket_battle.html)

- Two phones pair by holding the A button within the same 4-second window, then both screens show the same trainer code.
- Blind partner pick, then a synchronized rock-paper-scissors battle resolved by the server.
- Reloading or briefly losing connection restores the current battle (per-tab `sessionStorage` token).
- Without a reachable server it falls back to single-device mode against a computer opponent.

The rules live in [`child-app/modules/battle-core.js`](child-app/modules/battle-core.js) and are shared by the page and the server. The server code (a Cloudflare Worker entry plus the `LinkCableArena` Durable Object) is in [`child-app/link-cable/`](child-app/link-cable/). It runs inside the same `orca-studio` Worker that serves the site, configured by [`wrangler.jsonc`](wrangler.jsonc) at the repo root: `/link` is the WebSocket endpoint and every other path is a static asset, so the page connects to `wss://<current host>/link`. Cloudflare Workers Builds redeploys both on every push to `main`; [`.assetsignore`](.assetsignore) keeps the server code out of the public assets.

```bash
npm install
npx wrangler dev                 # site + link server on http://localhost:8787
```

Open two tabs at `http://localhost:8787/child-app/pocket_battle.html` to test pairing locally. The page's Tailwind utilities are prebuilt into [`child-app/pocket_battle.css`](child-app/pocket_battle.css); run `npm run build:css` after changing classes in `pocket_battle.html` and commit the result. Add any extra page origins to `ALLOWED_ORIGINS` in `wrangler.jsonc`.

## Pages

| Page | Description |
| --- | --- |
| [`index.html`](index.html) | Orca Studio landing page and tool directory |
| [`baby-app/baby-tap.html`](baby-app/baby-tap.html) | Baby App · Baby Color Tap |
| [`baby-app/baby-slide.html`](baby-app/baby-slide.html) | Baby App · Baby Slide |
| [`baby-app/baby-piano.html`](baby-app/baby-piano.html) | Baby App · Baby Piano |
| [`baby-app/baby-guitar.html`](baby-app/baby-guitar.html) | Baby App · Baby Guitar |
| [`baby-app/white-noise.html`](baby-app/white-noise.html) | Useful Tools · White Noise Cycle |
| [`child-app/pocket_battle.html`](child-app/pocket_battle.html) | Child App · Pocket Battle (link cable battle) |
| [`author.html`](author.html) | Author profile and personal information |
| [`404.html`](404.html) | Custom 404 error page for GitHub Pages |

## Project Structure

```text
.
├── index.html                 # Orca Studio landing page
├── author.html                # Author profile page
├── 404.html                   # Custom GitHub Pages 404 page
├── favicon.svg                # Site icon
├── image/
│   └── profile.png            # Author profile photo
└── baby-app/                  # Baby App tools
    ├── baby-tap.html          # Baby Color Tap
    ├── baby-slide.html        # Baby Slide
    ├── baby-piano.html        # Baby Piano
    ├── baby-guitar.html       # Baby Guitar
    ├── white-noise.html       # White Noise Cycle (standalone, no shared modules)
    ├── common.css             # Shared Baby App styles
    └── modules/               # Small shared modules loaded per activity
        ├── audio.js           # Audio unlock, master limiter, tones, and arpeggios
        ├── model.js           # Shared colors, frequencies, and helpers
        └── visual.js          # Particle trails and explosions
```

## Usage

### Open directly

Open `index.html` in a browser to launch the app menu. To enable audio, click or touch the page before using the interactive features; some browsers block audio that starts without user interaction.

### Run a local static server

From the project root, start any static file server. For example:

```bash
python3 -m http.server 8080
```

Then open <http://localhost:8080>.

### Deploy with GitHub Pages

1. Push the project to a GitHub repository.
2. Open the repository's **Settings → Pages** section.
3. Select the branch containing the project and the `/ (root)` folder as the publishing source.
4. Save the configuration and open the generated Pages URL.

The publishing source must contain `index.html` at its top level. Pages under `baby-app/` use relative paths for shared resources, so preserve the existing directory structure. The custom `404.html` file is automatically used for missing pages.

The static site does not require Node.js, package installation, or a build step. Only the Pocket Battle server in `child-app/link-cable/` needs Node.js, through Wrangler (`package.json` at the repo root). The landing page and author page load Google Fonts; system fallback fonts are used if Google Fonts is unavailable.

## Technical Details

- **Frontend:** HTML5, CSS3, and vanilla JavaScript
- **Input events:** Pointer Events
- **Audio:** Web Audio API with single tones and arpeggios
- **Animation:** CSS Animation, `requestAnimationFrame`, and Web Animations API
- **Responsive design:** Desktop and full-screen mobile interaction
- **External resource:** Google Fonts, used only by the landing page and the author page

The files under `baby-app/modules/` provide the following shared functionality:

- `WebAudioEngine`: audio unlocking, single-tone playback, and arpeggios, routed through a master limiter so multi-touch chords do not clip.
- `ParticleEngine`: drag trails and edge-wrap explosions, capped at a fixed number of live particles.
- `BabyModel`: colors, musical frequencies, and random selection for Baby Color Tap.

## Browser Notes

- The latest versions of Chrome, Edge, Safari, or Firefox are recommended.
- iOS Safari requires a user touch before Web Audio can play sound.
- Interactive pages disable zooming, scrolling, and text selection to prevent accidental input during play.
- Audio playback also depends on browser autoplay policies and device volume settings.

## License

No open-source license is currently included. Contact the author before publishing, modifying, or redistributing this project.
