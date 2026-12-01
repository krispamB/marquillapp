# Landing demo video

## How the landing page uses it

- **Where:** the homepage hero, right under the CTAs on every screen size, in place of the old static prompt/progress/output mock (`components/landing/HeroVideo.tsx`). The Product Hunt and release-cadence row sits under the video.
- **Larger screens (≥640px):** the video autoplays, muted and looped, while at least 20% of it is on screen, and pauses when it scrolls away. The poster is `marquill-demo-poster-start.webp`, the frame at 1.0 s: the video fades in from a blank gradient for its first second, so the first play starts at 1.0 s and there's no jump. Later loops run from 0.
- **Phones (<640px, or a touch screen under 500px tall, i.e. a phone in landscape), `prefers-reduced-motion`, and Data Saver or 2G:** no autoplay. The poster is the finished-cover close-up (`marquill-demo-poster-cover*.webp`), which is readable at phone width where the full app UI isn't, with a play button. Phones also get a full-screen button once the video plays. Not 3G: Chrome's `effectiveType` estimate reports `3g` on many ordinary connections.
- **Poster markup:** a `<picture>` over the video rather than the `poster` attribute, so CSS media queries choose the poster (and the play button) before hydration, and only one poster is downloaded.
- **Source picking (in JS, on first play):** phones get `marquill-demo-720p-h264.mp4`. Larger screens get `marquill-demo-1080p-av1.mp4` only when `navigator.mediaCapabilities.decodingInfo` reports AV1 as `powerEfficient` (hardware decode), otherwise `marquill-demo-1080p-h264.mp4`. A `<source type='…codecs="av01…"'>` list can't do this: `type` only says whether the browser *can* decode AV1, not whether it does it in hardware. The 720p AV1 file isn't used. `preload="none"`: nothing downloads until the video plays.
- **Visibility rule:** the video plays only while at least 20% of it is visible *and* the top-right pause button is on screen (below the sticky header), so pause is always reachable while it moves (WCAG 2.2.2). It also pauses while the mobile menu is open over it: `components/Header.tsx` fires a `marquill:mobile-menu` window event, and closes the menu when the screen widens to `lg`.
- **Errors:** if AV1 fails to decode, it falls back to 1080p H.264; any other failure shows a "Try again" button.
- **Accessibility:** a pause button (WCAG 2.2.2), a caption, and a screen-reader description of the recording.
- **Files** live in `public/videos/`. `vercel.json` gives them a one-year immutable cache, so rename a file (for example `-v2-`) when you replace it.

The start poster was cut with `ffmpeg -ss 1.0 -i marquill-demo-1080p-h264.mp4 -frames:v 1 -c:v libwebp -quality 82 marquill-demo-poster-start.webp`.

The encoder's notes follow, trimmed to what ships.


A seamless looping, silent product demo: Artifact Studio creates a 5-slide LinkedIn carousel (Afterglow design), then refines its cover headline. 45.95 s, 60 fps. The last frame matches the first, so `loop` has no visible seam.

## Files

In `public/videos/`:

| File | What it is | Size |
|---|---|---|
| `marquill-demo-1080p-h264.mp4` | **Main video.** H.264 High, 1920×1080, 60 fps, ~1.7 Mbps. Plays in every browser. | 9.6 MB |
| `marquill-demo-720p-h264.mp4` | Phone version. H.264 High, 1280×720, 60 fps, ~0.8 Mbps. | 4.7 MB |
| `marquill-demo-1080p-av1.mp4` | AV1 version of the main video: 1920×1080, 60 fps, ~1.3 Mbps. 23% smaller than the H.264 file and slightly sharper (SSIM 0.9965 vs 0.9957). See [AV1](#av1). | 7.4 MB |
| `marquill-demo-poster-start.webp` | The frame at 1.0 s (the dashboard). Poster for autoplay on larger screens; the first play starts at this frame. | 45 KB |
| `marquill-demo-poster-cover.webp` | Close-up of the finished cover. Poster for reduced motion and Data Saver. | 55 KB |
| `marquill-demo-poster-cover-720p.webp` | The same close-up at 1280×720, for phones. | 31 KB |

The encoder also produced a 720p AV1 file and a first-frame poster (`marquill-demo-poster.webp`). Neither ships: phones stay on H.264 (see [AV1](#av1)), and the first frame is a blank gradient.

All videos have no audio track, carry no metadata, and are `faststart` (the index is at the front, so playback starts before the download finishes).

## Recommended embed

The encoder's suggested `<video>`/`<source>` snippets were removed from this copy so they aren't reused by mistake: `components/landing/HeroVideo.tsx` is the embed, and the first section of this doc describes it.

## Performance and quality notes

1. **H.264 is the main format on purpose.** It's hardware-decoded on essentially every device, including old phones, so it plays smoothly at 60 fps with almost no CPU. At ~1.7 Mbps the 1080p file is visually lossless against the master (SSIM 0.996).
2. **Keep 60 fps.** The smooth cursor and camera zooms are what make the video feel polished, and they look slightly jerky at 30 fps. Because most of the screen barely changes between frames, 60 fps costs much less than double the size.
3. **Don't scale it up.** The video is sharpest at 1920 px wide or less, which is why the player is capped at `max-w-[1040px]`.
4. **Hosting.** Vercel serves `public/` with HTTP range requests. Keep the long cache headers in `vercel.json`, rename a file when you replace it (for example `marquill-demo-v2-1080p-h264.mp4`), and never import the files in code, so they aren't bundled.

## AV1

Measured on this video: AV1 is 23% smaller at 1080p (7.4 MB vs 9.6 MB) with slightly higher quality, and 12% smaller at 720p (4.1 MB vs 4.7 MB). Safari offers AV1 only on devices with a hardware decoder (iPhone 15 Pro and later, M3 Macs and later). Chrome and Firefox can also decode it in software on devices without AV1 hardware, which costs more CPU than H.264 at 1080p60.

So the page serves the 1080p AV1 file only where `navigator.mediaCapabilities.decodingInfo(...)` reports it `powerEfficient` (hardware decode), and 1080p H.264 everywhere else. A `<source type='video/mp4; codecs="av01..."'>` list can't make that distinction: the `codecs` string only lets browsers that can't decode AV1 *at all* skip it. Phones stay on 720p H.264: the 720p AV1 file saves only 0.6 MB, and phones without AV1 hardware would decode it in software and use more battery.

The codec string the page checks matches the encoded file: 1080p is AV1 Main level 4.1 (`av01.0.09M.08`).

## Regenerating

The video is produced in the separate `markdemo` project (not in this repo): `npm run marquill:capture` → `npm run marquill:render` → `scripts/web-encode.sh` (use `ONLY=h264` to skip the slow AV1 pass). See its README. Then:

1. Copy the 1080p H.264, 720p H.264 and 1080p AV1 files and the two cover posters into `public/videos/`, under new names if they replace existing files (they're cached for a year).
2. Cut `marquill-demo-poster-start.webp` from the 1080p H.264 file with the `ffmpeg -ss 1.0 …` command in the first section. If the new cut's product UI appears at a different time, change `START_AT` in `HeroVideo.tsx` to match.
3. Update the `0:46` duration on the play button and in its label.
