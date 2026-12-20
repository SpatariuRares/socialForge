# Preview fixture

A small project to check the post preview in a browser, with no real
content: `content/` is `STUDIO_CONTENT`, `renders/` is `STUDIO_RENDERS`.

- `2026-12-22-moss-walls`: a carousel and a reel. Slide 4 is missing on
  purpose (the preview shows it as a problem); the reel cover is at 1.5 s
  (`handoff.json`).
- `2026-12-23-tide-pools`: a reel only, its cover the first frame.

```sh
STUDIO_CONTENT=test/fixtures/preview/content STUDIO_RENDERS=test/fixtures/preview/renders PORT=4391 npm start
```

The images and videos are ffmpeg test patterns.
