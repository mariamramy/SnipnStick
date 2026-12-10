# SnipNStick

SnipNStick is a browser-based sticker organization and editing app. It helps you collect images into folders, upload new stickers, remove backgrounds, refine edges with a touch-up brush, and apply custom die-cut style effects with padding and outlines.

The app is designed to be simple, visual, and local-first: your data is stored in the browser, so there is no separate backend or account system required.

## Main features

- Folder-based organization
  - Create and manage folders for different sticker collections.
  - A default folder is created automatically for first-time use.

- Sticker upload and browsing
  - Add one or multiple images at a time from your device.
  - View stickers inside each folder with a simple card-based interface.

- Background removal
  - Remove the background from an uploaded sticker image with a one-click action.
  - The edited result is saved locally for later use.

- Touch-up editing
  - Refine the result with an erase/restore brush.
  - Adjust brush size and opacity for more precise control.

- Die-cut styling
  - Apply custom padding and outline styling that follows the sticker silhouette.
  - Choose padding color, outline color, and outline width.
  - The styling engine is built to create a more polished die-cut look rather than a simple rectangular border.

- Enhancement
  - Denoise, 2x/4x upscale, sharpness, brightness, contrast and saturation, with live preview.
  - Filters change color only, never transparency, so sticker edges don't get halos.
  - "Undo enhancement" goes back to the plain cut-out in one tap.

- Undo support
  - Revert recent sticker edits using the undo action.

- Objects (real-size preview)
  - Upload a photo of a real object (laptop lid, bottle) and enter its real width.
  - Drag stickers onto it at their real size in cm, resize, rotate, change stacking order.
  - Overlapping stickers get an orange outline.

- Print sheets
  - A4, Letter, A5, A3 or a custom size, with DPI, margin and spacing.
  - Add stickers from the library (width + number of copies) or bring over everything placed on an object at the same real size.
  - Drag to place by hand, or "Auto arrange" to pack them (tries each sticker turned 0° and 90°).
  - Coverage %, a print-sharpness dot per sticker, and warnings for stickers that don't fit.
  - Export a PNG, a PDF with corner crop marks, or an SVG cut path for Cricut/Silhouette.

- Works on iPad
  - Touch, finger and Apple Pencil for the brush and for dragging.
  - Installable from Safari ("Add to Home Screen") and works offline once loaded.

- Local persistence
  - Sticker and folder data are stored in IndexedDB, so your workspace stays available in the same browser.

## How it should be run

### Prerequisites

- Node.js 18 or newer
- npm

### Installation

From the `code` folder, run:

```bash
cd snipnstick
npm install
```

All dependencies are in `snipnstick/package.json`. (The `code/package.json` one level up is an older leftover and is not needed.)

### Development mode

Start the local development server:

```bash
npm run dev
```

Then open the URL shown in the terminal, usually http://localhost:5173.

### Production build

Build the app for production:

```bash
npm run build
```

### Preview build locally

```bash
npm run preview
```

### Linting

```bash
npm run lint
```

## Putting it on an iPad

SnipNStick is a web app, so it installs on an iPad as a home-screen app (a PWA) with no Mac, no Xcode and no App Store.

1. Build it: `npm run build` (output goes to `dist/`).
2. Put `dist/` on any HTTPS host. `firebase.json` is set up for Firebase Hosting:
   `firebase login`, then `firebase deploy --only hosting --project <your-project-id>`.
   (`public/_redirects` also makes it work on Netlify or Cloudflare Pages.)
3. On the iPad, open the site in Safari, tap Share, then "Add to Home Screen".
4. Open it once while online, and run background removal once, so the app and the AI model get cached for offline use.

Things to know:
- Stickers are stored on the device that made them. The home-screen app has its own storage, separate from Safari tabs and from your laptop.
- Background removal downloads its AI model (tens of MB) from IMG.LY's CDN the first time.
- Very large print sheets are exported at a lower DPI on iPad, because Safari can't draw images above about 16 million pixels. The app tells you when this happens.

## Technologies used

- React 19 for the UI
- TypeScript for type-safe application logic
- Vite for development and build tooling
- React Router for page navigation between home, folder, and editor views
- Dexie for IndexedDB storage
- UUID for generating unique IDs
- @imgly/background-removal for in-browser AI background removal
- jsPDF for PDF export (loaded only when you export)
- A hand-written service worker (`pwa/sw.js`, filled in by a small plugin in `vite.config.ts`) for offline use
- ESLint and TypeScript tooling for code quality

## Project structure

```text
src/
  components/      UI pages and reusable interface components
  services/        All logic: folders, stickers, styling, enhancement,
                   object canvases, print sheets, packing, cut paths, export
  hooks/           Small React hooks (object URLs, drag, element width)
  db/              IndexedDB database setup
  types/           Shared TypeScript types
  utils/           Browser helpers (loading images, downloads)
pwa/sw.js          Service worker template (offline support)
```

## Notes

This project is currently a client-side application with no backend service. That makes it easy to run locally, but it also means data is stored only in the browser where the app is used.

