---
name: commercial-tvc-workspace
description: Orchestrate end-to-end commercial TVC production inside Google AI Pro Workspace using Gemini blind-audit scripting, multi-draw Flow/Flow Music generation, 12-frame visual contact sheet inspection, per-clip FFmpeg trim/mute/sidechain ducking, and 9-grid final output QC via MCP.
---

# Commercial TVC Director & Post-Production Workflow (Google AI Workspace)

Use this skill when directing a commercial TVC, product launch film, or multi-shot AI video inside **Google AI Pro Workspace**. Unlike generic stateless generators, all 10 MCP tools operate directly on the user's real project archive, storyboard queue, FFmpeg compose pipeline, and local Pro subscription browser session.

---

## Available MCP Tools (`native_host --mcp`)

1. `workspace_doctor` — Verify Chrome, FFmpeg/ffprobe, Drive mount, and native messaging health first.
2. `workspace_list_projects` — Enumerate project directories.
3. `workspace_list_project_media` — Inspect downloaded video clips, durations, resolutions, audio tracks, and composed outputs.
4. `workspace_read_quotas` — Check Gemini / Flow / Flow Music credit balances before bulk dispatch.
5. `workspace_write_archive` / `workspace_read_archive` — Persist creative briefs, blind-audit notes, and shot scripts (`shot-notes.md`).
6. `workspace_push_storyboard` — Push ordered shots (`repeatCount: 1 | 2 | 3`) and `kind: "music"` soundtrack prompts directly to the extension queue.
7. `workspace_inspect_clip_frames` — Run FFmpeg frame extraction and return **both** exact `frameTimestamps` metadata **and** an inline JPEG grid (`4x3` = 12 frames for raw clips, `3x3` = 9 frames for composed outputs) directly into your vision context.
8. `workspace_compose_video` — Render final cut with per-clip `clipTrims`, `mutedVideos`, `duckBgm` (FFmpeg `sidechaincompress`), transitions, aspect ratio, voiceover, BGM, and burned SRT subtitles.
9. `workspace_process_audio` — Trim/fade/normalize background music or voiceover tracks before mixing.

---

## Layer 1 — Creative Direction & Pre-Shoot Blind Audit

Before generating video clips:

1. **Draft the 3-part narrative & shot sheet** in **4-texture commercial visual language** (Macro Material Texture, Micro Action Detail, Specular Rim Lighting, Camera Physics & Lens Weight).
2. **Enforce strict English prompts** when targeting **Flow** (`Veo`) and **Flow Music**.
3. **Run the Blind Audit before pushing shots** (mirrors built-in template `tpl-gemini-pre-shoot-audit`):
   - **Rule 1 (Single Motion Verb)**: Each shot has at most 1–2 primary physical actions cleanly executable within 4–8 seconds.
   - **Rule 2 (Anti-Hallucination & Text Guard)**: Avoid dense micro-typography, extra fingers holding tiny props, or complex liquid-through-glass intersections; move hero brand text to post-production SRT/title overlays.
   - **Rule 3 (Audio & Transition Anchor)**: Every prompt ends with concrete Foley ambience (`sfx: ...` / `foley: ...` when native audio is desired) OR leaves audio clean so the clip can be muted cleanly in Layer 3 (`mutedVideos`), plus clear entry/exit framing for crossfades.
4. **Push to the extension inbox with `workspace_push_storyboard`**:
   - Set `repeatCount: 2` (or `3`) for complex hero/product shots so the sidepanel Batch Runner automatically rolls multiple takes with jittered cooldowns while only marking the shot done after the final take.
   - Include a trailing `kind: "music"` item tailored with BPM, instrumentation, mix headroom, and climax timing for **Flow Music**.

---

## Layer 2 — Production Monitoring

- Remind the user to keep the extension's **自动批量 (Batch Runner)** running with rate-limit guard (`waitForDownload` + cooldown).
- Poll `workspace_list_project_media` once downloads settle to discover raw clips (`clip_*.mp4`) and audio (`*.mp3` / `*.wav`).

---

## Layer 3 — Post-Production 3-Gate Visual QC & Surgical Editing

Never compose blindly from filenames or blindly concatenate full raw generations (generative AI clips frequently drift or morph during the final 1–2 seconds).

### Gate 1 — Raw Clip 12-Frame Contact Sheet Inspection
For every candidate video clip in `workspace_list_project_media`:
- Call `workspace_inspect_clip_frames` with `cols: 4, rows: 3` (12 frames).
- Inspect the returned JPEG grid frame-by-frame alongside `frameTimestamps`:
  - Identify any slow-start dead frames (`startSec`), morphing/texture collapse tails (`endSec`), or jarring camera whips.
  - Check whether the clip contains garbled/unwanted synthetic ambient noise -> flag for `mutedVideos`.

### Gate 2 — Trim, Mute & Sidechain Ducking Compose
Call `workspace_compose_video` with precision parameters:
- `clipTrims`: Map `{ "<filename>": { "startSec": ..., "endSec": ... } }` to slice out only the rock-solid core motion of each shot (typically 2.5s–4.5s sweet spot).
- `mutedVideos`: Array of clip filenames whose native Veo audio has hiss, speech artifacts, or conflicts with voiceover/BGM.
- `duckBgm: true`: When pairing BGM with kept Foley clip audio or a voiceover track (`voiceoverFilename`), enable FFmpeg `sidechaincompress` automatic BGM ducking so dialogue and key Foley punch through cleanly.
- `transition` & `crossfadeSec`: Match editorial pacing (`0.4s` crisp commercial cuts or `fade` / `smoothleft`).

### Gate 3 — Final 9-Frame Output Verification
Immediately after `workspace_compose_video` completes:
- Call `workspace_inspect_clip_frames` on the generated `out-*.mp4` with `cols: 3, rows: 3` (9 frames).
- Confirm:
  - Visual continuity across crossfade boundaries.
  - Proper aspect ratio framing (`16:9` / `9:16` / `1:1`) with no stretched distortion.
  - Readable, collision-free burned subtitles if `subtitleText` was supplied.
- Only deliver the final video path after Gate 3 passes cleanly.
