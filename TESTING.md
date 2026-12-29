# MathVerse Â· release scope and validation

## 0.2.0 Â· 3D Concept Explorer (28 December 2026)

Local Apple silicon development build. The 0.1.0 report below still describes the graphing studios, which were preserved and re-tested.

**What was added.** A primary 3D Concept Explorer with 41 demonstrations in all 12 requested categories, built on a new engine: deterministic timelines (`src/animations`), a WebGL host and scene toolkit with PBR materials, environment and shadow lighting, labels, picking and dragging (`src/visualization`), one module per concept (`src/concepts/<subject>`), shared physics (`src/simulations`), guided paths, presets, deep links and a validated scene-request system (`src/explorer`). MathVerse now opens on the Explorer; every earlier workspace remains in the navigation.

**Result classes.** Every live readout is tagged: *Exact* (closed form evaluated at the current values, e.g. projectile position, fâ²(x), eigenvalues, erf areas), *Numerical* (finite difference, quadrature, partial sums, RMS error), *Simulation* (RK4 integration or event-driven models, e.g. nonlinear pendulum, field lines, test-charge trajectory), *Measured* (read back from the generated geometry, e.g. parallelogram area, net area) or *Input*. Seeded experiments (Galton board, dice, confidence intervals) are reproducible from their seed and labelled as simulations.

### Evidence

| Check | Result |
| --- | --- |
| Vitest, whole project ([output](artifacts/unit-results.txt)) | 1,054 / 1,054 in 19 files: the 211 original tests plus 843 new concept tests |
| Concept contract test, every concept Ã 4 parameter sets | Metadata and sanitization; contiguous stages with Simple, Mathematical and Advanced text; `at(t)` pure under random evaluation order; finite transforms throughout the timeline; a scene scrubbed end â 0 â t renders identically to a fresh build at t; allocation counts stable across updates; full release on dispose |
| Reference mathematics and scene geometry, per subject | See below |
| Chromium + WebKit, production preview ([output](artifacts/browser-results.txt)) | 25 workflows per engine: 8 Explorer workflows plus the 17 original graphing, studio and export workflows |
| Packaged macOS app ([output](artifacts/desktop-results.txt)) | Signature and ZIP check; a disposable profile opens on the Explorer, renders a non-empty WebGL frame, switches concept, then runs the Canvas, symbolic worker, save/reload, 3D View and PNG-sequence checks |
| Visual review | All 41 concepts rendered in production Chromium at mid-timeline ([contact sheet](artifacts/Concept-Library.png), [individual frames](artifacts/concepts/)); 0 page errors |

Reference checks include:

- **Derivative:** the tangent passes through P with slope fâ²(x) along the whole sweep, for all four functions. Secant slope error falls monotonically to h = 0.001.
- **Riemann sums:** rule sums match hand values; errors are O(1/n) and O(1/nÂ²); block heights equal f at the sample points (read from the instance matrices).
- **Solids of revolution:** volume Ï/5 by discs and Ï/2 by shells, cross-checked; every surface vertex lies at radius f(x).
- **Limits:** no filled point is drawn at a removable hole; one-sided values converge; infinite limits report the correct signs.
- **Motion:** velocity equals ds/dt; the car's position equals s(t); wheel angle equals distance / radius.
- **Gradient and critical points:** partials match finite differences; the tangent-plane normal is â (âfâ, âf_y, 1) in scene coordinates; contour vertices satisfy f = c; Hessian classifications are correct.
- **Chain, product and implicit rules:** composite derivatives and area identities are exact; dy/dx = âx/y.
- **Linear algebra:**
  - Av = Î»v for distinct, repeated, complex and 300 random matrices; det(AB) = det A Â· det B.
  - The transformed basis lands on AÂ·eáµ¢; measured area equals |det|.
  - The cross product is orthogonal and its length equals the area.
  - RREF and solution sets are correct, and the morphing planes keep the solution set.
- **Geometry:**
  - All 11 solids match their area and volume formulas, and V â E + F = 2.
  - Nets stay rigid and hinged; the measured net area equals the formula.
  - Conic points lie on both the cone and the plane to 1e-9.
  - Section areas match exactly, including the central hexagon of a cube.
  - Pythagoras pieces are congruent and unmirrored in every frame.
- **Mechanics:**
  - The projectile ball equals the kinematic position at every timeline position; váµ§ = 0 at the apex; range and flight time are analytic.
  - The small-angle period matches within 0.1%; the RK4 period matches the elliptic-integral period within 1e-7 at 60Â°, 120Â° and 170Â°.
  - Undamped energy drift is under 1e-6; spring closed forms satisfy the ODE and match RK4.
  - Collisions conserve momentum and give relative velocity âe Ã before; Î± = Ï/I.
- **Waves and fields:**
  - Transverse beads move only perpendicular to the wave; longitudinal particles move only along it.
  - Standing waves equal the sum of the two travelling waves, and nodes stay fixed.
  - Interference and beat periods are correct; Fourier coefficients agree with Parseval; the square-wave Gibbs peak is â 1.0895 of the jump.
  - Field lines are tangent to E (cosine > 0.999); test-charge energy drift is under 1e-6.
- **Advanced:**
  - Divergence and curl match finite differences; flux sums converge to 4Ï, and the divergence theorem holds.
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
- a guided path â completion card â next concept;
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
  - The heaviest high-quality scenes draw about 250kâ300k triangles.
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

## 0.1.0 Â· graphing and studios (24 December 2026)

Local Apple silicon development build. **Not final acceptance of the complete roadmap.** The app contains working, connected subsets across the phases; the limits here are intentional release boundaries.

## How to interpret results

- **Symbolic:** formulas in the Symbolic inspector are computed on a constrained mathjs AST, with parameter symbols preserved. Formal derivatives apply only where the original expression is defined and differentiable. A polynomial primitive includes its single arbitrary constant. Unsupported operations return no formula or a diagnostic rather than an invented derivation. The Time Machine checks small integer linear expressions and returns exact rational solutions, or a contradiction/identity.
- **Numerical:** scalar values and measurements use floating point. `â` means undefined, nonfinite or unresolved, not zero. Accuracy varies with input scale and conditioning. The calculus lab uses refined finite differences and adaptive quadrature, with independent finite Riemann/trapezoid sums. One-sided limit estimates sample punctured neighborhoods; convergence is heuristic and never a proof.
- **Graph estimates:** adaptive paths and contours have finite resolution. The 2,048-interval inspection pass refines crossings and extrema; it does not certify a complete set of roots, range, domain, asymptotes or continuity. In particular, roots mean isolated candidates. An identically zero interval has no isolated roots. Very small holes, high frequencies, extreme scales or closely spaced features can alias. Inspectors truncate long lists. Use independent reference calculations before relying on a result.
- **Simulation:** ODE curves start at the given initial point and use fixed-step Euler or classical fourth-order RungeâKutta in both directions, at most 2,000 steps per side. Reduce h to check convergence; singularities can be missed. Physics uses idealized equations, e.g. no drag or friction, a small-angle pendulum and undamped waves. Neither is an engineering solver. Random experiment outcomes are not exact probabilities.
- **AI:** explicitly requested, loopback-only plain text. Built-in analysis and project operations do not invoke it. No local service was listening at the default port during this build; the automated test uses an aborted request and an intercepted Ollama-compatible response, not a real model. No claim of model quality or real-server interoperability.

## Automated evidence

Release pass: 209/209 reference tests and 34/34 production browser flows (17 per engine). TypeScript and the optimized Vite build passed; `npm audit --omit=dev` reported zero known vulnerabilities.

- [Vitest output](artifacts/unit-results.txt): parser/notation/validation, numerical and symbolic analysis, linear algebra and constructions, solid sections, statistics, ODE and energy references, lesson content and grading, animation interpolation, local endpoint policy, project validation, curve breaks, term editing and audio.
- [Browser output](artifacts/browser-results.txt): production bundle, Chromium and WebKit using desktop-sized windows. Cases include editing, undo/redo, worker replacement after rapid edits, local reload, split and dock, downloads, invalid syntax, calculus, 3D, construction, simulations, lesson navigation, timeline export, notebook links and local tutor consent. These are automated user flows, not comprehensive coverage of all settings or physical devices.
- [Desktop output](artifacts/desktop-results.txt): Apple silicon Electron package, local ad-hoc signature, ZIP test and isolated-profile launch. The packager looks for an optional Apple `.icon`; a classic `.icns` is included instead. This is not a Developer ID signature, notarization or a test of Gatekeeper on another Mac.
- [Visual contact sheet](artifacts/Workspaces.png): real browser screenshots from the integration pass, not embedded UI assets. [Canvas](artifacts/Canvas.png), [3D](artifacts/Space.png), [geometry](artifacts/Geometry.png), [linear algebra](artifacts/Linear.png), [motion](artifacts/Motion.png).
- [GIF](artifacts/Waves.gif), [WebM](artifacts/Waves.webm), [MP4](artifacts/Waves.mp4): production Chromium animation output. `browser/codecs.mjs` checks decoded dimensions and frame counts via ffprobe. The short test is 0.5 s at 12 fps, six frames. GIF uses 800Ã500 and a quantized palette. Video uses VP9 or H.264 at 1280Ã800. Browser and OS codecs differ. ZIP export separately checks the PNG count, width and changing frame data. Export timing uses fixed playback samples, not screen recording.

The first development-server run caught a dependency optimization reload on first symbolic use. The optimizer now includes mathjs up front. Other integration fixes included a library scroll-effect teardown crash, an early desktop bundle-read restriction and test selectors that targeted the wrong controls. The initial desktop download check waited for a browser event that Electron does not expose here. The rerun set a temporary destination on the Electron hostâs native download session and inspected the actual six-frame ZIP; it did not automate the human save dialog. [First desktop check](artifacts/desktop-first-check.txt) Â· [final desktop check](artifacts/desktop-results.txt) Â· [decoded media](artifacts/codec-results.txt). Tests use expected tolerances where exact equality would be inappropriate; for example:

| Reference | Check |
|---|---|
| xÂ³ â 3x on [â2,2] | zeros ââ3, 0, â3; max (â1,2); min (1,â2) |
| (xÂ² â 4)/(x â 2) | f(2) undefined, two-sided limit near 4 |
| xÂ² | slope 2 at 1; signed integral 9 on [0,3] |
| z = xÂ² â 3y at (2,1) | gradient approximately (4,â3) |
| Five solids | 4,096 midpoint slices per solid compared to analytic volume |
| Odd square-wave harmonics | fundamental 4/Ï, third 4/(3Ï), absent seventh at 3 terms |

## Implemented boundaries and next work

| Phase | In this build | Not covered by this build |
|---|---|---|
| 1 Â· Foundation | Up to 32 ordered expressions; bounded real AST, earlier named functions, shared parameters, graphing and inspection, grouped visibility, multiple workspaces, local projects and version snapshots. | Full visual math typesetting editor, general CAS/domain proofs, arbitrary sets, complex arithmetic, sums/products, comprehensive natural language, input OCR and unconstrained panel rearrangement. |
| 2 Â· Calculus and algebra | Derivative, second derivative, secant, limits at finite points, integration and motion. Two 2D vectors, 2Ã2 matrix transformations, inverse, determinant, rank, trace, eigendirections and systems. | General symbolic integration/limits, all differentiation rules and guided proofs, general matrix dimensions, Gaussian-elimination/RREF walkthroughs, 3D vectors/systems. |
| 3 Â· Geometry | Editable triangle, polygon (â¤12 vertices), segment, circle and dependent geometry. One explicit surface over [â5,5]Â², absolute height â¤ 6, partial derivatives, tangent plane, five solids, horizontal sections, xw rotation of a hypercube projection. | General geometric constraints, arbitrary conics or slicing angles, editable 3D vertices, implicit/parametric surfaces, arbitrary higher-dimensional transforms. |
| 4 Â· Labs | Sample statistics, histogram/box plot, correlation and linear fit, normal/binomial/Poisson, coin/dice/Monte Carlo Ï. Scalar first-order ODE and projectile/free fall, pendulum, springâmass and waves. | Other distributions, queues, cards, more Monte Carlo experiments, symbolic ODE solving, higher-order ODE systems, general phase portraits, collisions, thermodynamics and electromagnetism. |
| 5 Â· Creative | Harmonic voices and Fourier square-wave approximation, safe-level limited PCM export, algebraic term surgery, two-function comparison and difference, integer linear steps, parameter-keyframe animation of 2D plots. | General audio-function synthesis, general algebraic proof animation, arbitrary camera/scene/object tracks or a Manim renderer. Timeline limited to 0.5â15 s, 12/24 fps and 32 keys per parameter; 80 MiB PNG cap. |
| 6 Â· Learning | 14 local records, search, bookmarks, worked examples and numeric/fraction practice with hints, self-contained explanations and optional local tutor transport. | Full difficulty-graded curriculum, all practice modalities and generative explanations verified against an actual running model. |
| 7 Â· Integration | Web and macOS arm64 build; browser-origin local storage, JSON backup, CSV data, 2D SVG/PNG, 3D PNG, LaTeX, print, WAV, animation and linked text/code/equation/table/graph notebook blocks. | Notarized multi-OS distribution, SQLite, notebook image/3D blocks, automatic report pagination, storage migration, broad hardware/performance and accessibility qualification. |

A saved document is not a recording of every transient UI state: playheads, running trials, temporary comparisons, selections and some experiment toggles reset. Projects are local; clearing browser data can erase them. Heavy sampling can still cost UI time despite parser limits, adaptive paths, lazy modules and worker-based symbolic analysis, inspection and GIF encoding. No frame-rate, browser universality, human usability or full mathematical coverage claim is made.
