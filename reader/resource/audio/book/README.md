# Paper turn sounds

Source: [Kenney RPG Audio](https://kenney.nl/assets/rpg-audio), by Kenney, licensed [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

The three files are derived from `Audio/bookFlip1.ogg`, `Audio/bookFlip2.ogg`, and `Audio/bookFlip3.ogg`. Original files were retrieved from the [CC0 Sounds Web mirror](https://github.com/rowink/CC0-Sounds-Web/tree/main/public/sounds/kenney_rpgaudio/Audio), which retains their original filenames and CC0 license.

Processing: mix to mono and resample to 24 kHz with FFmpeg, remove DC offset, normalize peak to 0.72, apply 8 ms / 20 ms edge fades, and encode AAC at 64 kbps. Playback uses overlapping windows from these recordings, with volume and brightness following actual page movement. Recordings are reversed for backward movement; no synthetic noise is added.

`page-turn-1.m4a`, `page-turn-2.m4a`, and `page-turn-3.m4a` correspond to the original files in numeric order.

Original OGG SHA-256:

```
bookFlip1.ogg fa81ac2fedc8c641661b87e349630a36c9800e795e0c800e029214efdbe26a7d
bookFlip2.ogg 3409042acbfaebc24c1a6327dc073e36f9250841712e96c5040da566a97df73c
bookFlip3.ogg c85db5dceb3f1df073e960630277eaa88a5afda0477c1ddd68dad707621767be
```
