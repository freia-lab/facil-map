# FREIA facility map — v0.14.0

A self-hosted intranet app for finding services, marking equipment and areas,
and maintaining information, photos, and revision history on two aligned floor plans.

## Start or upgrade

Requires **Python 3.10+** and **Pillow 12.3+** for image processing. No Node.js or
separate database server is needed to run the app. The launcher installs Pillow
when it is missing or older; that first installation requires package access.
Normal application operation uses only locally served assets.

1. Extract the complete ZIP to a writable folder.
2. Windows: double-click **start-windows.bat**. Linux/macOS: run `./start.sh`.
3. Open **http://127.0.0.1:8000** in your browser and keep the command window open.
4. Stop with Ctrl+C. Closing just the browser does not stop the server.

For manual installation/start:

```sh
python -m pip install -r requirements.txt
python server.py
```

Use `python3` on systems where that is the Python command. For another port,
run `python server.py --port 8001` and open http://127.0.0.1:8001.

**Upgrading an existing installation:** stop it, back up its complete `data`
folder, extract the new app into a separate folder, and copy the old `data`
folder into the new `freia-map` folder. Launch the new app and press Ctrl+F5 in
the browser. Do not run both versions on the same database. See **UPDATING.txt**.

The first start seeds seven illustrative objects on the ground floor. The upper
floor initially has no objects. Every sample location and technical value is
invented; the supplied CAD drawing may itself contain outdated facility details.

## Local development preview on Windows

From a PowerShell terminal in the project folder, run `./start-preview.ps1`
and open [the FREIA preview](http://127.0.0.1:8765/) in your browser. The
preview starts in demo mode and seeds its own sample database under
`%TEMP%\freia-codex-preview`. This keeps SQLite on the local drive when the
source is on a network share.

Refresh the browser after editing files in `static/`. After editing Python or
startup configuration, stop the server with Ctrl+C, run the launcher again,
and refresh the browser.

## Floors, navigation, and searching

Select Ground floor or Upper floor above the map. Both currently use the same
SVG, as a placeholder, and have separate object sets. Switching floors keeps the
same camera position and zoom. Floor selection is remembered in the browser.

Pan by dragging, zoom using the wheel or +/- buttons, and use the fit button to
show the plan. Keyboard arrows and +/- work when the map has focus. Navigation
is bounded to the plan plus a 40-plan-unit margin. Axes that already fit entirely
in the viewport stay centred, including on tall or narrow windows. Side panes
scroll independently; the page and central map stay within the window.

Search names, descriptions, technical details, keywords, link labels, and layer
aliases. "Pressurized air", "compressed air", and "tryckluft" match the default
compressed-air layer. **Search all floors** starts enabled and includes the other
floor when you enter a query. With no query, the object list shows the displayed
floor. Selecting a result on another floor switches there. Layer checkboxes
affect both search and the map.

Layers are shared across floors. **Map layers → Manage** adds/edits layers,
colours, marker symbols, and search aliases. Removing a populated layer requires
reassigning its active and recoverable deleted records to another layer. History
is retained, reassignment is atomic, and at least one active layer must remain.
Layer-definition revisions are included in JSON exports; the UI does not yet
restore old layer definitions. Restoring an object from a removed layer follows
that layer's successor to an active destination.

## Editing and unsaved changes

Sign in, enable **Edit mode**, and click an existing object to edit its properties
and shape immediately. The red border and EDITING badge mark the mode. Explicit
edit mode stays active while you move between objects.

Opening **Edit object** from viewing mode starts a temporary edit session;
saving/cancelling returns to viewing. The Unsaved changes indicator compares the
current information, photo references, and geometry with the saved snapshot.
Changing a value and changing it back clears the indicator.

- An unchanged existing draft can be abandoned or switched without a prompt.
- Switching from a changed draft offers **Save and switch**, **Discard and
  switch**, or **Keep editing**.
- A failed/conflicting save retains the draft and prevents that switch.
- Cancel asks before discarding actual changes, near its button.
- New drawn objects count as unsaved until saved.
- Browser navigation warns about changed drafts; drafts are not a crash-recovery
  mechanism and are not stored across forced reloads.

Drag the shape body to move it or white handles to reshape it. Shapes:

| Shape | Drawing | Handles |
|---|---|---|
| Point | One click | Position |
| Rectangle | Two opposite corners | Opposite corners |
| Circle | Centre, then edge | Centre moves whole circle; edge changes radius |
| Slot | Two end centres, then width | End centres change length/orientation; width handle changes thickness |
| Polygon | Vertices, then Finish shape/Enter | Corners |
| Line | Route points, then Finish shape/Enter | Route vertices |

A slot is a capsule with semicircular ends and may have any orientation. Entire
circles/slots must fit within the plan. Escape cancels drawing. Technical details
and links use separate label and value or address fields. To add several at once,
use **Paste multiple details** or **Paste multiple links** and separate the fields
with `|` on each line. Links support HTTP, HTTPS, and root-relative web paths.

Every object has a globally unique **External ID** for repeated CSV imports.
Leaving it blank on creation generates an ID. Prefer readable IDs such as
`G-AIR-001` and `U-AIR-001` if maintaining external lists. Changing an ID changes
which future CSV rows match it.

## Concurrent edits and history

The server checks object revision numbers inside SQLite write transactions.
A stale save never silently overwrites another editor. On a conflict, use
**Compare and combine changes**:

- The comparison shows original, latest saved, and your draft values.
- Independent changes are combined into a draft automatically.
- If both sides changed the same field, choose which value to use.
- Geometry and floor form one location field, so a floor move is not blindly
  combined with a shape change from the other editor.
- Reviewed changes remain unsaved until you Save. The revision check runs again.
- A deleted object must be restored before editing; the conflict keeps your draft.

Array fields such as technical details, links, and photo references are compared
as whole fields; individual rows are not automatically merged. There are no
exclusive edit locks or live typing indicators. Other users' saved records are
checked every 15 seconds while browsing. Open drafts pause background refresh.
Unchanged checks return a small token response rather than the whole object list.

History stores complete information/geometry/photo-reference snapshots. Delete
hides an object, and Recent changes can find it for restoration. Restore makes a
new revision. Copy link shares a direct object URL, which switches to its floor.
A localhost URL works only on your computer; use your internal server hostname
when sharing with colleagues.

## Identification photos

In the editor, add JPEG/PNG files, captions, and a main identification image.
Thumbnail clicks open larger photos. Save commits photo references alongside the
object; removing a photo from the editor is also committed only when you Save.

Uploads allow up to 12 MB and 40 megapixels per source image, and up to 20 photos
per object. The server applies orientation, resizes the long edge to at most
1600 pixels, stores a JPEG, and strips original metadata. Identical processed
images share a content hash. Original camera-resolution files are not retained.
Photos are loaded from thumbnails only when the record is opened; they are not
embedded in routine map-data responses. Photo-processing concurrency is bounded.

Files live in **data/images/**. Original processed JPEGs are immutable; thumbnails
are derived and regenerated if missing. Old photo references remain usable in
history. Uploaded files that were never attached may remain in live storage;
backup includes only files referenced by current records or retained history.
Automatic image/history garbage collection is intentionally not implemented.

## Editable CSV import and export

Use **Import → Download CSV template**, or start from **examples/objects.csv**.
The example file has one of every shape, marked as sample data. Use your actual
layer names if defaults have been renamed/removed.

Import steps:

1. Sign in and choose a UTF-8 CSV file (up to 2 MB and 5,000 records).
2. Preview it. Review additions, updates, unchanged records, changed fields,
   and errors. Nothing has been written yet.
3. Fix any errors and preview again. An import with errors cannot be applied.
4. Apply the reviewed changes. The server rechecks object and destination-layer
   revisions. If anything relevant changed after preview, preview again.

Imports are atomic and create a recorded batch. Existing rows match by external
ID. Missing rows do not delete objects. Photo references on updated objects are
preserved. Deleted IDs cannot be reused until their records are restored, or a
new ID is chosen. Previews expire after 20 minutes and are tied to the signed-in
user; applying the same preview twice is rejected.

**Export data → Download editable CSV** uses the same format. The complete JSON
export includes records, object/layer history, photo metadata, floors, and import
batches; it does not include binary image files or user credentials. JSON import
is not implemented. Use the backup/restore scripts for full recovery.

### Columns

Required: `external_id,name,floor,layer,shape,coordinates`.

Optional: `radius,description,status,tags,details,links`.

| Column | Meaning |
|---|---|
| external_id | Unique stable ID across both floors |
| name | Object name |
| floor | `ground` or `upper`, or the configured floor name |
| layer | Active layer name or ID; create missing layers before importing |
| shape | `point`, `rectangle`, `polygon`, `line`, `circle`, or `slot` |
| coordinates | Ordered `(x,y)` pairs, separated by commas |
| radius | Circle radius or slot end radius (half-width) |
| description | Free text |
| status | `unverified`, `verified`, `out-of-service`, or `sample` |
| tags | Keywords separated by `|` |
| details | One `label | value` per line inside the cell |
| links | One `label | URL` per line inside the cell |

Point: one position. Rectangle: two opposite corners. Polygon/line: ordered
vertices. Circle: one centre plus radius. Slot: two end centres plus radius.
Coordinates use dot decimals and visible-plan units, not metres.

```csv
external_id,name,floor,layer,shape,coordinates,radius
G-AIR-001,West outlet,ground,Compressed air,point,"(295,445)",
U-AREA-001,Storage,upper,Areas,rectangle,"(200,300),(400,500)",
G-ZONE-001,Circular zone,ground,Areas,circle,"(600,300)",40
U-ZONE-001,Slot zone,upper,Areas,slot,"(600,300),(750,400)",20
```

Quote coordinate fields in comma-delimited CSV; spreadsheet software does this
when exporting. Semicolon/tab delimiters and a UTF-8 BOM are accepted. Exported
formula-like text is protected with a leading apostrophe, which the importer
recognises; original leading apostrophes are escaped so round trips preserve them.

An omitted optional column preserves the corresponding field on updates. A
present empty description/tags/details/links cell clears it. Blank status uses
unverified. Required fields must be supplied. Unknown/duplicate headers are
rejected rather than silently dropped. CSV excludes photos and prior revisions;
an import adds new revisions to the application's own history.

## Themes

Choose **Settings → App theme** to select Light, Light Grey, Grey, Solarized Light,
Midnight, or Black. **Settings → Plan theme** controls the drawing separately.
Auto follows the app theme. Light keeps a white plan with dark surrounding panels.

Preferences are remembered in browser local storage, per browser profile and
site origin. Moving between localhost and the intranet hostname creates separate
preferences. Private browsing or disabled/cleared storage may reset them.

## Backups, image retention, and restoration

Create a snapshot while the app is running:

```sh
python scripts/backup.py
```

This writes a timestamped SQLite snapshot and a `.sqlite3.manifest.json` alongside
it. The manifest identifies referenced images from both current records and
history. Newly needed processed JPEGs are copied to **backups/images/**. Repeated
backups reuse unchanged hash-named files; thumbnails are not copied.

Custom locations:

```sh
python scripts/backup.py --data /path/to/freia.sqlite3 --output /backup/snapshot.sqlite3 --image-store /backup/images
```

**Keep the database, manifest, and referenced image pool together.** A database
snapshot alone cannot recover photos whose files are missing. Do not remove an
image while a retained snapshot or retained history refers to it. This version
keeps history/images and has no automatic retention pruning.

Restore after stopping the server:

```sh
python scripts/restore.py /backup/snapshot.sqlite3 --data /path/to/freia.sqlite3
```

The script verifies database/image hashes and SQLite integrity before replacing
the target, restores required JPEGs, and backs up an existing target database.
It regenerates thumbnails on later requests. Snapshots from before photo support
can be restored without an image manifest if they have no photo references.
Users sign in again after server restart.

For containers:

```sh
docker compose exec map python scripts/backup.py --data /data/freia.sqlite3 --output /data/backups/snapshot.sqlite3 --image-store /data/backups/images
```

Choose a new snapshot filename each time. Arrange protected off-server copies
using IT's normal backup tooling; a backup inside the same Docker volume does
not protect against volume loss.

## Shared intranet hosting

All signed-in accounts can edit. Viewer access does not require app login;
restrict the service to the intended intranet audience or an access-controlled
reverse proxy. The default local demo binds only to your computer, and its names
label edits but do not verify identity.

Create accounts and run in shared mode:

```sh
python server.py --create-user piotr
python server.py --set-role piotr --role admin
python server.py --host 0.0.0.0 --auth accounts
```

Account creation prompts for a password of at least ten characters. Repeating
it resets that password, reactivates the account and invalidates existing sessions,
while preserving the account role. Account names are case-sensitive at sign-in; new
accounts cannot reuse an existing name with different capitalization. The app stores
salted PBKDF2 hashes and attributes changes to accounts. Shared-interface binding
is refused in demo mode. Organisational SSO is not integrated.

IT should configure internal DNS/firewall rules, HTTPS and process supervision.
Use `--secure-cookie` when accessed through an HTTPS reverse proxy, with the
original Host header preserved. Forward the entire site, including `/api/`,
`/assets/`, and `/media/`; use a dedicated hostname rather than a URL subdirectory.
The standard-library threaded server is intended for a small intranet pilot;
review the serving setup before wider production use. SQLite belongs on local
persistent disk, not a network-share database file.

Docker:

```sh
docker compose build
docker compose run --rm map python server.py --data /data/freia.sqlite3 --create-user piotr
docker compose up -d
```

The `map-data` volume contains the database AND photo files. Building needs access
to the Python image and Pillow package; normal running needs no public internet.
Do not remove that volume unless intentionally erasing records and photos.

## Replacing the drawings

The bundled ground/upper plans are the supplied FREIA SVGs dated 2026-10-30.
They replace the former drawing, which is no longer included in the package.
Use administrator **Map setup** for further uploads and landmark alignment.
The drawing image extents and the fixed shared object coordinate frame are
separate; replacing a drawing does not reposition stored objects. Verify
alignment and metric calibration before the pilot.

## Performance measurement

Map object elements are cached and retained during navigation. Pan-only frames
do not recreate them; zoom updates screen-sized markers/labels. Pointer updates
are scheduled once per animation frame. Search uses cached match results, images
load only in detail views, and unchanged polling avoids retransmitting objects.

Generate a separate test database; existing files are never overwritten:

```sh
python scripts/benchmark_data.py --count 100 --output performance/100.sqlite3
python scripts/benchmark_data.py --count 300 --output performance/300.sqlite3
python scripts/benchmark_data.py --count 1000 --output performance/1000.sqlite3
```

Stop the normal app, then test one at a time:

```sh
python server.py --data performance/300.sqlite3
```

Open **http://127.0.0.1:8000/?benchmark=1**, choose **Export data → Measure map
performance**, and record the result. The test temporarily moves/zooms the camera
through 120 frames, then restores it. It reports visible/total object counts,
median and 95th-percentile frame intervals, approximate initial load time, cached
group count, and browser heap size where supported. These are browser scheduling
measurements, not isolated drawing durations. Do not run with an open draft.

Datasets mix points, rectangles, 24-vertex polygons, routes, circles, and slots,
including dense clusters and both floors. Also manually test search/selection,
geometry dragging, repeated floor switching, labels on/off, and periodic refresh.
Compare on typical facility workstations, with the same browser, viewport, and
settings. Measure cold and warm loading separately. The generated database
contains no real facility data and no photos; photo workflows should be checked
separately using representative uploads.

Actual browser frame-rate measurements were not available in the build
environment. A benchmark is included so those measurements can be made locally.

## Verification and scope

Backend checks:

```sh
python -m unittest discover -s tests -v
```

Optional controller checks need Node.js (not needed for the app):

```sh
node --check static/app.js
node --check static/v03.js
node tests/test_ui_logic.cjs
node tests/test_v03_ui.cjs
```

Tests cover old-schema migration, account preservation, revision conflicts, layer
reassignment/recovery, floors/IDs, every CSV shape round trip, stale/atomic imports,
image processing/deduplication, historical photo recovery, incremental backup and
restore, quiet idle vs visible real timeouts, dirty/reverted fields, selective
switch prompts, camera bounds, preserved floor view, conflict merging, themes,
and reused map nodes. Controller tests use a small DOM stub, not a browser engine.

**Visual browser interaction and Docker deployment were not available for full
end-to-end verification.** Check layout, dialogs, photo display, and drawing in
your browser before wider use. No cable-database integration, SSO, offline edit
queue, automatic image/history pruning, PDF/CAD import, snapping, or measurement
tools are included in this update. Technical details remain flexible per object.

## Version 0.4: measurement and plan setup

The status bar displays X/Y in **plan pixels**, with (0,0) at the original
visible top-left, X right and Y down. These are stable SVG drawing units,
not screen pixels or pixels measured in a resized screenshot. Existing objects
and CSV coordinates retain their original coordinate system.

### Administrator access

Existing accounts remain editors. On the server, designate an existing account:

```sh
python server.py --set-role piotr --role admin
```

Replace `piotr` with the actual username; use `python3` on Linux as appropriate.
Create a new account first with `--create-user` if necessary. Remove administrator
privileges with `--set-role USERNAME --role editor`. Roles are enforced on the
server for account management and every setup write. The last active
administrator cannot be demoted or deactivated. Sign in again after changing a role to refresh
the visible controls. All signed-in names in localhost-only demo mode may use
setup; demo names are not authenticated administrators on a shared network.

### Calibrate and use measurement tools

An administrator opens **Map setup**, enters a known distance in metres and
its equivalent length in plan pixels, then presses **Set scale / select two
points**. Leave the pixel length blank to select the two points visually.
Pan/zoom during selection; clicks must be inside the fixed plan frame.
Use a long structural dimension. **Check another known distance** reports the
measured length and percentage difference without overwriting calibration.
A perpendicular dimension helps detect a stretched drawing.

Press **Apply setup** to commit. There is no assumed real-world scale in the
release. Until calibrated, the metric tools are disabled. Calibration is shared
across floors. Use **Choose grid anchor** to position the top-left of cell A1;
rows increase down and columns right. Locations above/left of the anchor are
outside the labeled grid. Moving the anchor changes cell references.

**2 m grid** toggles a fixed grid with numbered columns and lettered rows.
Labels sit at viewing edges; some labels are omitted at low zoom to avoid
crowding, without changing cell size or identity. The status bar includes the
cursor's cell. A dynamic scale bar stays visible when calibrated.

**Measure** activates a temporary two-click straight-line measurement in the
floor plane. It previews after the first click, and the next click after a
completed measurement starts another. Drag to pan; zoom normally. Escape or
toggling Measure clears and exits. Measurements do not create saved objects
and do not account for elevation or routed cable length.

### Object geometry and copies

Edit an object and expand **Advanced · Position and geometry** for numeric
plan-pixel control points. Focusing a coordinate highlights its vertex. Dragging
updates the numeric values. **Move whole shape** translates all vertices by
ΔX/ΔY, preserving dimensions. Circle control points are centre and edge; slot
points are its two end centres and a width handle. Invalid/outside geometry is
rejected by the editor or by final server validation. Ordinary Save, Cancel,
history and optimistic conflict handling still apply.

**Duplicate object** creates an unsaved copy. Click its new location, review
properties, and Save. The copy has a new ID/external ID and history, a title
ending in “— copy”, and unverified status. Photos reference existing immutable
files. The original does not change. Escape ends placement without discarding
the draft; Cancel discards the draft through the normal confirmation flow.

### Landmarks and replacement SVG drawings

In **Map setup**, name and place at least two permanent structural references.
References share the original plan frame between floors; choose references
visible on the floor drawing being replaced. Selecting the same physical
features on both floors preserves vertical alignment.

Choose the target floor before opening setup. Select the reference checkboxes,
then upload a replacement SVG. The release supports plain SVG groups and
geometric paths/shapes with a valid viewBox, up to 24 MB. Convert text and
reusable symbols to paths; embedded images, stylesheets, links, scripts,
external references and document declarations are not supported. Export from
Inkscape as a clean path-based drawing if validation rejects a CAD export.

Click the corresponding references on the NEW drawing in the listed order.
The first two calculate translation, rotation and uniform scale. Extra
references report positional errors in plan pixels; this is a consistency
check rather than an automatic distortion correction. If errors are large,
repeat the alignment or check the source drawing. Use well-separated references.
**Return to setup** can interrupt selection; incomplete alignment cannot apply.
**Inspect preview** lets you pan and zoom beneath existing objects before
committing. Cancel restores the saved drawing. Apply publishes the new
background for that floor; it does not move objects, grid references or the
camera. Other clients receive changes on their next refresh (normally 15 s
when not editing). A concurrent administrator save is rejected as stale.

**Show setup revisions / rollback** restores the calibration, landmarks, grid
anchor and BOTH floor backgrounds of a selected revision, recording a new
revision. Uploaded plans are sanitized, compressed and deduplicated by content
inside SQLite. They and all setup revisions are therefore included in database
backups and restored by the existing backup tools. This increases snapshot
size for each distinct uploaded plan; photo backup behavior is unchanged.
Canceled uploads may remain as deduplicated assets; no automatic asset pruning
is performed. JSON exports contain current setup metadata but do not embed SVG
or photo bytes; use backups for full recovery.

### Linux launch

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python server.py
```

On Ubuntu/Debian install `python3-venv` if the environment creation command
requires it. Activate `.venv` in each new terminal before launching. For shared
hosting, designate the administrator and use `--host 0.0.0.0 --auth accounts`.

## Version 0.5: point icons

Point markers now use the approved 20-icon SVG set. The marker diameter is
**32 CSS pixels including its 2.5 px white outline**, with a **20 px icon box**.
Size stays fixed during map zoom. The selection halo is larger; it is not part
of the marker diameter. Warning is shifted up 1 px, fire extinguisher left 1 px,
and the instrument gauge has no lower tab. Positions and geometry are unchanged.

In **Manage layers → Edit**, select the **Default point icon** and Save layer.
In a point object's properties, expand **Point icon**, choose a named icon and
Save object. **Use layer default** removes the object override; later layer-icon
changes then affect that point. Non-point shapes retain their normal geometry.
Results and layer management also show icons instead of the old letter codes.
All editors may change icons through the existing object/layer editing tools.
The picker is collapsed initially, keyboard operable and uses named buttons.

Existing point records inherit layer defaults without rewriting object history:
Compressed air → Compressed air; Electrical power → Power outlet; Equipment →
Instrument; Areas → Storage; Routes and other custom layers → Information.
Existing custom layers can choose a more specific default in Manage layers.
Existing legacy letter symbols remain in saved layer metadata for compatibility.

Object overrides and layer defaults are saved in their respective revision
histories and JSON exports/backups. Duplicating an object retains its override;
an inherited icon remains inherited. Concurrent icon changes are reviewed using
the existing object conflict dialog. An inherited point can change appearance
when another editor changes its layer default, without an object revision.

CSV now has an optional **icon** column: use a catalog ID below, or leave it
blank to inherit. Omitting the entire column preserves current overrides on
updates; unknown IDs are rejected during preview. Export includes the column.
Import into older releases does not support this new column.

IDs: compressed-air, gas-supply, water, cooling, vacuum, power-outlet,
power-cabinet, grounding, network, pump, valve, instrument, tools, door, stairs,
storage, information, warning, fire-extinguisher, first-aid.

These are identification pictograms, not certified safety signage. No external
icon service, fonts, CDN or additional Python dependencies are needed. Catalog
artwork is bundled locally in static/icons.json and static/icons.js.


## Version 0.5.2: cropped backgrounds and continuous surface

The drawing's background now follows the uploaded SVG page (viewBox dimensions)
and its saved alignment transform. It no longer paints the entire original
1440 × 720 coordinate frame. Fit plan centers the current floor page, including
rotated/repositioned pages. A newly applied replacement or rollback refits the
view. Existing saved replacements benefit immediately after restarting and
refreshing the browser; re-uploading is unnecessary.

Navigation uses both aligned floor pages so switching floors retains the same
camera and zoom. Existing objects beyond a crop remain reachable through search
and panning. Fit plan concentrates on the current drawing. Object coordinates,
edit bounds, metric calibration and grid zone origins remain in their established
coordinate frame. This is a view/background adjustment, not a data migration.

The entire map viewport matches the selected plan-paper colour, with no dots or
darker outer border. Independent plan light/dark treatment is respected, and the
footer/grid-label fades use the same continuous surface colour.

If blank space is inside the SVG page itself, crop the page in the SVG editor
before uploading. This update uses the exported page extents; it does not infer
building boundaries or delete geometry from the drawing.


## Version 0.6 pilot changes

The supplied ground/upper SVGs replace the old bundled default; no original
source drawing is retained in this package. Their SVG page origins are mapped
into one shared frame (upper page offset 15 drawing units horizontally). Verify
landmarks and calibration for the actual site. An existing uploaded replacement
and its alignment are retained; only retired bundled-default references change.
Existing object positions, including sample records, are retained. Remove or
replace illustrative records before inviting colleagues to use facility data.

The top bar shows version 0.6. The prototype banner and assembly label are gone.
Click empty map space to deselect; unsaved edits still use the Save/Discard/Keep
prompt. The focus outline is removed; the red edit-mode indicator remains.
Grid labels use smaller text, solid edge strips and longer lines. At extremely
low zoom, labels can still be thinned to avoid overlapping numbers. The status
bar adds metric X/Y after calibration, using the same fixed top-left origin as
pixel coordinates. Grid anchor settings do not change that coordinate origin.

**Plan Lines** and **Object Lines** offer Thin (65%), Default (100%) and Thick
(160%). These are per-browser display preferences, remembered locally; they do
not modify source SVGs, stored shapes or other users' preferences. Default uses
the prior stroke values. Theme choices use title capitalization.

**Map setup → Minimize** shows the selected landmarks while retaining setup
state. Pan/zoom normally and select **Return to setup** to restore the dialog.

Object actions are Edit, Duplicate, History, Link. History now opens and closes.
Point editing begins with Icon; Layer default has no extra symbol name. The
verification-status field/badge is hidden; existing data and export values are
preserved. New records retain the internal unverified default.

### Document attachments

Edit an object and use **Attach Documents**, then **Save object**. Files are
served as downloads. Supported types: PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX,
ODT/ODS/ODP and UTF-8 TXT/CSV. Limit: 20 documents per object, 20 MB per file.
Labels can be edited. **Replace document** selects a newer file; **Remove**
unlinks it from the draft. These actions take effect on object Save; Cancel
retains the previously saved attachment list. Duplicate retains attachment
references without copying file bytes. Conflicting attachment edits use the
existing object revision/merge flow.

Distinct document contents are stored once by hash inside SQLite. Previous file
contents remain available to historical revisions and can be recovered by
restoring the corresponding object revision. Normal database backups therefore
include documents and their old versions; no extra document directory is needed.
Database snapshots will grow with attachments, unlike the incremental external
photo pool. Unsaved uploads may remain as unreferenced assets; there is no
automatic pruning. Viewer access to downloads matches ordinary app/photo viewing;
edit authentication is required to upload. Office files are downloaded, not
rendered or executed in the app. No network-drive linking has been added.

CSV updates preserve attachment lists; CSV does not embed documents. Full JSON
includes attachment references, while database backups contain their bytes.
To move or upgrade an installation, preserve the COMPLETE data folder as before.


## Version 0.7: accounts and settings

Use **your username · Account** in the upper-right corner to change your password
or sign out. Administrators also see **Manage users**. Local demo mode continues
to use display names and has no account/password management.

### First administrator and recovery

Existing passwords and roles carry over. No account is automatically promoted.
If you already have a Map setup administrator, that account can manage users.
Otherwise, run this on the server, with your normal Python environment and data
path (omit `--data` if you use the default `data/freia.sqlite3`):

```sh
python server.py --data /path/to/freia.sqlite3 --set-role YOUR_USERNAME --role admin
```

Create the account with `--create-user YOUR_USERNAME` first if it does not exist.
The first administrator must sign in again after being promoted. All other
account management can then be done in the app. Keep the command-line tools as
an offline recovery mechanism. `--create-user` resets an existing account's
password, reactivates it and preserves its role; its password prompt is hidden.
There is no public self-registration, account deletion, username renaming or
email password recovery. Deactivate departed users to retain their edit history.

### Manage users

Choose **Account → Manage users → Add user**, enter a unique username, choose
Editor or Administrator, and set a temporary password of at least ten characters.
Give that password to the intended user through your normal secure channel.
New accounts must change it at first sign-in before they can edit or administer
the map. They can sign out instead of completing the change.

Use **Manage** beside an existing account to change its role, deactivate/reactivate
it or reset its password. Leave the password field blank to preserve the current
password. A reset requires another password change on next sign-in. Passwords
are never displayed; only salted PBKDF2 hashes are stored. Account actions have a
separate database audit trail that excludes passwords and hashes.

Account changes invalidate all of that user's existing sessions, including any
open on other devices. The server checks session validity on each request; the
browser checks account state every 30 seconds while visible and retains object
drafts. A self-service password change requires the current password, matching
new-password entries and a different new password. It replaces the current
session with a fresh one and invalidates other sessions. Repeated incorrect
current-password attempts are rate limited, as are login attempts.

Role/state updates are serialized and version checked. Conflicting administrative
updates must be reloaded, and at least one active administrator is retained.
Editors retain all their existing map-editing capabilities.

Continue using HTTPS for shared intranet access and `--secure-cookie` behind your
HTTPS reverse proxy. This update does not provision DNS or TLS certificates.
Account records and their audit trail are included in database backups; JSON/CSV
object exports intentionally exclude account credentials.

### Display settings and grid

**Settings** contains App Theme, Plan Theme, Plan Lines and Object Lines. These
preferences remain local to the browser and apply immediately. Thin, Default
and Thick retain their existing factors and defaults. Grid/measurement controls
remain above the plan.

Grid lines are dotted. Cell boundaries continue through the label bars as subtle
solid separators. The top/left bars and bottom status bar follow the floor
selector toolbar's background and border colours. Text follows the app theme,
independently of the plan theme, including Solarized Light with a Dark plan.

Cursor position pairs each pixel coordinate with its calibrated distance:
`X: 100.0 px, 4.00 m · Y: 200.0 px, 8.00 m · E3`.
Without calibration it shows pixels only. Metric coordinates still use the fixed
plan coordinate origin; changing the grid anchor does not move that origin.

The header shows v0.7. Redundant hall labels, empty-properties slogan and search
suggestion are removed, and the search placeholder is now “Search...”.


## Version 0.7.1: replacement-plan grid refresh

Grid labels/lines and scale controls refresh immediately when shared map setup
changes, even when objects and layers have not changed. Cropped boundary cells
keep their original zone names; labels sit in the visible portion of the cell
when there is enough room to read them. Very small cell fragments remain
unlabelled to avoid overlap. Labels respect the top/left bars and bottom status
strip. Draft calibration and grid-anchor changes are previewed; cancelling
restores saved settings. Replacing a plan never automatically moves the shared
grid anchor or renumbers existing physical zones. Existing SVG registration,
object coordinates, camera position on passive updates, accounts and histories
are unchanged. This release does not add cable routes spanning multiple floors.


## Version 0.8: lines across floors

A line can now contain sections on different floors. It remains one object with
one external ID, shared properties, links, photos/documents, deletion/restore and
revision history. Segments on the displayed floor are solid; other-floor segments
are dashed with lower opacity. A ↕ marker marks each floor transition at a shared
vertex. Searching finds the same object on every floor it occupies. Selecting a
multi-floor line keeps the displayed floor, including when clicking a dashed part.

### Draw a new line

1. Enable Edit mode and choose **Line**.
2. Click at least two points on the first floor.
3. At a floor transition, press **Continue on Upper Floor** (or Ground Floor).
   The plan switches without changing the camera. The last vertex is the shared
   transition point; click the next vertices on the new floor.
4. Repeat floor changes if necessary. The floor selector also continues the line
   when at least two vertices have been drawn.
5. Press **Finish shape**, fill in the properties and **Save object**.

Finish shape/Enter finishes the whole new line. Cancel/Escape cancels the whole
unfinished line. Switching floors without adding another point does not create
an empty section. The existing 500-vertex limit applies to the entire line.
Ordinary lines still have the original geometry format and floor selector.

### Extend or edit an existing line

Choose **Edit**, find **Line sections**, select the destination floor and press
**Continue line**. Click more vertices, then **Finish section**. **Cancel section**
(or Escape) cancels only that new section and returns to the previous floor,
retaining the existing object draft and property changes. **Save object** also
finishes a valid pending section before saving everything as one revision.
Finish/cancel a pending section before selecting another object or tool.

For a multi-floor line, contiguous segments on one floor are listed as sections.
Use each section's floor selector to reassign it, **Edit on floor** to inspect it,
or **Remove last section** to shorten the route from its end. Adjacent sections
on the same floor merge automatically. If only one floor remains, the object
becomes an ordinary line again. Changes remain a draft until Save object.

The normal floor selector changes the view of a multi-floor draft without asking
to discard its unsaved properties. Only displayed-floor vertices have handles.
Dragging a displayed-floor section moves vertices belonging to that floor;
shared transition vertices also move the adjoining endpoint on the other floor.
Other-floor sections can be selected but cannot be dragged from the current floor.

**Advanced · Position and geometry** provides coordinate fields for the displayed
floor and a **Next floor** selector for each segment. This also lets you introduce
a floor transition into an existing line at any vertex. **Move displayed-floor
vertices** moves that floor's vertices by a pixel offset. Switch the view to edit
vertices exclusively on another floor. Duplication copies the complete route and
attachments; placing the copy translates the whole route on both floors together.

Simultaneous geometry edits are still reviewed as one location conflict. A floor
assignment is part of the geometry and cannot be lost during property merging.
Independent property changes can still be combined with geometry changes.

### CSV and JSON

CSV retains `shape=line` and the normal coordinate list. New optional column
`segment_floors` supplies one floor ID per adjacent pair of coordinates, separated
by ` | `. For example:

```text
coordinates:   (300,200),(450,200),(450,300),(700,300)
segment_floors: ground | upper | upper
```

The first segment is on the ground floor; the remaining two are upstairs. The
`floor` column is the first segment's floor in an exported multi-floor line. Use
floor IDs `ground` and `upper` in `segment_floors`, rather than display names.
A blank `segment_floors` explicitly assigns the entire line to the `floor` column.
Omitting the column preserves an existing multi-floor line's assignments when
the vertex count stays the same. If its vertex count or shape changes, supply
the column explicitly; otherwise preview rejects the row to prevent data loss.
Existing CSV files and single-floor objects remain supported. See
`examples/multi-floor-lines.csv` for a manually editable example. The preview and
optimistic conflict checks apply before import changes are committed.

Internally, `geometry.type` remains `line`, `geometry.points` remains the complete
ordered vertex list, and optional `geometry.segment_floors` holds the per-segment
floor IDs. The object's primary `floor_id` is the first segment's floor. Uniform
assignments normalize to an ordinary line. JSON exports, histories and database
backups retain all floor assignments. Existing records need no bulk migration.


VERSION 0.8.1 — MAP CONTROLS AND CHANGELOG
The current-floor button switches directly to the other floor while retaining
zoom and position. Map setup sits beside it and remains administrator-only.
Normal draft-change checks and multi-floor line continuation remain in effect.
The Symbols button beside Labels switches between the existing icon markers and
compact coloured dots. It is remembered in this browser and does not change
stored icons, layers, object data or exports. Dot markers retain a 32 px hit area.
Click the version number at the top to open release history; Escape or the close
button dismisses it. This release requires no database migration. Restart and
hard-refresh the browser after updating as usual.


## Version 0.9 — Private objects and publishing

Private objects require `--auth accounts`; a demo display name is not a verified
identity. Existing records stay shared after upgrading. In accounts mode, new
objects and duplicates default to **Save privately**. **Save and publish** saves
a new object immediately for everyone after confirmation. Existing shared
objects remain shared while edited: there are no private working revisions.

Private objects use ordinary layers and retain their layer colour. A Private
badge in search/properties and a small lock on the map identify them. **Show
objects** filters the map and results to Shared Only, Private Only, or Shared and
Private. Layer counts reflect only the records accessible to the current viewer.
Private objects can have ordinary photos, documents and multi-floor routes.

Open **My private objects** to review all your active private objects across
floors, including name, floor, layer and update date. Click a name to review/edit
it. Select individual checkboxes, Select all or Select none, then **Publish
selected** and confirm. Objects publish in their existing layers. The batch is
all-or-nothing and checks every selected version; if another browser tab changed
one, reload/review and select again. No object is published by a rejected batch.
Publication retains IDs, links, coordinates, attachments and ownership, adding a
revision. Published objects cannot be made private again, including via restore
or CSV. To use a shared object as a private starting point, duplicate it.

Private records are returned only to their creator. This includes object URLs,
history, activity, exports and attachment downloads, and applies to application
administrators as well as editors. Earlier private revisions remain owner-only
after publication; shared history starts at the published revision. Restoring a
private revision of an already shared object is an explicit shared update and
keeps the object shared. Owners can recover deleted private objects from Recent
changes/history; the publishing panel lists active objects only.

New uploads in accounts mode are initially accessible only to their uploader.
Publishing a record, or saving a shared record, makes its referenced attachments
public. A file that was already public remains public, including files used in
shared history or uploaded before v0.9. Identical file bytes share an immutable
asset; duplicating an attachment does not make previously public bytes private.
Files removed during private drafting stay private unless separately published.
Uploads require saving an object to attach them; cancelling does not publish
unattached uploads. Attachment responses use no-store caching.

Private content is cleared from the displayed app when accounts change or sign
out/expiry is detected. Saved private objects return when their owner signs in
again. Unsaved drafts are cleared on an account change; save before signing out.
Account deactivation preserves private objects and reactivation restores access.
Server operators with database/backup access can access all data: application
privacy is not encryption against the machine administrator. Do not circulate
full server backups as user exports.

CSV adds an optional `visibility` column (`private` or `shared`). Blank/omitted
visibility preserves the existing value, or defaults new imported objects to
shared. Explicit private imports require accounts mode. Preview reports the
visibility of every imported row; inspect it before applying. CSV cannot publish
an existing private object or make a shared object private. Stable external IDs
remain unique across all objects; if an ID is unavailable, choose another.
Exports include shared records and the current user's private records, retaining
visibility; anonymous viewers receive shared records only. JSON export includes
only accessible revisions and the user's own import-batch metadata. CSV does not
contain attachment files, and JSON export is not a complete server backup.

The Upper Floor toggle now has the same neutral appearance as Ground Floor.
Its label/accessibility state still identifies the floor being displayed.


VERSION 0.9.1
Delete is right-aligned beside Save and Cancel. Hold Delete for 1.5 seconds
(mouse/touch or Space/Enter), then confirm in the existing dialog. Releasing
early, leaving the button, or losing focus resets the progress.
Unsaved duplicates support direct dragging and Advanced coordinate edits; either
operation finishes initial placement mode. The original object is unchanged.
No database migration. Preserve data, restart and Ctrl+F5 after upgrading.


## Version 0.10 — Selection, printing, sublayers and Trash

Select mode lets clicks toggle membership and drags select intersecting objects.
Ctrl-click (Command-click on macOS) adds/removes objects; Shift-drag temporarily
box-selects. Ctrl-drag adds to the set. Click normally to return to a single
object. Escape clears a selection outside text fields/dialogs. Floor switches
preserve selection; layer, privacy or search filters prune hidden records.
The selection toolbar shows total and per-floor counts (a route is one object).
Starting an object edit clears the batch selection. Save/cancel unfinished edits
before selecting other records. Box selection uses displayed shapes, including
visible dashed route portions; rounded slot boundaries use a sampled outline.

Selection toolbar → Export offers selected CSV or JSON. CSV retains visibility,
coordinates and layer paths; JSON includes only selected records and their
accessible histories/asset metadata. Files themselves are not included.

Hold Delete for ONE SECOND (button or keyboard), then confirm. The keyboard
shortcut works on a selected object, saved object draft, or multiple selection;
it is ignored in text fields, contenteditable elements and dialogs. Release early,
leave the button or switch focus/window to cancel. Keyboard auto-repeat does not
restart or repeat deletion. Bulk delete checks all versions in one transaction;
if any record changed, nothing is deleted. Records remain recoverable in Trash.

Print opens a preview with visible/search-matching objects on the current floor,
selected objects plus a numbered index, or one sheet per selected object.
Cross-floor selections create separate floor maps; multi-floor object sheets
show both floors. Choose whole-floor/current-view/fit-to-objects bounds, labels,
grid lines, scale bar, properties, photos and document names. The print theme is
light regardless of display theme. Paper size/orientation and Save as PDF are
chosen in the browser print dialog. Scale bars reflect calibration; maps fit to
paper and are not a guaranteed fixed reproduction ratio. Long properties/photos
may continue onto more pages. A changed object requires refresh/review before
printing. No server PDF generator or new runtime dependency is introduced.

Manage layers → Add/Edit → Parent layer builds a tree. Each object belongs directly
to one layer and indirectly to its ancestors. Parent visibility toggles its branch;
partial visibility is shown with an indeterminate checkbox. Expand/collapse is
independent of visibility. Colour/icon inheritance can be enabled or overridden;
new sublayers default to inheritance. Full paths appear in object pickers and CSV.
Layer names remain unique across the tree. Cycles are rejected. When deleting a
parent, its direct records and child layers move to the chosen destination; a
descendant cannot be that destination. Move children first for another arrangement.
Existing layers remain top-level until explicitly reorganised. No bulk data rewrite.

Trash lists all accessible deleted objects, newest first, with 50 rows per page.
Search/filter by name/content, floor, layer, deleting user and date. Select all
matching spans all pages. Restore selected checks the whole batch and keeps IDs,
properties, visibility and attachment references. Removed original layers follow
their configured successor. Private objects remain owner-only, including Trash.
There is no automatic permanent erasure and no Empty Trash action. Full server
backups retain all deleted/private records and layer definitions.

Upgrade with the usual complete data backup, server restart and Ctrl+F5 in ALL
browsers. No database schema migration is needed; parent/inheritance metadata is
stored with layer revisions. Preserve a complete backup before any downgrade.
HTTPS is intentionally unchanged pending discussion with IT.


VERSION 0.10.1 — INTERFACE REFINEMENTS
Selected objects now use the same icon/title/metadata cards as search results.
Export action buttons and Trash selection/page controls have consistent spacing.
Print selectors have label spacing and suppress pointer-only focus highlights;
keyboard focus indicators remain. Unsupported checkboxes are disabled and greyed
out without losing their saved choices: index mode uses fixed number labels,
map/index modes omit per-object properties/photos/attachment names. Grid and
scale options require calibration.
Map and printed scale bars prefer 5 m, 2 m and 1 m. At very close zoom, smaller
1/2/5-series steps prevent a scale bar from overflowing. Calibration and map
coordinates do not change.
Layer management opens with top-level layers only. Expand a row to reveal its
children. Counts include descendants; Add child presets that row as parent and
enables inheritance. Existing layer permissions and reassignment rules remain.
Trash's Deleted by selector sorts usernames alphabetically and includes inactive
accounts for signed-in accounts-mode viewers, plus accessible historical deleting
names. Anonymous/demo viewers only receive names from accessible deleted records;
private record contents and account administration fields are not exposed.
Object editors no longer focus Name automatically. Layer editors retain their
existing keyboard behaviour. No database migration or new runtime dependency.
Upgrade as usual: preserve data, restart and Ctrl+F5 in all browsers.


## Version 0.11: editing, status, measuring and accounts

Select objects with Ctrl/Command-click, Shift-drag or Select, then choose **Edit selected**.
Enable only fields that should change. Common values appear normally; differing values
show Mixed values. Apply changes saves directly for common values. A nearby confirmation
dialog appears only when replacing mixed values; Add/Remove/Append need no confirmation.
Layers, status and (for points only) icons replace the selected values. Keywords support
Replace / Add / Remove; descriptions support Replace / Append. Geometry, floor assignment,
IDs, names, ownership and attachments are not batch edited. A stale or unavailable object
rejects the entire request. Actual changes receive individual revisions with one batch ID.

Status uses the existing `status` field: empty (not assigned), `working`, `warning`,
`out-of-order`. The editor labels these In working order, Warning and Out of order.
Warning and Out of order show orange/red warning triangles near shapes and points,
separate from private padlocks. Status is searchable and included in CSV exports.
Old `sample`, `unverified`, `verified` and `out-of-service` values become unassigned;
old CSVs and restored revisions normalize them the same way. Verification is not treated
as evidence of operational condition. Historical payloads keep their original status.

Measure supports polylines and polygons. Choose Line (default), Polyline or Polygon. Line completes after two clicks and the next
click starts another line. For Polyline/Polygon, click vertices and use Finish or Enter.
Escape finishes a valid in-progress measurement, discards an invalid/incomplete one while
keeping the tool open, or clears and closes the tools when idle. Undo and Clear remain available. Every segment is labelled and the
panel shows total length or polygon perimeter and area. Preview totals include the cursor
position until finished. Self-intersecting/zero-area polygons cannot be finished. These are
temporary measurements, cleared when changing floors, and do not create database objects.
Calibrate the shared scale first; vertical distance between floors is not measured.

A normal single selection now works for Selected objects and index and One sheet per
selected object. Multi-selection takes precedence when present. Use the Print button in the top bar. Status badges and status properties are included in print output.

In Account → Manage users, administrators can edit a username while preserving its stable
internal account ID, password, role and private ownership. Account changes revoke sessions.
Historical author names remain snapshots of the name at the time of each contribution.
Permanent removal requires confirmation of the private-object count (including Trash),
rechecks that count when applied, and deletes those objects and their private history.
Private-only unused attachments are removed; shared/referenced assets and shared history
remain. Accounts cannot remove themselves or the last active administrator. Reusing an old
username creates a different identity and cannot revive an old session or gain access to
pre-publication histories. Retained external backups are not rewritten by account removal.
If a private photo file cannot be removed because of a filesystem error, access is revoked
immediately and physical cleanup is retried at the next startup/account removal.

Open pages check /api/version every 30 seconds while visible and when the page returns
to the foreground. The persistent update banner offers Refresh now; it never reloads
automatically. Finish or cancel object, batch, layer, map setup, account/password and import
work first. Uploads/saves block refresh. CSS/JS URLs carry the release version. The server's
version value must change with each deployed release. Readers still on pre-0.11 code need
one manual browser refresh to install this feature before it can announce later versions.


## Version 0.11.1: label attachment and layer controls

Hide all next to Show all clears layer visibility and the map selection. Objects are not
removed; Show all restores visibility. An active editing draft remains available.
Labels and status badges share stable outline anchors: rectangles use top-left, circles
the top of their circumference, slots the upper end cap, polygons the topmost point with
leftmost tie-break. Lines use the length midpoint of the longest continuous section on the
active floor. This applies to map and print labels/badges. Badge offsets follow compact
point marker size. Shape warning triangles touch the outline; label spacing is in screen
pixels. This does not provide automatic collision avoidance between neighboring labels.


## Selection, other floors, access notices and properties

Ctrl/Command+A selects matching objects intersecting the current map viewport,
from enabled layers and the current privacy/search scope. The map or its toolbar
must have focus; text fields retain normal text selection. Nonmatching dimmed
objects are excluded. A pending draft is settled before replacing the selection.

For nonblank searches, Search all floors shows matching objects from the other
floor on the map: points are hollow, outlines dotted, and an arrow indicates the other floor.
Ordinary selection switches to that floor without changing the camera. Ctrl-click
and box-selection can collect objects from both floors without changing floors.
Multi-floor lines stay single objects with their existing segment floor styling.

Unauthorized access not permitted is an independent Boolean (`permission_required`), default
false for older records. It can coexist with any operational status. A general prohibition
badge marks this restriction; put contact instructions in
the description or technical information. This is an informational handling notice,
not an access-control mechanism. It can be edited in batches, searched using
permission-related words, exported/imported as CSV true/false, and retained in
history. Older CSVs that omit the column retain an existing object's flag; older
clients' ordinary updates also retain it when omitted. Print properties include
the notice even if map badges are hidden.

Badges toggles status triangles and permission notices and is remembered in this
browser. Private padlocks are exempt and remain visible. Badges participate in
normal object selection, including Ctrl-click, and have native hover tooltips.
Floor indicators remain visible independently of the Badges setting.

Measurements accept any finite point on the visible map surface. Object geometry
uses an expanded shared workspace, from (-720,-720) through (2160,1440) plan pixels
for the bundled 1440x720 frame. Whole circles and slots must fit within that area.
The fixed storage frame, scale, plans and stored object coordinates do not move.
Panning remains near the plans and existing objects, rather than exposing the
entire expanded storage area at once. Survey landmarks/calibration keep their
existing numeric validation and accept coordinates outside the former frame.

Viewing properties shows identity/layer/description and any access restriction;
normal/unset status, position/geometry and record information are hidden. Photos,
technical information and documents/links are grouped, omitting empty groups.
Editing exposes all property groups.
Save/Cancel/Hold Delete remain together in the sticky action row. Invalid form
fields expand their containing groups before receiving browser validation focus.

Photos use a main preview and compact four-column thumbnail grid when viewing.
Editing uses two columns so captions and photo actions remain usable. Click any photo to open
its larger version; Previous/Next or left/right arrows navigate the object's
photos, with captions and a counter. Main photo choice, captions and removal are
available in editing mode. Photos and documents keep the existing privacy rules.

No Undo feature is included. Existing revision history and Trash remain available.
No new database schema migration is required; new handling flags use object JSON.
Back up the complete data folder before upgrading; older releases cannot edit
newly placed objects outside their former coordinate limits.


## v0.13: coordinate origin and automatic recovery snapshots

The **Grid anchor / coordinate origin** in administrator Map setup now sets
(0, 0) for the cursor's displayed pixel/metre coordinates and the object vertex
editor on both floors. X increases right and Y down. Existing objects, their
history, floor alignment, measurements, CSV/JSON imports and exports continue to
use the fixed shared plan frame. There is no geometry migration. The vertex
editor converts relative entries back to that frame; Move ΔX/ΔY remain distances.
Setup previews use the draft origin until Apply or Cancel. Grid cell identities
remain fixed during pan/zoom; offscreen cells are never renumbered.

Normal server startup now enables automatic backups. Beside the active database,
**Backup/** contains up to three **freia-auto-YYYY-MM-DD.sqlite3** files: today
and the previous two calendar dates, using the server's local timezone. Today's
snapshot is replaced atomically about hourly while the server runs, and a due
snapshot is made on startup. Offline days do not get placeholder snapshots.
Photos referenced by current objects OR their history are stored once in the
shared **Backup/images/** pool. Documents, uploaded plans, accounts and all
private/shared data are in the database snapshots. Each daily snapshot embeds
its own photo manifest, so no sidecar files are needed. Leave this automatic
folder reserved for the app; put manual backups elsewhere.

Creation uses a consistent SQLite copy, with photo creation/deletion blocked
while required originals are copied. The new database and photos are checked
before replacing today's snapshot. Expired snapshots and unreferenced pooled
photos are pruned only after successful publication and validation of retained
snapshots. A failed backup preserves the previous good snapshots and retries;
backup errors appear in the server log. Administrators see the last successful
backup and any error when opening **Settings**. These files are not web-served.
Keep the app running for hourly refreshes, and keep an IT-managed copy on a
separate disk/server for recovery from host or disk failure.

To restore, stop the server, then run (adjust paths/date as necessary):

```sh
python scripts/restore.py data/Backup/freia-auto-2026-11-24.sqlite3 --data data/freia.sqlite3
```

Keep **Backup/images/** next to the daily snapshot. The existing restore tool
accepts both these embedded-manifest snapshots and older manual backups with
sidecar manifests. Restoration replaces the database and restores required
photos; it also preserves a before-restore backup of an existing target.
Historical backup contents are not rewritten when an account is removed.

Viewing object properties now omits position/geometry, record metadata and
normal/unset operational status. These remain available in the editor. Access
restrictions remain independent of operational status. **Unauthorized access
not permitted** replaces the former display label; the Boolean CSV/API key
`permission_required` stays compatible. A nonblank search is required before
Search all floors adds inactive-floor objects to either the map or the list.
Their outlines are dotted; multi-floor route segment conventions are unchanged.


## Missing originals after copying a database (v0.13.1)

To move an instance, copy its complete data folder while the server is stopped,
including the images folder next to the database. Copying only the SQLite file
preserves photo references but not their external JPEG originals. Documents and
uploaded plans are already stored in the database. Missing originals can also
be referenced solely by older object revisions; removing a current photo does
not remove its historical reference.

Automatic backups now preserve the database and every available photo even in
this situation. If a verified original is already in Backup/images, it is reused.
Otherwise, the daily database is saved as **freia-incomplete-YYYY-MM-DD.sqlite3**
with the missing originals explicitly listed in its embedded manifest. All object
and history references remain unchanged; no photos or links are silently removed.
Real copy, corruption and disk errors remain errors, rather than being skipped.

Administrator Settings distinguishes **Latest database snapshot** from **Last
complete backup**, shows the missing-photo count, and explains recovery. Expected
missing originals produce one concise server warning when the affected set
changes, rather than repeated minute-by-minute tracebacks. Incomplete snapshots
continue to refresh hourly, including across restarts.

An incomplete snapshot never replaces a complete snapshot. Complete snapshots
and their required pooled photos are protected from age-based deletion while
the issue persists. Up to three calendar days of incomplete snapshots are kept
separately, so the total can temporarily exceed three database files. After a
complete backup succeeds, normal three-calendar-day retention resumes and the
same-day incomplete snapshot is removed. Files needed by any retained snapshot
remain protected. If pooled copies make a backup complete despite absent live
originals, Settings still warns that the live images folder needs repair.

Best recovery: copy the original **images/** folder from the source instance next
to the copied database (merge it, preserving existing files). No renaming or
re-upload is needed: originals use content-hash filenames. The next hourly backup
will check the files and clear the warning once the problem is resolved.

Manual **scripts/backup.py** remains strict by default. To deliberately capture
an incomplete instance, add **--allow-missing-photos**; its JSON result and sidecar
manifest explicitly state whether it is complete. Incomplete automatic or manual
snapshots also require explicit opt-in for restoration:

```sh
python scripts/restore.py data/Backup/freia-incomplete-2026-11-25.sqlite3 --data data/freia.sqlite3 --allow-missing-photos
```

Stop the server before restoration. The flag only accepts originals documented
as unavailable at backup time; it never bypasses unexpected missing/corrupt pooled
photos, SQLite integrity failures or manual snapshot checksum failures. Available
originals are restored and all missing-original references are retained, so the
originals can still be supplied later. The result reports missing photos. Before
replacement, an existing target database is backed up even if its own originals
are missing, and that preservation snapshot is explicitly marked incomplete.


## Interface polish (v0.13.2)

Access-restriction markers use a filled white hand on a black background, with
clear space around the hand. Viewing photos now uses four borderless thumbnails
per row; editing retains two columns for caption and action controls. Hover for
the full caption, or open the gallery to view the photo and caption together.

Grid letters/numbers stay at their actual cell centres. Panning and zooming clip
labels naturally at the bars instead of moving them into a narrow visible sliver.
The normal overlap protection still avoids unreadable labels at extreme zoom.

Dialogs with an X have a separate header and scrolling content, so their close
controls stay visible. Photo viewing and selected-object export use the same
layout. Map setup keeps its Minimize and Cancel behaviour, password/decision
flows retain their existing controls, and browser printing keeps its own layout.
The in-app changelog and packaged CHANGELOG focus on user-visible improvements.

The bundled plans retain their current orientation. They have different source
origins and floor-registration offsets, so rotating each drawing independently
would disturb their shared alignment. This optional change is deferred rather
than altering existing registration. Uploaded plans and stored coordinates are
unchanged; no live database migration is needed for this release.


## Photo viewing and compact headers (v0.13.3)

The main identification photo uses the full thumbnail-row width and its natural
aspect ratio, without the former height cap. It uses the processed original for
better detail. The sidebar may scroll for tall photos; click to open the viewer.

The enlarged viewer fits within the window: a bounded image stage preserves the
whole photo, side arrows replace the bottom Previous/Next controls, and the
photo number sits beside Photo in the header. Captions remain below the image.
Navigation is disabled at the first/last photo; Left/Right keys and the close X
keep their existing behaviour. No internal scrolling is needed for normal photo
or caption sizes. Other scrolling dialogs retain fixed headers, now with less
vertical padding and no excess title margins.

The access restriction uses the P001 general prohibition motif: a red ring and
upper-left-to-lower-right bar on white. The existing Unauthorized access not
permitted tooltip and property text provide its specific meaning. The Boolean
permission_required field, badge toggle and private padlocks are unchanged.
