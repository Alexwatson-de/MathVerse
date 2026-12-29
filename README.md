# MathVerse · 0.3.0

A local-first mathematical studio. Watch a concept happen in 3D, pause it, change its parameters, and connect it to the equation behind it. Then take the mathematics further on the graphing canvas, in the calculus lab or in an animation. This is an **engineering preview**. See [verification and scope](TESTING.md).

**Open in the browser:** https://alexwatson-de.github.io/MathVerse/ (GitHub Pages, deployed from `main` by [this workflow](.github/workflows/pages.yml) after the reference tests pass). Projects are stored in your browser on this device.

**Apple silicon macOS:** download `MathVerse-macOS-arm64.zip` from the [latest release](https://github.com/Alexwatson-de/MathVerse/releases/latest). The app uses its own local profile and ships its renderer, fonts and mathematical engine. It is ad-hoc signed, not notarized: on first launch, Control-click the app and choose **Open**. No account or AI model is needed.

![3D Concept Explorer: the gradient on a paraboloid](artifacts/concepts/gradient.png)

[All 41 concepts](artifacts/Concept-Library.png) · [pendulum](artifacts/concepts/pendulum.png) · [Mathematical Canvas](artifacts/Canvas.png) · [earlier workspaces](artifacts/Workspaces.png) · [example MP4](artifacts/Waves.mp4)

## Narrated lessons and explanation videos (new in 0.3.0)

Every concept now opens as a **lesson** with the same structure: what we are learning (one sentence), the main formula, a large 3D demonstration, step-by-step explanation, the result, and where it is used in the real world.

- **Three modes** (top right): **Learn** is distraction-free: a large 3D view, one step at a time, the formula, at most four key values, the current calculation and the explanation, with a bottom bar for play/pause, previous/next step, restart, replay narration, speed, subtitles, transcript, sound and full screen. **Interactive** is the full laboratory with the library, parameters and every value. **Present** keeps only the picture, the formula, subtitles and minimal controls.
- **Narration** comes only from verified lesson scripts. Every number the narrator says is read from the concept's own model, so changing a parameter changes the narration. Mathematics is spoken as words ("the derivative of x squared is 2 x", "9.81 meters per second squared"), never as LaTeX or symbols. Subtitles are synced sentence by sentence and highlighted in the step panel; the transcript is clickable and downloadable (.txt, .srt).
- **Voices:** the narrator is **Heart**, a natural neural voice (Kokoro-82M, Apache-2.0) that runs on your computer. It downloads by itself on the first lesson (about 90 MB, from this site, with progress shown) and then works offline. **Female / Male** picks the best voice of each (Heart / Michael); ten Kokoro voices are listed, American and British. Without WebAssembly or network the most natural system voice speaks live (macOS novelty voices such as Albert are never used). You can also point MathVerse at your own OpenAI-compatible or Piper HTTP speech server. Choose voice, gender, rate, pitch, volume, accent, pause between sentences and explanation detail (Simple / Standard / Detailed), and preview the voice. No paid service or key is needed.
- **Sound:** four original background tracks (calm, focus, night, bright) that dip under speech, and six subtle effects at meaningful moments (selecting a point, changing step, a rotation, an impact, accumulation, revealing the result). Narration, music and effects have separate switches and volumes.
- **One clock:** lesson time comes from the audio clock, so pausing stops the narration at the same word, seeking picks the right sentence, and pictures, subtitles and sound cannot drift. With the natural voice, playback waits at a sentence that is still being synthesized; with the system voice, the lesson waits for the voice to finish a sentence.
- **Camera work** is planned per step: smooth glides between views during the lead-in, then a still camera while the narrator speaks (gentle orbits for solids). Orbiting yourself pauses the lesson camera until the next step.
- **Create video** (Learn header or Interactive toolbar): pick the concept, explanation level, length (full or short), voice, music and subtitles; choose 16:9, 9:16 or 1:1 at 720p or 1080p, MP4 or WebM. The preview shows exactly what will be exported. The **timeline editor** edits each scene's narration and subtitles, regenerates one scene's audio, changes animation time and camera, reorders or skips scenes. Export renders one file with the 3D picture, formula and value cards, burned-in subtitles, narration, music and effects (H.264 + AAC MP4 or VP9 + Opus WebM), plus the .srt and the resolved lesson script (.json).

The five hand-written lessons are **projectile motion**, **the derivative**, **integration (Riemann sums)**, **matrix transformations in 3D** (scaling, rotation and shear with the matrix shown) and **the pendulum** (equilibrium, displacement, gravity's restoring force, speed, turning point, period). The other 36 concepts get lessons built from their own verified step texts. How lessons are written: [src/lessons](src/lessons/).

## 3D Concept Explorer (opens first)

41 interactive demonstrations across 12 subjects. Each one has a staged timeline, a live equation, classified numerical readouts and explanations at three levels.

| Subject | Demonstrations |
| --- | --- |
| Calculus | secant → tangent, limits and continuity, position/velocity/acceleration with a car, chain rule as linked machines, product and quotient rules as a growing slab, extrema and inflection, implicit differentiation, Riemann accumulation, solids of revolution (discs and shells) |
| Multivariable | gradient, tangent plane and directional derivative; critical points and the Hessian test; 3D vector fields with divergence and curl; flux through surfaces and the divergence theorem |
| Linear algebra | vector operations (sum, difference, dot, cross with right-hand rule, projection, unit vector); 2×2 and 3×3 transformations of grids and objects; eigenvectors; systems of three planes with Gaussian elimination |
| Geometry, trigonometry, algebra | solids lab with nets, measurements and volume; conic sections with Dandelin spheres; real cross-sections and Cavalieri; Pythagoras by rigid rearrangement; unit circle generating sine and cosine; completing the square with tiles |
| Mechanics and ODEs | projectile comparison, nonlinear vs small-angle pendulum, spring–mass–damper regimes and phase space, collisions with restitution, rotational dynamics, circular motion with a cut string |
| Waves and fields | transverse/longitudinal particles, standing waves and resonance, two-source interference, beats, Fourier series with epicycles, electric field lines and a moving test charge, magnetic field of a wire |
| Probability, advanced | Galton board, dice and the law of large numbers, bivariate and 1D normal distributions, tesseract construction, rotation, projection and slices |

1. MathVerse opens on a lesson in **Learn** mode (press **Start lesson**; Space pauses, ← / → change step, R replays the narration, C toggles subtitles, M mutes the narrator). In **Interactive** mode, **Space** plays or pauses, **← / →** step one frame (hold Shift for one second), and **, / .** change stage. The timeline also has stop, restart, replay stage, loop, 0.25×–2× speed and labelled stage blocks you can click.
2. **Drag** to orbit, right-drag or two-finger drag to pan, scroll to zoom. Use **Camera view** for preset angles; the reset button returns to the stage's view. While playing, the camera follows the stages until you move it yourself.
3. **Pause anywhere and inspect.** Click an object for its values. Change a parameter in **Controls** while paused: scene, equation and readouts update at the same instant. Some points, such as P on the derivative curve, can be dragged directly in the scene.
4. The **Concept and formula** panel shows what you are learning, the formula for the current stage, a few key values and the current calculation with today's numbers substituted. **Detailed calculations** (collapsed) holds every readout grouped (for example Motion / Velocity / Acceleration), with charts and a "more decimal places" switch. Values carry **Exact**, **Numerical**, **Simulation**, **Measured** or **Input** tags; approximate values are marked ≈. **Explanation** switches between Simple, Mathematical and Advanced; click any step to jump to it.
5. **Describe what you want to see**, for example "Show how a pendulum behaves when its length is doubled" or "Create a 3D explanation of the cross product". A local rule matcher selects a verified template and lists the parameters it will set before you build the scene. A configured local Ollama model can also suggest a template, but its reply is checked against the catalogue and clamped to safe ranges; it never runs code or supplies mathematics. Unknown requests get a "no verified template" message instead of an unrelated scene.
6. **Guided paths** chain demonstrations (e.g. limits → derivatives → … → solids). **Save to My library** stores the current parameters and time as a personal experiment. The address bar carries a shareable link (`#concept=pendulum&L=3&t=4.5`).
7. Hide the library or panels, drag the panel edge, maximize the viewport or go full screen. **Low** quality halves pixel density and turns off shadows for slower machines. Save a PNG of the current frame from the toolbar.

Authoring new demonstrations: see [src/concepts/README.md](src/concepts/README.md). Every registered concept is automatically checked by the contract tests.

## Graphing canvas in three minutes

1. In **Wave Interference** drag `a` or click its play icon. Click the curve to move its trace marker. Drag the background to pan, scroll to zoom at the pointer, double-click to reset. Try the pin tool, then drag the point. The sliders icon edits bounds; the two-column button separates curves. Resize the dividers or dock Analysis on the right.
2. Use the project menu for a **new project**. Click the expression and type `f(x) = x^2 - 4x + 3`. The zeros should be near 1 and 3. Click **Symbolic**. Add `g(x) = f(x) + a` and move `a`: both expressions share one version of `f`.
3. Choose **Calculus Studio** from the left menu, select `f`, and drag across the graph. At x = 2 its tangent is horizontal. In **Integral**, use bounds 1 and 3: the signed integral is −4/3, not +4/3. Change the number of subdivisions and compare the sums.
4. Try `z = a sin(x) cos(y)` and choose **3D View**. Drag to orbit, shift-drag to pan. Try **Solids** for a horizontal cross-section, or **4D** to rotate a projected hypercube.
5. In **Animation Studio**, use the project with `a`. Scrub, change a track value, and choose an easing curve. Export a short sequence first. PNG sequences are zipped; GIF is encoded in a worker. MP4 and WebM require a compatible browser encoder. For video the frame count rounds to the nearest whole frame.
6. **Save** a version and export **JSON** for a portable copy. To transfer between the browser and desktop app use JSON, not browser storage. The gear menu has theme and panel reset controls. The menu icon expands the workspace names.

### Inputs

| Try | What to expect |
| --- | --- |
| `y=ax^2+bx+c` | Three shared sliders. New, unset coefficients start at 1. |
| `f(x)=sin(x)+cos(2x)` | Radians. Define named functions before referring to them. |
| `y=\frac{x^2-4}{x-2}` | Supported LaTeX subset. The function is missing at x = 2. |
| `{x^2 when x >= 0, -x when x < 0}` | Piecewise, first matching case. |
| `x=t^2, y=t^3` · `r=2+3*cos(theta)` | Parametric t ∈ [−π,π] · polar angle ∈ [0,2π]. |
| `x^2+y^2=16` · `y>x^2` | Implicit zero contour · positive residual shading. |
| `field(-y,x)` · `[(-2,1),(1,2),(2,4)]` | Normalized vector directions · scatter plot. |
| `Show me a sine wave with twice the normal frequency.` | Local pattern matching, no network request. |
| `integral(x^2, x)` · `lim(x -> 2) (x^2-4)/(x-2)` | Click the offered experiment to open Calculus with the underlying function. |
| `dy/dx=2x` · `2x+5=15` · `A=[[2,1],[0,1]]` | Follow the suggestion for ODE, Time Machine or matrix transformation. |
| `Find the volume of a sphere with radius 5.` | Follow the suggestion to a solid with radius 5. |

Use `*` when adjacency is ambiguous, especially before parentheses. The editor is a notation field with typeset preview, a symbol keyboard and limited completions, not a full LaTeX compiler. Menu shortcuts use ⌘ on macOS, Ctrl elsewhere: **K** workspaces, **E** expression, **S** checkpoint, **Z** undo, **Shift+Z** redo. **Esc** leaves focus or presentation mode.

### Projects and privacy

- Autosave uses origin-local storage with validated JSON. Each document holds ordered expressions, settings, parameters, graph bounds, notes, notebook blocks, bookmarks and saved track data. History stores the last ten manual checkpoints; opening a checkpoint creates a separate copy. The current session also has coalesced undo/redo. A storage failure is shown in the toolbar; export JSON before closing. Avoid editing the same project in multiple windows.
- JSON import creates a new ID. Toolbar CSV import takes up to 64 numeric x,y pairs with optional `x,y` header. Use the Statistics panel for larger one/two-column data (up to 2,000 observations). Toolbar CSV **export** is a sampled table of visible Cartesian curves, not a lossless project format. Graph exports target the first visible SVG plot or a 3D canvas PNG. Print uses the host's print dialog, not a paginated mathematical report.
- **AI Tutor** has deterministic context without a model. On the hosted GitHub Pages site (https), browsers restrict calls to http://localhost: Safari blocks them outright and other browsers may ask for local-network permission. For the optional local model, use the desktop app or a local run (`npm run dev`), or start Ollama with `OLLAMA_ORIGINS=https://alexwatson-de.github.io`. Everything else works without a model. For optional inference start a trusted local Ollama server, allow the specific client origin if required, enter the loopback HTTP origin and an installed model name. The desktop origin is `mathverse://local`; the browser preview is `http://127.0.0.1:5274`. Review the context, then explicitly click **Send to local model**. Off-device endpoints and redirects are rejected. Replies are untrusted plain text, never automatic edits. Use an offline model; MathVerse cannot control what a user-operated service does after it receives a request.

## Develop

Use Node 24 and npm. From this folder:

```sh
npm ci
npm run dev                 # http://127.0.0.1:5273
npm test                    # Vitest reference cases
npm run tts                 # fetch the self-hosted speech runtime and voices into public/tts/ (also runs before build)
npm run build               # TypeScript + production assets in dist/
npm run preview             # http://127.0.0.1:5274
```

In a second terminal, with preview running:

```sh
npx playwright install chromium webkit  # if not already installed
MV_URL=http://127.0.0.1:5274 npm run e2e
node browser/visual.mjs
node browser/codecs.mjs                 # requires ffprobe for decoding checks
node browser/concept-sheet.mjs          # renders all 41 concepts → artifacts/concepts/, Concept-Library.png
node browser/concept-shot.mjs pendulum 3,9 L=2.5   # one concept at chosen times (uses the dev server)
node browser/learn-shot.mjs projectile 6           # Learn / Present / Interactive / video studio screenshots
node browser/voice-check.mjs derivative            # first visit: natural voice downloads, narrates, voice settings
node browser/kokoro-check.mjs af_heart,am_michael   # natural-voice speed; writes artifacts/voice-samples/*.wav
node browser/narration-check.mjs                   # the smaller Piper fallback voice
node browser/audio-check.mjs                       # music, effects, ducking and live clock checks
node browser/video-check.mjs                       # renders three lesson videos and checks them with ffprobe
```

`npm run desktop` builds and launches Electron. `npm run package:mac` builds and ad-hoc signs the arm64 application on a Mac with Command Line Tools. `sh scripts/verify-mac.sh` checks the archive and exercises the packaged application in a disposable profile. `node scripts/art.mjs` regenerates the icon and composes the screenshot contact sheet on macOS. Dependencies and Playwright browsers may require network access during installation, not during ordinary desktop use.

## Architecture

3D Concept Explorer:

- `src/animations/timeline.ts`: deterministic timeline primitives (easing, keyframes, stage sequencing, playback, seeded PRNG). Every scene state is a pure function of parameters and time, so scrubbing, reversing and restarting never depend on the previous frame.
- `src/visualization/`: `host.ts` owns one WebGL renderer, camera tweening, orbit controls, ACES tone mapping, environment and shadow lighting, label layer, picking, dragging and on-demand rendering; `kit.ts` is the disposable scene toolkit (rods, arrows, tubes, grid-shaded surfaces, instancing, labels, axes); `materials.ts` holds metal, plastic, matte, glass and glow materials and the surface-grid shader.
- `src/concepts/<subject>/`: one module per demonstration. `model(values)` is pure mathematics that returns stages, charts and `at(t)` frames; `scene(kit, values)` builds geometry once and positions it from each frame. Expensive work (RK4 integration, field-line tracing, event-driven collisions, seeded experiments) is precomputed once per parameter change. `src/simulations/` holds the shared physics. `registry.ts` discovers subject folders automatically; `paths.ts` defines guided sequences.
- `src/explorer/`: the workspace (library, timeline, panels, presets, deep links), the `Viewport` lifecycle (one host, one kit per build, full disposal), charts, and `intent.ts`, the rule-based and optional local-model scene configurator, which only selects catalogued templates and sanitizes their parameters.

Lessons, narration, sound and video (one service per job):

- `src/lessons/`: `schema.ts` (zod-validated lesson scripts: scene id, title, animation window, values, camera, narration at three levels, subtitle override, formula, key values, sound cues), `scripts/*.ts` (the five hand-written lessons; numbers come from `facts.ts` readers over the model), `registry.ts` (generic lessons from stage texts for every other concept), `compile.ts` (timing from measured clip lengths, `stateAt(t)` and `cameraAt(t)` as pure functions of lesson time, timeline edits), `controller.ts` (the single clock: audio-clock playback, waiting for synthesis, live-voice holds), `soundtrack.ts` (clips, cues, speech spans, .srt) and `present.ts` (key values, groups, precision).
- `src/narration/`: `speech.ts` turns written mathematics and TeX into spoken English; `sentences.ts`, `dsp.ts` (resample, WSOLA time-stretch, pitch, trim, loudness), `cache.ts` (memory + IndexedDB), `settings.ts`, `service.ts`, and engines: `piper.ts` + `piper.worker.ts` (onnxruntime-web and the espeak-ng phonemizer, self-hosted under `public/tts/` by `scripts/fetch-tts.mjs` with pinned SHA-256), `system.ts` (SpeechSynthesis, live only) and `http.ts` (user-configured speech servers).
- `src/audio/`: original procedural music (`music.ts`) and effects (`sfx.ts`), the offline mixer with ducking and a limiter (`mixer.ts`), the live Web Audio player whose clock drives the lesson (`player.ts`, `schedule.ts`), and stored levels (`settings.ts`).
- `src/video/`: frame layout and safe areas for 16:9 / 9:16 / 1:1, KaTeX rasterization with a Unicode fallback, overlay drawing, and `render.ts`, which renders every frame with an off-screen host and muxes it with the mixed soundtrack through WebCodecs and mediabunny into one MP4 or WebM.

Graphing and studios:

- `src/engine/parserSyntax.ts`, `parserExpression.ts`, `parserFormat.ts`, `parser.ts`: bounded grammar → typed expression tree → numeric closures, dependency expansion, metadata and KaTeX. No user expression is executed as JavaScript. `commands.ts` only offers recognized, local, whole-input shortcuts.
- `src/engine/analysis.ts`, `inspect.worker.ts`, `symbolic.ts`, `symbolic.worker.ts`: separate real numerical methods and a bounded mathjs symbolic engine. Worker scheduling rejects stale inspection snapshots and terminates obsolete symbolic tasks. `src/engine/plot.ts` owns coordinate mapping, adaptive sampling and marching triangles.
- `src/project.ts` owns the versioned project schema and persistence. `src/ui` shares graph, input, inspector, download and workspace contracts. The app registers lazy-loaded workspaces in `src/studios/index.tsx`. Studio settings are namespaced in the same project document. `libraryData.ts` holds the extensible lesson records.
- `desktop/` hosts the same static bundle in a sandboxed Electron renderer, without Node access in the UI. `scripts/package.mjs` stages runtime assets and third-party notices. There is no hosted database, remote math service, telemetry, or paid dependency at runtime.
