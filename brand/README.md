# Nimikh Official Brand Assets — Canonical Source of Truth

**These files are the ONLY Nimikh logo assets that may ever be used anywhere in this
application, on any platform, in any format.** They were provided by the founder and copied
here byte-for-byte from the original source (`E:\nimikh\Logo\`) — nothing in this folder was
generated, redrawn, or reinterpreted.

## Mandatory Rule (Development Specification, 2026-07-16)

- **No new logo may be created.** No redesign. No placeholder. No AI-generated substitute,
  ever, for any reason, on any screen.
- Every derived format (favicon, app icon, PDF header, print layout, dark/light variant,
  any additional size) must be produced **only** by exporting/rasterizing/resizing one of the
  files below — never by re-drawing the mark or inventing a new composition.
- This applies to every surface: web app, future Android app, future desktop app, PDF reports,
  print layouts, exported documents, browser favicon, and any social/marketing use.

Full rule text and required usage locations: see
[`NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md`](../NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md) §
"Branding & Visual Identity (Mandatory)".

## Asset Manifest

| File             | Use case                                                                                                                                       | Notes                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `icon.svg`       | Favicon, app icon (web/Android/Desktop), social avatar, anywhere the mark alone (no wordmark) is needed                                        | Scalable vector — always prefer this over the PNG when the target supports SVG |
| `icon-512.png`   | Raster fallback for the icon, source for generating any other fixed pixel size (e.g. Android adaptive icon layers, `.ico`, `apple-touch-icon`) | 512×512, RGBA                                                                  |
| `logo-light.svg` | Full logo (mark + "nimikh" wordmark + tagline) **for light backgrounds**                                                                       | Dark ink on transparent — use on white/light surfaces                          |
| `logo-light.png` | Raster fallback of the above                                                                                                                   | 1440×400, RGBA                                                                 |
| `logo-dark.svg`  | Full logo (mark + "nimikh" wordmark + tagline) **for dark backgrounds**                                                                        | Light ink on transparent — use on dark/near-black surfaces                     |
| `logo-dark.png`  | Raster fallback of the above                                                                                                                   | 1440×400, RGBA                                                                 |

## Extracted Identity Values (ground truth — read from the SVG source, not guessed)

These are the _only_ brand colors and typefaces that exist. Any UI color palette must be built
to complement these, not invent new brand colors alongside them.

| Token                                    | Value                                                           | Where it appears                                                                                               |
| ---------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Ink / mark background (light-bg context) | `#0b0b0b`                                                       | Icon badge fill, wordmark text on `logo-light`                                                                 |
| Ink / mark background (dark-bg context)  | `#1a1a1a` (1px `#333333` stroke)                                | Icon badge fill on `logo-dark`                                                                                 |
| Mark foreground                          | `#ffffff`                                                       | The "N" glyph inside the badge                                                                                 |
| **Brand accent**                         | `#D85A30` (a burnt terracotta/rust orange)                      | The accent dot on the icon — the _only_ brand accent color; use sparingly, never as a general-purpose UI color |
| Tagline ink (light bg)                   | `#666666`                                                       | "Your idea, live in a blink" on `logo-light`                                                                   |
| Tagline ink (dark bg)                    | `#999999`                                                       | Same tagline on `logo-dark`                                                                                    |
| Wordmark typeface                        | Helvetica, Arial, sans-serif — weight 700                       | "nimikh" (always lowercase)                                                                                    |
| Tagline typeface                         | Helvetica, Arial, sans-serif — weight 400, letter-spacing 1.5px | "Your idea, live in a blink"                                                                                   |

## Not Official — Do Not Use

`E:\nimikh\Logo\nimikh_logo_v2.html` and `nimikh_logo_a_b_refined.html` are the founder's
earlier design-exploration files (multiple candidate directions, labeled Option A/B/C/D,
B1/B2/B3). They are historical exploration only — **the six files in this folder are the
finalized result of that process and the only ones that are official.** Do not resurrect a
rejected variant from those files.

## Known Gap

No SVG rasterization tool (ImageMagick, Inkscape, `sharp`, `resvg`, etc.) is available in the
environment this repository was scaffolded in. If a precise multi-resolution favicon (`.ico`),
Android adaptive icon layers, or a macOS/Windows desktop icon bundle is needed later, generate
those sizes from `icon.svg` using a proper export tool (Figma export, a favicon generator, or
installing `sharp`/`resvg` as a dev dependency) — do not approximate them by hand.
