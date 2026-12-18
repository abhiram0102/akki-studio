"""Stage a reviewed WSGI release on loopback. Requires Docker and Studio's worker image."""
import argparse
import json
import re
import subprocess
import tempfile
import time
from pathlib import Path
from http.client import HTTPConnection


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def prepare(bundle, image):
    if not re.fullmatch(r"[a-z0-9./:_-]+", image) or image.startswith("-"):
        raise ValueError("Invalid local image")
    docker("image", "inspect", image, "--format", "{{.Id}}")
    files = bundle["files"]
    entry = bundle["entry"]
    health = bundle["health"]
    count = bundle["replicas"]
    if not re.fullmatch(r"[A-Za-z_]\w*:[A-Za-z_]\w*", entry) or entry.split(":")[0]+".py" not in files:
        raise ValueError("Missing WSGI entry")
    if not re.fullmatch(r"/[A-Za-z0-9_/-]*", health) or type(count) != int or not 1 <= count <= 4:
        raise ValueError("Expected a health path and 1-4 workers")
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        (base/"serve.py").write_bytes(Path(__file__).with_name("serve.py").read_bytes())
        (base/"data").mkdir()
        (base/"data"/".init").touch()
        for path, source in files.items():
            parts = path.split("/")
            if any(not re.fullmatch(r"[\w. @+-]+", p) or p in (".", "..") or p.endswith((" ", ".")) or
                   p.lower().startswith((".git", ".env", ".ssh")) for p in parts):
                raise ValueError("Unsafe release path")
            dst = base.joinpath("app", *parts)
            dst.parent.mkdir(parents=True, exist_ok=True)
            with dst.open("xb") as f:
                f.write(source.encode("utf-8"))
        cmd = json.dumps(["python", "-IB", "/srv/serve.py", entry, str(count)])
        (base/"Dockerfile").write_text(f"""FROM {image}
COPY serve.py /srv/serve.py
COPY app /srv/app
COPY --chown=65534:65534 data /data
WORKDIR /srv/app
USER 65534
ENV DB_PATH=/data/application.sqlite3
CMD {cmd}
""", encoding="utf8")
        return docker("build", "--network=none", "--quiet", tmp).splitlines()[-1]


def launch(bundle, image, name, port):
    if not re.fullmatch("studio-[a-z0-9-]{1,44}", name) or not 1024 <= port <= 65535:
        raise ValueError("Use a studio- prefixed name and unprivileged port")
    release = prepare(bundle, image)
    # Never replace an existing container. Stage on another port for upgrades.
    cid = docker("run", "--detach", "--name", name, "--read-only", "--cap-drop=ALL",
                 "--security-opt=no-new-privileges", "--pids-limit=64", "--cpus=2", "--memory=512m",
                 "--tmpfs=/tmp:noexec,nosuid,size=32m", "--publish", f"127.0.0.1:{port}:8000",
                 "--volume", name+"-db:/data", release)
    try:
        for _ in range(25):
            conn = HTTPConnection("127.0.0.1", port, timeout=2)
            try:
                conn.request("GET", bundle["health"])
                response = conn.getresponse()
                if response.status == 200 and response.getheader("X-Studio-Worker"):
                    print(f"{name}  http://127.0.0.1:{port}/  workers={bundle['replicas']}  image={release}")
                    return
            except (OSError, ValueError):
                pass
            finally:
                conn.close()
            time.sleep(.4)
        raise RuntimeError("Health check failed. Inspect the stopped container logs.")
    except BaseException:
        docker("stop", "-t", "2", cid)
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--name", required=True)
    parser.add_argument("--port", type=int, default=8797)
    parser.add_argument("--image", default="akki-studio-python-studio")
    args = parser.parse_args()
    launch(json.loads(args.bundle.read_text(encoding="utf-8-sig")), args.image, args.name, args.port)
