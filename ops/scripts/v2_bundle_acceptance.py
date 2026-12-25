"""Acceptance harness for the source-free launcher, on an exclusive disposable CI Docker host."""
import argparse
import errno
import fcntl
import hashlib
import json
import os
import pty
from pathlib import Path
import re
import select
import signal
import subprocess
import struct
import termios
import sys
import time

from release_bundle import NOTE_FIELDS, REGISTRY, checksum, manifest, version
from v2_release import fingerprints, git, make_bundle, migration_history

TEST_VERSION = "v99.0.0"


def build(previous, output, tag=TEST_VERSION, notes_path=None):
    previous_env, previous_history, metadata = manifest(previous)
    sha = git("rev-parse", "HEAD")
    entries = {}
    for name, fingerprint in fingerprints().items():
        old = metadata["images"][name]
        # This scenario requires a rollback-compatible DB image. The workflow
        # independently exercises the current worktree DB in the Single smoke.
        # Packaging-only edits also invalidate the conservative release fingerprints.
        if notes_path and name == "db" and old["fingerprint"] != fingerprint:
            raise RuntimeError("Release rollback needs the production planner to reuse the published database digest")
        if (name == "db" and not notes_path) or old["fingerprint"] == fingerprint:
            entries[name] = old | {"decision": "reused"}
            continue
        # Writes are directed to loopback, even if local name resolution is broken.
        path = f"skrskr7799-design/vpnshop/{name}"
        target = f"localhost:443/{path}:acceptance"
        subprocess.run(["docker", "tag", f"mzt-ci-{name}:{sha}", target], check=True)
        push = subprocess.check_output(["docker", "push", target], text=True)
        digest, = re.findall(r"\bdigest: (sha256:[a-f0-9]{64})\b", push)
        reference = f"{REGISTRY}/{name}@{digest}"
        subprocess.run(["docker", "pull", reference], check=True)
        entries[name] = dict(source=sha, fingerprint=fingerprint, decision="built", reference=reference)
    if not any(item["decision"] == "built" for item in entries.values()):
        raise RuntimeError("Acceptance requires exercising at least one newly built image")
    notes = dict.fromkeys(NOTE_FIELDS, "Private CI fixture; never distribute or deploy outside the runner.")
    notes["coordination"] = "compatible"
    history = migration_history()
    if notes_path:
        notes = json.loads(notes_path.read_text())
        if history != previous_history or entries["db"]["reference"] != previous_env["DATABASE_IMAGE"]:
            raise RuntimeError("Patch changed the published migration history or database digest")
    make_bundle(output, tag, sha, entries, history, previous_history, notes)
    if not notes_path:
        # A second immutable deployment with a different real storefront.
        # Keep application, migrator, database and the complete schema fixed.
        restored_web = metadata["images"]["web"]
        if entries["web"]["reference"] == restored_web["reference"]:
            raise RuntimeError("Compatible rollback requires distinct Web digests")
        second = {name: entry | {"decision": "reused"} for name, entry in entries.items()}
        second["web"] = restored_web | {"decision": "reused"}
        make_bundle(output.parent / "compatible", "v99.0.1", sha, second, history, history, notes)


def terminal(answers, command, *, size=None):
    pid, fd = pty.fork()
    if pid == 0:
        if size:
            fcntl.ioctl(1, termios.TIOCSWINSZ, struct.pack("HHHH", *size, 0, 0))
        os.execvp(command[0], command)
    slots = iter(answers)
    next_answer = next(slots, None)
    transcript = b""
    deadline = time.monotonic() + 600
    try:
        while time.monotonic() < deadline:
            readable, _, _ = select.select([fd], [], [], max(0, deadline - time.monotonic()))
            if not readable:
                break
            try:
                chunk = os.read(fd, 65536)
            except OSError as failure:
                if failure.errno != errno.EIO:  # Linux PTY end of stream
                    raise
                chunk = b""
            if not chunk:
                _, result = os.waitpid(pid, 0)
                pid = None
                if next_answer or result:
                    raise RuntimeError("Interactive configuration did not complete")
                return
            sys.stdout.buffer.write(chunk)
            sys.stdout.buffer.flush()
            transcript += chunk
            if next_answer and next_answer[0] in transcript:
                os.write(fd, next_answer[1] + b"\n")
                next_answer = next(slots, None)
                transcript = b""
        raise TimeoutError("Interactive configuration never completed")
    finally:
        os.close(fd)
        if pid is not None:
            os.kill(pid, signal.SIGKILL)
            os.waitpid(pid, 0)


def execute(launcher, archive, crash, args):
    # Load the exact artifact payload. The only fixture for normal operations is
    # the byte source for the unpublished candidate; fetch() still validates metadata
    # and the checksum. All runtime operations otherwise use the installed launcher.
    script = launcher.read_text().partition("<<'VPNSHOP_PYTHON'\n")[2].partition("\nVPNSHOP_PYTHON\n")[0]
    if not script.startswith('"""'):
        raise RuntimeError("Unexpected standalone launcher format")
    namespace = {"__name__": "acceptance_launcher"}
    exec(compile(script, str(launcher), "exec"), namespace)
    if crash:
        def interrupt(frame, event, unused):
            if (event == "return" and frame.f_code.co_name == "set_pending"
                    and frame.f_locals.get("phase") == crash):
                os.kill(os.getpid(), signal.SIGKILL)
            return interrupt

        sys.settrace(interrupt)
    factory = namespace["ReleaseSource"]
    if archive:
        tag = version(archive.name.removeprefix("vpnshop-deploy-").removesuffix(".tar.gz"))
        checksum_path = archive.with_name(archive.name + ".sha256")
        checksum(archive, checksum_path)
        release = f"https://github.com/{namespace['REPOSITORY']}/releases"
        api = f"https://api.github.com/repos/{namespace['REPOSITORY']}/releases"
        asset_names = (archive.name, checksum_path.name)

        class LocalRelease(factory):
            def get(self, url, limit, *, asset=False):
                urls = {f"{release}/download/{tag}/{name}": name for name in asset_names}
                if asset and url in urls:
                    content = (archive.parent / urls[url]).read_bytes()
                elif url == f"{api}/tags/{tag}":
                    content = json.dumps({
                        "tag_name": tag, "draft": False, "prerelease": False,
                        "html_url": f"{release}/tag/{tag}",
                        "assets": [dict(name=name, state="uploaded", id=index, url=f"{api}/assets/{index}",
                                        browser_download_url=f"{release}/download/{tag}/{name}")
                                   for index, name in enumerate(asset_names, 1)],
                    }).encode()
                else:
                    raise ValueError("Unexpected network request from the fixture")
                if len(content) > limit:
                    raise ValueError("Acceptance asset exceeds client bounds")
                return content

        factory = LocalRelease
        args.extend(["--sha256", hashlib.sha256(archive.read_bytes()).hexdigest()])
    os.umask(0o077)
    try:
        return namespace["execute"](namespace["parser"]().parse_args(args), namespace["Deployment"](), factory)
    except namespace["ReleaseError"] as problem:
        print(f"Acceptance launcher error: {problem}", file=sys.stderr, flush=True)
        return 1
    except Exception as problem:
        if type(problem).__module__ == "vpnshop_preflight" and type(problem).__name__ == "Invalid":
            print(f"Acceptance preflight error: {problem}", file=sys.stderr, flush=True)
            return 1
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    bundle = actions.add_parser("bundle")
    bundle.add_argument("previous", type=Path)
    bundle.add_argument("output", type=Path)
    bundle.add_argument("--version", type=version, default=TEST_VERSION)
    bundle.add_argument("--notes", type=Path)
    launch = actions.add_parser("run")
    launch.add_argument("--archive", type=Path)
    launch.add_argument("--crash", choices=("starting", "config-prepared", "config-applying", "config-verified", "config-reverting"))
    launch.add_argument("launcher", type=Path)
    launch.add_argument("args", nargs=argparse.REMAINDER)
    interactive = actions.add_parser("configure")
    interactive.add_argument("case", choices=("initial", "existing"))
    interactive.add_argument("command", nargs=argparse.REMAINDER)
    confirm = actions.add_parser("confirm")
    confirm.add_argument("prompt")
    confirm.add_argument("value")
    confirm.add_argument("command", nargs=argparse.REMAINDER)
    preview = actions.add_parser("preview-pty")
    preview.add_argument("command", nargs=argparse.REMAINDER)
    opts = parser.parse_args()
    if opts.action == "bundle":
        build(opts.previous, opts.output, opts.version, opts.notes)
    elif opts.action == "configure":
        answers = [(b"q discard", b"r"), (b"Resource profile", b"micro"), (b"q discard", b"s")]
        if opts.case == "existing":
            answers = [(b"q discard", b"r"), (b"Resource profile", b"small"),
                       (b"q discard", b"y"), (b"Type yes to apply", b"yes")]
        terminal(answers, opts.command)
    elif opts.action == "confirm":
        terminal([(opts.prompt.encode(), opts.value.encode())], opts.command)
    elif opts.action == "preview-pty":
        terminal([], opts.command, size=(35, 74))
    else:
        sys.exit(execute(opts.launcher, opts.archive, opts.crash, opts.args))
