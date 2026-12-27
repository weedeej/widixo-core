# Generated music

The shared [form](../src/ui/ComposeMusic.tsx) follows the cut for durations of at least two seconds, including cuts longer than five minutes. [Settings](../src/shared/music.ts) interpret a prompt such as “7/8” as seven beats per bar at the selected BPM. The denominator does not rescale the tempo. Explicit beats per bar take priority. Requests without meter cues retain the previous four beats per bar.

The editor and assistant interpret English phrases locally. Genre names and instrument cues suggest one of the existing styles. Instruments guide the choice of style without adding new voices. Pace and energy combine relative to that style, so “slow but powerful strings” slows the cinematic pulse while raising intensity. Compare “a little faster” with “very fast” and “not too fast” with “fast”. This is a limited vocabulary and unfamiliar wording can fall back to the preset.

Check that “brisk at 97 BPM, intensity 25%” uses the stated values, then override them manually. Manual choices take priority over prompt values and inferred settings. To reproduce a recording across parser changes, reuse the resolved settings, duration and seed.

The [score](../src/shared/synth/score.ts) and [arrangement](../src/shared/synth/arrangement.ts) share that count for synthesis and downbeats. Keep the meter alongside the seed when repeating a take. Available memory, storage and audio format support still constrain long renders.

Desktop uses src/main/music/generate.ts in both editions. Paired Android and PWA requests run on Desktop through src/main/companion/host.ts. Standalone Web uses src/ui/local-media/generate.ts in the browser. Refresh Core in each consumer together so older strict schemas do not reject the meter field.

To verify, match a cut longer than five minutes, enter a waltz prompt and check the suggested count. Override it, reset choices and confirm the prompt takes effect again. Generate and check Media duration, playback and downbeat spacing against the selected tempo and count on each platform.
