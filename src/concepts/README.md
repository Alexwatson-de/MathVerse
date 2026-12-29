# Adding a 3D concept

The 3D Concept Explorer discovers every `src/concepts/<subject>/index.ts` that exports
`concepts: Concept[]`. Add a module there; nothing central needs editing. The two reference
implementations are `calculus/derivative.ts` (construction + timeline stages) and
`mechanics/projectile.ts` (analytic simulation + charts + comparison).

## Contract (`types.ts`)

A `Concept` has metadata (id, title, category, difficulty, dimension, kind, objective,
summary, formula, expected results, related ids, keywords), `params`, camera `views`,
an `environment`, and two functions:

- `model(values) → { duration, stages, at(t), charts? }` — **pure mathematics, no Three.js.**
  `at(t)` must be a pure function of `(values, t)`: scrubbing, reversing, restarting and
  deep links all call it directly. Precompute numerical integrations (RK4 etc.) once inside
  `model()` on a fine fixed step and interpolate in `at(t)`; never integrate frame by frame.
  Random experiments use `random(seed)` from `animations/timeline.ts` so outcomes are
  reproducible.
- `scene(kit, values) → { update(frame, values, options), dispose? }` — builds geometry once,
  then positions it from `frame.data`. `update` must not depend on previous calls (no trails
  appended per frame; recompute trails from `t`). Parameters listed in `rebuild` recreate the
  scene; all others only call `update`.

`Frame.values` are readouts tagged with a result class — `exact` (closed form evaluated
now), `numerical` (finite approximation), `simulation` (numerical integration of a model),
`measured` (read from generated geometry), `model` (an input or chosen condition). Never mix
classes in one readout. `emphasis: true` highlights a readout at a meaningful instant (e.g.
`v_y = 0` at the apex). `Frame.tex` is a live equation with substituted values, `Frame.note`
the synchronized caption.

Stages (`sequence([...])`) carry three explanation levels: `simple`, `math`, `advanced`,
an optional highlighted `tex` and an optional camera `view`.

## Toolkit (`visualization/kit.ts`)

Scene coordinates are Y-up. `kit.m(x, y, z)` converts mathematical z-up coordinates.
Everything created through the kit is attached to `kit.root` and released on dispose.

| Call | Purpose |
| --- | --- |
| `kit.mat.metal/plastic/matte/glass/glow(color)` | Shared materials (don't fade these) |
| `kit.mat.fresh(color, opts)` / `kit.mat.surface({opacity, grid})` | Owned materials (safe to fade / recolour) |
| `kit.sphere(r, mat)`, `kit.box(w, h, d, mat)`, `kit.mesh(geometry, mat)` | Solids with shadows |
| `kit.rod(mat, radius).set(a, b)` | Cylinder between two points (lines, rods, strings) |
| `kit.arrow(mat, {radius, head}).set(from, to)` | 3D vector arrow |
| `kit.line(color, width, {dashed}).set(points)` | Screen-space wide polyline |
| `kit.tube(points, r, mat)` → `set(points)`, `reveal(k)` | Curve tube, progressive drawing |
| `kit.surface(fn, {u, v, grid, opacity, color})` → `set(fn)` | Parametric surface with parameter grid shader |
| `kit.instanced('sphere' \| 'box' \| geometry, mat, capacity)` | Instanced particles / bars |
| `kit.label(text, {kind})` → `.set(text).at(p).show(b)` | DOM labels: `label`, `note`, `value`, `axis` |
| `kit.axes({x, y, z, math})` | Axes with arrowheads and names |
| `kit.inspect(object, () => ({name, lines}))` | Click-to-inspect panel |
| `kit.draggable(object, {plane, move})` + `kit.setParam(key, v)` | Drag in the scene to set a parameter |

Respect `options.helpers` (guides, construction lines), `options.labels` (CSS hides
`label`/`axis` kinds) and `kit.high` (polygon budgets). Do not access `kit.host` directly.

## Tests

`tests/concepts/contract.test.ts` automatically checks every registered concept: parameter
metadata, sanitization, contiguous stages with all three explanation levels, purity of
`at(t)` under random-order evaluation, finite transforms, identical rendered state after
scrubbing versus a fresh build, stable allocation counts across updates, and full release on
dispose. Each subject also needs reference tests (`tests/concepts/<subject>.test.ts`) that
check the mathematics against known results and check representative scene geometry using
`mount()` from `tests/concepts/harness.ts` (name important objects with `object.name`).

Browser check: with `npm run dev` running,
`node browser/concept-shot.mjs <id> <t1,t2> [param=value&…]` writes
`artifacts/tmp-<id>-<t>.png` and prints draw statistics and page errors.
