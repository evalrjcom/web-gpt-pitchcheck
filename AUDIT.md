# PitchCheck v1.0.1 — source audit

Scope: index.html, styles.css, app.js, pitch.js, package.json, browser/unit tests, Pages workflow, README. Reviewed audio lifecycle, analysis limits, confidence and range, timeline state, settings, local data, responsiveness, deployment permissions and regression coverage.

## Corrected

| Priority | Finding | Fix |
|---|---|---|
| High | Reference coverage counted distinct nearest reference samples from mic input, undercounting when refresh rate or playback speed differed. | Evaluate each voiced reference frame against nearest take sample; retain separate coverage and accuracy. |
| High | Default ±50 cents makes nearest-note chromatic score essentially always 100%. | Default to ±25 cents; optionally choose relaxed tolerances. |
| High | A recorder callback could arrive after replacement/reset. | Serialize recording permission/start/finalization and guard callback generation. |
| High | Summing antiphase stereo could produce silence. | Analyze dominant channel without destructive summation. |
| High | Background throttling could leave recording running without pitch samples. | Stop capture and playback when backgrounded; cap standalone and reference takes. |
| Medium | A repeated isolated glitch could extend measured range. | Require consecutive confident readings within a bounded timestamp gap. |
| Medium | Voiced time assumed all frames were 40 ms apart. | Use observed timestamp deltas, cap gaps, convert practice tempo to real seconds. |
| Medium | Seek could extend timeline and end-of-track playback resumed near the very end. | Bound timeline to media duration; restart finished playback. |
| Medium | Recorded media begins before reference playback; slow-speed takes have different time units. | Preserve take scale and estimate recorder lead for playback/seek. Physical calibration still required. |
| Medium | A valid zero-latency setting restored as 80; corrupt stored settings/history could crash controls. | Validate settings and stored history. |
| Medium | Uploaded take inherited offset/track choice, reset retained scale, and browser recording filenames could use wrong extension. | Reset offset/scale/selection; preserve original uploaded filename. |
| Low | Invalid detector values could return nonfinite dB or unsafe array bounds; melody timestamp rounding accumulated. | Validate inputs, generate integer sample boundaries, expose unvoiced rests. |
| Low | Repeated whole-track analysis and canvas pre-scan wasted CPU. | Binary-search visible traces, throttle summary calculation, avoid re-analysis during playback. |
| Low | Pages setup failure prevented packaging. | Produce static-site artifact before deployment; limit Pages write/OIDC permissions to deploy job. |

Inline `AUDIT:` comments identify important changes. All source changes are in the commit.

## Validation

- Run `npm test` and `node --check app.js && node --check pitch.js && node --check tests/browser-smoke.mjs`.
- Added regressions for irregular sampling, silent sections, stable consecutive pitch readings, malformed audio analysis input, default chromatic accuracy, timing and melody bounds.
- Browser smoke suite verifies uploads, synchronized recording with fake microphone, playback, export, local history, range, mobile width, bounded seek, reset and zero-latency persistence.
- GitHub Pages deployment still requires repository Settings → Pages → GitHub Actions if not already configured.

## Limitations and next work

1. **P0:** Real hardware testing on Safari/iOS, Chrome/Android and Windows/macOS with known pitch and measured Bluetooth/USB latency. A synthesized test cannot certify real voices.
2. **P1:** Move detection and upload preprocessing into a Web Worker/AudioWorklet; add a real-time ring buffer, downsample before analysis, and support background-independent capture where permitted.
3. **P1:** Add stable voiced/unvoiced confidence tracking, spectral harmonic verification, calibrated accuracy tests against labeled solo-vocal datasets, and vibrato-tolerant phrase scoring.
4. **P1:** Add phrase selection, A/B looping, reference/take mixed monitoring, waveform lanes, independent gain and adjustable count-in.
5. **P2:** Add note segmentation, onset/timing accuracy, vibrato width/rate, phrase difficulty and skill progression. Keep intonation separate from artistic expression.
6. **P2:** Optional local-only ONNX/WASM vocal isolation and multi-pitch tracking; evaluate CPU, memory and licensing before enabling.
7. **P2:** Service-worker offline installation, IndexedDB project storage with explicit microphone-audio retention controls, accessible keyboard shortcuts and chart text alternatives.
8. **P3:** Import user-owned MIDI, editable note target curves and generated interval exercises, personalized difficulty and transposition. Any YouTube-derived audio requires authorized access and/or user-provided files; avoid unauthorized downloading.

### Follow-up from CI

The expanded smoke suite originally ended the fake microphone take as soon as one pitch reading appeared, before a browser recorder necessarily emitted audio packets. A short, empty recording now reports that limitation explicitly; finalization stays guarded until the recorder stop event. The smoke suite waits for one second of real capture before validating the exported audio.

## v1.3.1 — regression audit (live spectrum, transport, capture and exports)

| Priority | Corrected defect |
|---|---|
| High | Short FFT windows were tapered as if fully populated, attenuating short clips; window only real samples before padding. |
| High | Spectral bins could interpolate past Nyquist; mask unsupported frequencies and suppress deltas for incompletely captured bands or silence. |
| High | Asynchronous track replacement could overlap pending decode/analysis; cancel before recording or loading a generated melody. |
| High | Calibration replies were accepted without matching the calibration ID; reject late replies and prevent nested microphone shutdown. |
| High | A delayed reference play promise could finish after recording had stopped; verify recording generation before updating media lead. |
| High | Standalone recording limit depended on pitch callbacks; enforce the wall-clock limit even without pitch data. |
| High | Codec expansion and offline rendering were constrained only by time/file size; also cap decoded channel-samples and WAV output allocation (after decode). |
| Medium | Non-live updates could clear the redraw flag before the throttled meters/heatmap refreshed; force one coherent draw for source changes. |
| Medium | Live spectrum's singer comparison table and engineering notes used the old recorded take; use the selected live source consistently. |
| Medium | Seek used a one-second minimum graph duration rather than actual media duration; clamp playback controls separately. |
| Medium | Sparse channel-energy sampling could alias a periodic signal and select the wrong channel; inspect finite samples. |
| Medium | WAV output accepted inconsistent dimensions/nonfinite samples; validate structure, bound allocation, and sanitize PCM. |
| Medium | Slider changes invalidated rendered audio only after release, permitting stale exports; invalidate during input, discard superseded renders. |
| Medium | Duplicate timestamps and nonfinite clarity could establish spurious vocal range; reject both. |
| Medium | Live history accepted reversed timestamps and invalid limits; reject invalid updates, clip unsupported frequencies. |
| Medium | Microphone permission could resolve while hidden; guard generation and visibility, disconnect on initialization failure. |
| Medium | Offline cache installation could reuse stale HTTP-cache assets; request reload and serve from revision-specific cache. |
| Low | Signal meters could label DC as a 0 Hz dominant component; show unavailable instead. |
| Low | Silence heatmap could normalize its noise floor into a bright chart; show no signal. |
| Low | Waveform bars double-subtracted reserved label space; correct maximum width. |
| Low | Mutable free-singing pitch frames could change during asynchronous project storage; snapshot the take array. |

### Validation and next work
- 67 deterministic unit tests, including nine new DSP/history/validation regressions; syntax checks for JavaScript and browser test.
- Chromium smoke now additionally tests immediate export invalidation, matching live table/meter readings, short-media seeking, and all existing flows.
- Physical Safari/iOS, Android, USB/Bluetooth microphones and actual vocal datasets remain unverified. Decoded limits are checked after browser codec allocation; they cannot guarantee that arbitrary compressed files decode within available memory.
- Efficiency: use a shared worker with precomputed FFT window/bit-reversal tables, incremental meter DOM updates, IndexedDB metadata-only listings, and instrument main-thread performance before optimizing.
- Reliability: expand CI to WebKit and Firefox, include corrupt/unsupported codecs, real device permission changes, and labeled reference-corpus pitch accuracy; add explicit cancellation and timeout for summary workers.
- Innovation (not implemented in this patch): calibrated LUFS/true-peak metering, reference-match EQ with gain constraints, onset/phrase scoring, vibrato width/rate, formant tracking, needle/digital cents and a phase-accumulating strobe display. Validate each independently and distinguish fundamental pitch from strongest FFT bin.
