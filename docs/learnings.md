# SnipNStick — Learnings & Rules

## The Stack
- **React + TypeScript + Vite** — frontend only, no backend
- **Dexie.js** — wrapper around IndexedDB (browser database)
- **react-router-dom** — handles navigation between pages

---

## Where Data Lives
- **Cache** — browser saves site assets (images, JS) to load faster. Browser can delete anytime.
- **Site data** — belongs to the user (cart, drafts, settings). Lives until user clears it manually.
- **IndexedDB** — lives under site data. Survives tab closes, restarts. Tied to the domain.
- **localStorage** — strings only, 5MB limit. Not suitable for images.
- **Dexie** — makes IndexedDB usable. Same data, cleaner API.

> Data is per-device. No server = no sync between devices.

---

## TypeScript Rules
- **Types/interfaces** — compile-time only. Stripped when Vite builds. Never run in browser.
- **Logic (class, const, function)** — survives compilation. Runs in browser.
- The `.ts` extension just means "this file can use TypeScript syntax." Not everything in it gets stripped.
- `interface` → always stripped
- `class`, `const`, `function` → always survive

### Import syntax
```ts
import Dexie from 'dexie'           // runtime — survives
import { type Folder } from './types' // type-only — stripped
```
`type` keyword = stripped. No `type` keyword = survives.

### `@types/` packages
Third-party libraries written in JS don't have TypeScript types built in.
`@types/uuid` is a separate package of type descriptions for the `uuid` library.
It gets stripped at compile time just like your own types.

---

## Dexie Rules
- Dexie wraps IndexedDB — you don't interact with IndexedDB directly.
- You only declare fields you want to **search or filter by** (indexes). Everything else is stored automatically.
- First field in the schema string = primary key. Rest = indexes.
- `version(1).stores(...)` = runtime schema. Needed for IndexedDB to know what to index.
- `EntityTable<Type, 'id'>` = TypeScript type for a Dexie table.
- `!` after property name = non-null assertion. Tells TypeScript "Dexie sets this up, trust me."

### Dexie methods
| Method | Use |
|--------|-----|
| `db.table.add(obj)` | Insert new record |
| `db.table.get(id)` | Get one record by primary key |
| `db.table.update(id, changes)` | Update specific fields on one record |
| `db.table.put(obj)` | Replace entire record |
| `db.table.delete(id)` | Delete one record |
| `db.table.toArray()` | Get all records |
| `db.table.count()` | Count all records |
| `db.table.where('field').equals(val).toArray()` | Filter by indexed field |
| `db.table.where('field').equals(val).delete()` | Delete matching records |
| `db.table.where('field').equals(val).modify({})` | Update matching records |

### update vs modify vs put
- `update(id, changes)` — one record by primary key, partial update
- `modify(changes)` — many records by index, partial update
- `put(obj)` — one record, full replacement

---

## UUID Rules
- Dexie auto-increment gives numbers (1, 2, 3) — collide across devices
- `uuidv4()` gives unique IDs like `a3f8c2d1-...` — safe across all devices, no server needed
- Generate UUID in the service layer, before saving to DB
- `DEFAULT_FOLDER_ID = 'default-folder'` — hardcoded constant, never a real UUID

---

## Architecture Rules
```
IndexedDB → Service → Component (state) → Child Component (props)
```
- **Types** — shape descriptions only. No logic.
- **Database** — connection + table definitions only. No business logic.
- **Services** — all logic lives here. Create, read, update, delete.
- **Components** — UI only. Call services, display results.

> Components never talk to the database directly. Always go through a service.

> If state is only relevant to one component, keep it local (useState). Don't make it a prop.

---

## React Rules

### useState
Stores a value that can change. When it changes, React re-renders the component.
```tsx
const [folders, setFolders] = useState<Folder[]>([])
```

### useEffect
Runs code after the component renders. Use for loading data, subscriptions, etc.
```tsx
useEffect(() => {
    loadData()
}, []) // [] = run once on mount only
```
**Rule:** useEffect callback cannot be async. Define an inner async function and call it.

### useCallback
Prevents a function from being recreated on every render.
Use when a function is in a useEffect dependency array to avoid infinite loops.
```tsx
const loadData = useCallback(async () => { ... }, [])
```

### Callbacks (parent → child communication)
**Rule:** When a child needs to tell its parent "something happened", the parent passes a function as a prop. The child calls it when the event occurs.
```tsx
// Parent
<CreateFolderButton onFolderCreated={loadData} />

// Child
onFolderCreated() // calls parent's loadData
```

### Rendering lists
**Rule:** Use `.map()` to render lists in JSX. Always provide a `key` prop.
```tsx
{folders.map((folder) => (
    <FolderCard key={folder.id} folder={folder} />
))}
```

### Conditional rendering
**Rule:** Use ternary `condition ? a : b` or `condition && a` for conditional JSX.
```tsx
{isEditing ? <input /> : <span>{name}</span>}
```

### stopPropagation
**Rule:** `e.stopPropagation()` prevents a click from bubbling up to parent elements.
```tsx
onDoubleClick={(e) => { e.stopPropagation(); handleEdit() }}
```

### Promise.all
**Rule:** Use `Promise.all` with `.map()` to run multiple async operations in parallel and wait for all of them.
```tsx
await Promise.all(items.map((item) => db.table.update(item.id, { order: index })))
```

---

## react-router-dom Rules

### Setup
```tsx
<BrowserRouter>
  <Routes>
    <Route path="/" element={<HomePage />} />
    <Route path="/folder/:folderId" element={<FolderView />} />
  </Routes>
</BrowserRouter>
```

### URL params
`:folderId` in the path = a variable that captures whatever is in the URL.

### Reading URL params (inside the target component)
```tsx
const { folderId } = useParams()
```

### Navigating between pages
```tsx
const navigate = useNavigate()
navigate(`/folder/${folder.id}`)
```

### Full navigation flow
1. User clicks folder → `navigate('/folder/abc123')` → URL changes
2. React Router matches `/folder/:folderId` → renders `FolderView`
3. `FolderView` reads `folderId` from URL → loads that folder's data

---

## Blob vs String for images
- Images are stored as `Blob` in IndexedDB (binary data, not text)
- To display a Blob as an `<img>` src, convert it: `URL.createObjectURL(blob)`
- This creates a temporary in-memory URL like `blob:https://domain.com/...`
- Works in development and production

---

## Image pipeline rules
```
originalPng → bgRemovedPng (AI + brush) → enhancedPng → styledPng
```
- Every stage is stored. Each stage is rebuilt **from the stage before it**, never from its own last output. That's what makes editing non-destructive.
- Changing an early stage re-runs the later ones (`rebuildDownstream` in `services/sticker.ts`).
- The brush edits the **cut-out** (`bgRemovedPng`), never the styled image. Editing the styled image would bake the padding into the cut-out, and its size would no longer match the original, which breaks Restore.
- Lists, canvases and exports show `getFinalImage()`: styled ?? enhanced ?? bgRemoved ?? original.

## Enhancement rules
- Fixed order: denoise → upscale → sharpen → brightness/contrast/saturation.
- Filters change RGB only. Alpha is copied through untouched.
- When averaging neighbor pixels, weight them by alpha. Transparent pixels often store black, and averaging them in gives dark halos around edges.
- Upscaling is canvas resampling in 2x steps, not AI. An AI upscaler needs TensorFlow.js plus a big model download and runs out of memory on iPad.

## Canvas (object + print) rules
- Store positions and sizes in **cm**, not pixels. Pixels depend on the screen or the export DPI; cm don't.
- Store only **width**. Height = width ÷ aspect ratio, always derived.
- Aspect ratio comes from the actual image (`useStickerImages` loads it), so it can't go stale.
- `pxPerCm` (screen) = stage width ÷ real width. `pxPerCm` (export) = DPI ÷ 2.54.
- Placements are embedded arrays inside their canvas record (no separate table): they are never queried on their own.
- New tables = new Dexie version. Never edit a version that has shipped (`version(2)` in `db/database.ts`).

## Drag rule (pointer events)
- Pointer events cover mouse, finger and Apple Pencil with one set of handlers. Mouse events don't fire reliably for touch.
- While moving: write the offset straight to the element's CSS `translate` (via a ref). No React state, no re-render per move.
- On release: commit to state once, save to IndexedDB once.
- `touch-action: none` on the stage/canvas, or the iPad scrolls the page instead of dragging.

## Auto-pack (MaxRects)
- Keep a list of free rectangles (start: the whole sheet).
- For each sticker, biggest first: try every free rectangle in both orientations, pick the snuggest fit (smallest leftover on the short side).
- Cut the used rectangle out of every free rectangle it overlaps; drop free rectangles fully inside another.
- Spacing trick: pack (size + spacing) on a (sheet + spacing) area, and every gap comes out exact.

## Cut paths (SVG)
- Threshold the sticker's alpha into a 0/1 mask.
- Moore-neighbor tracing walks clockwise around the outside border of each piece. Outer border only, so no holes get cut.
- Ramer-Douglas-Peucker simplification drops points that sit almost on a straight line.
- Rotation 90° clockwise maps a point (x, y) to (h − y, x).

## Object URLs
- `URL.createObjectURL` in render leaks memory: a new URL each render, never freed.
- `useObjectUrl(blob)` makes one per Blob and revokes it in the effect cleanup.

## Installable app (PWA)
- `manifest.webmanifest` + `apple-touch-icon` = "Add to Home Screen" gives a full-screen app with an icon.
- The service worker (`pwa/sw.js`) caches the app files so it opens offline. It never touches IndexedDB.
- Hosts often send `Vary: Origin`; match the cache with `ignoreVary: true` or offline loads fail.
- iPad Safari can't draw a canvas above about 16.7 million pixels. Every big canvas is capped (`MAX_CANVAS_PIXELS`).
- `navigator.storage.persist()` asks the browser not to clear IndexedDB when space runs low.

## Pinch zoom (ZoomPan)
- Zoom/pan lives in a ref and is written to the content's CSS `transform` (`translate(x,y) scale(s)`, origin top-left). State only updates when a gesture ends.
- Zoom around a point: new offset = point − (point − old offset) × (new scale ÷ old scale). That keeps the spot under your fingers still.
- Pointer events have a capture phase. ZoomPan listens in capture, so it sees the second finger BEFORE the sticker/brush does, swallows it, and tells the child to cancel what the first finger started.
- Anything that converts finger movement to content movement divides by the zoom (`usePointerDrag`'s `getZoom`). `getBoundingClientRect()` already includes the zoom, so the brush and crop overlay need nothing extra.

## Crop
- A crop = rectangle (in original-photo pixels) + shape inside it (rect, ellipse, or a freehand path stored as 0..1 fractions).
- Apply = canvas the size of the rectangle, `clip()` to the shape, draw the image shifted by −x, −y. Outside the shape stays transparent.
- Stored against the ORIGINAL photo, so background removal and the Restore brush can apply the same crop to the untouched original.

## Layers
- Each layer's image is a hidden Sticker (`parentId` = the layered sticker). Every tool works on a layer for free: "Edit layer" just opens the normal editor on it.
- The layered sticker's pipeline starts from the composite: layers → composite → enhance → die-cut. Padding can go on one layer, on a merged group, or around everything.
- Saving a layer flags its parent `layersDirty`; the parent recomposes when it opens.
- Merge = draw the chosen layers into one image, make it a new layer. Deleted/merged layer stickers stay until the editor reopens (`cleanupOrphans`), so Undo can bring them back.

## Smoothness rules
- Pixel loops (die-cut, enhance) run in a Web Worker (`workers/pixelWorker.ts`). Only plain data crosses over; decoding/encoding images stays on the main thread. If workers fail, the same pure function runs on the main thread.
- Die-cut uses a SIGNED distance field (negative inside the sticker). An unsigned one has a crease at the edge; smoothing it made small paddings blurry.
- No browser pop-ups: `toast()` (with Undo) and `confirmAction()` from `components/Feedback/feedback.ts`. Prefer "do it, offer Undo" over "ask first".
- The sticker editor is exactly one screen tall; the work area takes whatever space is left, and the zoom window fills it.
- Brush: while open, the canvas is the truth; Done saves once. Pencil pressure scales the radius; once a Pencil is used, fingers don't paint (palm rejection). Two-finger tap = undo.
- Backups: one JSON file, images as base64, built from Blob parts so big libraries don't need one giant string.
