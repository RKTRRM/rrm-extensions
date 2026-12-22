# RRM tools

Download page for the RRM Chrome extensions and Claude skills, hosted with GitHub Pages.

| Extension | Version | Download |
|---|---|---|
| SEO Inspector | 2.8.3 | [seo-inspector-v2.8.3.zip](downloads/seo-inspector-v2.8.3.zip) |
| RRM Brand Kit | 2.1 | [rrm-brand-kit-v2.1.zip](downloads/rrm-brand-kit-v2.1.zip) |
| Page Capture | 1.0.2 | [page-capture-v1.0.2.zip](downloads/page-capture-v1.0.2.zip) |
| Tap to Call | 1.0.0 | [tap-to-call-v1.0.0.zip](downloads/tap-to-call-v1.0.0.zip) |

## Install

1. Download a zip and extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.

## Adding a new version

1. Upload the new zip to `downloads/`.
2. In `index.html`, update the version number and the zip link in that tool's section.

## Tools

These run on the page itself, in the visitor's browser. Nothing is uploaded.

| Tool | Code | Library |
|---|---|---|
| PDF to Image | `tools/pdf-to-image.js` | pdf.js 6.5.438 in `vendor/pdfjs/` |
| Image Converter | `tools/image-convert.js`, `tools/image-worker.js` | @jsquash/avif 2.1.1 in `vendor/avif/`, imagetracerjs 1.2.6 in `vendor/imagetracer/` |

## Claude skills

| Skill | Updated | Download |
|---|---|---|
| wpbakery-convert | 2026-12-16 | [wpbakery-convert.skill](downloads/wpbakery-convert.skill) |
| docx-to-citypage | 2026-12-11 | [docx-to-citypage.skill](downloads/docx-to-citypage.skill) |
| web-conversion | 2026-12-11 | [web-conversion.skill](downloads/web-conversion.skill) |

A `.skill` file is a zip of the skill folder, without `node_modules`. Add it in the Claude app where you manage skills,
or extract it into `%USERPROFILE%\.claude\skills\` for Claude Code. If the skill has a `package.json`, run `npm install`
in its folder once.
