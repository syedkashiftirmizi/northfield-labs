# northfield-labs

A deterministic headless frame rendering toolkit for self-contained
HTML scenes.

A scene is a single offline HTML file. It exposes three hooks:

- `window.__SCENE_READY__` — set to `true` when the scene is built
- `window.SCENE_META` — `{ title, duration_s, fps }`
- `window.renderAtTime(tSeconds)` — draws exactly the frame for time `t`

Rendering is a pure function of frame number (`t = frame / fps`), so
the same file and frame always produce identical pixels, on any
machine, in any order. That makes it safe to split a render into
parallel chunks and merge the frames afterwards.

## Usage

```bash
npm install
node render_frames.mjs scene.html --frames-dir frames \
  --fps 30 --duration 10 --start-frame 0 --end-frame 300
node render_frames.mjs scene.html --determinism --times 2,5,8
```

Options: `--width` (default 1280), `--height` (default 720).
Set `CHROME_PATH` to use a system Chromium instead of the bundled one.

See `examples/minimal-scene.html` for the scene contract.

## CI

The `CI build` workflow renders an encrypted input file
(`input.enc`, age format, private key supplied as the `INPUT_KEY`
Actions secret) across parallel standard runners and uploads each chunk's
frames as a short-lived artifact. Inputs: input file name, fps,
duration, total frames, chunk count (max 20).

## Licence

MIT
