# Development and verification

Run development commands from the repository root. The live application uses
port 8000 by default; the Windows development preview uses port 8765 and an
independent database. Do not point preview or test commands at production data.

## Local preview

On Windows PowerShell, including when the Git clone is on a network share:

```powershell
$preview = Join-Path ([IO.Path]::GetTempPath()) 'freia-codex-preview/freia.sqlite3'
python -B -u launch.py --host 127.0.0.1 --port 8765 --data $preview --auth demo --no-secure-cookie
```

Open http://127.0.0.1:8765/. A local `start-preview.ps1`, if present, invokes
this command and is intentionally not tracked. On Linux/macOS use the same
arguments with `python3`, choosing a database on a local disk outside production.
The preview is in demo mode and may keep previous preview records. For tests
that need known sample data, choose a new temporary database path.

Refresh after static asset changes. Restart the preview process after Python
changes. Ctrl+C stops it. Node.js is needed only for controller tests, not for
running the app.

## Repository rules

- Commit source, current bundled floor drawings, the floor configuration,
  requirements, deployment definitions, documentation, examples and tests.
- Do not commit the instance data folder, databases, uploaded photos, backup
  pools, private certificates/keys, local secrets, generated benchmark files,
  original CAD exports, machine-local preview helpers, `deployment.local.ini`
  or Python caches. `deployment.ini` contains shared defaults and examples.
- Version-numbered files in `static/` are active modules loaded by `index.html`,
  not archival copies. Do not remove them based on their names.
- New raw or prepared CAD exports belong under ignored `plans/`; reviewed
  bundled floors are the explicit exceptions in `static/assets/`.
- Keep local exports/configuration outside the repository, particularly for
  custom database locations. Do not rely on ignore rules as a security boundary.
- `.gitignore` controls new untracked files; `.dockerignore` excludes development
  and local files from the Docker build context. Historical tracked data requires
  separate review, not a routine Git history rewrite.
- Record user-visible changes in `CHANGELOG.md` and `static/releases.json` when
  changing the application version. Repository-only maintenance does not require
  a version bump. Historical validation reports remain in earlier Git commits;
  automated tests remain in the current repository.

## Verification

Backend tests (isolated temporary databases):

```sh
python -B -m unittest discover -s tests -v
```

Controller tests (Node.js required; run every `tests/test*ui*.cjs` file):

```sh
for test in tests/test*ui*.cjs; do node "$test" || exit 1; done
```

PowerShell equivalent:

```powershell
Get-ChildItem tests/test*ui*.cjs | ForEach-Object {
    node $_.FullName
    if ($LASTEXITCODE -ne 0) { throw "Controller test failed: $($_.Name)" }
}
```

Tests cover migrations, accounts/privacy, revisions, layers, geometry and CSV,
photos, backups and restoration, controller state, and map interactions. The
controller checks use a DOM stub rather than an actual browser. Also smoke-test
startup, both bundled floors, a sample object, drawing, edit/save, and console
errors in a browser before a runtime release. Verify Docker separately if that is
the target deployment method. Never run destructive checks against live data.

If Node.js reports a package-configuration error when executing from a Windows
UNC/network-share path, run the controller suites from a temporary local copy of
the `tests/*.cjs` and frontend source files in `static/`, preserving their relative
directory layout. Do not copy the live database, uploads or Git history for this.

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

Run one benchmark at a time on a separate local port (no production database):

```sh
python server.py --host 127.0.0.1 --port 8766 --data performance/300.sqlite3
```

Open **http://127.0.0.1:8766/?benchmark=1**, choose **Data → Export data → Measure map performance**, and record the result. The test temporarily moves/zooms the camera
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

The historical [performance baseline](../PERFORMANCE-baseline.json) contains backend timings only, not current browser frame rates. Repeat measurements on facility hardware.

