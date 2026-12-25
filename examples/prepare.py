"""Download and set up the two outside apps in .cache/external. Standard library only.

The source is pinned by tag or commit and checked file by file, so "no change to their code" can be verified later.
"""
import hashlib, io, json, os, pathlib, shutil, subprocess, sys, tarfile, time, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache" / "external"
APPS = {
    "django-oscar": {
        "url": "https://codeload.github.com/django-oscar/django-oscar/tar.gz/refs/tags/4.2.1",
        "cwd": "sandbox",
        "setup": [["migrate", "-v0"], ["loaddata", "fixtures/child_products.json"], ["oscar_import_catalogue", "fixtures/books.essential.csv"],
                  ["oscar_populate_countries", "--initial-only"], ["loaddata", "fixtures/pages.json"], ["clear_index", "--noinput"], ["update_index", "catalogue"]],
    },
    "wagtail-bakery": {
        "url": "https://codeload.github.com/wagtail/bakerydemo/tar.gz/2d39302082d517e133d565db0272f2616c32e123",
        "cwd": ".",
        "setup": [["migrate", "-v0"], ["load_initial_data"]],
    },
}


def tree_hash(folder):
    """One hash over every file's path and content."""
    h = hashlib.sha256()
    for f in sorted(p for p in folder.rglob("*") if p.is_file() and "__pycache__" not in p.parts):
        h.update(f.relative_to(folder).as_posix().encode() + b"\0" + hashlib.sha256(f.read_bytes()).digest())
    return h.hexdigest()


def python_of(app):
    v = CACHE / app / "venv"
    return v / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def prepare(app):
    spec, home, here = APPS[app], CACHE / app, ROOT / "examples" / app
    lock, done = here / "requirements.lock", home / "ready.json"
    if done.exists():
        return
    shutil.rmtree(home, ignore_errors=True)
    home.mkdir(parents=True)
    for attempt in range(4):
        try:
            data = urllib.request.urlopen(spec["url"], timeout=60).read()
            break
        except OSError as e:
            if attempt == 3:
                raise
            print(app, "download failed, trying again:", e, flush=True)
            time.sleep(2 * (attempt + 1))
    with tarfile.open(fileobj=io.BytesIO(data)) as t:
        # Leave out the archive's long top folder: with it, some files pass Windows' 260-character path limit.
        def strip(member, dest):
            member.name = member.name.partition("/")[2] or "."
            return tarfile.data_filter(member, dest)
        t.extractall(home / "src", filter=strip)
    pinned = here / "source.sha256"
    got = tree_hash(home / "src")
    if pinned.exists() and pinned.read_text().split()[0] != got:
        raise SystemExit(f"{app}: the downloaded source is not the pinned one")
    subprocess.run([sys.executable, "-m", "venv", str(home / "venv")], check=True)
    py = str(python_of(app))
    if lock.exists():
        req = ["-r", str(lock)]
    else:
        base = home / "src" / "requirements" / "base.txt"
        req = ["-r", str(here / "requirements.in")] if app == "django-oscar" else ["-r", str(base), "django-anymail[resend]"]
    subprocess.run([py, "-m", "pip", "install", "-q", "--disable-pip-version-check", "--retries", "5", *req], check=True)
    if not lock.exists():
        lock.write_text(subprocess.run([py, "-m", "pip", "freeze"], check=True, capture_output=True, text=True).stdout)
    data_dir = home / "data"
    data_dir.mkdir()
    env = {**os.environ, "APP_DATA": str(data_dir), "PYTHONPATH": str(here), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1", "DJANGO_SETTINGS_MODULE": "consentproof_settings"}
    for cmd in spec["setup"]:
        r = subprocess.run([py, "manage.py", *cmd], cwd=home / "src" / spec["cwd"], env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            raise SystemExit(f"{app}: {' '.join(cmd)} failed\n{r.stdout[-1500:]}\n{r.stderr[-3000:]}")
    if app == "django-oscar":  # Oscar asks for its own placeholder picture to be in the media folder, and may not make a symlink itself on Windows.
        media = data_dir / "media"
        media.mkdir(exist_ok=True)
        shutil.copyfile(next((home / "venv").rglob("oscar/static/oscar/img/image_not_found.jpg")), media / "image_not_found.jpg")
    if not pinned.exists():
        pinned.write_text(f"{got}  {spec['url']}\n")
    done.write_text(json.dumps({"source": got}))
    print(app, "ready", flush=True)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--hash"]:
        print(json.dumps({a: tree_hash(CACHE / a / "src") for a in APPS}))
    elif len(sys.argv) > 1:
        prepare(sys.argv[1])
    else:
        running = [subprocess.Popen([sys.executable, __file__, a]) for a in APPS]
        sys.exit(max(p.wait() for p in running))
