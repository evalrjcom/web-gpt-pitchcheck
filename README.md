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

## v1.1.0 — Efficiency and effectiveness release

- **Worker analysis:** file pitch mapping runs in a dedicated Worker with progress and immediate cancellation. AudioWorklet captures timestamped live windows every 40 ms and a separate Worker computes YIN/harmonic estimates. Older browsers fall back to analyser sampling if AudioWorklet is unavailable.
- **Pitch accuracy:** guarded harmonic evidence checks possible missed fundamentals without simply halving valid pure tones. Synthetic regression tests cover dominant harmonics; real-vocal benchmarking is still needed.
- **Measure latency:** in Settings, use speakers at a comfortable level in a quiet room. The microphone records a short swept tone and normalized correlation estimates acoustic round-trip delay. Low-confidence measurements are rejected; headphones and Bluetooth device changes may require manual adjustment/recalibration. No audio is uploaded.
- **Offline and projects:** after the first successful online visit, the service worker caches the app shell and DSP modules. Install using a supported browser's home-screen/install control. Save local project stores audio blobs, analysis and waveform data in IndexedDB only when explicitly requested. Open/delete from History. Browser storage quotas and eviction still apply. Close all app tabs and reopen after an update to activate its new offline cache.
- **Transport:** waveform lanes, individual reference/take levels, synchronized Both mode, manual take offset, and A–B selection looping during playback. Reference timeline is the master clock when both tracks are playing. iOS may restrict HTML media volume controls. Record still starts from the beginning and does not repeat A–B.
- **Tests:** 49 deterministic unit tests plus browser integration coverage for worker uploads, synthetic microphone, A–B playback, persistence, and offline startup. Physical latency and installed PWA behavior require device checks.

This release implements only the five previously recommended efficiency/effectiveness improvements; AI vocal isolation, new scoring/training concepts and other innovation backlog items remain separate.

## v1.2.0 — Spectrum and vocal engineering studio

Open **Spectrum** after loading an authorized isolated vocal/reference and your own recording. The 4096-point Hann-window FFT displays level-normalized shape or absolute average bin power. The spectrogram is a sampled, time/frequency overview, not a full-resolution spectrogram. Seven frequency bands show the share of energy and reference/take ratio; RMS, sample peak, crest factor, spectral centroid and near-clipped sample percentage describe the dominant audio channel. The data are not LUFS, true peak, voice identity, professional quality scores, or an ideal singer target. Record comparable phrases in the same register and mic environment.

Live spectrum uses the capture worker, or the analyser fallback. Uploaded file analysis averages up to 280 FFT windows across the track, while RMS and sample peak inspect the complete dominant channel. Project saves include spectrum summaries.

**Studio polish** renders an independent WAV preview using a high-pass filter, adjustable 3.5 kHz presence and 8.5 kHz air filters, gentle 3:1 compression, and optional -1 dBFS sample-peak normalization. The original audio is not changed. Preview is capped at five minutes to bound browser memory. Sample-peak protection is not a true-peak limiter. Adjust by listening rather than treating the reference curve as an automatic EQ target. All processing is on-device.

Offline cache upgraded to v1.2.0; close all open PitchCheck tabs and reopen to activate the new version.

## v1.3.0 — Live spectrum console

Open Spectrum and select **Start live microphone**. The microphone is tapped locally without monitoring through speakers. Frequency display updates up to 20 times per second with an independent 4096-point Hann FFT; pitch recognition is not required. A 20-second rolling waterfall samples five frames per second. Select Live vs. reference to overlay the uploaded singer; frequency balance shows live/ref differences. Absolute and relative peak hold are separate; reset clears the held curve, and freeze pauses only the visual analysis (not microphone capture). Stop the microphone to clear live metrics and history. Dominant frequency is the strongest FFT bin, not necessarily the fundamental pitch. Live meters are sample peak and RMS, not true peak or LUFS. Close all app tabs and reopen if the older offline version persists.

## v1.3.1 — audited maintenance release

See [AUDIT.md](AUDIT.md) for the complete findings and regression plan. Corrects short-window FFT energy, unsupported frequency display, live/stored comparison consistency, short-clip seek bounds, async calibration/recording races, preview invalidation, and offline cache revision isolation. Uploads have an additional decoded cap of 64 million channel-samples; Studio Polish has a cap of 32 million, alongside the existing durations. These caps are applied after decoding. A normal browser reload after closing all app tabs activates the updated offline cache.

## v1.4.0 — Vocal Pro and studio efficiency

- Studio: needle, signed cents, target selection (nearest note/keyboard/reference at playhead), and moving strobe bands driven by the detected fundamental-to-target frequency difference. Reduced-motion preference disables movement.
- Sustained-note vibrato rate, half excursion in cents, residual pitch variation and periodicity estimate. Note segmentation and matched reference onsets report absolute timing error and signed bias; these are estimates, not music-performance grades.
- Spectrum: adjustable 2048/4096/8192 FFT resolution, adaptive mobile refresh, independent bounded live worker with timeout and compatibility fallback, cached FFT plans and incremental meter updates.
- File analysis: dominant-channel K-weighted, two-stage gated integrated loudness, final 3-second loudness, approximate loudness range and 4× cubic intersample peak estimates. These are **not** certified broadcast meters or multichannel programme measurements; live loudness is not yet implemented.
- LPC spectral-envelope resonance candidates on a short frame (live or middle of uploaded track); uncertain for noise, high fundamentals and mixed recordings. Not a reliable voice identity or vocal-health assessment.
- Suggest reference EQ applies conservative ±3 dB presence/air settings to the non-destructive studio chain; listen before exporting. Reference and take should be comparable isolated vocals.
- Project database v2 stores lightweight listing metadata and migrates prior sessions locally. Full original audio loads only when a project is opened.
- CI covers Chromium full smoke plus Firefox and WebKit file/scoring/spectrum/mobile smoke. Known-tone synthetic tests are not real-singer benchmarking or physical iOS testing.
- Loudness algorithm background: ITU-R BS.1770 Annex 1 and EBU Tech 3343; this implementation is intentionally labeled an estimate and not compliance-tested.

## v1.5.0 — Studio interface redesign

The new workstation UI consolidates the detected note, cents, needle, strobe, vibrato, pitch match and range into a single tuner instrument. Input, audio tracks and session file actions have clearly separated groups. Recording and transport controls are placed before the timeline, while adjustable playback and loop settings can be collapsed. On smaller screens the main tuner and microphone come first, and five-tab bottom navigation stays available with safe-area padding. The frequency analysis and recording engines are unchanged. Keyboard-accessible file upload buttons, focus indicators, a skip link and reduced-motion styling are included. Responsive integration tests cover all five workspaces at 320, 390, 768 and 1440 px.
