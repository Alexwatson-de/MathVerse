# MathVerse · release scope and validation

## 0.3.0 · Narrated lessons and explanation videos (29 December 2026)

**Deployed 29 December 2026** at the owner's request: [GitHub Pages](https://alexwatson-de.github.io/MathVerse/) and release [v0.3.0](https://github.com/Alexwatson-de/MathVerse/releases/tag/v0.3.0) (`MathVerse-macOS-arm64.zip`, 262 MB, SHA-256 `d94890dfbb09a0584c699825afa08b019eeae15a3a72ff937b85945e0381d298`; GitHub's own asset digest matches).

- **First CI run failed safely:** nothing was deployed. The Linux build of the audio test engine needs `libpipewire`/`libasound`, which GitHub's runner lacks. The workflow now installs them, then runs all 1,419 tests, builds and deploys; it also caches the pinned speech models.
- **Hosted checks after deploy (commit `8498e90`):**
  - The live `index` bundle and all 40 compared script files are byte-identical to the local build.
  - `coi-sw.js`, `tts/kokoro/*` (88 MB model) and the ORT runtime are served.
  - First visit in Chromium on the live URL: the page becomes cross-origin isolated through the service worker; the voice downloads (about 16 s), Heart narrates (Kokoro confirmed), Male → Michael, no novelty voices are offered, and there are 0 page errors.
  - The same check found that, right after switching to the system voice, the panel showed the previous voice's name for a moment ("Heart (system voice…)"). This is fixed in the next commit.
- **Learn workflows against the live URL** (Chromium + WebKit) found two first-visit problems in Chromium, both fixed and verified locally on a server that, like GitHub Pages, sends no isolation headers (`scripts/static-serve.mjs`):
  - **Lost clicks:** on the first visit the page reloads once when the isolation service worker takes control, and that reload discarded a quick click (the studio closed; the mode switch was lost). The page now stays hidden until that reload, which happens about 0.3 s after load. If it takes over 4 s the page is shown and the reload is skipped, so isolation starts on the next visit.
  - **Studio never opened:** the video studio could hang on "Opening…" while the voice downloaded. Over a thousand per-chunk progress updates kept starving React's lower-priority job of showing the code-split studio, which is never forced through. The studio is no longer code-split (about 60 KB; the video encoder still loads only on export), and download progress now updates at most four times a second.

### Voice update (29 December 2026, after first listening)

**Reported:** "the voice is like creepy old man". **Cause:** with no natural voice installed, the lesson fell back to the browser's system voice, and on this Mac the first English (US) voice is **Albert**, a macOS novelty character voice. Measured on the same text: Albert's pitch is 231 Hz with a 207–387 Hz spread and 3.5 % frame-to-frame jitter (the croak), against 1.3 % for Samantha.

**Changes:**
- **New default narrator: Heart**, from Kokoro-82M (Apache-2.0), a modern neural voice that runs in the browser (WebAssembly worker, 8-bit model, 88 MB + 0.5 MB per voice, SHA-256 pinned, self-hosted under `tts/kokoro/`).
  - It downloads itself on the first lesson, with a progress bar, then works offline. No click or setting is needed.
  - Female / Male picks Heart or Michael; ten Kokoro voices are listed (American and British).
  - Kokoro's own English front end is ported (number reading, punctuation pauses, espeak-ng phonemes via the `phonemizer` package with Kokoro's corrections).
- **System voices:** novelty voices (Albert, Bad News, Bells, Whisper, Zarvox…) are hidden and never chosen. The fallback ranks neural / Premium / Enhanced voices first, then natural standard voices (Samantha), with robotic ones last.
- **Removed:** the Norman Piper voice. Kristin stays as a smaller optional voice.
- **Speed:** synthesis runs on four WebAssembly threads where the page is cross-origin isolated (COOP + COEP `credentialless`: dev and preview servers, the desktop app, and a pass-through service worker on GitHub Pages). Measured real-time factor: 0.71–0.79 s per audio second, down from 1.56–1.73 single-threaded. Safari ignores `credentialless`, so it runs single-threaded; `require-corp` made WebKit block the app's own workers and was rejected.
- **Bug fixed while testing:** the synthesis queue let later scenes jump ahead of the sentence playback was waiting for, so the first lesson stalled for about a minute. `prioritize()` now always moves to the very front, and the controller asks for the awaited sentence first. After the fix, the first 6 s of a lesson play 9 s after Start on a first visit, including the 93 MB download.

**Evidence:**
- **Whisper transcription:** Heart and Michael samples transcribe word for word ("…The derivative of x squared is 2x, so at x equals 1 the slope is 2…").
- **Exported derivative video:** h264 + aac; transcribed correctly through the limit step.
- **First-visit check** (`browser/voice-check.mjs`): download progress, then "Heart · natural voice"; Kokoro synthesized the narration; Male → Michael; system engine → Samantha; no novelty voices offered; 0 page errors.
- **Tests:** 1,419 unit tests (new: Kokoro text front end with real espeak-ng, novelty-voice ranking, queue priority, controller asking for the awaited clip).
- **Listening:** samples are in `artifacts/voice-samples/` (`kokoro-af_heart.wav`, `kokoro-am_michael.wav`, and `system-albert.wav` for comparison). No human listening test beyond the report that triggered this change.

**Diagnosis before the change** (projectile, 1280 × 800). The 3D view occupied 572 × 583 px, about a third of the screen. The right panel scrolled to 2,055 px. One table listed 12 readouts at once, three overlays covered the scene, and 12 labels were visible. Narration was one `speechSynthesis` call per stage that read the label and symbol-laden text with no timing, no subtitles and nothing that could be recorded.

**What changed.**
- **Lesson structure for all 41 concepts:** what we are learning, the main formula, a large 3D demonstration, step-by-step explanation, the result, and a real-world application (`lead` and `application` for every concept).
- **Three view modes:**
  - **Learn** is the default. In it, the 3D view covers 50 % or more of a 1440 × 900 window.
  - **Interactive** is the 0.2.0 explorer, with the panel reorganised into concept and formula, key values, the current calculation, and collapsed grouped "Detailed calculations".
  - **Present**.
- **Validated lesson scripts:** hand-written for the five required demonstrations, and generated for the other 36 concepts from their stage texts.
- **Narration:** a self-hosted Piper voice, the system voice as a fallback, and optional speech servers. Synced subtitles and a transcript.
- **Sound:** original music and effects with ducking.
- **One audio-clock controller** drives the animation, narration, subtitles and sound together.
- **Video studio:** a timeline editor and single-file MP4/WebM export.

### Evidence

| Check | Result |
| --- | --- |
| Vitest, whole project ([output](artifacts/unit-results.txt)) | 1,410 / 1,410 in 33 files: the 1,054 tests from 0.2.0 plus the new tests below. |
| Lesson scripts (`tests/lessons/lessons.test.ts`) | **Every concept:** its lesson validates, starts with the intro, ends with the result, and has a lead and an application.<br>**Compiled scenes:** contiguous, with every sentence inside its scene.<br>**Five demonstrations:** every number in the narration at all three detail levels, the lead, question, result and application occurs in the model's own outputs; changing parameters changes the spoken values.<br>**Spoken text:** contains no LaTeX, symbols or unit abbreviations.<br>**Derivative:** the stated derivative of each function matches the model's slope.<br>**What each scene shows:** v_y = 0 at the projectile's apex; the pendulum is at rest at equilibrium, fastest at the bottom (slow motion) and momentarily still at the turning point; the matrix scenes show det = 0.9, 1 and 1 for scaling, rotation and shear; the Riemann sum approaches the integral. |
| Timeline and controller (`compile.test.ts`, `controller.test.ts`) | **Timing:** sentence and subtitle timing; the state at any time is identical however you get there, so seeking is exact; the camera glides without jumps and holds still while the narrator speaks; the soundtrack places each clip at its sentence.<br>**Edits:** narration, subtitles, timing, camera, order and skipped scenes, with the intro and result pinned.<br>**Controller against a scripted audio clock:** pause, resume and seek; previous and next; replay narration; end of lesson; waiting for a clip that has not been synthesized yet; the live voice holding the clock and pausing or resuming with the lesson; muting narration without stopping the animation; and keeping the position when the timeline changes. |
| Narration, audio, video units | **Narration (212 tests):** spoken-maths tables, plus every stage and formula of all 41 concepts converted without symbols; sentence splitting; DSP (time-stretch, pitch, resample) checked on test tones.<br>**Audio (59):** deterministic music and effects; narration ≥ 15 dB above the music under speech; music −28 to −20 dBFS between sentences; peaks ≤ −0.9 dBFS; effects within 50 ms of their cue; muted buses silent; scheduling and seek maths.<br>**Video (57):** safe areas, no overlap between subtitles and cards, wrapping, the formula fallback, every frame of the five lessons. |
| Chromium + WebKit on the dev server ([output](artifacts/browser-results.txt)) | 69 passed, 1 skipped.<br>**Learn mode, both engines:** the layout; subtitles following the narration; pause, resume, seek and step controls, replay narration, speed, subtitles toggle and transcript; a scripted system voice that hears "f of x equals x squared" and no symbols; every step of all five lessons (title, formula, at most four values, subtitle, rendered scene); Present and Interactive modes, with the mode saved across a reload.<br>**Studio, Chromium only:** a voice is installed, scenes are skipped and narration is edited, then one MP4 is exported and ffprobe confirms H.264 1280×720 + AAC 48 kHz, and the edited narration appears in the .srt.<br>**Other workflows:** the 50 graphing, studio and Explorer workflows from 0.2.0, with Explorer tests now opening Interactive mode.<br>**Skipped:** WebKit video export, see limits. |
| Production preview (`MV_URL=…5274`) | The Learn workflows: 19 passed, 1 skipped (as above). |
| Rendered videos ([report](artifacts/video/report.json), [frames](artifacts/video/frames/)) | **Real Piper narration, checked with ffprobe:**<br>• projectile 16:9 720p MP4 (h264 + aac): 115.16 s vs 115.12 s timeline<br>• derivative 9:16 short (h264 + aac): 91.31 / 91.27 s<br>• pendulum 1:1 WebM (vp9 + opus): 41.86 / 41.85 s<br>**Sound:** mean −22.7 to −22.9 dB in all three.<br>**Rendering:** 236–268 frames/s on the Mac GPU.<br>**Frames inspected:** real KaTeX formulas, key-value cards, two-line subtitles in the safe area, and labels clear of the subtitles. |
| Packaged macOS app ([output](artifacts/desktop-results.txt)) | **Bundled voice:** the app opens in Learn mode, plays a lesson past its first sentences, and the subtitle comes from the bundled Piper voice, offline.<br>**Video:** exports a narrated MP4 in which ffprobe finds video:h264 and audio:aac (about 24 s).<br>**0.2.0 checks:** Interactive mode, then the original Canvas, worker, save/reload, 3D and PNG-sequence checks. |
| Narration engine ([check](browser/narration-check.mjs)) | The Kristin voice installs from `/tts/` with no requests elsewhere.<br>**Speed:** 0.63–0.76 s of synthesis per audio second single-threaded on an idle machine (1.0–1.35 s under load).<br>**Intelligibility:** a Whisper transcription of the test sentences matched apart from the letter h heard as "age". |

### Five demonstrations
- **Projectile motion:** launch components, the rise with constant sideways speed, the apex (v_y = 0, height and time), the fall as a parabola, landing (time, range, impact speed), the second launcher (optional), and the result with sport and sprinkler uses. Values are grouped as Motion / Velocity / Acceleration / Results.
- **Differentiation:** choose P, secant slope, h → 0 (paced to the narration), tangent slope f′(x), slope traced as a new function, and the result with the speedometer example.
- **Integration (Riemann):** region and exact area, strips, blocks accumulating with a rising tone, error slivers, refinement to n = 64, and the limit as the integral.
- **Matrix transformation (3D):** scaling, rotation about z and shear, each with its own matrix shown as KaTeX; then volume = |det A| (measured), lines staying lines (optional, orbiting camera), and the result.
- **Pendulum:** equilibrium, displacement with stored energy, gravity's restoring component, fastest at the bottom (quarter-speed slow motion), turning point, oscillation and period (exact vs small-angle), energy exchange (optional), and the result with clocks.

### Issues found and fixed during verification
- **Floating-point noise:** a velocity of 5.33e-15 at the apex was shown in scientific notation. Panels and videos now share one number format: values under 1e-9 show as 0, trailing zeros are dropped, and small values use ×10⁻ⁿ.
- **Dragging:** a React warning on drag ("Cannot update a component while rendering") came from side effects inside a state updater in `setParam`; they now run outside it.
- **Toolbar:** with the mode switch added, the Interactive toolbar overflowed and the Maximize button sat under the panel. The toolbar now wraps onto a second row.
- **Live voice:** a live voice that never reports the end of a sentence could hold the lesson for ever. Holds now end after 4 s, and errors release them too.
- **Surface-flux text:** the advanced text printed "R^2sinvarphi dvarphi dtheta". It now prints readable Unicode.
- **This file:** TESTING.md itself was stored double-encoded ("Â·"), and has been repaired.

### Known limits of 0.3.0
- **WebKit / Safari:** the WebKit export was not run because the workflow skips video export outside Chromium. In WebKit, lessons, subtitles and the live voice pass, but video export depends on WebCodecs audio and video encoders, and formulas fall back to Unicode text where Safari blocks foreignObject drawing. Piper was checked in Chromium and Electron only.
- **Video needs a natural voice:** system voices cannot be recorded. Without an installed Piper voice (or a speech server), the studio previews with the live voice but exports require installing one, a 64 MB one-time download.
- **Build size:** `npm run build` fetches about 153 MB of speech assets, and the macOS app grows to about 412 MB unpacked (252 MB zipped). CI needs network access to Hugging Face for the two voice models (pinned by SHA-256).
- **Number checks:** they apply to the authored narration. Text typed into the video timeline editor is not checked, and the editor says so.
- **Speed changes:** these time-stretch narration on the main thread, about 0.6–2.5 s per minute of narration.
- **Not done:** no human listening test of voices, music or effects; no physical-phone test.
- **Machine load during the hosted checks:** this Mac was heavily loaded (load average 20–40, screen recording running), so live synthesis was slower than the idle figures (a 3.8 s sentence took 10–13 s).

## 0.2.0 · 3D Concept Explorer (28 December 2026)

Local Apple silicon development build. The 0.1.0 report below still describes the graphing studios, which were preserved and re-tested.

**What was added.** A primary 3D Concept Explorer with 41 demonstrations in all 12 requested categories, built on a new engine: deterministic timelines (`src/animations`), a WebGL host and scene toolkit with PBR materials, environment and shadow lighting, labels, picking and dragging (`src/visualization`), one module per concept (`src/concepts/<subject>`), shared physics (`src/simulations`), guided paths, presets, deep links and a validated scene-request system (`src/explorer`). MathVerse now opens on the Explorer; every earlier workspace remains in the navigation.

**Result classes.** Every live readout is tagged: *Exact* (closed form evaluated at the current values, e.g. projectile position, f′(x), eigenvalues, erf areas), *Numerical* (finite difference, quadrature, partial sums, RMS error), *Simulation* (RK4 integration or event-driven models, e.g. nonlinear pendulum, field lines, test-charge trajectory), *Measured* (read back from the generated geometry, e.g. parallelogram area, net area) or *Input*. Seeded experiments (Galton board, dice, confidence intervals) are reproducible from their seed and labelled as simulations.

### Evidence

| Check | Result |
| --- | --- |
| Vitest, whole project ([output](artifacts/unit-results.txt)) | 1,054 / 1,054 in 19 files: the 211 original tests plus 843 new concept tests |
| Concept contract test, every concept × 4 parameter sets | Metadata and sanitization; contiguous stages with Simple, Mathematical and Advanced text; `at(t)` pure under random evaluation order; finite transforms throughout the timeline; a scene scrubbed end → 0 → t renders identically to a fresh build at t; allocation counts stable across updates; full release on dispose |
| Reference mathematics and scene geometry, per subject | See below |
| Chromium + WebKit, production preview ([output](artifacts/browser-results.txt)) | 25 workflows per engine: 8 Explorer workflows plus the 17 original graphing, studio and export workflows |
| Packaged macOS app ([output](artifacts/desktop-results.txt)) | Signature and ZIP check; a disposable profile opens on the Explorer, renders a non-empty WebGL frame, switches concept, then runs the Canvas, symbolic worker, save/reload, 3D View and PNG-sequence checks |
| Visual review | All 41 concepts rendered in production Chromium at mid-timeline ([contact sheet](artifacts/Concept-Library.png), [individual frames](artifacts/concepts/)); 0 page errors |

Reference checks include:

- **Derivative:** the tangent passes through P with slope f′(x) along the whole sweep, for all four functions. Secant slope error falls monotonically to h = 0.001.
- **Riemann sums:** rule sums match hand values; errors are O(1/n) and O(1/n²); block heights equal f at the sample points (read from the instance matrices).
- **Solids of revolution:** volume π/5 by discs and π/2 by shells, cross-checked; every surface vertex lies at radius f(x).
- **Limits:** no filled point is drawn at a removable hole; one-sided values converge; infinite limits report the correct signs.
- **Motion:** velocity equals ds/dt; the car's position equals s(t); wheel angle equals distance / radius.
- **Gradient and critical points:** partials match finite differences; the tangent-plane normal is ∝ (−fₓ, −f_y, 1) in scene coordinates; contour vertices satisfy f = c; Hessian classifications are correct.
- **Chain, product and implicit rules:** composite derivatives and area identities are exact; dy/dx = −x/y.
- **Linear algebra:**
  - Av = λv for distinct, repeated, complex and 300 random matrices; det(AB) = det A · det B.
  - The transformed basis lands on A·eᵢ; measured area equals |det|.
  - The cross product is orthogonal and its length equals the area.
  - RREF and solution sets are correct, and the morphing planes keep the solution set.
- **Geometry:**
  - All 11 solids match their area and volume formulas, and V − E + F = 2.
  - Nets stay rigid and hinged; the measured net area equals the formula.
  - Conic points lie on both the cone and the plane to 1e-9.
  - Section areas match exactly, including the central hexagon of a cube.
  - Pythagoras pieces are congruent and unmirrored in every frame.
- **Mechanics:**
  - The projectile ball equals the kinematic position at every timeline position; vᵧ = 0 at the apex; range and flight time are analytic.
  - The small-angle period matches within 0.1%; the RK4 period matches the elliptic-integral period within 1e-7 at 60°, 120° and 170°.
  - Undamped energy drift is under 1e-6; spring closed forms satisfy the ODE and match RK4.
  - Collisions conserve momentum and give relative velocity −e × before; α = τ/I.
- **Waves and fields:**
  - Transverse beads move only perpendicular to the wave; longitudinal particles move only along it.
  - Standing waves equal the sum of the two travelling waves, and nodes stay fixed.
  - Interference and beat periods are correct; Fourier coefficients agree with Parseval; the square-wave Gibbs peak is ≈ 1.0895 of the jump.
  - Field lines are tangent to E (cosine > 0.999); test-charge energy drift is under 1e-6.
- **Advanced:**
  - Divergence and curl match finite differences; flux sums converge to 4π, and the divergence theorem holds.
  - Galton runs reproduce from their seed, and the mean is within 3 standard errors.
  - The die's top face matches the drawn outcome after every throw; erf areas agree to 1e-6.
  - The tesseract has 16 vertices and 32 edges of length 2, rotations preserve 4D length, and the w = 0 slice is a cube.
- **Scene requests:** the four example requests from the brief select the motion-with-car, sphere, cross-product and doubled-length pendulum templates. Unknown requests are refused. Local-model replies are restricted to catalogue ids, clamped, have unknown parameters reported, and never reach non-local hosts. Deep links are sanitized.

Browser workflows cover:

- autoplay and painted pixels;
- step, scrub, stage jump, speed, loop, stop and restart, with the apex readout highlighted in sync;
- parameter edits while paused that move the 3D ball and change the readouts, kept across reload;
- dragging P in the 3D scene;
- a natural-language scene build;
- explanation levels, inspecting an object, saving a preset, maximizing and restoring panels;
- a guided path → completion card → next concept;
- a sweep that opens every concept, renders it and checks that geometry does not accumulate;
- Canvas round trips.

### Issues found and fixed during verification

- **Scrub test:** caught hidden objects keeping stale transforms; the comparison now uses rendered state only.
- **Deep links:** the link was not updated after parameter edits, and was not cleared when leaving the Explorer, so a reload reopened an old scene.
- **Formula Explorer:** a scroll effect that returned a value made React crash when leaving the Formula Explorer.
- **Scene requests:** single-letter parameter names matched unrelated words, and the comparison template overwrote the primary launch instead of the comparison slot.
- **Projectile:** the flight is now shown at half speed; every displayed time is physical time.
- **Builder fixes:** the concept builders' own review fixed overlapping labels, clipped cameras, a wrong cut-angle label, an invisible particle trail, and arrows hidden by call order.

### Known limits of 0.2.0

- **Scope:** these are verified templates with parameters, not an open-ended scene generator. Requests outside the catalogue are declined. Linear systems use fixed equation patterns per situation, and the solids, surfaces and curves are chosen from lists rather than typed freely.
- **Physics:** idealized models only (no drag, friction or pivot losses unless a damping parameter exists). Collision bumpers compress visually while velocities change instantly. The resonance stage is a quasi-static sweep of the exact steady state, not a transient simulation. The magnetic compass needles point along the field without simulated swing.
- **Camera and helpers:** the camera follows stages only during playback (scrubbing keeps the current view). `solids-lab` ignores the helper-geometry toggle. The finite cone may hide the second hyperbola branch at some offsets; the caption says so.
- **Performance:**
  - Parameter changes rebuild the model on the main thread, at up to about 38 ms (surface flux), 24 ms (pendulum RK4) and 16 ms (field lines). Per-frame evaluation is under 0.2 ms and scene updates under 7 ms in tests. Expensive work was not moved into workers, because it runs once per parameter change rather than per frame.
  - The heaviest high-quality scenes draw about 250k–300k triangles.
  - Frame rate was not measured: other agents' rendering loaded the machine heavily during development (load average up to about 300).
  - The Explorer bundle is 1.7 MB minified (535 kB gzip) and lazy-loaded.
- **Not verified:**
  - live local-model scene requests (no Ollama server was running; replies are mocked in tests);
  - spoken narration quality;
  - touch input, real GPUs other than this Mac, and Low-quality visuals for every concept;
  - human teaching effectiveness;
  - the full sequence of every stage view under real-time playback.
- **Distribution:** the app is not notarized.
- **Hosted site:** GitHub Pages serves the same static build (CI runs the reference tests before each deployment). Projects live in the browser storage of the `alexwatson-de.github.io` origin. Safari/WebKit blocks the optional local-model connection (https page → http://localhost); the app explains this and the deterministic tools are unaffected.
  - All 38 deployed code files were compared byte for byte with a fresh local build and match.
  - Full Chromium + WebKit run against the public URL ([output](artifacts/live-browser-results.txt)): 48 passed, 1 skipped (the WebKit tutor case above), 1 failed. The failure was a race in the test's pause helper, which could check for the Pause button before autoplay had started. After fixing the helper, the 14 Explorer workflows passed against the public URL in both browsers, and the WebKit timeline case passed 3 of 3 repeats.

---

## 0.1.0 · graphing and studios (24 December 2026)

Local Apple silicon development build. **Not final acceptance of the complete roadmap.** The app contains working, connected subsets across the phases; the limits here are intentional release boundaries.

## How to interpret results

- **Symbolic:** formulas in the Symbolic inspector are computed on a constrained mathjs AST, with parameter symbols preserved. Formal derivatives apply only where the original expression is defined and differentiable. A polynomial primitive includes its single arbitrary constant. Unsupported operations return no formula or a diagnostic rather than an invented derivation. The Time Machine checks small integer linear expressions and returns exact rational solutions, or a contradiction/identity.
- **Numerical:** scalar values and measurements use floating point. `—` means undefined, nonfinite or unresolved, not zero. Accuracy varies with input scale and conditioning. The calculus lab uses refined finite differences and adaptive quadrature, with independent finite Riemann/trapezoid sums. One-sided limit estimates sample punctured neighborhoods; convergence is heuristic and never a proof.
- **Graph estimates:** adaptive paths and contours have finite resolution. The 2,048-interval inspection pass refines crossings and extrema; it does not certify a complete set of roots, range, domain, asymptotes or continuity. In particular, roots mean isolated candidates. An identically zero interval has no isolated roots. Very small holes, high frequencies, extreme scales or closely spaced features can alias. Inspectors truncate long lists. Use independent reference calculations before relying on a result.
- **Simulation:** ODE curves start at the given initial point and use fixed-step Euler or classical fourth-order Runge–Kutta in both directions, at most 2,000 steps per side. Reduce h to check convergence; singularities can be missed. Physics uses idealized equations, e.g. no drag or friction, a small-angle pendulum and undamped waves. Neither is an engineering solver. Random experiment outcomes are not exact probabilities.
- **AI:** explicitly requested, loopback-only plain text. Built-in analysis and project operations do not invoke it. No local service was listening at the default port during this build; the automated test uses an aborted request and an intercepted Ollama-compatible response, not a real model. No claim of model quality or real-server interoperability.

## Automated evidence

Release pass: 209/209 reference tests and 34/34 production browser flows (17 per engine). TypeScript and the optimized Vite build passed; `npm audit --omit=dev` reported zero known vulnerabilities.

- [Vitest output](artifacts/unit-results.txt): parser/notation/validation, numerical and symbolic analysis, linear algebra and constructions, solid sections, statistics, ODE and energy references, lesson content and grading, animation interpolation, local endpoint policy, project validation, curve breaks, term editing and audio.
- [Browser output](artifacts/browser-results.txt): production bundle, Chromium and WebKit using desktop-sized windows. Cases include editing, undo/redo, worker replacement after rapid edits, local reload, split and dock, downloads, invalid syntax, calculus, 3D, construction, simulations, lesson navigation, timeline export, notebook links and local tutor consent. These are automated user flows, not comprehensive coverage of all settings or physical devices.
- [Desktop output](artifacts/desktop-results.txt): Apple silicon Electron package, local ad-hoc signature, ZIP test and isolated-profile launch. The packager looks for an optional Apple `.icon`; a classic `.icns` is included instead. This is not a Developer ID signature, notarization or a test of Gatekeeper on another Mac.
- [Visual contact sheet](artifacts/Workspaces.png): real browser screenshots from the integration pass, not embedded UI assets. [Canvas](artifacts/Canvas.png), [3D](artifacts/Space.png), [geometry](artifacts/Geometry.png), [linear algebra](artifacts/Linear.png), [motion](artifacts/Motion.png).
- [GIF](artifacts/Waves.gif), [WebM](artifacts/Waves.webm), [MP4](artifacts/Waves.mp4): production Chromium animation output. `browser/codecs.mjs` checks decoded dimensions and frame counts via ffprobe. The short test is 0.5 s at 12 fps, six frames. GIF uses 800×500 and a quantized palette. Video uses VP9 or H.264 at 1280×800. Browser and OS codecs differ. ZIP export separately checks the PNG count, width and changing frame data. Export timing uses fixed playback samples, not screen recording.

The first development-server run caught a dependency optimization reload on first symbolic use. The optimizer now includes mathjs up front. Other integration fixes included a library scroll-effect teardown crash, an early desktop bundle-read restriction and test selectors that targeted the wrong controls. The initial desktop download check waited for a browser event that Electron does not expose here. The rerun set a temporary destination on the Electron host’s native download session and inspected the actual six-frame ZIP; it did not automate the human save dialog. [First desktop check](artifacts/desktop-first-check.txt) · [final desktop check](artifacts/desktop-results.txt) · [decoded media](artifacts/codec-results.txt). Tests use expected tolerances where exact equality would be inappropriate; for example:

| Reference | Check |
|---|---|
| x³ − 3x on [−2,2] | zeros −√3, 0, √3; max (−1,2); min (1,−2) |
| (x² − 4)/(x − 2) | f(2) undefined, two-sided limit near 4 |
| x² | slope 2 at 1; signed integral 9 on [0,3] |
| z = x² − 3y at (2,1) | gradient approximately (4,−3) |
| Five solids | 4,096 midpoint slices per solid compared to analytic volume |
| Odd square-wave harmonics | fundamental 4/π, third 4/(3π), absent seventh at 3 terms |

## Implemented boundaries and next work

| Phase | In this build | Not covered by this build |
|---|---|---|
| 1 · Foundation | Up to 32 ordered expressions; bounded real AST, earlier named functions, shared parameters, graphing and inspection, grouped visibility, multiple workspaces, local projects and version snapshots. | Full visual math typesetting editor, general CAS/domain proofs, arbitrary sets, complex arithmetic, sums/products, comprehensive natural language, input OCR and unconstrained panel rearrangement. |
| 2 · Calculus and algebra | Derivative, second derivative, secant, limits at finite points, integration and motion. Two 2D vectors, 2×2 matrix transformations, inverse, determinant, rank, trace, eigendirections and systems. | General symbolic integration/limits, all differentiation rules and guided proofs, general matrix dimensions, Gaussian-elimination/RREF walkthroughs, 3D vectors/systems. |
| 3 · Geometry | Editable triangle, polygon (≤12 vertices), segment, circle and dependent geometry. One explicit surface over [−5,5]², absolute height ≤ 6, partial derivatives, tangent plane, five solids, horizontal sections, xw rotation of a hypercube projection. | General geometric constraints, arbitrary conics or slicing angles, editable 3D vertices, implicit/parametric surfaces, arbitrary higher-dimensional transforms. |
| 4 · Labs | Sample statistics, histogram/box plot, correlation and linear fit, normal/binomial/Poisson, coin/dice/Monte Carlo π. Scalar first-order ODE and projectile/free fall, pendulum, spring–mass and waves. | Other distributions, queues, cards, more Monte Carlo experiments, symbolic ODE solving, higher-order ODE systems, general phase portraits, collisions, thermodynamics and electromagnetism. |
| 5 · Creative | Harmonic voices and Fourier square-wave approximation, safe-level limited PCM export, algebraic term surgery, two-function comparison and difference, integer linear steps, parameter-keyframe animation of 2D plots. | General audio-function synthesis, general algebraic proof animation, arbitrary camera/scene/object tracks or a Manim renderer. Timeline limited to 0.5–15 s, 12/24 fps and 32 keys per parameter; 80 MiB PNG cap. |
| 6 · Learning | 14 local records, search, bookmarks, worked examples and numeric/fraction practice with hints, self-contained explanations and optional local tutor transport. | Full difficulty-graded curriculum, all practice modalities and generative explanations verified against an actual running model. |
| 7 · Integration | Web and macOS arm64 build; browser-origin local storage, JSON backup, CSV data, 2D SVG/PNG, 3D PNG, LaTeX, print, WAV, animation and linked text/code/equation/table/graph notebook blocks. | Notarized multi-OS distribution, SQLite, notebook image/3D blocks, automatic report pagination, storage migration, broad hardware/performance and accessibility qualification. |

A saved document is not a recording of every transient UI state: playheads, running trials, temporary comparisons, selections and some experiment toggles reset. Projects are local; clearing browser data can erase them. Heavy sampling can still cost UI time despite parser limits, adaptive paths, lazy modules and worker-based symbolic analysis, inspection and GIF encoding. No frame-rate, browser universality, human usability or full mathematical coverage claim is made.
