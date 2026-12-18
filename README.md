# PitchCheck — Vocal Studio

A browser-based, privacy-first pitch analysis and vocal practice workstation, inspired by the **functionality** of karaoke pitch-matching tools. Original design, source code, and synthesized practice melodies.

**Website:** https://evalrjcom.github.io/web-gpt-pitchcheck/

## Features

- **Studio:** live microphone note, Hz, cents and dBFS; pitch timeline, chromatic tuner and accuracy score.
- **Reference matching:** import a vocal or monophonic melody file, map its pitch locally, record a synchronized microphone take, or import a second audio file. Use headphones to avoid backing audio bleed.
- **Transport:** playback, stop, seek, looping, playback speed, volume, reference/take audition, timeline zoom, follow mode and manual take offset. Recording and playback are separate operations.
- **Session analysis:** pitch match within a configurable tolerance, mean absolute cents error, voiced time, approximate pitch-class key estimation and measured range. Match accuracy considers overlapping voiced frames, not musical expression; use reference coverage to interpret it.
- **Practice:** original synthesized demo, sustained notes, five-note scales, octave leaps, interval drills, arpeggios, melodic phrases, major/minor variants, key/tempo controls and a higher/lower ear exercise.
- **Reference keyboard:** playable notes, octave controls and target-note tuning.
- **Vocal range:** repeated voiced readings and approximate classical voice-type range overlaps. These are not definitive classifications or assessments of voice quality.
- **Export:** download a recorded take in the browser's recording format, export time/frequency/notes/clarity to CSV, and save result summaries locally.
- **Settings:** adjustable A4, matching tolerance, pitch floor, microphone device and latency compensation. Responsive desktop/mobile layout.
- **Privacy:** no server-side uploads, analytics, external APIs or user accounts. LocalStorage contains only settings and result summaries; audio is held in memory and can be downloaded manually.

## Quick start

1. Open the website over HTTPS or serve locally using `npm start`, then visit http://localhost:8000.
2. Click **Try demo**, or upload a reference audio file (a single sung or instrumental melody works best).
3. Click **Enable microphone**, approve permission, and use headphones.
4. Click **Record** to start the reference and capture pitch and audio simultaneously. Finish to review the pitch graph and statistics.
5. Alternatively, upload a separate take. Adjust Take offset for recordings with different starting positions.
6. Switch listening source to Your take or Reference to review. Save results or export CSV.

## Architecture

Vanilla HTML/CSS/ES modules and the Web Audio API. A box-filtered, decimated YIN pitch detector uses cumulative mean normalized differences and parabolic interpolation. Unclear or quiet frames are rejected; range extrema require repeated detections. Audio files are decoded by the browser and analyzed in small yielding batches. MediaRecorder captures microphones; Canvas renders time-aligned traces. No external runtime dependencies or build bundler.

Supported audio codecs depend on the browser (commonly WAV, MP3, AAC/M4A, Ogg and FLAC). File limit: 100 MB / 15 min. Microphone recording is limited to 15 minutes without a reference, and ends with reference playback. Mobile browsers may suspend the page in the background. Requires HTTPS or localhost for mic permissions. Physical microphone behavior, hardware latency and real sung vocals vary.

PitchCheck does **not** extract audio from YouTube URLs, host copyrighted song libraries, isolate vocals from mixtures using AI, or supply cloud sync. Import your own authorized isolated audio instead. It uses fundamental-pitch estimation, not a neural singing-quality assessment.

## Testing and deployment

```sh
npm test
npm start
```

Unit tests cover synthetic tones across sample rates, silence/noise rejection, note conversion, range, aligned scoring and WAV generation.

GitHub Actions tests the engine and runs a headless Chromium smoke test with a synthetic microphone input. Deployment uses GitHub Pages: in repository **Settings → Pages**, select **GitHub Actions** as the source, then run the workflow **Test and deploy PitchCheck**.

The runtime is dependency-free. To run browser smoke tests locally, install Playwright and its Chromium browser, then run `node tests/browser-smoke.mjs`.

## Project limitations

A monophonic detector may follow an instrument instead of the vocalist in a dense mix, and may make octave errors on some timbres. Pitch score is not a measure of artistry, healthy technique, timing expressiveness or musical skill. Prefer comfortable singing and use the results as feedback rather than a grade.

## v1.0.1 audit

See [AUDIT.md](AUDIT.md) for corrected defects, inline audit comment locations, regression tests and follow-up priorities. Pitch matching now uses the reference sampling grid for coverage, and default pitch tolerance is ±25 cents. Capture stops when a tab is backgrounded to prevent gaps and unintended recording.
