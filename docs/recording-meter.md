# Recording meter and cuts

Core measures decoded audio in `src/shared/perception/music.ts`. The pulse and
accent analysis in `rhythm.ts` supplies source times for beats and downbeats.
`music-map.ts` groups stable tempo windows before measuring bar alignment.
`structure.ts` uses observed bar boundaries for repeated passages. Energy
changes can still identify sections when there is no clear meter.

`Music.meter` is optional and counts beats per bar. Older projects may lack it.
Keep the measured arrays when reading those projects. Reanalyze the source to
refresh old estimates. The `analysis` field distinguishes a recording with
unclear meter from legacy estimates and the composer's exact grid.
`src/shared/production.ts` aligns storyboard cuts to source markers and
`src/shared/edit/sync.ts` maps those markers through trims and speed changes.

Desktop Standard and Local use `src/main/perception/music-map.ts` for cached
analysis and optional Librosa attacks. Paired Android and PWA clients use
Desktop's results. Standalone Web decodes audio in the browser and uses
`src/ui/local-media/discovery.ts` for cue queries. Keep meter and the full
source grid together when saving analysis, including when requesting a late
window. A cue page limits the displayed results only.

Run `node --import tsx --test src/shared/perception/music-map.test.ts` in Core.
On Desktop with Librosa unavailable and in standalone Web, analyze a recording
with triple accents that move late. Check its final beat and downbeat before
and after reopening the map. Trim the beginning and confirm the section cut
and snapped ending use timeline times relative to the trim.
