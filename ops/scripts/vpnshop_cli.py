"""VPNShop host operations. Bundled with the Bash launcher for a source-free install."""
import argparse
import base64
from contextlib import contextmanager, nullcontext, redirect_stderr
from contextvars import ContextVar
from datetime import datetime, timezone
import getpass
import warnings
from uuid import uuid4
import fcntl
import importlib.util
import ipaddress
import secrets as random
import shutil
import socket
import subprocess
import sys
import tempfile
from threading import Event, Thread
from time import monotonic, sleep
from urllib import error, parse, request

sys.dont_write_bytecode = True

if "REPOSITORY" not in globals():
    from release_bundle import (
        HEX, IMAGE_KEYS, MAX_BUNDLE, REPOSITORY, ReleaseError, atomic, checksum, demand, digest_file,
        json, manifest, matches, os, Path, private_regular, re, stat, sync_directory, tarfile, tree_id, unpack, version,
    )

if "TerminalUI" not in globals():
    from vpnshop_terminal import MenuEntry, TerminalUI, terminal_text, terminal_style

MARKER = "writers-stopped-isolated-target"
ACTIVE_PROFILES = {"monitoring"}
APP_WRITERS = ("public-api", "admin-api", "worker", "billing", "notifications")
CONTAINER_ID = r"[0-9a-f]{12,64}"
LIVE_CONTAINER_STATES = {"running", "restarting", "paused"}
RESTORE_REVIEW = "awaiting-reconciliation"
CONFIG_LIFECYCLE = "config-revisions-v1"
CONFIG_REVISION = r"[0-9a-f]{32}"
CONFIG_PHASES = {"config-prepared", "config-applying", "config-verified", "config-reverting"}
TLS_FILES = {"public_cert", "public_key", "admin_cert", "admin_tls_key", "monitor_public_cert", "monitor_admin_cert",
             "core_gw_cert", "core_gw_key", "core_gw_client_ca", "edge_client_cert", "edge_client_key", "core_gw_ca"}
RELOADABLE_FILES = TLS_FILES | {"smtp_url", "google_client_secret", "telegram_client_secret",
                                "remnawave_staging_token", "remnawave_staging_api_key"}
BACKUP_ID = r"[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}"
POSTGRES_MAJOR = 17
DATABASE_RECOVERY_SECONDS = 60
READINESS_RETRY_SECONDS = 2
TEMPORARY_READINESS_HTTP = {b"502", b"503", b"504"}
# Scoped to live verification; rollback and other operations have their own budgets.
READINESS_DEADLINE = ContextVar("readiness_deadline", default=None)


def clock():
    return datetime.now(timezone.utc)


def safe_line(label, value):
    print(TerminalUI().record(label, value), flush=True)


def report_section(title):
    ui = TerminalUI()
    if ui.rich():
        print("\n" + ui.section(title), flush=True)


def notify(message, color="32"):
    tone = {"32": "ok", "33": "warning", "35": "title"}.get(color, "text")
    print(TerminalUI().notification(message, tone), flush=True)


class OperationError(ReleaseError):
    def __init__(self, stage, service, code, detail):
        super().__init__(f"{stage}{' [' + service + ']' if service else ''}: {detail}")
        self.stage, self.service, self.code = stage, service, code


class ReadinessPending(OperationError):
    """An identified temporary readiness failure, never an authorization failure."""
    def __init__(self, stage, service, detail):
        super().__init__(stage, service, "READINESS_PENDING", detail)
        self.detail = detail


def docker_failure(process, stage, services=()):
    message = process.stderr.decode(errors="replace").lower()
    service = next((name for name in sorted(services, key=len, reverse=True) if
                    re.search(rf"(?:^|[\s/])(?:vpnshop-(?:single|core|edge)-)?{re.escape(name)}(?:-\d+)?(?=\s|:|$)",
                              message)), services[0] if len(services) == 1 else None)
    reasons = (
        (("range of cpus", "minimum memory limit", "invalid cpu", "more cpus"),
         "RESOURCE_LIMIT", "Docker rejected a resource limit. Check resources.env and run vpnshop doctor."),
        (("no space left on device",), "DISK_FULL", "Docker storage is full. Free space before retrying."),
        (("port is already allocated", "address already in use"), "PORT_IN_USE", "A required port is occupied. Check the configured bind addresses and listeners."),
        (("pull access denied", "unauthorized", "authentication required", "denied:"),
         "REGISTRY_AUTH", "Registry access was refused. Check Docker login and image pull permissions."),
        (("manifest unknown", "no such image", "not found: manifest"), "IMAGE_MISSING", "The required image is unavailable. Check the release digest and registry access."),
        (("unhealthy", "healthcheck"), "UNHEALTHY", "A container failed its readiness check. Run vpnshop doctor."),
        (("cannot connect to the docker daemon", "permission denied while trying to connect"),
         "DOCKER_UNAVAILABLE", "The Docker daemon is unavailable. Check service status and Docker access."),
        (("container name", "already in use"), "CONTAINER_CONFLICT", "Docker reports a conflicting container. Inspect the Compose project."),
    )
    for patterns, code, detail in reasons:
        if any(pattern in message for pattern in patterns):
            return OperationError(stage, service, code, detail)
    return OperationError(stage, service, "DOCKER_FAILED", f"Docker exited with code {process.returncode}. Run vpnshop doctor.")


def tty_read(prompt):
    try:
        with open("/dev/tty", encoding="utf-8") as reader, open("/dev/tty", "w", encoding="utf-8") as writer:
            writer.write(prompt)
            writer.flush()
            answer = reader.readline()
            demand(answer != "", "Interactive input ended before the operation was confirmed")
            return answer.rstrip("\r\n")
    except OSError:
        raise ReleaseError("An interactive terminal is required. Use the documented stdin or file options.") from None


def tty_password():
    try:
        with open("/dev/tty", "w", encoding="utf-8") as writer, warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            password = getpass.getpass("New password (12–128 characters): ", stream=writer)
            demand(password == getpass.getpass("Confirm password: ", stream=writer), "Passwords differ")
            return password
    except (OSError, EOFError, getpass.GetPassWarning):
        raise ReleaseError("Hidden password input unavailable or interrupted. Use --password-stdin or --password-file.") from None


def readiness_timeout(stage="readiness", services=()):
    return OperationError(stage, services[0] if len(services) == 1 else None, "READINESS_TIMEOUT",
                          "Database recovery window expired")


def remaining_readiness(stage="readiness", services=()):
    deadline = READINESS_DEADLINE.get()
    if deadline is None:
        return None
    remaining = deadline - monotonic()
    if remaining <= 0:
        raise readiness_timeout(stage, services)
    return remaining


def call(args, *, input=None, stdin=None, stdout=subprocess.PIPE, env=None, timeout=180, check=True, stage=None, services=()):
    # All verification subprocesses share one deadline, including inventory,
    # fresh API probes, ingress and TLS leaf checks.
    budget = remaining_readiness(stage or "readiness", services)
    limited = budget is not None and budget <= timeout
    try:
        process = subprocess.run(args, input=input, stdin=stdin, stdout=stdout, stderr=subprocess.PIPE, env=env,
                                 timeout=min(timeout, budget) if budget is not None else timeout, check=False)
    except subprocess.TimeoutExpired:
        if limited:
            raise readiness_timeout(stage or "readiness", services) from None
        remaining_readiness(stage or "readiness", services)
        raise
    remaining_readiness(stage or "readiness", services)
    if check and process.returncode:
        if stage:
            raise docker_failure(process, stage, services)
        # Docker, GitHub, psql and provider error bodies can contain private paths or credentials.
        raise ReleaseError(f"{Path(args[0]).name} operation failed with exit code {process.returncode}")
    return process


@contextmanager
def progress(label, *, interval=10, operation="Update"):
    """Report elapsed waiting without streaming subprocess or network bodies."""
    stop = Event()
    started = monotonic()
    rich = TerminalUI().rich()
    safe_line(operation, label)

    def heartbeat():
        while not stop.wait(interval):
            safe_line(operation, f"{label} · still running ({int(monotonic() - started)}s)")

    worker = Thread(target=heartbeat, daemon=True)
    worker.start()
    result = "OK"
    try:
        yield
    except BaseException:
        result = "FAILED"
        raise
    finally:
        stop.set()
        worker.join()
        elapsed = f" · {int(monotonic() - started)}s" if rich else ""
        safe_line(operation, f"{label} · {result}{elapsed}")




class LifecycleReport:
    """Supplement the existing transcript; only an interactive TTY gets stages.

    The bar counts completed groups, not elapsed work or downloaded bytes.
    No timing, progress or recovery state is persisted by the presentation.
    """
    def __init__(self, operation, total):
        self.enabled = TerminalUI().rich()
        self.operation = operation
        self.total = total
        self.started = self.stage_started = monotonic()
        self.done = 0
        self.active = None
        self.attention = {}

    def advance(self, label):
        if not self.enabled:
            return
        self.complete_stage()
        self.active = label
        self.stage_started = monotonic()
        if self.done == 0:
            report_section(f"MZT CONTROL / {self.operation}")
        safe_line(f"Stage {self.done + 1}/{self.total}", label)

    def complete_stage(self):
        if self.active is not None:
            self.done += 1
            safe_line("Stage complete", f"{self.active} · {int(monotonic() - self.stage_started)}s")
            self.active = None

    def note(self, kind, label):
        if self.enabled and kind == "Attention":
            self.attention[label] = None

    def finish(self, outcome, *, details=(), next_step=None):
        if not self.enabled:
            return
        self.complete_stage()
        report_section(f"{self.operation} summary")
        for label, value in details:
            safe_line(label, value)
        safe_line(f"{self.operation} progress", f"{self.done}/{self.total} stages complete")
        safe_line("Result", outcome)
        safe_line("Elapsed", f"{int(monotonic() - self.started)}s")
        self.recommendations(next_step)

    def recommendations(self, next_step=None):
        report_recommendations(self.attention, next_step)

    def stopped(self):
        if not self.enabled:
            return
        if self.active is not None:
            safe_line("Stage stopped", f"{self.active} · {int(monotonic() - self.stage_started)}s")
        report_section(f"{self.operation} summary")
        safe_line("Completed stages", f"{self.done}/{self.total}")
        safe_line("Result", "Operation incomplete")
        safe_line("Elapsed", f"{int(monotonic() - self.started)}s")


class UpdateReport(LifecycleReport):
    def __init__(self, *, dry_run=False):
        super().__init__("Update", 2 if dry_run else 8)

    def failed(self, deployment):
        if not self.enabled:
            return
        self.stopped()
        try:
            pending = deployment.read_pending()
        except Exception:
            pending = None
            safe_line("Recovery journal", "NOT CHECKED: use vpnshop status")
        else:
            safe_line("Recovery journal", f"{pending['operation']} · {pending['phase']}" if pending else "none")
        try:
            current = deployment.pointer("current", required=False)
        except Exception:
            safe_line("Current release", "NOT CHECKED: use vpnshop status")
        else:
            safe_line("Current release", current.name if current else "none")
        self.recommendations("Run sudo vpnshop status; if an operation is pending, follow vpnshop recover guidance.")


def ask(prompt, *, yes=False, phrase="yes", retry=False):
    if yes:
        return
    if retry:
        while True:
            confirmation = f"{prompt}\nType {phrase!r} to continue, or 'cancel' to abort: "
            ui = TerminalUI()
            answer = tty_read(terminal_style(confirmation, "warning", bold=True) if ui.rich() else confirmation)
            if answer == phrase:
                return
            if answer == "cancel":
                raise ReleaseError("Update cancelled. No deployment changes were made.")
            safe_line("Confirmation", "Input did not match the required version.")
    print(TerminalUI().notification(prompt, "warning"), flush=True)
    try:
        with open("/dev/tty", encoding="utf-8") as terminal:
            confirmed = terminal.readline().strip()
    except OSError:
        confirmed = ""
    demand(confirmed == phrase, "Operation was not confirmed")


def checked_dir(path):
    info = path.lstat()
    demand(stat.S_ISDIR(info.st_mode) and info.st_uid == os.geteuid() and not info.st_mode & 0o022,
           "Installation path must be a protected, operator-owned directory")
    return path


def module(path):
    spec = importlib.util.spec_from_file_location("vpnshop_preflight", path)
    loaded = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(loaded)
    return loaded


class GitHubRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        url = parse.urlsplit(newurl)
        demand(url.scheme == "https" and url.hostname in {
            "github.com", "api.github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com",
        } and url.port in (None, 443) and url.username is None, "Untrusted GitHub asset redirect")
        redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
        if redirected is not None:
            redirected.remove_header("Authorization")
        return redirected


class ReleaseSource:
    def __init__(self, token_file=None):
        self.token = private_regular(token_file) if token_file else None
        demand(self.token is None or bool(re.fullmatch(r"[A-Za-z0-9_]+", self.token)), "Invalid GitHub read credential format")
        self.opener = request.build_opener(GitHubRedirect())

    def get(self, url, limit, *, asset=False):
        headers = {"Accept": "application/octet-stream" if asset else "application/vnd.github+json",
                   "User-Agent": "vpnshop-release-cli", "X-GitHub-Api-Version": "2022-11-28"}
        req = request.Request(url, headers=headers)
        if self.token:
            req.add_unredirected_header("Authorization", "Bearer " + self.token)
        try:
            with self.opener.open(req, timeout=25) as response:
                content = response.read(limit + 1)
        except (error.URLError, TimeoutError):
            raise ReleaseError("GitHub Release unavailable. Check the repository, version and read credential.") from None
        demand(len(content) <= limit, "GitHub asset exceeds release size limits")
        return content

    def fetch(self, selection, directory, *, pinned=None, attest=False):
        base = f"https://api.github.com/repos/{REPOSITORY}/releases"
        selected = "latest" if selection == "latest" else "tags/" + version(selection)
        meta = json.loads(self.get(base + "/" + selected, 512 * 1024))
        tag = version(meta["tag_name"])
        demand(not meta["draft"] and not meta["prerelease"]
               and (selection == "latest" or tag == selection)
               and meta["html_url"] == f"https://github.com/{REPOSITORY}/releases/tag/{tag}", "Unexpected GitHub Release metadata")
        archive = f"vpnshop-deploy-{tag}.tar.gz"
        sizes = {archive: MAX_BUNDLE, archive + ".sha256": 512}
        for name, limit in sizes.items():
            assets = [asset for asset in meta["assets"] if asset["name"] == name and asset["state"] == "uploaded"]
            demand(len(assets) == 1 and isinstance(assets[0]["id"], int), "Required release asset is missing or ambiguous")
            item = assets[0]
            demand(item["url"] == base + f"/assets/{item['id']}" and
                   item["browser_download_url"] == f"https://github.com/{REPOSITORY}/releases/download/{tag}/{name}",
                   "Unexpected GitHub asset origin")
            url = item["url"] if self.token else item["browser_download_url"]
            (directory / name).write_bytes(self.get(url, limit, asset=True))
        bundle = directory / archive
        checksum(bundle, directory / (archive + ".sha256"))
        if pinned:
            demand(matches(HEX, pinned) and digest_file(bundle) == pinned, "Archive differs from the operator-pinned digest")
        if attest:
            demand(shutil.which("gh"), "GitHub CLI with attestation verification is required for --attest")
            environment = os.environ | ({"GH_TOKEN": self.token} if self.token else {})
            call(["gh", "attestation", "verify", str(bundle), "--repo", REPOSITORY, "--signer-workflow",
                  f"{REPOSITORY}/.github/workflows/release-images.yml", "--source-ref", "refs/heads/main",
                  "--deny-self-hosted-runners"], env=environment)
        if not pinned and not attest:
            notify("Release verified against GitHub HTTPS and the published SHA-256. Provenance attestation not requested.", "33")
        return tag, bundle


def project_containers(project, env=None):
    # Docker ps explicitly promises full IDs here, including for stop and restore.
    output = call(["docker", "ps", "--all", "--no-trunc", "--filter", f"label=com.docker.compose.project={project}",
                   "--format", '{{.ID}} {{.Label "com.docker.compose.service"}} {{.State}} '
                               '{{.Label "com.docker.compose.oneoff"}}'], env=env, timeout=20).stdout.decode()
    rows = [line.split() for line in output.splitlines()]
    demand(all(len(row) == 4 and matches(HEX, row[0]) and matches(r"[A-Za-z0-9_.-]+", row[1])
               for row in rows), "Docker returned an invalid Compose container identity")
    return rows


# Cleanup never trusts a name alone. The exact release namespace, repository
# digest, full Docker object ID and all container references form the plan.
STORAGE_IMAGE_ID = r"sha256:[0-9a-f]{64}"
STORAGE_REPOSITORY = "ghcr.io/" + REPOSITORY.lower()
STORAGE_DIGEST = re.escape(STORAGE_REPOSITORY) + r"/(" + "|".join(IMAGE_KEYS) + r")@sha256:" + HEX
STORAGE_TAG = re.escape(STORAGE_REPOSITORY) + r"/(" + "|".join(IMAGE_KEYS) + r"):[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}"
STORAGE_STATELESS = {"web": "web", "admin": "admin", "public-edge": "edge", "admin-edge": "edge",
                     "core-gateway": "edge", "public-api": "application", "admin-api": "application",
                     "worker": "application", "notifications": "application", "billing": "application",
                     "exporter": "application"}


STORAGE_SOCKET = ContextVar("storage_socket", default=None)


def storage_call(args, **kwargs):
    endpoint = STORAGE_SOCKET.get()
    demand(endpoint is not None, "Docker storage endpoint has not been verified")
    environment = {key: value for key, value in os.environ.items()
                   if key not in {"DOCKER_CONTEXT", "DOCKER_HOST", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"}}
    return call(["docker", "--host", endpoint, *args[1:]], env=environment, **kwargs)


def storage_ids(kind):
    output = storage_call(["docker", kind, "ls", "--all", "--quiet", "--no-trunc"], timeout=60).stdout.decode()
    pattern = STORAGE_IMAGE_ID if kind == "image" else HEX
    ids = set(output.split())
    demand(all(matches(pattern, identity) for identity in ids), "Invalid Docker storage inventory")
    return sorted(ids)


def storage_inspect(kind, ids):
    # Select fields before they leave Docker; never collect env, commands,
    # credential values, or whole label/mount inventories.
    fields = ((".Id", ".RepoTags", ".RepoDigests", ".Size") if kind == "image" else
              (".Id", ".Image", ".State.Status", ".HostConfig.ReadonlyRootfs",
               '(index .Config.Labels "com.docker.compose.project")',
               '(index .Config.Labels "com.docker.compose.project.working_dir")',
               '(index .Config.Labels "com.docker.compose.service")',
               '(index .Config.Labels "com.docker.compose.oneoff")'))
    template = "\t".join("{{json " + field + "}}" for field in fields)
    if kind == "container":
        # Only flags/types, never the source/destination of a mounted secret.
        template += '\t[{{range $i,$m := .Mounts}}{{if $i}},{{end}}[{{json $m.Type}},{{json $m.RW}}]{{end}}]'
    records = {}
    for start in range(0, len(ids), 64):
        output = storage_call(["docker", kind, "inspect", "--format", template, *ids[start:start+64]],
                      timeout=60).stdout.decode()
        for line in output.splitlines():
            values = [json.loads(field) for field in line.split("\t")]
            demand(len(values) == (4 if kind == "image" else 9), "Invalid Docker storage inspect record")
            identity = values[0]
            demand(identity in ids and identity not in records, "Unexpected storage object identity")
            if kind == "image":
                _, tags, digests, size = values
                demand(all(items is None or (isinstance(items, list) and all(isinstance(item, str) for item in items))
                           for items in (tags, digests)) and type(size) is int and size >= 0,
                       "Invalid Docker image metadata")
                records[identity] = (tuple(sorted(tags or [])), tuple(sorted(digests or [])), size)
            else:
                _, image, state, readonly, project, directory, service, oneoff, mounts = values
                project, directory, service, oneoff = ("" if item is None else item
                                                      for item in (project, directory, service, oneoff))
                demand(matches(STORAGE_IMAGE_ID, image) and isinstance(state, str) and type(readonly) is bool
                       and all(isinstance(item, str) for item in (project, directory, service, oneoff))
                       and isinstance(mounts, list) and all(isinstance(mount, list) and len(mount) == 2
                           and isinstance(mount[0], str) and type(mount[1]) is bool for mount in mounts),
                       "Invalid Docker container metadata")
                records[identity] = (image, state, readonly, project, directory, service, oneoff,
                                     tuple(sorted(tuple(mount) for mount in mounts)))
    demand(set(records) == set(ids), "Docker storage inventory changed; retry cleanup preview")
    return records


def storage_usage():
    template = "\t".join("{{json ." + key + "}}" for key in ("Type", "TotalCount", "Active", "Size", "Reclaimable"))
    output = storage_call(["docker", "system", "df", "--format", template], timeout=120).stdout.decode()
    expected = {"Images", "Containers", "Local Volumes", "Build Cache"}
    rows = {}
    for line in output.splitlines():
        kind, *values = (json.loads(field) for field in line.split("\t"))
        demand(kind in expected and kind not in rows and len(values) == 4, "Unexpected Docker storage category")
        demand(all(isinstance(value, str) and len(value) <= 80 and
                   matches(r"[0-9A-Za-z. %()/-]+", value) for value in values), "Invalid Docker storage usage")
        rows[kind] = f"{values[2]} · {values[0]} total, {values[1]} active · reclaimable {values[3]}"
    demand(set(rows) == expected, "Docker storage report incomplete")
    return rows


def storage_show_usage(rows, title):
    report_section(title)
    safe_line("Storage scope", "Docker host totals; reclaimable includes other projects")
    for kind, value in rows.items():
        safe_line(kind, value)


def storage_owned(image, protected):
    tags, digests, _ = image
    # Require immutable positive ownership. Retain untagged/unknown/local-only
    # images, foreign aliases and any alias of a protected digest.
    return bool(digests and all(matches(STORAGE_DIGEST, ref) for ref in digests)
                and all(matches(STORAGE_TAG, ref) for ref in tags)
                and not any(ref.rsplit("@", 1)[-1] in protected for ref in digests))


def storage_protection(deployment):
    current = deployment.pointer("current")
    former = deployment.pointer("previous", required=False)
    targets = {current.name: current}
    if former:
        targets[former.name] = former
    last = deployment.state / "last-successful-release"
    if os.path.lexists(last):
        name = version(private_regular(last))
        targets[name] = checked_dir(deployment.releases / name)
    refs = set()
    for name, target in targets.items():
        values = manifest(target)[0]
        demand(values["VPNSHOP_VERSION"] == name, "Release protection manifest/version mismatch")
        refs.update(values[key].rsplit("@", 1)[-1] for key in IMAGE_KEYS.values())
    return tuple(sorted(targets)), frozenset(refs)


def storage_plan(deployment, *, images, containers):
    protected = storage_protection(deployment)
    known = storage_inspect("image", storage_ids("image"))
    all_containers = storage_inspect("container", storage_ids("container"))
    # Image aliases may change after a release was pulled. Protect by digest
    # across repositories and by the actual image ID used by every container.
    owned = {identity: row for identity, row in known.items() if storage_owned(row, protected[1])}
    removable = {}
    if containers:
        for identity, row in all_containers.items():
            image, state, readonly, project, directory, service, oneoff, mounts = row
            logical = STORAGE_STATELESS.get(service)
            if (state == "exited" and readonly and project == deployment.project
                    and directory == str(deployment.root) and oneoff.lower() == "false"
                    and logical and image in owned
                    and all(ref.startswith(f"{STORAGE_REPOSITORY}/{logical}@") for ref in owned[image][1])
                    and all(kind in {"bind", "tmpfs"} and not writable for kind, writable in mounts)):
                removable[identity] = row
    used = {row[0] for identity, row in all_containers.items() if identity not in removable}
    candidates = {identity: row for identity, row in owned.items() if identity not in used} if images else {}
    return protected, removable, candidates


def storage_short_id(identity, identities):
    # Display only, never an eligible CLI target. Expand on collisions.
    value = identity.removeprefix("sha256:")
    others = [other.removeprefix("sha256:") for other in identities if other != identity]
    length = 12
    while length < len(value) and any(other.startswith(value[:length]) for other in others):
        length += 1
    return value[:length]


def storage_show_plan(plan, *, details=False):
    protected, containers, images = plan
    ui = TerminalUI()
    compact = ui.rich() and not details
    report_section("Cleanup plan")
    safe_line("Protected releases", ", ".join(protected[0]))
    safe_line("Stopped containers", len(containers))
    if not compact:
        for identity, row in containers.items():
            safe_line("Container", f"{row[5]} · {identity} · exited, read-only")
    safe_line("Unused image candidates", len(images))
    if compact:
        safe_line("Candidate image size", f"{sum(row[2] for row in images.values()) / (1024 * 1024):.1f} MiB (shared layers; not actual reclaimable space)")
        if containers:
            report_section("Eligible stopped containers")
            print(ui.table_row(("Service", "Short ID", "State"), (15, 12, 12), header=True), flush=True)
            for identity, row in containers.items():
                print(ui.table_row((row[5], storage_short_id(identity, containers), "exited / ro"), (15, 12, 12)), flush=True)
        if images:
            report_section("Eligible unused images")
            print(ui.table_row(("Image", "Short ID", "Size (MiB)"), (15, 12, 12), header=True), flush=True)
            for identity, (_, digests, size) in images.items():
                names = sorted({ref.split("@", 1)[0].rsplit("/", 1)[-1] for ref in digests})
                print(ui.table_row((", ".join(names), storage_short_id(identity, images), f"{size / (1024 * 1024):.1f}"), (15, 12, 12)), flush=True)
        if containers or images:
            safe_line("Details", "vpnshop cleanup --details; full IDs and digests shown before approval")
    else:
        for identity, (_, digests, size) in images.items():
            safe_line("Image", f"{identity} · {size / (1024 * 1024):.1f} MiB · " + ", ".join(digests))
        safe_line("Candidate image size", f"{sum(row[2] for row in images.values()) / (1024 * 1024):.1f} MiB (shared layers; not actual reclaimable space)")
    safe_line("Excluded", "current/rollback, referenced or foreign images, unknown ownership, database containers, data mounts, volumes, backups"
              if ui.rich() else "current/rollback, referenced or foreign images, unknown ownership, database, data mounts, volumes, backups")


def storage_local_endpoint():
    # This is destructive maintenance using local release metadata, not a way
    # to clean an arbitrarily selected remote Docker daemon.
    allowed = {"unix:///var/run/docker.sock", "unix:///run/docker.sock"}
    override = os.environ.get("DOCKER_HOST")
    demand(not override or override in allowed, "Cleanup requires the local Docker socket")
    endpoint = call(["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], timeout=15).stdout.decode().strip()
    demand(endpoint in allowed, "Cleanup requires the local Docker socket")
    token = STORAGE_SOCKET.set(endpoint)
    try:
        template = "{{json .DockerRootDir}}\t{{json .ID}}"
        output = storage_call(["docker", "info", "--format", template], timeout=15).stdout.decode().strip()
        root, daemon = (json.loads(field) for field in output.split("\t"))
        demand(isinstance(root, str) and Path(root).is_absolute() and Path(root).is_dir()
               and isinstance(daemon, str) and bool(daemon), "Docker data filesystem or identity is not available locally")
        return endpoint, root, daemon
    finally:
        STORAGE_SOCKET.reset(token)


def storage_filesystem(root):
    usage = shutil.disk_usage(root)
    value = f"{usage.free / (1024 ** 3):.2f} GiB free of {usage.total / (1024 ** 3):.2f} GiB"
    if TerminalUI().rich() and usage.total:
        value += f" ({100 * usage.free / usage.total:.0f}% free)"
    safe_line("Docker filesystem", value)
    return usage.free


def storage_after(root, free):
    storage_show_usage(storage_usage(), "Storage after cleanup")
    current = storage_filesystem(root)
    safe_line("Observed free-space change", f"{(current - free) / (1024 ** 2):+.1f} MiB (includes concurrent host activity)")


def storage_cleanup(deployment, args):
    demand(not deployment.read_pending(), "An operation is interrupted. Run vpnshop status and vpnshop recover.")
    demand(args.image_id is None or (args.images_only and matches(STORAGE_IMAGE_ID, args.image_id)),
           "--image-id requires --images-only and a full sha256 image ID")
    demand(args.container_id is None or (args.containers_only and matches(HEX, args.container_id)),
           "--container-id requires --containers-only and a full container ID")
    endpoint = storage_local_endpoint()
    token = STORAGE_SOCKET.set(endpoint[0])
    try:
        return storage_cleanup_local(deployment, args, endpoint)
    finally:
        STORAGE_SOCKET.reset(token)


def storage_cleanup_local(deployment, args, endpoint):
    root = endpoint[1]
    usage = storage_usage()
    storage_show_usage(usage, "Storage before cleanup")
    free = storage_filesystem(root)
    if args.build_cache_only:
        report_section("Build cache")
        safe_line("Scope", "Host-wide dangling build cache older than 7 days; not limited to VPNShop")
        safe_line("Estimate", "Docker reports aggregate reclaimable cache, not the exact age-filtered amount")
        if not args.apply:
            safe_line("Result", "Preview only; no objects deleted")
            return 0
        ask("Type cache to delete host-wide dangling build cache older than seven days.", phrase="cache")
        demand(storage_local_endpoint() == endpoint, "Docker endpoint changed after confirmation; nothing deleted.")
        result = storage_call(["docker", "builder", "prune", "--filter", "until=168h", "--force"], timeout=300)
        reclaimed = [line for line in result.stdout.decode().splitlines()
                     if matches(r"Total reclaimed space: [0-9.]+[A-Za-z]+", line)]
        safe_line("Cache result", reclaimed[-1] if reclaimed else "completed; see measured storage totals")
        storage_after(root, free)
        return 0
    images, containers = not args.containers_only, not args.images_only
    def selected_plan():
        protected, candidates, image_candidates = storage_plan(deployment, images=images, containers=containers)
        if args.container_id:
            candidates = {identity: row for identity, row in candidates.items() if identity == args.container_id}
        if args.image_id:
            image_candidates = {identity: row for identity, row in image_candidates.items() if identity == args.image_id}
        return protected, candidates, image_candidates

    plan = selected_plan()
    # Exact identities are mandatory before a destructive confirmation.
    # Noninteractive output remains full regardless of --details.
    storage_show_plan(plan, details=args.apply or args.details)
    if not args.apply:
        safe_line("Result", "Preview only; no objects deleted")
        return 0
    if not plan[1] and not plan[2]:
        safe_line("Result", "No eligible objects; nothing deleted")
        return 0
    ask("Review the exact candidate IDs above. Type cleanup to remove only these objects.", phrase="cleanup")
    demand(storage_local_endpoint() == endpoint and selected_plan() == plan,
           "Cleanup plan changed after confirmation; run preview again. Nothing deleted.")
    removed_containers = removed_images = 0
    skipped = 0
    report_section("Cleanup execution")
    try:
        for identity, expected in plan[1].items():
            # Revalidate just before mutation; never stop a workload or remove
            # volumes. Docker's non-forced remove rejects a newly running object.
            image = storage_inspect("image", [expected[0]]).get(expected[0])
            logical = STORAGE_STATELESS[expected[5]]
            if (storage_inspect("container", [identity]).get(identity) != expected
                    or not storage_owned(image, plan[0][1])
                    or not all(ref.startswith(f"{STORAGE_REPOSITORY}/{logical}@") for ref in image[1])):
                skipped += 1
                safe_line("Skipped container", identity + " · no longer eligible")
                continue
            result = storage_call(["docker", "container", "rm", identity], check=False, timeout=60)
            if result.returncode:
                skipped += 1
                safe_line("Skipped container", identity + " · Docker refused removal")
            else:
                removed_containers += 1
                safe_line("Removed container", identity)
        # A refused container removal can keep its image live. Rebuild the plan
        # but never silently add objects that were absent from the confirmed plan.
        fresh = storage_plan(deployment, images=images, containers=False)
        demand(fresh[0] == plan[0], "Protected releases changed; image cleanup stopped.")
        for identity, expected in plan[2].items():
            if fresh[2].get(identity) != expected or storage_inspect("image", [identity]).get(identity) != expected:
                skipped += 1
                safe_line("Skipped image", identity + " · no longer eligible")
                continue
            used = storage_call(["docker", "container", "ls", "--all", "--quiet", "--no-trunc",
                         "--filter", "ancestor=" + identity], timeout=60).stdout.decode().split()
            demand(all(matches(HEX, item) for item in used), "Invalid Docker ancestor inventory")
            if used:
                skipped += 1
                safe_line("Skipped image", identity + " · container reference found")
                continue
            # --no-prune protects unrelated untagged parent images. No force or
            # system/image/volume/container prune is ever used for this operation.
            result = storage_call(["docker", "image", "rm", "--no-prune", identity], check=False, timeout=120)
            if result.returncode or identity in storage_ids("image"):
                skipped += 1
                safe_line("Skipped image", identity + " · retained or Docker refused removal")
            else:
                removed_images += 1
                safe_line("Removed image", identity)
    except (ReleaseError, OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired):
        safe_line("Cleanup stopped", "Inventory or Docker changed; any prior successful removals remain in effect")
        raise
    finally:
        report_section("Cleanup result")
        safe_line("Removed containers", removed_containers)
        safe_line("Removed images", removed_images)
        safe_line("Skipped candidates", skipped)
    storage_after(root, free)
    return int(bool(skipped))


def tcp_address(address):
    local = {"0.0.0.0": "127.0.0.1", "::": "::1"}.get(address, address)
    return f"[{local}]" if ":" in local else local


def served_certificate(address, port, hostname, expected):
    # A gateway can send its server certificate and then reject the connection for
    # lack of a client certificate. Fingerprint only the leaf; never bypass mTLS.
    result = call(["openssl", "s_client", "-connect", f"{tcp_address(address)}:{port}", "-servername", hostname,
                   "-showcerts"], input=b"", timeout=12, check=False)
    leaf = re.search(rb"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----", result.stdout, flags=re.S)
    demand(leaf is not None, "No TLS leaf certificate received from the published listener")
    observed = call(["openssl", "x509", "-outform", "DER"], input=leaf[0], timeout=10).stdout
    configured = call(["openssl", "x509", "-in", str(expected), "-outform", "DER"], timeout=10).stdout
    demand(observed == configured, "Served TLS leaf differs from the configured certificate")


def listeners_overlap(first, second):
    ip, port = first
    other, other_port = second
    return port == other_port and (ip == other or ip.version == other.version and
                                   (ip.is_unspecified or other.is_unspecified)
                                   or ip.version != other.version and (ip == ipaddress.IPv6Address("::")
                                                                      or other == ipaddress.IPv6Address("::")))


def host_interfaces():
    if not shutil.which("ip"):
        return None
    output = call(["ip", "-j", "address", "show"], check=False, timeout=10)
    if output.returncode:
        return None
    return {item["ifname"]: [ipaddress.ip_interface(f"{addr['local']}/{addr['prefixlen']}")
                             for addr in item.get("addr_info", ()) if addr["family"] in {"inet", "inet6"}]
            for item in json.loads(output.stdout)}


def docker_network_overlaps(project, expected, interfaces):
    ids = call(["docker", "network", "ls", "--no-trunc", "-q"], timeout=20).stdout.decode().split()
    demand(all(matches(HEX, value) for value in ids), "Docker returned an invalid network identity")
    inspected = call(["docker", "network", "inspect", "--format",
                      '{{.Id}}|{{.Name}}|{{.Driver}}|{{index .Labels "com.docker.compose.project"}}|'
                      '{{json .Options}}|{{json .IPAM.Config}}',
                      *ids], timeout=20).stdout.decode() if ids else ""
    own, foreign, mapped = set(), set(), set()
    for line in inspected.splitlines():
        identity, name, driver, owner, options, ipam = line.split("|", 5)
        subnets = [(name, ipaddress.ip_network(config["Subnet"])) for config in json.loads(ipam) or ()
                   if config.get("Subnet")]
        (own if owner == project else foreign).update(subnets)
        if driver == "bridge":
            bridge = (json.loads(options) or {}).get("com.docker.network.bridge.name",
                                                    "docker0" if name == "bridge" else "br-" + identity[:12])
            mapped.add(bridge)
    own.update((net.get("name", name), ipaddress.ip_network(value["subnet"]))
               for name, net in expected.items() for value in net.get("ipam", {}).get("config", ()) if value.get("subnet"))
    foreign.update((name, address.network) for name, addresses in (interfaces or {}).items() if name not in mapped
                   for address in addresses if not address.ip.is_loopback and not address.ip.is_link_local)
    return sorted({f"{own_name} {subnet} overlaps {other_name} {other}"
                   for own_name, subnet in own for other_name, other in foreign
                   if subnet.version == other.version and subnet.overlaps(other)})


ADMIN_2FA_WARNING = "WARNING: public administrative access with 2FA disabled"
ADMIN_2FA_FINDING = "Public administrative access with 2FA disabled"


def report_recommendations(attention, next_step=None, *, include_findings=True):
    """Shared, read-only guidance from observed findings, never automatic fixes."""
    if not attention and not next_step:
        return
    report_section("Recommendations")
    if include_findings and attention:
        safe_line(f"Attention ({len(attention)})", " · ".join(attention))
    if next_step:
        safe_line("Next", next_step)
    if ADMIN_2FA_FINDING in attention:
        safe_line("Admin security", "For public admin access, review ADMIN_2FA_POLICY=required; inspect changes with sudo vpnshop config diff. Do not apply without reviewing access.")


def warning_stream(results):
    # Preserve stderr exactly for plain, redirected or unsupported terminals.
    return (redirect_stderr(DiagnosticWarningStream(sys.stderr, results))
            if TerminalUI().rich() and sys.stderr.isatty() else nullcontext())


class DiagnosticWarningStream:
    """Dedupe only the exact preflight warning, preserving all other stderr.

    Installed preflight modules emit it during design and runtime rendering.
    They may be from older releases, so their API and behavior remain unchanged.
    Python print writes the message and newline separately; support either form.
    """
    def __init__(self, stream, results):
        self.stream, self.results = stream, results
        self.seen = False
        self.skip_newline = False

    def write(self, value):
        if self.skip_newline:
            self.skip_newline = False
            if value == "\n":
                return len(value)
        if value in {ADMIN_2FA_WARNING, ADMIN_2FA_WARNING + "\n"}:
            self.results.note("Attention", ADMIN_2FA_FINDING)
            if self.seen:
                self.skip_newline = not value.endswith("\n")
                return len(value)
            self.seen = True
            if self.stream.isatty():
                self.stream.write(TerminalUI().notification(ADMIN_2FA_WARNING, "warning") + ("\n" if value.endswith("\n") else ""))
                return len(value)
        return self.stream.write(value)

    def __getattr__(self, key):
        return getattr(self.stream, key)


class DiagnosticChecks:
    """Stream the original evidence while indexing actionable local findings."""
    def __init__(self, *, interactive=False):
        self.good = True
        self.rich = TerminalUI().rich()
        self.interactive = interactive
        self.evidence = {}
        self.findings = {"Failed": {}, "Attention": {}, "Not checked": {}}
        self.pending = None
        self.workloads = None
        self.started = monotonic() if self.rich else None

    def note(self, kind, label):
        if self.rich or self.interactive:
            self.findings[kind][label] = None

    def fail(self, label):
        self.good = False
        self.note("Failed", label)

    def record(self, label, value, *, interpret=False):
        safe_line(label, value)
        # Store the displayed observation only, never additional probes or raw
        # diagnostic objects. The detail browser uses the same snapshot.
        if self.interactive:
            self.evidence[label] = terminal_text(value)
        # Interpret only the controlled diagnostic messages at explicit call
        # sites, never arbitrary configuration, versions or history text.
        if interpret and (self.rich or self.interactive) and isinstance(value, str):
            if value.startswith("WARNING:"):
                self.note("Attention", label)
            elif "NOT CHECKED" in value:
                self.note("Not checked", label)

    def check(self, label, action, *, render=str, interpret=False):
        try:
            result = action()
            if render is not None:
                self.record(label, render(result), interpret=interpret)
            return result
        except ReleaseError as problem:
            self.unavailable(label, str(problem), error=True)
        except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.TimeoutExpired):
            self.unavailable(label, "unavailable or invalid output", error=True)
        except Exception as problem:
            if type(problem).__module__ != "vpnshop_preflight" or type(problem).__name__ != "Invalid":
                raise
            self.unavailable(label, str(problem), error=True)
        return None

    def unavailable(self, label, reason, *, error=False):
        self.record(label, ("ERROR: " if error else "NOT CHECKED: ") + reason)
        if error:
            self.fail(label)
        else:
            self.note("Not checked", label)

    def summary(self, *, doctor):
        if not self.rich:
            return
        report_section("Diagnostic summary")
        safe_line("Scope", "local Doctor checks" if doctor else "local Status snapshot; use Doctor for deeper checks")
        # The original result/exit code describes failed checks, not whether
        # warnings, intentionally unavailable or remote checks have passed.
        outcome = ("Requires attention" if not self.good else
                   "No failed checks; review observations" if self.findings["Attention"] else
                   "No failed checks; some checks not performed" if self.findings["Not checked"] else "No failed checks")
        safe_line("Outcome", outcome)
        for kind, labels in self.findings.items():
            # A check can acquire multiple observations; a failure takes
            # precedence over attention, while a partial check stays visible.
            if kind == "Attention":
                labels = {label: None for label in labels if label not in self.findings["Failed"]}
            if labels:
                safe_line(f"{kind} ({len(labels)})", " · ".join(labels))
        if self.workloads is not None:
            states = {}
            for _, _, state, oneoff in self.workloads:
                if oneoff.lower() != "true":
                    states[state] = states.get(state, 0) + 1
            safe_line("Container states", " · ".join(f"{count} {state}" for state, count in sorted(states.items(),
                      key=lambda item: (item[0] != "running", item[0]))) or "no regular project containers")
        safe_line("Remote access", "not verified by this command")
        safe_line("Elapsed", f"{int(monotonic() - self.started)}s")
        next_step = None
        if self.pending:
            if self.pending["operation"] == "restore" and self.pending["phase"] == RESTORE_REVIEW:
                next_step = "Review restore reconciliation; follow the restore-finish guidance above."
            else:
                next_step = "Review the pending operation and vpnshop recover guidance before other changes."
        elif not self.good:
            next_step = ("Review the failed records above." if doctor else
                         "Review the failed records above; run vpnshop doctor for deeper local checks.")
        elif self.findings["Attention"]:
            next_step = "Review the attention records above before making changes."
        elif self.findings["Not checked"]:
            next_step = "Verify outstanding items and remote access from the intended client."
        report_recommendations(self.findings["Attention"], next_step, include_findings=False)

    def review(self):
        # No fixes, no repeat probes, even when selecting the same finding.
        rows = [(kind, label) for kind, labels in self.findings.items() for label in labels
                if kind != "Attention" or label not in self.findings["Failed"]]
        ui = TerminalUI()
        counts = tuple(sum(kind == k for kind, _ in rows) for k in self.findings)
        meta = (f"{counts[0]} failed · {counts[1]} attention · {counts[2]} not checked",
                "Snapshot only; no changes are applied.")
        if not rows:
            safe_line("Doctor review", "No indexed findings. Remote access remains unverified.")
            return
        def detail(kind, label):
            report_section("Finding detail")
            safe_line("Finding", terminal_text(label))
            safe_line("Category", kind)
            evidence, guidance = diagnostic_guidance(kind, label)
            safe_line("Observed", self.evidence.get(label, evidence))
            safe_line("Next step", guidance)
        if not (sys.stdin.isatty() and sys.stdout.isatty()):
            for kind, label in rows:
                detail(kind, label)
            return
        choices = [MenuEntry(str(i), label, self.evidence.get(label, diagnostic_guidance(kind, label)[0]),
                             kind, kind) for i, (kind, label) in enumerate(rows, 1)]
        choices.append(MenuEntry("q", "Back", "Keep the original diagnostic transcript", "Navigation"))
        selected = None
        while True:
            key = ui.choose("Doctor findings", meta, choices, "Read only · select a finding to inspect",
                            tty_read, "Finding number · q back: ", default=selected, escape="q").strip().lower()
            if key == "q":
                return
            if key not in {c.key for c in choices}:
                safe_line("Input", "Choose a listed finding.")
                continue
            selected = key
            detail(*rows[int(key)-1])
            if tty_read("Enter to review findings · q back: ").strip().lower() == "q":
                return


def diagnostic_guidance(kind, label):
    if label == ADMIN_2FA_FINDING:
        return ("Public administrative access; ADMIN_2FA_POLICY=disabled.",
                "Review ADMIN_2FA_POLICY=required and sudo vpnshop config diff; review access before applying.")
    if label == "Editable draft":
        return ("Editable configuration differs from the applied revision.",
                "Run sudo vpnshop config diff to inspect the draft. Do not apply until reviewed.")
    if label == "Pending":
        return ("An operation journal is present.", "Read the pending operation above and follow recovery guidance before changes.")
    if label.startswith("Tool "):
        return ("Required diagnostic utility is unavailable.", "Check whether the named utility is installed; rerun Doctor after correction.")
    if label.endswith("external access") or label == "External access":
        return ("External access was not tested.", "Verify access from the intended remote client or proxy.")
    if kind == "Not checked":
        return ("The check did not establish a result.",
                "Review prerequisites in the transcript. For external access, verify from the intended client.")
    if label.startswith("Container "):
        return ("Container state or health needs review.", "Review the container record and relevant service logs; do not restart blindly.")
    if label in {"PostgreSQL migrations", "PostgreSQL server"}:
        return ("Database check needs investigation.", "Review database connectivity and recorded migration history. Do not update or restore blindly.")
    if label.endswith((" served TLS", " file")):
        return ("Certificate check needs review.", "Review the intended certificate, expiry and listener mapping; keep approved material for recovery.")
    if label.endswith((" listener", " interface")):
        return ("Local listener or interface check needs review.", "Verify the configured bind address, port and host interface before restarting services.")
    if label == "Running configuration":
        return ("Running services differ from the rendered configuration.", "Run sudo vpnshop config diff and inspect existing applied configuration before reconciliation.")
    return ("See the matching record in the original transcript.",
            "Review the observed evidence above before changing configuration or services.")


def check_tcp_listener(ip, port):
    try:
        with socket.create_connection((tcp_address(ip).strip("[]"), int(port)), timeout=4):
            pass
    except TimeoutError:
        raise ReleaseError("connection timed out from this host") from None
    except OSError:
        raise ReleaseError("unreachable from this host") from None


def container_health(identity):
    result = call(["docker", "inspect", "--type", "container", "--format",
                   "{{if .State.Health}}{{.State.Health.Status}}{{end}}", identity], timeout=15).stdout.decode().strip()
    demand(result in {"", "starting", "healthy", "unhealthy"}, "Docker reported unknown health state")
    demand(result != "unhealthy", "healthcheck is failing")
    return result or "NOT APPLICABLE: no healthcheck"


def probe_container_readiness(identity, name):
    routes = {"public-api": "3000/api/ready", "admin-api": "3001/ready", "worker": "3002/ready",
              "billing": "3003/ready", "notifications": "3004/ready"}
    demand(matches(CONTAINER_ID, identity), "Invalid readiness container identity")
    url = "http://127.0.0.1:" + routes[name]
    # Report only the response status, never its body, headers or error contents.
    program = (
        "fetch(process.argv[1], {signal: AbortSignal.timeout(3500), redirect:'manual'})"
        ".then(r=>process.stdout.write(String(r.status),()=>process.exit(0)))"
        ".catch(()=>process.stdout.write('unreachable',()=>process.exit(0)))"
    )
    result = call(["docker", "exec", identity, "node", "-e", program, url], timeout=12, check=False)
    if result.returncode != 0:
        raise docker_failure(result, "app-readiness", (name,))
    status = result.stdout.strip()
    if status == b"200":
        return
    if status == b"unreachable":
        raise ReadinessPending("app-readiness", name, "internal readiness endpoint unreachable")
    if status in TEMPORARY_READINESS_HTTP:
        raise ReadinessPending("app-readiness", name, "internal readiness HTTP " + status.decode())
    detail = "HTTP " + status.decode() if re.fullmatch(rb"[1-5][0-9]{2}", status) else "invalid status"
    raise OperationError("app-readiness", name, "READINESS_FAILED", "internal readiness " + detail)


def certificate_expiry(path):
    valid = call(["openssl", "x509", "-in", str(path), "-noout", "-checkend", "0"], check=False, timeout=10)
    demand(valid.returncode == 0, "missing, malformed or expired")
    fresh = call(["openssl", "x509", "-in", str(path), "-noout", "-checkend", str(14 * 86400)], check=False, timeout=10)
    return "valid" if fresh.returncode == 0 else "WARNING: expires within 14 days"


class Runtime:
    def __init__(self, deployment, release, *, allow_pull=False, read_only=False, revision=None, draft=False,
                 validate_mounts=True, startup_feedback=False, recorded_config=False):
        def step(label):
            return progress(label, operation="Up") if startup_feedback else nullcontext()

        with step("Validate configuration and Docker environment"):
            self.release, self.role, self.secrets = release, deployment.role, deployment.secrets
            self.project = deployment.project
            self.values, self.history, self.metadata = manifest(release)
            api = module(release / "scripts/preflight.py")
            self.api = api
            selected = None if draft else revision or deployment.config_state()["active"]
            settings, resources = deployment.config_paths(selected)
            private_regular(settings)
            recorded = recorded_config or (selected and revision is None)
            design = getattr(api, "design_recorded", api.design) if recorded else api.design
            self.settings, files, self.flags = design(deployment.role, api.read_settings(settings), deployment.secrets)
            path = deployment.monitoring_path(release, create=not read_only)
            self.command, self.env, self.config = api.compose(
                self.settings, deployment.role, files, deployment.secrets, self.values,
                self.project, False, project_dir=deployment.root, monitoring_dir=path, resources_path=resources,
            )
            api.hardened(self.config, False)
            api.validate_topology(self.config, deployment.role, self.settings, self.flags, files)
        with step("Check required secret files"):
            if validate_mounts:
                api.verify_secrets(self.config, deployment.role, self.settings, self.flags, deployment.secrets, None)
            self.services = self.config["services"]
            active_revision = deployment.config_state()["active"]
            if active_revision and revision is None and not draft and validate_mounts:
                deployment.verify_config_material(active_revision, self, require_complete=False)
        if allow_pull:
            if startup_feedback:
                self.ensure_images(show_progress=True, operation="Up")
            else:
                self.ensure_images()
        if not read_only:
            with step("Verify secret ownership"):
                self.validate_owners()

    def validate_owners(self):
        owner = self.api.host_ownership(self.values["EDGE_IMAGE"], self.env)
        self.api.verify_secrets(self.config, self.role, self.settings, self.flags, self.secrets, owner)

    def check_owners_read_only(self):
        options = call(["docker", "info", "--format", "{{json .SecurityOptions}}"]).stdout.decode()
        if "rootless" in options or "userns" in options:
            return "NOT CHECKED: namespace mapping is verified at deployment time"
        self.validate_owners()
        return "OK"

    def ensure_images(self, *, show_progress=False, operation="Update"):
        definitions = self.config["services"]
        references = sorted({item["image"] for item in definitions.values()})

        def cached(reference):
            return call(["docker", "image", "inspect", reference], check=False).returncode == 0

        startup = operation == "Up"
        cached_count = pulled_count = 0
        total = len(references)
        rich_progress = show_progress and TerminalUI().rich()

        last_image_progress = None

        def image_progress():
            nonlocal last_image_progress
            counts = cached_count, pulled_count
            if rich_progress and counts != last_image_progress:
                safe_line("Image progress", f"{cached_count + pulled_count}/{total} available · {cached_count} cached · {pulled_count} pulled")
                last_image_progress = counts
        if startup:
            with progress("Check required images", operation=operation):
                original_count = len(references)
                references = [reference for reference in references if not cached(reference)]
                cached_count = original_count - len(references)
            if not references:
                safe_line(operation, "Pull images · SKIPPED (all required images already present)")
            image_progress()
        for index, reference in enumerate(references, 1):
            associated = tuple(name for name in sorted(definitions) if definitions[name]["image"] == reference)
            position = f"{index}/{len(references)}"
            if not startup and cached(reference):
                cached_count += 1
                if show_progress:
                    safe_line(operation, f"Image {position} already present · {', '.join(associated)}")
                continue
            label = f"Pull image {position} · {', '.join(associated)}"
            pulling = progress(label, operation=operation) if show_progress else nullcontext()
            try:
                with pulling:
                    call(["docker", "pull", reference], timeout=900, stage="pull", services=associated)
                pulled_count += 1
                image_progress()
            except OperationError as failure:
                raise OperationError("pull", ", ".join(associated), failure.code, str(failure).partition(": ")[2]) from None
        image_progress()
        return {"cached": cached_count, "pulled": pulled_count}

    def compose(self, *args, timeout=180, input=None, stdin=None, stdout=subprocess.PIPE, check=True, stage=None, services=()):
        return call(self.command + list(args), env=self.env, timeout=timeout, input=input, stdin=stdin,
                    stdout=stdout, check=check, stage=stage, services=services)

    def sql(self, sql, database="vpnshop", *, exec_args=(), timeout=180):
        return self.compose("exec", "-T", *exec_args, "db", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
                            "-U", "postgres", "-d", database, input=sql.encode(), timeout=timeout).stdout.decode().strip()

    def inventory(self, database="vpnshop"):
        table, count, size, pg = self.sql(
            "SELECT to_regclass('public._prisma_migrations') IS NOT NULL, "
            "(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema'),"
            "pg_database_size(current_database()),current_setting('server_version_num');",
            database,
        ).split("|")
        demand(int(pg) // 10000 == POSTGRES_MAJOR, "Unsupported PostgreSQL major version")
        if table == "f":
            demand(count == "0", "Database is initialized without a tracked Prisma migration history")
            return {}, int(size), int(pg)
        rows = json.loads(self.sql(
            """SELECT coalesce(json_agg(json_build_array(migration_name,checksum,finished_at IS NOT NULL,
               rolled_back_at IS NOT NULL) ORDER BY migration_name,started_at), '[]'::json)
               FROM public._prisma_migrations;""", database,
        ))
        history = {}
        for name, digest, completed, rolled_back in rows:
            if rolled_back:
                continue
            demand(completed and name not in history and matches(HEX, digest),
                   "PostgreSQL contains a failed or ambiguous migration. Inspect the database before continuing.")
            history[name] = digest
        demand(history or count == "1", "PostgreSQL contains objects without a completed migration history")
        return history, int(size), int(pg)

    def migrate(self):
        actual = self.inventory()[0]
        migration_delta(actual, self.history)
        if actual != self.history:
            self.compose("run", "-T", "--rm", "--no-deps", "--pull", "never", "migrator", timeout=900, stage="migrate", services=("migrator",))
            demand(self.inventory()[0] == self.history, "Migrator completed without the expected PostgreSQL history")

    def reconcile_monitor_view(self):
        # Prisma history does not cover this aggregate. Use the selected bundle
        # even on rollback to a release predating this CLI. Never replay ACLs.
        grants = (self.release / "db/grants.sql").read_text()
        queries = re.findall(
            r"^CREATE OR REPLACE VIEW mzt_operational_metrics WITH \(security_barrier=true\) AS\s+(SELECT\s+[^;]+);",
            grants, re.MULTILINE)
        demand(len(queries) == 1 and "\\" not in queries[0] and "$monitor$" not in queries[0],
               "Missing or ambiguous monitoring view in release")
        query, = queries
        # Compare PostgreSQL's canonical definitions, independent of formatting.
        # CREATE OR REPLACE preserves owner, dependencies, identity and privileges.
        result = self.sql(f"""BEGIN;
SET LOCAL ROLE mzt_migrator;
SET LOCAL search_path = pg_catalog, public, pg_temp;
SET LOCAL lock_timeout = '5s';
CREATE TEMP VIEW expected_monitor AS {query};
DO $monitor$
DECLARE
  expected text := pg_get_viewdef('pg_temp.expected_monitor'::regclass);
  actual regclass := 'public.mzt_operational_metrics'::regclass;
BEGIN
  IF pg_get_viewdef(actual) IS DISTINCT FROM expected THEN
    CREATE OR REPLACE VIEW public.mzt_operational_metrics WITH (security_barrier=true) AS {query};
  END IF;
  IF pg_get_viewdef(actual) IS DISTINCT FROM expected
     OR NOT EXISTS (SELECT FROM pg_class WHERE oid=actual AND relowner=current_user::regrole
       AND 'security_barrier=true'=ANY(reloptions))
     OR NOT has_table_privilege('mzt_monitor', actual, 'SELECT') THEN
    RAISE EXCEPTION 'Monitoring view verification failed';
  END IF;
END $monitor$;
COMMIT;
SELECT 'verified';""")
        demand(result == "verified", "Monitoring view verification failed")

    def resolve_billing(self, *, refresh=False):
        billing = self.services.get("billing", {})
        if billing.get("profiles") != ["monitoring"]:
            return "legacy" if billing else "not-applicable"
        if refresh or not hasattr(self, "_billing_state"):
            # Absence is only evidence while this release admits no provider.
            # Keep the guarded process if any financial history or retained
            # database exists. A terminal status says nothing about late events.
            state = "unknown"
            if (billing.get("environment", {}).get("BILLING_MODE") == "disabled"
                    and self.services["public-api"]["environment"].get("PAYMENTS_ENABLED") == "false"):
                try:
                    evidence = self.sql("""
                        BEGIN READ ONLY;
                        SET LOCAL statement_timeout = '2s';
                        SELECT CASE
                            WHEN EXISTS (SELECT FROM pg_database WHERE starts_with(datname, 'mzt_retained_'))
                                OR EXISTS (SELECT FROM public."MerchantAccount")
                                OR EXISTS (SELECT FROM public."Payment")
                                OR EXISTS (SELECT FROM public."WebhookEvent")
                                OR EXISTS (SELECT FROM public."PaymentTransaction")
                                OR EXISTS (SELECT FROM public."PaymentCase")
                                OR EXISTS (SELECT FROM public."RefundIntent")
                                OR EXISTS (SELECT FROM public."RefundDecision")
                                OR EXISTS (SELECT FROM public."DisputeEvidence")
                                OR EXISTS (SELECT FROM public."ReversalWork")
                                OR EXISTS (SELECT FROM mzt_finance.scope)
                                OR EXISTS (SELECT FROM mzt_finance.task)
                                OR EXISTS (SELECT FROM mzt_finance.flight)
                                OR EXISTS (SELECT FROM mzt_finance.progress)
                                OR EXISTS (SELECT FROM public."Order")
                            THEN 'retained'
                            ELSE 'empty'
                        END;
                        COMMIT;
                        """, timeout=8)
                    if evidence in {"retained", "empty"}:
                        state = evidence
                except (ReleaseError, OSError, ValueError, subprocess.TimeoutExpired):
                    pass
            self._billing_state = state
            if state == "empty":
                self.env["V2_BILLING_PROFILE"] = "billing-dormant"
            else:
                self.env.pop("V2_BILLING_PROFILE", None)
        return self._billing_state

    def active(self):
        dormant = self.resolve_billing() == "empty"
        return [name for name, definition in self.services.items()
                if not (dormant and name == "billing")
                and (not definition.get("profiles") or ACTIVE_PROFILES.intersection(definition["profiles"]))]

    def project_containers(self):
        return project_containers(self.project, self.env)

    def inactive_containers(self):
        expected = set(self.active())
        return [row for row in self.project_containers() if row[3].lower() == "false" and row[1] not in expected]

    def unexpected_live(self):
        return [(container, service) for container, service, state, _ in self.inactive_containers()
                if state in LIVE_CONTAINER_STATES]

    def stop_containers(self, containers):
        if containers:
            call(["docker", "stop", "--time", "120", *containers], env=self.env, timeout=180)

    def remove_containers(self, workloads):
        self.stop_containers([row[0] for row in workloads if row[2] in LIVE_CONTAINER_STATES])
        if workloads:
            call(["docker", "rm", *(row[0] for row in workloads)], env=self.env)

    def quarantine_restore(self):
        # Removing containers, without -v, also prevents daemon restart policies
        # from bringing any ingress or writers back while the journal is pending.
        self.remove_containers([row for row in self.project_containers() if row[1] != "db"])
        demand(all(row[1] == "db" for row in self.project_containers()), "Restore quarantine is incomplete")

    def reconcile_inactive(self):
        self.remove_containers(self.inactive_containers())
        demand(not self.inactive_containers(), "Inactive Compose services are still present")

    def start(self, *services):
        if not services:
            self.resolve_billing(refresh=True)
            self.reconcile_inactive()
        converge = ("--remove-orphans",) if not services else ()
        self.compose("up", "-d", "--pull", "never", "--wait", "--wait-timeout", "150",
                     *converge, *services, timeout=260, stage="start", services=services or self.active())

    def config_material(self):
        return {name: digest_file(Path(value["file"])) for name, value in self.config.get("secrets", {}).items()}

    def service_hashes(self):
        output = self.compose("--profile", "*", "config", "--hash", "*").stdout.decode()
        result = dict(line.split() for line in output.splitlines() if line)
        demand(all(matches(HEX, result.get(name, "")) for name in self.active()),
               "Compose did not report every active service hash")
        return {name: result[name] for name in self.active()}

    def drift(self, *, accept_stopped=False):
        containers = self.containers()
        expected = self.service_hashes()
        changed = {}
        for name, digest in expected.items():
            item = containers.get(name, {})
            identity = item.get("ID") or ""
            label = ""
            if identity:
                demand(matches(CONTAINER_ID, identity), "Invalid Docker container ID")
                label = call(["docker", "inspect", "--type", "container", "--format",
                              '{{index .Config.Labels "com.docker.compose.config-hash"}}', identity],
                             env=self.env, check=False).stdout.decode().strip()
            if (label != digest or not accept_stopped and (item.get("State") != "running" or item.get("Health") not in ("", "healthy"))
                    or item.get("Image") != self.services[name]["image"]):
                changed[name] = identity
        return changed

    def listeners(self, services):
        return {name: [(ipaddress.ip_address(port["host_ip"]), int(port["published"]))
                       for port in self.services.get(name, {}).get("ports", [])] for name in services}

    def listener_collisions(self, proposed, former):
        system = self.local_listeners()
        foreign = set()
        ids = call(["docker", "ps", "-q"], env=self.env, timeout=20).stdout.decode().split()
        demand(all(matches(CONTAINER_ID, cid) for cid in ids), "Invalid Docker container ID")
        published = call(["docker", "inspect", "--format",
                          '{{index .Config.Labels "com.docker.compose.project"}}|'
                          '{{index .Config.Labels "com.docker.compose.service"}}|{{json .NetworkSettings.Ports}}',
                          *ids], env=self.env, timeout=20).stdout.decode() if ids else ""
        owned = {}
        for row in published.splitlines():
            project, service, mapping = row.split("|", 2)
            ports = [(ipaddress.ip_address(p["HostIp"] or "0.0.0.0"), int(p["HostPort"]))
                     for port, bindings in (json.loads(mapping) or {}).items() if port.endswith("/tcp")
                     for p in bindings or []]
            if project == self.project and service in proposed:
                owned.setdefault(service, []).extend(ports)
            else:
                foreign.update(ports)
        replaceable = {port for name, ports in owned.items() for port in ports if port in former.get(name, ())}
        reserved = foreign | (set(system or ()) - replaceable)
        conflicts = [(service, ip, port) for service, ports in proposed.items() for ip, port in ports
                     if any(listeners_overlap((ip, port), occupied) for occupied in reserved)]
        return conflicts, replaceable, system is not None

    def check_new_listeners(self, services, current):
        proposed = self.listeners(services)
        if not any(proposed.values()):
            return
        conflicts, replaceable, checked_system = self.listener_collisions(proposed, current.listeners(services))
        if not checked_system:
            safe_line("System listeners", "NOT CHECKED: ss unavailable; Docker will verify the bind")
        for service, ip, port in conflicts:
            raise ReleaseError(f"New listener conflicts with an occupied port: {service} {ip}:{port}")
        for service, ports in proposed.items():
            for ip, port in ports:
                released = any(listeners_overlap((ip, port), old) for old in replaceable)
                try:
                    family = socket.AF_INET if ip.version == 4 else socket.AF_INET6
                    with socket.socket(family, socket.SOCK_STREAM) as probe:
                        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                        if family == socket.AF_INET6:
                            probe.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
                        probe.bind((str(ip), 0 if released else port))
                except OSError:
                    raise ReleaseError(f"New listener cannot bind on this host: {service} {ip}:{port}") from None

    def converge_config(self, services, material_before):
        self.resolve_billing(refresh=True)
        self.reconcile_inactive()
        drift = self.drift()
        current = self.containers()
        force = {name for name, before in material_before.items() if name in self.active()
                 and (current.get(name, {}).get("ID") or "") == before}
        active = set(self.active())
        affected = (set(services) | drift.keys()) & active
        # Compose already recreates containers whose settings differ. Force only bindings
        # with changed file contents; an interrupted operation will see a new container ID.
        for selected, mode in ((affected - force, ()), (force, ("--force-recreate",))):
            if selected:
                names = tuple(sorted(selected))
                self.compose("up", "-d", "--no-deps", "--pull", "never", "--wait", "--wait-timeout", "150",
                             *mode, *names, timeout=260, stage="config-apply", services=names)
        if "db" in affected:
            self.verify_live(wait_for_database=True)
        else:
            self.verify_live()
        demand(not self.drift(), "Applied Compose configuration differs from running workloads")

    def stop_writers(self):
        names = [name for name in APP_WRITERS if name in self.services]
        if names:
            call(self.command + ["--profile", "*", "stop", "--timeout", "120", *names], env=self.env, timeout=180)

    def verify_live(self, *, wait_for_database=False):
        if not wait_for_database:
            return self.verify_live_once()
        # Compose waits for the recreated database, not for the already running
        # applications to reconnect. A cached healthy label is not fresh evidence.
        deadline = monotonic() + DATABASE_RECOVERY_SECONDS
        token = READINESS_DEADLINE.set(deadline)
        announced = False
        try:
            while True:
                remaining_readiness()
                try:
                    self.verify_live_once(fresh_apps=True)
                    # Never accept a successful final probe after the deadline.
                    remaining_readiness()
                    return
                except ReadinessPending as failure:
                    remaining = deadline - monotonic()
                    if remaining > 0:
                        if not announced:
                            safe_line("Readiness", f"Waiting for application recovery: {failure}")
                            announced = True
                        sleep(min(READINESS_RETRY_SECONDS, remaining))
                    if monotonic() >= deadline:
                        raise OperationError(failure.stage, failure.service, "READINESS_TIMEOUT",
                                             f"{failure.detail}; database recovery window expired") from None
        finally:
            READINESS_DEADLINE.reset(token)

    def verify_live_once(self, *, fresh_apps=False):
        demand(not self.unexpected_live(), "Inactive Compose services are still running")
        actual = self.containers()
        active = self.active()
        for service in active:
            item = actual.get(service, {})
            demand(item.get("State") == "running" and item.get("Image") == self.services[service]["image"],
                   f"Service is not ready on its expected image: {service}")
            health = item.get("Health")
            if fresh_apps and health in ("starting", "unhealthy"):
                raise ReadinessPending("container-readiness", service, "Docker health is " + health)
            demand(health in ("", "healthy"), f"Service is not ready on its expected image: {service}")
        if fresh_apps:
            for service in APP_WRITERS:
                if service in active:
                    probe_container_readiness(actual[service].get("ID", ""), service)
        for service in ("public-edge", "admin-edge"):
            if service in self.services:
                self.https_health(service)
        self.verify_served_tls()

    def ingress_endpoint(self, service):
        prefix, host, cert = {
            "public-edge": ("PUBLIC", "PUBLIC_HOST", "public_cert"),
            "admin-edge": ("ADMIN", "ADMIN_HOSTNAME", "admin_cert"),
            "core-gateway": (None, "CORE_API_HOST", "core_gw_cert"),
        }[service]
        port = self.services[service]["ports"][0]
        mode = self.settings.get(prefix + "_INGRESS_MODE", "direct") if prefix else "public-link"
        return port["host_ip"], port["published"], self.settings[host], mode, cert

    def verify_listener(self, service):
        address, port, host, mode, cert = self.ingress_endpoint(service)
        if mode != "external-http":
            served_certificate(address, port, host, self.config["secrets"][cert]["file"])
            return
        # Check the published listener from outside Compose, independently of its upstreams.
        self.https_health(service, check_internal=False)

    def verify_served_tls(self):
        for service in ("public-edge", "admin-edge", "core-gateway"):
            if service in self.services and self.ingress_endpoint(service)[3] != "external-http":
                self.verify_listener(service)

    def internal_ingress(self, service):
        for route in ("/", "/api/ready") if service == "public-edge" else ("/",):
            result = self.compose("exec", "-T", service, "wget", "-S", "-T", "10", "-O", "/dev/null",
                                  "http://127.0.0.1:8082" + route, timeout=20, check=False)
            # BusyBox wget uses exit 1 for both HTTP 403 and 503. Parse only the
            # numeric response status, never print the captured headers or body.
            statuses = set(re.findall(rb"(?m)^[ \t]*(?:wget: server returned error: )?HTTP/1\.[01] ([1-5][0-9]{2})(?:[ \t\r]|$)",
                                      result.stderr))
            if result.returncode == 0 and statuses == {b"200"}:
                continue
            status = next(iter(statuses)) if len(statuses) == 1 else None
            detail = f"{route}: HTTP {status.decode()}" if status else f"{route}: no unambiguous HTTP status (exit {result.returncode})"
            if status in TEMPORARY_READINESS_HTTP:
                raise ReadinessPending("ingress-probe", service, detail)
            raise OperationError("ingress-probe", service, "READINESS_FAILED", detail)

    def https_health(self, service, *, product=False, check_internal=True):
        definition = self.services[service]
        receiving = definition["ports"][0]
        address = tcp_address(receiving["host_ip"])
        published = receiving["published"]
        public = service == "public-edge"
        host = self.settings["PUBLIC_HOST" if public else "ADMIN_HOSTNAME"]
        scope = "PUBLIC" if public else "ADMIN"
        mode = self.settings.get(scope + "_INGRESS_MODE", "direct")
        external = mode != "direct"
        scheme = "http" if mode == "external-http" else "https"
        if external and product:
            return False
        tls = [] if scheme == "http" else ["--cacert", self.config["secrets"][scope.lower() + "_cert"]["file"]]
        headers = ["-H", "Host: " + self.settings[f"V2_{scope}_INGRESS_AUTHORITY"]] if external else []
        routes = ("/",) if external else ("/api/config",) if product else ("/", "/api/ready")
        for route in routes:
            result = call(["curl", "--silent", "--show-error", "--noproxy", "*", "--max-time", "10",
                           "--output", "/dev/null", "--write-out", "%{http_code}", *tls,
                           "--resolve", f"{host}:{published}:{address}", *headers,
                           f"{scheme}://{host}:{published}{route}"], check=False)
            # The host probe carries no client proof and must never pass an External listener.
            permitted = {b"403"} if external else {b"200"} if public else {b"200", b"403"}
            if not external and result.returncode == 0 and result.stdout in TEMPORARY_READINESS_HTTP:
                raise ReadinessPending("ingress-probe", service, f"{route}: HTTP {result.stdout.decode()}")
            status = result.stdout.decode() if re.fullmatch(rb"[1-5][0-9]{2}", result.stdout) else "unavailable"
            demand(result.returncode == 0 and result.stdout in permitted,
                   f"{scheme.upper()} readiness probe failed: {service}{route} (HTTP {status}, curl exit {result.returncode})")
        if external and check_internal:
            self.internal_ingress(service)
        return result.stdout == b"200"

    def containers(self):
        raw = self.compose("ps", "--all", "--format", "json").stdout.decode()
        stripped = raw.lstrip()
        if stripped.startswith("["):
            entries = json.loads(raw)
        else:
            entries = [json.loads(line) for line in raw.splitlines() if line.strip()]
        return {entry["Service"]: entry for entry in entries if "-run-" not in entry["Name"]}

    def check_attachments(self, containers):
        checked = 0
        active = self.active()
        for service in active:
            item = containers.get(service, {})
            if item.get("State") != "running":
                continue
            identity = item.get("ID", "")
            demand(matches(CONTAINER_ID, identity), "Invalid Docker container identity")
            expected = {self.config["networks"][network]["name"] for network in self.services[service].get("networks", {})}
            result = call(["docker", "inspect", "--type", "container", "--format",
                           "{{json .NetworkSettings.Networks}}", identity], env=self.env, timeout=15)
            actual = json.loads(result.stdout)
            demand(isinstance(actual, dict), f"{service} returned invalid Docker network attachments")
            demand(actual.keys() == expected, f"{service} network attachments differ from Compose")
            checked += 1
        if not checked:
            return "NOT CHECKED: no running services"
        return f"OK: checked {checked}/{len(active)} active services (running only)"

    @staticmethod
    def local_listeners():
        if not shutil.which("ss"):
            return None
        output = call(["ss", "-H", "-ltn"], check=False)
        if output.returncode:
            return None
        listeners = []
        for row in output.stdout.decode().splitlines():
            words = row.split()
            if len(words) < 5:
                continue
            host, delimiter, port = words[3].rpartition(":")
            if delimiter and port.isdecimal():
                if host == "*":
                    listeners.extend((ipaddress.ip_address(addr), int(port)) for addr in ("0.0.0.0", "::"))
                else:
                    listeners.append((ipaddress.ip_address(host.strip("[]").split("%", 1)[0]), int(port)))
        return listeners

    def logical_service(self):
        demand("logical-local" in self.services, "Enable MZT_ENABLE_LOCAL_BACKUP and provision its required secrets")
        return "logical-local"

    def decrypt(self, source, target=None):
        command = self.command + ["run", "-T", "--rm", "--no-deps", "--pull", "never",
                                  self.logical_service()]
        with source.open("rb") as encrypted:
            if target is None:
                call(command + ["verify"], stdin=encrypted, env=self.env, timeout=900, stdout=subprocess.DEVNULL)
                return
            with subprocess.Popen(command + ["decrypt"], stdin=encrypted, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, env=self.env) as decoded:
                try:
                    self.compose("exec", "-T", "db", "pg_restore", "-U", "postgres", "--role=mzt_migrator",
                                 "--exit-on-error", "--single-transaction", "--no-owner", "--no-acl", "-d", target,
                                 stdin=decoded.stdout, timeout=1800)
                    decoded.stdout.close()
                    demand(decoded.wait(timeout=30) == 0, "Backup decryption failed")
                finally:
                    if decoded.poll() is None:
                        decoded.kill()


def release_preview_details(current, candidate, tag, former, role, schema_changes, database_change):
    """Derived from the verified candidate and already rendered Compose models."""
    report_section("Release impact")
    safe_line("Preview scope", f"{role.upper()} · {former} → {tag}; no deployment attempted")
    safe_line("Database impact", ("not applicable to Edge" if role == "edge" else
                                 "writer drain and verified backup required" if schema_changes or database_change else
                                 "no database image or migration change in this transition"))
    safe_line("Downtime", "not estimated; Compose reconciliation and readiness may interrupt access")
    safe_line("Restart counts", "not predicted by manifest or rendered service differences")
    for name in sorted(current.services.keys() | candidate.services.keys()):
        before, after = current.services.get(name), candidate.services.get(name)
        if before is None:
            change = "added to rendered configuration"
        elif after is None:
            change = "removed from rendered configuration"
        elif before.get("image") != after.get("image"):
            change = "image reference changed"
        elif before != after:
            change = "other rendered service configuration differs"
        else:
            change = "same rendered service configuration"
        safe_line("Service " + terminal_text(name), change)
    safe_line("Verification", "review release notes and existing confirmations; live readiness not tested")
    return [(name, terminal_text(current.values[key]), terminal_text(candidate.values[key]))
            for name, key in IMAGE_KEYS.items()]


def review_release_preview(snapshot):
    """Browse verified manifest references after the planning lock is released."""
    if not snapshot:
        return
    ui = TerminalUI()
    def detail(row):
        name, before, after = row
        safe_line("Component", name)
        safe_line("Current image", before)
        safe_line("Candidate image", after)
        safe_line("Manifest difference", "none" if before == after else "changed reference")
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        for row in snapshot:
            detail(row)
        return
    choices = [MenuEntry(str(i), name, "Same reference" if before == after else "Changed reference", "Manifest images")
               for i, (name, before, after) in enumerate(snapshot, 1)]
    choices.append(MenuEntry("q", "Back", "Return to the shell without applying", "Navigation"))
    selected = None
    while True:
        key = ui.choose("Release preview", ("Verified planning snapshot · no deployment attempted",
                                           "Image references do not predict container restarts."), choices,
                        "Read only · select a component to inspect its references", tty_read,
                        "Select image · q back: ", default=selected, escape="q").strip().lower()
        if key == "q":
            return
        if key in {choice.key for choice in choices}:
            selected = key
            detail(snapshot[int(key)-1])
            if tty_read("Enter to return · q back: ").strip().lower() == "q":
                return
        else:
            safe_line("Input", "Choose a listed component.")


def migration_delta(actual, expected):
    demand(all(expected.get(name) == digest for name, digest in actual.items()) and
           sorted(expected)[:len(actual)] == sorted(actual),
           "PostgreSQL migration checksums or order are incompatible with this release")
    return sorted(expected.keys() - actual.keys())


HISTORY_BYTES = 1024 * 1024
HISTORY_LIMIT = 100
HISTORY_GROUPS = {
    "release": {"install", "update", "rollback", "recover", "cancel-update", "cancel-rollback"},
    "backup": {"backup", "restore", "restore-finish", "cancel-restore"},
    "config": {"config-apply", "config-rollback", "cancel-config-apply", "cancel-config-rollback"},
    "services": {"up", "down", "restart"},
}


def history_group(operation):
    return next((group for group, operations in HISTORY_GROUPS.items() if operation in operations), "other")


def read_operation_history(path):
    """Read a bounded snapshot of the existing private append-only journal.
    No raw JSON, secrets, unrecognized fields or unbounded reads reach the UI.
    """
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        return [], 0, False
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        demand(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid() and not info.st_mode & 0o077,
               "Operation history must be private, regular and owned by the operator")
        start = max(0, info.st_size - HISTORY_BYTES)
        stream.seek(start)
        raw = stream.read(min(info.st_size, HISTORY_BYTES))
    lines = raw.splitlines()
    if start and lines:
        lines.pop(0)  # may be partial; don't parse a truncated earlier entry
    rows, skipped = [], 0
    if raw and not raw.endswith(b"\n") and lines:
        lines.pop()
        skipped += 1  # concurrently appended or interrupted last record
    def field(event, key, pattern):
        value = event.get(key)
        return value if isinstance(value, str) and re.fullmatch(pattern, value) else None
    for line in reversed(lines):
        try:
            event = json.loads(line)
            if not isinstance(event, dict):
                raise ValueError
            at = field(event, "at", r"[0-9T: .+Z-]{10,40}")
            operation = field(event, "operation", r"[a-z][a-z0-9-]{0,63}")
            result = field(event, "result", r"[a-z][a-z0-9-]{0,31}")
            if not (at and operation and result):
                raise ValueError
            row = {"at": at, "operation": operation, "result": result}
            for key, pattern in (("from", r"v[0-9]+\.[0-9]+\.[0-9]+"),
                                 ("to", r"v[0-9]+\.[0-9]+\.[0-9]+"),
                                 ("backup", BACKUP_ID), ("stage", r"[A-Za-z0-9_. -]{1,80}"),
                                 ("service", r"[a-z][a-z0-9-]{0,63}"),
                                 ("reason", r"[A-Za-z0-9_.-]{1,100}"),
                                 ("configFrom", CONFIG_REVISION), ("configTo", CONFIG_REVISION)):
                if value := field(event, key, pattern):
                    row[key] = value
            changes = event.get("changed")
            if isinstance(changes, list):
                row["changed"] = ", ".join(value for value in changes[:100] if isinstance(value, str)
                                              and re.fullmatch(r"[a-z][a-z0-9-]{0,63}", value))
            rows.append(row)
        except (ValueError, TypeError, RecursionError):
            skipped += 1
    return rows, skipped, bool(start)


def show_operation_history(rows, skipped, bounded, *, category, limit, interactive):
    ui = TerminalUI()
    def selected(group):
        return [row for row in rows if group == "all" or history_group(row["operation"]) == group]
    def scope(group):
        count = len(selected(group))
        return (f"{min(count, limit)} shown / {count} matching in {'last 1 MiB' if bounded else 'journal'}",
                f"{skipped} incomplete or invalid record(s) skipped · historical results, not live status")
    def detail(row):
        report_section("Operation detail")
        for key, label in (("at", "Recorded UTC"), ("operation", "Operation"), ("result", "Recorded result"),
                           ("from", "From release"), ("to", "To release"), ("backup", "Backup ID"),
                           ("changed", "Recorded components"), ("stage", "Stage"), ("service", "Service"),
                           ("reason", "Recorded code"), ("configFrom", "Previous revision"),
                           ("configTo", "Target revision")):
            if row.get(key):
                safe_line(label, row[key])
        safe_line("Scope", "Historical record; not a current health or rollback guarantee.")
    if not interactive or not (sys.stdin.isatty() and sys.stdout.isatty()):
        safe_line("Operations history", category)
        for item in scope(category):
            safe_line("Journal", item)
        for row in selected(category)[:limit]:
            safe_line("Entry", f"{row['at']} · {row['operation']} · {row['result']}")
            detail(row)
        return
    group = category
    while True:
        visible = selected(group)[:limit]
        choices = [MenuEntry(str(i), f"{r['operation']} · {r['result']}", r["at"], "Records")
                   for i, r in enumerate(visible, 1)]
        choices.extend(MenuEntry(key, title, "", "Filter") for key, title in
                       (("a", "All operations"), ("r", "Release"), ("b", "Backup / restore"),
                        ("c", "Configuration"), ("s", "Services"), ("o", "Other"), ("q", "Back")))
        key = ui.choose("Operations history", scope(group), choices, "Read only · select a record or filter",
                        tty_read, "Select entry or filter · q back: ", escape="q").strip().lower()
        if key == "q":
            return
        groups = {"a": "all", "r": "release", "b": "backup", "c": "config", "s": "services", "o": "other"}
        if key in groups:
            group = groups[key]
        elif key in {str(i) for i in range(1, len(visible)+1)}:
            detail(visible[int(key)-1])
            if tty_read("Enter to return · q back: ").strip().lower() == "q":
                return
        else:
            safe_line("Input", "Choose a listed record or filter.")


class Deployment:
    def __init__(self, root=Path("/opt/vpnshop"), binary=Path("/usr/local/bin/vpnshop")):
        self.root, self.binary = root, binary
        self.state = root / "state"
        self.releases = root / "releases"
        self.secrets = root / "secrets"
        self.backups = root / "backups"
        self.config = root / "config/.env"
        self.resources = self.config.parent / "resources.env"
        self.config_revisions = self.state / "config-revisions"

    @property
    def project(self):
        return f"vpnshop-{self.role}"

    @property
    def role(self):
        selected = private_regular(self.state / "role")
        demand(selected in {"single", "core", "edge"}, "Invalid installed role")
        return selected

    def verify_layout(self):
        for directory in (self.root, self.state, self.releases, self.secrets, self.backups, self.config.parent):
            checked_dir(directory)
        demand(self.secrets.stat().st_mode & 0o777 == 0o700, "Secret directory must have mode 0700")

    @contextmanager
    def lock(self):
        fd = os.open(self.state / "update.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        try:
            demand(stat.S_ISREG(os.fstat(fd).st_mode), "Deployment lock must be a regular file")
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise ReleaseError("Another VPNShop operation holds the deployment lock") from None
            yield
        finally:
            os.close(fd)

    def config_state(self):
        path = self.state / "applied-config"
        if not os.path.lexists(path):
            return {"active": None, "previous": None}
        saved = json.loads(private_regular(path))
        demand(set(saved) == {"active", "previous"} and matches(CONFIG_REVISION, saved["active"])
               and (saved["previous"] is None or matches(CONFIG_REVISION, saved["previous"])),
               "Invalid applied configuration record")
        return saved

    def config_paths(self, revision):
        if revision is None:
            return self.config, self.resources
        demand(matches(CONFIG_REVISION, revision), "Invalid configuration revision")
        folder = checked_dir(self.config_revisions / revision)
        demand(stat.S_IMODE(folder.stat().st_mode) == 0o700, "Configuration revision directory must be private")
        settings, resources = folder / "operator.env", folder / "resources.env"
        private_regular(settings)
        private_regular(resources)
        return settings, resources

    def draft_contents(self):
        operator = private_regular(self.config)
        resources = ""
        if os.path.lexists(self.resources):
            demand(self.resources.is_file() and not self.resources.is_symlink(), "resources.env must be a regular file")
            resources = self.resources.read_text().strip()
        return operator, resources

    def save_draft(self, contents):
        current = self.draft_contents()
        for path, former, candidate in zip((self.config, self.resources), current, contents):
            if candidate != former:
                atomic(path, (candidate.rstrip() + "\n").encode())

    def notify_unapplied_draft(self, revision):
        if revision is None:
            return
        try:
            if self.draft_matches(revision):
                return
            reason = "There are unapplied edits."
        except (OSError, ValueError, ReleaseError):
            reason = "The editable draft could not be read."
        notify(reason + " Using the last applied configuration. Run vpnshop config apply when ready.", "33")

    def revision_material(self, revision):
        settings, _ = self.config_paths(revision)
        path = settings.parent / "material.json"
        complete = os.path.lexists(path)
        return json.loads(private_regular(path if complete else settings.parent / "tls.json")), complete

    def verify_config_material(self, revision, runtime, *, require_complete=True):
        recorded, complete = self.revision_material(revision)
        present = runtime.config_material()
        if not complete:
            demand(not (require_complete and present.keys() - TLS_FILES),
                   "This older revision has no credential fingerprints. Review and apply its settings as a new draft.")
            present = {name: digest for name, digest in present.items() if name in TLS_FILES}
        demand(recorded == present, "Mounted secret files differ from the approved configuration. "
               "Use config apply for supported TLS/provider replacements, or supply the approved files for recovery.")

    def stage_config(self, contents=None):
        settings, resources = contents if contents is not None else self.draft_contents()
        self.config_revisions.mkdir(exist_ok=True, mode=0o700)
        checked_dir(self.config_revisions)
        demand(stat.S_IMODE(self.config_revisions.stat().st_mode) == 0o700, "Configuration revisions must be private")
        revision = uuid4().hex
        folder = self.config_revisions / revision
        folder.mkdir(mode=0o700)
        atomic(folder / "operator.env", (settings + "\n").encode())
        atomic(folder / "resources.env", (resources + "\n").encode())
        sync_directory(self.config_revisions)
        return revision

    def save_config_material(self, revision, runtime):
        settings, _ = self.config_paths(revision)
        atomic(settings.parent / "material.json", (json.dumps(runtime.config_material(), sort_keys=True) + "\n").encode())

    def commit_config(self, revision, previous):
        self.config_paths(revision)
        atomic(self.state / "applied-config",
               (json.dumps({"active": revision, "previous": previous}, sort_keys=True) + "\n").encode())

    def prune_config(self):
        saved = self.config_state()
        if not self.config_revisions.exists():
            return
        protected = set(saved.values())
        pending = self.read_pending()
        if pending:
            protected |= {pending.get(key) for key in ("fromConfig", "toConfig", "configRevision")}
        for folder in self.config_revisions.iterdir():
            if folder.name not in protected and matches(CONFIG_REVISION, folder.name):
                shutil.rmtree(checked_dir(folder))
        sync_directory(self.config_revisions)

    def draft_matches(self, revision):
        return tuple(private_regular(path) for path in self.config_paths(revision)) == self.draft_contents()

    def describe_config_diff(self, api, former, candidate):
        known = {"PUBLIC_INGRESS_MODE", "ADMIN_INGRESS_MODE", "PUBLIC_BIND_IP", "ADMIN_BIND_IP",
                 "PUBLIC_TLS_PORT", "ADMIN_TLS_PORT", "PUBLIC_HTTP_PORT", "ADMIN_HTTP_PORT",
                 "LINK_MODE", "ADMIN_ACCESS_MODE", "RESOURCE_PROFILE", "MZT_ENABLE_LOCAL_BACKUP",
                 "MZT_ENABLE_OFFSITE", "MZT_ENABLE_SMTP_EGRESS", "REMNAWAVE_ENABLED",
                 "REMNAWAVE_REVISION_MODE", "REMNAWAVE_TRUSTED_PROXY_HEADERS", "MZT_ENABLE_PANEL_EGRESS",
                 "PUBLIC_PASSWORD_ADMISSION_SLOTS", "ADMIN_PASSWORD_ADMISSION_SLOTS", "READ_ADMISSION_MODE"}
        changes = {}
        for old, new in zip(self.config_paths(former), self.config_paths(candidate)):
            previous = api.read_settings(old)
            updated = api.read_settings(new) if new.exists() else {}
            changes.update({key: (previous.get(key), updated.get(key)) for key in previous.keys() | updated.keys()
                            if previous.get(key) != updated.get(key)})
        safe_line("Changed settings", ", ".join(sorted(changes)) or "none")
        for key, (previous, updated) in sorted(changes.items()):
            if key in known and all(value is None or re.fullmatch(r"[A-Za-z0-9:._-]{0,64}", value)
                                    for value in (previous, updated)):
                safe_line(key, f"{previous or '(default)'} → {updated or '(default)'}")
            else:
                safe_line(key, "changed")

    def prepare_config(self, release, revision, source_revision, *, rollback=False):
        draft = revision is None
        candidate = Runtime(self, release, read_only=True, revision=revision, draft=draft, recorded_config=rollback)
        previous = Runtime(self, release, read_only=True, revision=source_revision,
                           draft=source_revision is None, validate_mounts=False, recorded_config=bool(source_revision))
        before = previous.service_hashes()
        after = candidate.service_hashes()
        affected = {name for name in before.keys() | after.keys() if before.get(name) != after.get(name)}
        on_disk = candidate.config_material()
        recorded, complete = self.revision_material(source_revision) if source_revision else (on_disk, True)
        if not complete:
            safe_line("Credential baseline", "Legacy snapshot records TLS only. Apply a new revision to record all mounted files.")
        tracked = on_disk.keys() if complete else TLS_FILES
        material_changes = {name for name in recorded.keys() | (on_disk.keys() & tracked)
                            if recorded.get(name) != on_disk.get(name)}
        replaced_files = material_changes & recorded.keys() & on_disk.keys()
        protected_files = replaced_files - RELOADABLE_FILES
        demand(not protected_files, "Use the dedicated backup or credential rotation procedure for: "
               + ", ".join(sorted(protected_files)))
        mounts = {name for name, service in candidate.services.items() if any(
            mount["source"] in replaced_files for mount in service.get("secrets", []))}
        drift = candidate.drift()
        inactive_rows = candidate.inactive_containers()
        inactive = {service for _, service, *_ in inactive_rows}
        affected |= mounts | drift.keys() | inactive
        report_section("Configuration changes")
        if source_revision:
            self.describe_config_diff(candidate.api, source_revision, revision)
        report_section("Runtime impact")
        safe_line("Material changes", ", ".join(sorted(material_changes)) or "none")
        safe_line("Running drift", ", ".join(sorted(drift.keys() | inactive)) or "none")
        safe_line("Affected services", ", ".join(sorted(affected)) or "none")
        if material_changes and source_revision:
            safe_line("File rollback", "Requires previous approved files. Private keys and credentials stay outside revisions.")
        if affected:
            current = candidate.containers()
            running = {name for name in affected if current.get(name, {}).get("State") in LIVE_CONTAINER_STATES}
            running.update(service for _, service, state, _ in inactive_rows if state in LIVE_CONTAINER_STATES)
            if running:
                safe_line("Availability", "Affected running services may briefly be unavailable during reconciliation.")
                if "db" in running:
                    safe_line("PostgreSQL", "Plan a maintenance window: database work may pause.")
            elif not current and not inactive_rows:
                safe_line("Availability", "Initial service creation. No running services to interrupt.")
            else:
                safe_line("Availability", "The affected services are stopped or have yet to be created.")
        return previous, candidate, sorted(affected), mounts

    def config_change(self, release, *, rollback=False, yes=False, contents=None):
        saved = self.config_state()
        source = saved["active"]
        if rollback:
            target = saved["previous"]
            demand(target, "No previous applied configuration")
        else:
            target = self.stage_config(contents)
        try:
            previous, candidate, affected, mounts = self.prepare_config(release, target, source, rollback=rollback)
            if rollback:
                self.verify_config_material(target, candidate)
            else:
                self.save_config_material(target, candidate)
            if not source:
                demand(not candidate.drift(accept_stopped=True) and not candidate.inactive_containers(),
                       "No recorded baseline and the candidate differs from running containers. "
                       "Restore the known settings and run vpnshop up to record the baseline.")
            if source and not rollback and all(private_regular(a) == private_regular(b) for a, b in
                                               zip(self.config_paths(source), self.config_paths(target))) and \
                    self.revision_material(source) == (candidate.config_material(), True):
                if not affected:
                    if contents is not None:
                        self.save_draft(contents)
                    notify("Configuration already applied; running services match.")
                    return
                # Drift repair uses the current revision and does not displace the last
                # distinct configuration that an operator can roll back to.
                target = source
            if self.role != "edge":
                demand(candidate.inventory()[0] == candidate.history, "Current PostgreSQL migration history differs")
            candidate.check_new_listeners(affected, previous)
            if affected or contents is not None:
                ask("Type yes to apply this configuration.", yes=yes)
            if contents is not None:
                self.save_draft(contents)
            candidate.ensure_images()
            candidate.validate_owners()
            live = candidate.containers()
            pending = {"operation": "config-rollback" if rollback else "config-apply",
                       "source": release.name, "target": release.name, "fromConfig": source,
                       "toConfig": target, "changed": affected,
                       "materialBefore": {name: live.get(name, {}).get("ID") or "" for name in mounts}}
            self.set_pending(pending, "config-prepared")
            self.resume_config(pending)
        finally:
            self.prune_config()

    def resume_config(self, pending):
        release = self.pointer("current")
        demand(release.name == pending["source"], "Release changed during configuration operation")
        target = pending["toConfig"]
        source = pending["fromConfig"]
        active = self.config_state()["active"]
        phase = pending["phase"]
        demand(active == source or active == target and phase == "config-verified",
               "Applied configuration changed during pending operation")
        if phase == "config-reverting":
            self.revert_config(release, pending)
            return
        try:
            candidate = Runtime(self, release, revision=target, allow_pull=True,
                                recorded_config=pending["operation"] == "config-rollback")
            self.verify_config_material(target, candidate)
            if phase != "config-verified":
                self.set_pending(pending, "config-applying")
                candidate.converge_config(pending["changed"], pending["materialBefore"])
                if self.role != "edge":
                    demand(candidate.inventory()[0] == candidate.history, "PostgreSQL migration history changed")
                self.verify_config_material(target, candidate)
                self.set_pending(pending, "config-verified")
            else:
                # The recorded revision may already have been committed when power was lost.
                # Repair a stopped or altered service before clearing the existing journal.
                if candidate.drift() or candidate.inactive_containers():
                    candidate.converge_config((), {})
                else:
                    candidate.verify_live()
        except Exception:
            if source is not None and active != target:
                self.set_pending(pending, "config-reverting")
                self.revert_config(release, pending)
            raise
        if target != source:
            self.commit_config(target, source)
        self.log(pending["operation"], release.name, release.name, "ok", changed=pending["changed"],
                 config_from=source, config_to=target)
        self.finish_pending()
        notify("Configuration applied and internally verified. External ingress was not checked.")

    def revert_config(self, release, pending):
        source = pending["fromConfig"]
        demand(source is not None, "No previously applied configuration is available")
        try:
            runtime = Runtime(self, release, revision=source, allow_pull=True, recorded_config=True)
            self.verify_config_material(source, runtime)
            # Compose's hash handles all reverted service definitions. The previous secret files
            # must be explicitly present, so only services with touched bindings need a refresh.
            if "revertMaterialBefore" not in pending:
                live = runtime.containers()
                pending["revertMaterialBefore"] = {name: live.get(name, {}).get("ID") or ""
                                                   for name in pending["materialBefore"]}
                self.set_pending(pending, "config-reverting")
            runtime.converge_config(pending["changed"], pending["revertMaterialBefore"])
            self.verify_config_material(source, runtime)
            if self.role != "edge":
                demand(runtime.inventory()[0] == runtime.history, "PostgreSQL migration history changed")
        except Exception as error:
            raise ReleaseError("Configuration rollback is still pending. Reprovision applicable approved files, "
                               "inspect the listeners and use vpnshop recover.") from error
        self.log(pending["operation"], release.name, release.name, "reverted", changed=pending["changed"],
                 config_from=source, config_to=pending["toConfig"])
        self.finish_pending()
        notify("Previous configuration restored and internally verified.", "33")

    def show_config(self, release, action):
        saved = self.config_state()
        safe_line("Applied configuration", saved["active"] or "not recorded")
        safe_line("Previous configuration", saved["previous"] or "none")
        pending = self.read_pending()
        safe_line("Pending", pending["phase"] if pending else "none")
        if action == "history":
            log = self.state / "history.log"
            if log.is_file():
                for line in private_regular(log).splitlines():
                    event = json.loads(line)
                    if event["operation"].startswith("config-"):
                        recorded = event.get("configTo")
                        revision = f" · {recorded}" if recorded else ""
                        safe_line(event["at"], f"{event['operation']} · {event['result']}{revision} · "
                                  + ", ".join(event["changed"]))
            return
        if action == "show":
            for label, draft in (("Applied", False), ("Draft", True)):
                if not draft and not saved["active"]:
                    continue
                runtime = Runtime(self, release, read_only=True, draft=draft, validate_mounts=False)
                if runtime.role != "edge":
                    settings = runtime.settings
                    if "panel" in runtime.flags:
                        safe_line(label + " Remnawave", settings["REMNAWAVE_REVISION_MODE"] + " " +
                                  settings["REMNAWAVE_STAGING_ORIGIN"] + " · " + settings["REMNAWAVE_STAGING_INSTANCE"])
                        safe_line(label + " forwarded", settings.get("REMNAWAVE_TRUSTED_PROXY_HEADERS", "false"))
                        safe_line(label + " X-Api-Key", "mounted" if "panel+file" in runtime.flags else "off")
                    else:
                        safe_line(label + " Remnawave", "disabled")
                safe_line(label + " resource profile", runtime.env.get("VPNSHOP_RESOURCE_PROFILE", "unknown"))
                for scope in ("PUBLIC", "ADMIN"):
                    service = scope.lower() + "-edge"
                    if service in runtime.services:
                        port = runtime.services[service]["ports"][0]
                        safe_line(f"{label} {scope.lower()} ingress",
                                  f"{runtime.settings.get(scope + '_INGRESS_MODE', 'direct')} · "
                                  f"{port['host_ip']}:{port['published']}")
            return
        previous, candidate, affected, _ = self.prepare_config(release, None, saved["active"])
        candidate.check_new_listeners(affected, previous)
        candidate.check_owners_read_only()
        safe_line("Candidate preflight", "OK")

    def record_existing_config(self, release):
        if self.config_state()["active"]:
            return
        revision = self.stage_config()
        try:
            runtime = Runtime(self, release, read_only=True, revision=revision)
            demand(not runtime.drift(accept_stopped=True) and not runtime.inactive_containers(),
                   "Editable configuration differs from installed containers. Restore the working settings "
                   "and run vpnshop up before this operation.")
            self.save_config_material(revision, runtime)
            self.commit_config(revision, None)
        finally:
            self.prune_config()

    def release_has_config_lifecycle(self, target):
        return CONFIG_LIFECYCLE in (target / "vpnshop.sh").read_text()

    def check_release_launcher(self, target):
        if self.config_state()["active"] and not self.release_has_config_lifecycle(target):
            demand(self.binary.is_file() and CONFIG_LIFECYCLE in self.binary.read_text(),
                   "A configuration-aware installed CLI is required to manage this older release")

    def pointer(self, name, required=True):
        link = self.root / name
        if not os.path.lexists(link):
            demand(not required, f"Release pointer {name} is missing")
            return None
        demand(link.is_symlink(), "Release pointer is not a controlled symbolic link")
        target = Path(os.readlink(link))
        demand(target.parent == Path("releases"), "Unsafe release pointer")
        location = checked_dir(self.releases / version(target.name))
        demand(manifest(location)[0]["VPNSHOP_VERSION"] == location.name, "Release pointer version differs from manifest")
        return location

    def switch(self, name, release):
        demand(release == self.releases / version(release.name), "Invalid installed release path")
        tmp = self.root / ("." + name + ".new")
        tmp.unlink(missing_ok=True)
        tmp.symlink_to(Path("releases") / release.name)
        os.replace(tmp, self.root / name)
        sync_directory(self.root)

    def install(self, selection, role, source, *, pinned=None, attest=False):
        report = LifecycleReport("Install", 4)
        try:
            with warning_stream(report):
                return self._install(selection, role, source, report, pinned=pinned, attest=attest)
        except BaseException:
            if report.enabled:
                report.stopped()
                report.recommendations("Check installation state before retrying; if installed, use vpnshop status.")
            raise

    def _install(self, selection, role, source, report, *, pinned=None, attest=False):
        checked_dir(self.root.parent)
        checked_dir(self.binary.parent)
        lock_path = self.root.parent / (self.root.name + ".install.lock")
        fd = os.open(lock_path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "w") as lock:
            demand(stat.S_ISREG(os.fstat(fd).st_mode), "Install lock must be a regular file")
            try:
                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise ReleaseError("Another VPNShop installation is being prepared") from None
            demand(not os.path.lexists(self.root) and not os.path.lexists(self.binary),
                   "VPNShop installation or CLI already exists. Use up, update or the documented legacy cutover.")
            with tempfile.TemporaryDirectory(prefix=".install-", dir=self.root.parent) as tmp:
                directory = Path(tmp)
                report.advance("Acquire verified release")
                with progress("Fetch verified release", operation="Install"):
                    tag, archive = source.fetch(selection, directory, pinned=pinned, attest=attest)
                report.advance("Validate archive and existing project")
                with progress("Validate archive and existing project", operation="Install"):
                    staged = directory / "release"
                    staged.mkdir(mode=0o700)
                    values, _, _ = unpack(archive, staged)
                    demand(values["VPNSHOP_VERSION"] == tag, "Archive and release version differ")
                    self.check_existing_project(role)
                report.advance("Prepare installation and role configuration")
                new = type(self)(directory / "layout", self.binary)
                for item in (new.root, new.state, new.releases, new.secrets, new.config.parent, new.backups):
                    item.mkdir(mode=0o700)
                release = new.releases / tag
                os.replace(staged, release)
                atomic(new.config, (release / f"templates/env.{role}.example").read_bytes())
                atomic(new.state / "role", (role + "\n").encode())
                with progress("Prepare role configuration and generated files", operation="Install"):
                    new.generate(role, release)
                    new.switch("current", release)
                    new.log("install", None, tag, "prepared")
                report.advance("Publish installation and verified launcher")
                with progress("Publish installation and verified launcher", operation="Install"):
                    os.replace(new.root, self.root)
                    sync_directory(self.root.parent)
                    self.copy_cli(self.releases / tag)
                notify(f"Installed {tag} for {role}. Edit config/.env or use vpnshop configure on supported releases.")
                next_step = "Provision files required by the selected mode, run vpnshop config check, then vpnshop up."
                if report.enabled:
                    report.finish("Installation prepared", details=(("Release", tag), ("Role", role),
                                  ("Service readiness", "not verified; services not started")), next_step=next_step)
                else:
                    safe_line("Next", next_step)

    def check_existing_project(self, role):
        label = f"label=com.docker.compose.project=vpnshop-{role}"
        for object_type in ("container", "volume", "network"):
            output = call(["docker", object_type, "ls", "--quiet", "--filter", label]).stdout
            demand(not output.strip(), "Existing Compose resources require a separately rehearsed migration")
        if role != "edge":
            volumes = call(["docker", "volume", "ls", "--quiet", "--filter", "label=com.docker.compose.volume=pgdata"]).stdout.decode()
            demand(not any(re.search(r"(?i)(mzt|vpn[-_]?shop)", name) for name in volumes.splitlines()),
                   "A legacy PostgreSQL volume requires a separately rehearsed migration")

    def generate(self, role, release):
        api = module(release / "scripts/preflight.py")
        image = manifest(release)[0]["EDGE_IMAGE"]
        if role == "edge":
            return
        options = call(["docker", "info", "--format", "{{json .SecurityOptions}}"]).stdout.decode()
        if "rootless" in options or "userns" in options:
            call(["docker", "pull", image], timeout=900)
        ownership = api.host_ownership(image, os.environ)
        settings = api.read_settings(self.config)
        for name, roles, condition, origin, fmt, uid, mode, _ in api.schema_inventory():
            needed = condition == "always" or condition == "backup" and any(
                settings.get(flag) == "1" for flag in ("MZT_ENABLE_OFFSITE", "MZT_ENABLE_LOCAL_BACKUP"))
            path = self.secrets / name
            if role not in roles.split(",") or origin != "generated" or not needed or os.path.lexists(path):
                continue
            if fmt == "postgres-url":
                pg_role = name.removesuffix("_url")
                secret = (self.secrets / ("db_" + pg_role)).read_text().strip()
                alias = "migrate" if pg_role == "migrator" else pg_role
                value = f"postgresql://mzt_{pg_role}:{parse.quote(secret, safe='')}@pg-{alias}:5432/vpnshop"
            elif fmt == "base64-32":
                value = base64.b64encode(random.token_bytes(32)).decode()
            else:
                value = random.token_urlsafe(48)
            atomic(path, (value + "\n").encode(), int(mode, 8))
            os.chown(path, *map(int, ownership(uid).split(":")))

    def copy_cli(self, release):
        atomic(self.binary, (release / "vpnshop.sh").read_bytes(), 0o755)

    def monitoring_path(self, release, create):
        source = release / "monitoring"
        digest = tree_id({file.name: digest_file(file) for file in sorted(source.iterdir()) if file.is_file()})
        target = self.state / ("monitoring-" + digest.removeprefix("sha256:"))
        if create and not target.exists():
            with tempfile.TemporaryDirectory(dir=self.state) as staging:
                copy = Path(staging) / "monitoring"
                shutil.copytree(source, copy)
                copy.chmod(0o755)
                os.replace(copy, target)
                sync_directory(self.state)
        return target

    def read_pending(self):
        path = self.state / "pending-update"
        if not path.exists():
            return None
        value = json.loads(private_regular(path))
        operation = value["operation"]
        demand(operation in {"update", "rollback", "restore", "config-apply", "config-rollback"}
               and isinstance(value["phase"], str), "Invalid pending operation; operator inspection required")
        if operation.startswith("config-"):
            demand(value["phase"] in CONFIG_PHASES and value["source"] == value["target"] and
                   (value["fromConfig"] is None or matches(CONFIG_REVISION, value["fromConfig"])) and
                   matches(CONFIG_REVISION, value["toConfig"]), "Invalid pending configuration operation")
        for key in ("source", "target"):
            version(value[key])
        return value

    def set_pending(self, value, phase):
        value["phase"] = phase
        atomic(self.state / "pending-update", (json.dumps(value, sort_keys=True) + "\n").encode())

    def completed(self, operation, release, former=None, backup=None, changed=()):
        if former:
            self.switch("previous", former)
        atomic(self.state / "last-successful-release", (release.name + "\n").encode())
        if self.role != "edge":
            atomic(self.state / "applied-migration-tree", (manifest(release)[0]["MIGRATION_TREE"] + "\n").encode())
        self.log(operation, former.name if former else release.name, release.name, "ok", backup, changed)

    def log(self, operation, source, target, result, backup=None, changed=(), reason=None, stage=None, service=None,
            config_from=None, config_to=None):
        entry = {"at": clock().isoformat(), "operation": operation, "from": source, "to": target,
                 "result": result, "backup": backup, "changed": list(changed), "reason": reason}
        if stage is not None:
            entry.update(stage=stage, service=service)
        if config_to is not None:
            entry.update(configFrom=config_from, configTo=config_to)
        fd = os.open(self.state / "history.log", os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "a") as output:
            output.write(json.dumps(entry, sort_keys=True) + "\n")
            output.flush()
            os.fsync(output.fileno())

    def stage(self, selection, source, directory, args):
        tag, archive = source.fetch(selection, directory, pinned=args.sha256, attest=args.attest)
        staged = directory / "release"
        staged.mkdir(mode=0o700)
        unpack(archive, staged)
        demand(manifest(staged)[0]["VPNSHOP_VERSION"] == tag, "Archive and release version differ")
        return staged, tag

    def retain(self, staged, tag):
        dest = self.releases / version(tag)
        if dest.exists():
            checked_dir(dest)
            def identities(root):
                return {str(path.relative_to(root)): digest_file(path) for path in root.rglob("*") if path.is_file()}
            demand(identities(dest) == identities(staged), "That release version already has different contents")
        else:
            os.replace(staged, dest)
            sync_directory(self.releases)
        return dest

    def prune(self):
        protected = {item.name for name in ("current", "previous")
                     if (item := self.pointer(name, required=False))}
        pending = self.read_pending()
        if pending:
            protected.update((pending["source"], pending["target"]))
        last = self.state / "last-successful-release"
        if last.exists():
            protected.add(version(private_regular(last)))
        candidates = [item for item in self.releases.iterdir()
                      if item.is_dir() and not item.is_symlink() and matches(r"v[0-9]+\.[0-9]+\.[0-9]+", item.name)]
        order = sorted(candidates, key=lambda item: tuple(map(int, item.name[1:].split("."))), reverse=True)
        protected.update(item.name for item in order[:3])
        for item in order:
            if item.name not in protected:
                shutil.rmtree(checked_dir(item))

    def min_space(self, need=1024 * 1024 * 1024):
        demand(shutil.disk_usage(self.root).free >= need, "Insufficient free space for the operation")

    def up(self, *, warn_draft=True):
        with progress("Prepare startup configuration", operation="Up"):
            release = self.pointer("current")
            saved = self.config_state()
            if warn_draft:
                self.notify_unapplied_draft(saved["active"])
            baseline = None if saved["active"] else self.stage_config()
        runtime = Runtime(self, release, allow_pull=True, revision=baseline, startup_feedback=True)
        if baseline and (self.state / "last-successful-release").exists():
            with progress("Verify running configuration before recording baseline", operation="Up"):
                if runtime.containers():
                    demand(not runtime.drift(accept_stopped=True) and not runtime.inactive_containers(),
                           "Restore the working settings before recording the baseline. The editable configuration differs "
                           "from existing containers.")
        if self.role == "edge":
            safe_line("Up", "PostgreSQL and migrations · SKIPPED (Edge has no local database)")
        else:
            with progress("Start PostgreSQL and wait for readiness", operation="Up"):
                runtime.start("db")
            with progress("Check PostgreSQL migration history", operation="Up"):
                actual, _, _ = runtime.inventory()
                if actual and actual != runtime.history:
                    raise ReleaseError("Existing PostgreSQL schema differs from current. Use the update or recovery command.")
                if not actual:
                    demand(not saved["active"] and not (self.state / "last-successful-release").exists(),
                           "Previously initialized installation has no migration history. Inspect the PostgreSQL volume.")
            if actual:
                safe_line("Up", "Apply migrations · SKIPPED (expected history already applied)")
                with progress("Reconcile monitoring view", operation="Up"):
                    runtime.reconcile_monitor_view()
            else:
                with progress("Initialize database and verify migrations", operation="Up"):
                    runtime.migrate()
        if baseline:
            with progress("Record configuration file fingerprints", operation="Up"):
                self.save_config_material(baseline, runtime)
        with progress("Start and reconcile services", operation="Up"):
            runtime.start()
        with progress("Check service readiness and ingress", operation="Up"):
            runtime.verify_live()
        if baseline:
            with progress("Record successfully applied configuration", operation="Up"):
                self.commit_config(baseline, None)
                self.prune_config()
        else:
            safe_line("Up", "Record applied configuration · SKIPPED (using the existing revision)")
        with progress("Record successful startup", operation="Up"):
            self.completed("up", release)
        notify("Deployment is ready.")

    def backup(self, runtime, *, offsite=True):
        demand(self.role != "edge", "This Edge has no local PostgreSQL database")
        local = runtime.logical_service()
        schema, size, pg = runtime.inventory()
        demand(schema == runtime.history, "Backup migration history differs from current release")
        self.min_space(max(2 * size, 128 * 1024 * 1024))
        tag = clock().strftime("%Y%m%dT%H%M%SZ") + "-" + random.token_hex(6)
        with tempfile.TemporaryDirectory(prefix=".backup-", dir=self.backups) as tmp:
            staged = Path(tmp) / tag
            staged.mkdir(mode=0o700)
            encrypted = staged / "dump.gpg"
            with encrypted.open("xb") as stream:
                runtime.compose("run", "-T", "--rm", "--no-deps", "--pull", "never", local, "export", stdout=stream, timeout=900)
                stream.flush()
                os.fsync(stream.fileno())
            demand(encrypted.stat().st_size > 0, "Backup produced no verified encrypted archive")
            if offsite and "logical" in runtime.services:
                runtime.compose("run", "-T", "--rm", "--no-deps", "--pull", "never", "logical", timeout=900)
            details = {"createdAt": clock().isoformat(), "release": runtime.release.name, "postgresVersion": pg,
                       "migrationTree": tree_id(schema), "format": "pgdump-custom+gpg-aes256", "databaseBytes": size,
                       "keyVersion": runtime.settings.get("LOGICAL_KEY_VERSION") or "local",
                       "sha256": digest_file(encrypted), "verified": "checksum-decryption-toc",
                       "offsite": bool(offsite and "logical" in runtime.services)}
            atomic(staged / "metadata.json", (json.dumps(details, sort_keys=True) + "\n").encode())
            os.replace(staged, self.backups / tag)
            sync_directory(self.backups)
        self.log("backup", runtime.release.name, runtime.release.name, "ok", tag)
        safe_line("Verified backup", tag)
        return tag

    def backup_record(self, tag, runtime):
        demand(matches(BACKUP_ID, tag), "Expected a VPNShop backup ID")
        folder = checked_dir(self.backups / tag)
        encrypted = folder / "dump.gpg"
        info = json.loads(private_regular(folder / "metadata.json"))
        demand(not encrypted.is_symlink() and encrypted.is_file() and
               info["format"] == "pgdump-custom+gpg-aes256" and info["sha256"] == digest_file(encrypted)
               and info["postgresVersion"] // 10000 == POSTGRES_MAJOR
               and info["migrationTree"] == runtime.values["MIGRATION_TREE"]
               and info["verified"] == "checksum-decryption-toc"
               and info["keyVersion"] == (runtime.settings.get("LOGICAL_KEY_VERSION") or "local"),
               "Backup integrity, PostgreSQL version, key or migration history is incompatible")
        return encrypted, info

    def update(self, args, source):
        report = UpdateReport(dry_run=args.dry_run)
        try:
            with warning_stream(report):
                return self._update(args, source, report)
        except BaseException:
            report.failed(self)
            raise

    def _update(self, args, source, report):
        report.advance("Acquire verified release")
        former = self.pointer("current")
        with tempfile.TemporaryDirectory(prefix=".candidate-", dir=self.root) as tmp:
            with progress("Fetch release and verify archive"):
                staged, tag = self.stage(args.selection, source, Path(tmp), args)
            report.advance("Validate configuration and rollout plan")
            with progress("Validate current and candidate configuration"):
                current = Runtime(self, former, read_only=True)
                candidate = Runtime(self, staged, read_only=True)
                self.check_release_launcher(staged)
            changes = [name for name, key in IMAGE_KEYS.items() if current.values[key] != candidate.values[key]]
            additions = migration_delta(current.history, candidate.history)
            schema_changes = bool(additions) and self.role != "edge"
            database_change = "db" in changes and self.role != "edge"
            if schema_changes or database_change:
                current.logical_service()
            if self.role != "edge":
                live = current.containers().get("db", {}).get("State")
                demand(live == "running", "Start the database before planning an update")
                actual, size, _ = current.inventory()
                demand(actual == current.history, "Database migration history differs from current")
                self.min_space(max(3 * size, 1024 * 1024 * 1024))
            else:
                self.min_space()
            safe_line("Current → candidate", f"{former.name} → {tag}")
            safe_line("Changed images", ", ".join(changes) or "none")
            safe_line("Unchanged images", ", ".join(name for name in IMAGE_KEYS if name not in changes) or "none")
            safe_line("Pending migrations", ", ".join(additions) if schema_changes else "none for this role")
            safe_line("Maintenance", "writer drain and verified backup" if schema_changes or database_change else "Compose reconciles changed services")
            safe_line("Core/Edge rollout", candidate.metadata["coordination"])
            if schema_changes:
                safe_line("Rollback", "requires an exact compatible migration history")
            if args.dry_run:
                safe_line("Secret ownership", candidate.check_owners_read_only())
                if getattr(args, "preview_details", False):
                    args.preview_snapshot = release_preview_details(current, candidate, tag, former.name, self.role,
                                                                    schema_changes, database_change)
            notes = (staged / "NOTES.md").read_text()
            # Only release notes, with terminal control characters removed.
            notes = "".join(c for c in notes if c in "\n\t" or 32 <= ord(c) < 127 or ord(c) > 159)
            if report.enabled:
                report_section("Release notes")
                notes = terminal_style(notes, "text")
            print(notes, flush=True)
            if tag == former.name:
                if getattr(args, "preview_details", False):
                    # Validate same-version identity without retaining or writing.
                    retained = self.releases / tag
                    def identities(root):
                        return {str(path.relative_to(root)): digest_file(path)
                                for path in root.rglob("*") if path.is_file()}
                    demand(identities(checked_dir(retained)) == identities(staged),
                           "That release version already has different contents")
                else:
                    self.retain(staged, tag)
                notify("Current release matches the candidate.")
                report.finish("Already on the requested release; no deployment stages run.",
                              details=(("Release", tag), ("Service readiness", "not reverified by this update")),
                              next_step="Run sudo vpnshop status or doctor for live diagnostics.")
                return
            demand(tuple(map(int, tag[1:].split("."))) > tuple(map(int, former.name[1:].split("."))),
                   "Use rollback for a previous release")
            if args.dry_run:
                notify("Dry run complete. Registry pulls and deployment changes were skipped.", "33")
                report.finish("Preview complete; deployment not attempted.",
                              details=(("Release", f"{former.name} → {tag}"), ("Service readiness", "not changed by preview")),
                              next_step="Review the plan before applying the update.")
                return
            report.advance("Confirm rollout")
            ask("Type yes to apply this update.", yes=args.yes)
            if schema_changes or database_change:
                ask("Database changes may require a forward fix or restore. Type the target release to authorize.",
                    phrase=tag, retry=True)
            if candidate.metadata["coordination"] == "coordinated" and self.role != "single":
                ask("Follow the coordinated Core/Edge sequence in NOTES.md.",
                    phrase=tag, retry=True)
            report.advance("Prepare images and verify ownership")
            with progress("Check required images"):
                image_counts = candidate.ensure_images(show_progress=True)
            with progress("Verify secret ownership for the candidate"):
                candidate.validate_owners()
            report.advance("Record configuration and recovery journal")
            self.record_existing_config(former)
            self.retain(staged, tag)
            pending = {"operation": "update", "source": former.name, "target": tag, "backup": None,
                       "startedAt": clock().isoformat(), "migrations": additions if schema_changes else [],
                       "databaseImageChange": database_change, "changed": changes, "switched": False}
            self.set_pending(pending, "prepared")
            self.resume_update(pending, report=report)
            if report.enabled:
                report.finish("Update complete", details=(
                    ("Release", f"{former.name} → {tag}"),
                    ("Manifest images", f"{len(changes)} changed · {len(IMAGE_KEYS) - len(changes)} unchanged"),
                    ("Preflight images", f"{image_counts['pulled']} pulled · {image_counts['cached']} already present"),
                    ("Safety backup", pending.get("backup") or ("not applicable to Edge" if self.role == "edge" else "not required by this transition")),
                    ("Service reconciliation", "completed; exact container restarts not counted"),
                    ("Local readiness", "verified; remote ingress not checked"),
                ), next_step="Run sudo vpnshop status and sudo vpnshop doctor; verify ingress from an intended remote client.")

    def rollback(self, args):
        former, target = self.pointer("current"), self.pointer("previous")
        current = Runtime(self, former, read_only=True)
        candidate = Runtime(self, target, read_only=True)
        self.check_release_launcher(target)
        changed = [name for name, key in IMAGE_KEYS.items() if current.values[key] != candidate.values[key]]
        if self.role != "edge":
            demand(current.inventory()[0] == candidate.history, "Rollback is incompatible with the applied PostgreSQL migration history")
            demand("db" not in changed, "Rollback across a PostgreSQL image change requires a separate recovery plan")
        safe_line("Rollback", f"{former.name} → {target.name}")
        safe_line("Changed images", ", ".join(changed) or "none")
        independent = (current.metadata["coordination"] == candidate.metadata["coordination"] == "compatible"
                       and current.metadata.get("rollbackCompatibleWith") == (target.name, candidate.values["GIT_SHA"]))
        if self.role != "single" and not independent:
            demand(args.order, "Review both releases' NOTES.md and supply --order core-first or --order edge-first")
            safe_line("Core/Edge rollback order", args.order)
            ask("Confirm the reviewed rollback order. Type the target version followed by the order.",
                phrase=f"{target.name} {args.order}")
        ask("Type yes to roll back.", yes=args.yes)
        self.record_existing_config(former)
        pending = {"operation": "rollback", "source": former.name, "target": target.name, "backup": None,
                   "startedAt": clock().isoformat(), "migrations": [], "databaseImageChange": False,
                   "changed": changed, "switched": False}
        self.set_pending(pending, "prepared")
        self.resume_update(pending)

    def resume_update(self, pending, *, report=None):
        if report is not None:
            report.advance("Validate target and switch release")
        former, target = (checked_dir(self.releases / pending[key]) for key in ("source", "target"))
        selected = self.pointer("current")
        demand(selected in (former, target), "Current pointer no longer matches pending update")
        with progress("Check target configuration and required images"):
            self.check_release_launcher(target)
            candidate = Runtime(self, target, allow_pull=True)
        schema_change = bool(pending["migrations"])
        db_change = pending["databaseImageChange"]
        if self.role != "edge":
            current = Runtime(self, former)
            if schema_change or db_change:
                if not pending["backup"]:
                    with progress("Drain database writers"):
                        current.stop_writers()
                    self.set_pending(pending, "drained")
                    with progress("Create encrypted database backup"):
                        pending["backup"] = self.backup(current)
                with progress("Verify backup checksum and compatibility"):
                    self.backup_record(pending["backup"], current)
                if selected == former:
                    self.set_pending(pending, "migrating")
                    with progress("Start PostgreSQL for the reviewed release"):
                        candidate.start("db")
                    with progress("Apply and verify database migrations"):
                        candidate.migrate()
                else:
                    demand(candidate.inventory()[0] == candidate.history, "Pending update schema does not match the candidate")
            else:
                demand(candidate.inventory()[0] == candidate.history, "Target is incompatible with the applied PostgreSQL migration history")
        if selected != target:
            self.switch("current", target)
        pending["switched"] = True
        self.set_pending(pending, "starting")
        if self.role != "edge":
            with progress("Reconcile monitoring view"):
                candidate.reconcile_monitor_view()
        if report is not None:
            report.advance("Reconcile services and verify readiness")
        with progress("Reconcile Compose services"):
            candidate.start()
        with progress("Verify service readiness"):
            candidate.verify_live()
        if report is not None:
            report.advance("Install launcher and finalize recovery journal")
        # Keep the configuration-aware launcher when downgrading to a Direct-only
        # release; use the target's own preflight and artifact checks throughout.
        if self.release_has_config_lifecycle(target) or not self.config_state()["active"]:
            self.copy_cli(target)
        self.completed(pending["operation"], target, former, pending["backup"], pending["changed"])
        self.finish_pending()
        self.prune()
        notify(f"Deployment is ready on {target.name}.")

    def finish_pending(self):
        (self.state / "pending-update").unlink()
        sync_directory(self.state)

    def restore(self, tag):
        demand(self.role != "edge", "This Edge has no local PostgreSQL database")
        release = self.pointer("current")
        target = Runtime(self, release, allow_pull=True)
        demand("panel" not in target.flags, "Disable panel egress before restoring a database")
        encrypted, info = self.backup_record(tag, target)
        schema, size, pg = target.inventory()
        demand(schema == target.history and pg >= info["postgresVersion"],
               "Restore requires the active PostgreSQL version and migration history to match the backup")
        self.min_space(max(4 * size, 4 * info["databaseBytes"], 1024 * 1024 * 1024))
        target.decrypt(encrypted)
        safe_line("Restore backup", tag)
        safe_line("Backup time and release", f"{info['createdAt']} · {info['release']}")
        ask("RESTORE replaces the active dataset. Newer records may be lost. Type the backup ID to confirm.", phrase=tag)
        old = target.sql("SELECT oid FROM pg_database WHERE datname='vpnshop';", "postgres")
        demand(matches(r"[0-9]+", old), "Active database identity is unavailable")
        serial = random.token_hex(6)
        pending = {"operation": "restore", "source": release.name, "target": release.name, "backup": tag,
                   "startedAt": clock().isoformat(), "migrations": [], "switched": False, "oldOid": old,
                   "scratch": "mzt_restore_" + serial, "retained": "mzt_retained_" + serial, "safetyBackup": None}
        self.record_existing_config(release)
        self.set_pending(pending, "prepared")
        self.resume_restore(pending)

    def resume_restore(self, pending):
        release = self.pointer("current")
        demand(release.name == pending["source"], "Current release no longer matches the restore")
        runtime = Runtime(self, release, allow_pull=True)
        runtime.quarantine_restore()
        demand("panel" not in runtime.flags, "Disable panel egress before continuing restore")
        scratch, retained, old_oid = (pending[key] for key in ("scratch", "retained", "oldOid"))
        demand(matches(r"mzt_restore_[0-9a-f]{12}", scratch) and matches(r"mzt_retained_[0-9a-f]{12}", retained)
               and matches(r"[0-9]+", old_oid), "Unsafe restore state")
        actual = runtime.sql("SELECT oid FROM pg_database WHERE datname='vpnshop';", "postgres")
        if actual == old_oid:
            encrypted, info = self.backup_record(pending["backup"], runtime)
            if not pending["safetyBackup"]:
                pending["safetyBackup"] = self.backup(runtime, offsite=False)
                self.set_pending(pending, "restore-stopped")
            self.backup_record(pending["safetyBackup"], runtime)
            self.min_space(max(4 * info["databaseBytes"], 1024 * 1024 * 1024))
            # Unique, journaled scratch DB. Recreating it is safe because its OID cannot equal the active database.
            demand(not runtime.sql(f"SELECT 1 FROM pg_database WHERE datname='{scratch}' AND oid={old_oid};", "postgres"),
                   "Scratch database identity conflict")
            runtime.sql(f"DROP DATABASE IF EXISTS {scratch} WITH (FORCE);", "postgres")
            runtime.sql(f"CREATE DATABASE {scratch} WITH OWNER mzt_migrator TEMPLATE template0;", "postgres")
            runtime.sql(f"REVOKE ALL ON DATABASE {scratch} FROM PUBLIC;", "postgres")
            self.set_pending(pending, "restoring-scratch")
            runtime.decrypt(encrypted, scratch)
            demand(runtime.inventory(scratch)[0] == runtime.history, "Restored migration history differs from current")
            runtime.sql("SET ROLE mzt_migrator;\n" + (release / "db/grants.sql").read_text(), scratch)
            runtime.sql((release / "backup/prepare-restored.sql").read_text(), scratch,
                        exec_args=("-e", "MZT_ISOLATED_RESTORE=" + MARKER))
            runtime.sql(f"GRANT CONNECT ON DATABASE {scratch} TO mzt_public,mzt_admin,mzt_worker,mzt_billing,"
                        "mzt_notifications,mzt_backup,mzt_monitor;", "postgres")
            pending["newOid"] = runtime.sql(f"SELECT oid FROM pg_database WHERE datname='{scratch}';", "postgres")
            self.set_pending(pending, "swap-prepared")
            # One transaction changes both database names and disables connections to the retained dataset.
            runtime.sql(f"""BEGIN;
                ALTER DATABASE vpnshop WITH ALLOW_CONNECTIONS false;
                SELECT pg_terminate_backend(pid,5000) FROM pg_stat_activity WHERE datname='vpnshop';
                ALTER DATABASE vpnshop RENAME TO {retained};
                ALTER DATABASE {scratch} RENAME TO vpnshop;
                COMMIT;""", "postgres")
        self.verify_restore_swap(runtime, pending)
        pending["switched"] = True
        self.set_pending(pending, RESTORE_REVIEW)
        self.restore_status(pending)

    def verify_restore_swap(self, runtime, pending):
        retained, old_oid, new_oid = (pending.get(key) for key in ("retained", "oldOid", "newOid"))
        demand(matches(r"mzt_retained_[0-9a-f]{12}", retained)
               and matches(r"[0-9]+", old_oid) and matches(r"[0-9]+", new_oid) and old_oid != new_oid,
               "Unsafe restore state")
        demand(runtime.sql("SELECT oid FROM pg_database WHERE datname='vpnshop';", "postgres") == new_oid
               and runtime.sql(f"SELECT oid FROM pg_database WHERE datname='{retained}' AND NOT datallowconn;", "postgres") == old_oid,
               "Database identity cannot be reconciled. Leave writers stopped and inspect PostgreSQL.")
        demand(runtime.inventory()[0] == runtime.history, "Restored active schema failed verification")

    def restore_status(self, pending):
        safe_line("Retained database", pending["retained"])
        safe_line("Protective backup", pending["safetyBackup"])
        safe_line("Restore confirmation ID", pending["scratch"])
        notify("Public ingress and writers are quarantined. After reconciliation run vpnshop restore-finish.", "33")

    def finish_restore(self, restore_id):
        pending = self.read_pending()
        demand(pending and pending["operation"] == "restore" and pending["phase"] == RESTORE_REVIEW,
               "No restore is awaiting reconciliation. Use vpnshop recover for interrupted operations.")
        demand(restore_id == pending["scratch"], "Confirmation ID must match this restore operation")
        release = self.pointer("current")
        demand(release.name == pending["source"], "Current release no longer matches the restore")
        runtime = Runtime(self, release, allow_pull=True)
        runtime.quarantine_restore()
        demand("panel" not in runtime.flags, "Keep panel egress disabled until recovery has completed")
        self.verify_restore_swap(runtime, pending)
        self.backup_record(pending["safetyBackup"], runtime)
        ask("Confirm that account credentials, payments and external state have been reconciled. Type the restore ID.",
            phrase=restore_id)
        self.set_pending(pending, "restore-activating")
        try:
            runtime.start()
            runtime.verify_live()
            self.completed("restore", release, backup=pending["backup"])
            self.finish_pending()
        except BaseException:
            runtime.quarantine_restore()
            self.set_pending(pending, RESTORE_REVIEW)
            raise
        notify("Reconciled deployment is ready.")

    def recover(self, args):
        pending = self.read_pending()
        demand(pending, "No interrupted deployment operation")
        safe_line("Pending operation", f"{pending['operation']} {pending['source']} → {pending['target']}")
        safe_line("Phase", pending["phase"])
        if pending["operation"].startswith("config-"):
            if args.cancel:
                demand(pending["phase"] != "config-verified" and pending["fromConfig"],
                       "Cannot cancel this phase; resume or use config rollback after completion")
                ask("Type yes to restore the previous configuration.", yes=args.yes)
                self.set_pending(pending, "config-reverting")
            else:
                ask("Type yes to resume the recorded configuration operation.", yes=args.yes)
            self.resume_config(pending)
            self.prune_config()
            return
        if args.cancel:
            demand(not pending["switched"] and self.pointer("current").name == pending["source"],
                   "Cannot cancel after a release switch. Resume or use documented recovery.")
            release = self.pointer("current")
            runtime = Runtime(self, release, allow_pull=True)
            if self.role != "edge":
                demand(runtime.inventory()[0] == runtime.history, "Cannot cancel after a database migration")
                if pending["operation"] == "restore":
                    original = runtime.sql("SELECT oid FROM pg_database WHERE datname='vpnshop';", "postgres")
                    demand(original == pending["oldOid"], "Cannot cancel after the restore database swap")
                if pending.get("databaseImageChange") and pending["phase"] == "migrating":
                    raise ReleaseError("Database image rollout may have started. Resume or use the recovery runbook.")
            ask("Type yes to cancel and start the original release.", yes=args.yes)
            runtime.start()
            runtime.verify_live()
            self.log("cancel-" + pending["operation"], release.name, pending["target"], "ok")
            self.finish_pending()
        else:
            if pending["operation"] == "restore":
                # Restore confirmation remains separate even when resuming a journaled operation.
                ask("Type the approved backup ID to resume restore.", phrase=pending["backup"])
                self.resume_restore(pending)
            else:
                ask("Type yes to resume the recorded operation.", yes=args.yes)
                self.resume_update(pending)

    def status(self, *, doctor=False, interactive=False):
        results = DiagnosticChecks(interactive=interactive)
        with warning_stream(results):
            result = self._diagnostic_status(results, doctor=doctor)
        if interactive:
            results.review()
        return result

    def _diagnostic_status(self, results, *, doctor):
        report_section("Installation")
        role = results.check("Role", lambda: self.role)
        release = results.check("Release", lambda: self.pointer("current"),
                                render=lambda path: path.name)
        results.check("Previous release", lambda: self.pointer("previous", required=False),
                      render=lambda path: path.name if path else "none")
        saved = results.check("Applied configuration", self.config_state,
                              render=lambda value: value["active"] or "not recorded")
        if saved and saved["active"]:
            same = results.check("Editable draft", lambda: self.draft_matches(saved["active"]),
                                 render=lambda same: "matches applied" if same else "unapplied changes")
            if same is False:
                results.note("Attention", "Editable draft")
        pending = results.check("Pending", self.read_pending,
                                render=lambda item: f"{item['operation']} · {item['phase']}" if item else "none")
        if pending:
            results.pending = pending
            results.fail("Pending")
            if pending["operation"] == "restore" and pending["phase"] == RESTORE_REVIEW:
                results.check("Restore reconciliation", lambda: self.restore_status(pending), render=None)
        results.check("Disk free (MiB)", lambda: shutil.disk_usage(self.root).free // (1024 * 1024))
        backups = results.check("Last backup", lambda: sorted(p.name for p in self.backups.iterdir() if matches(BACKUP_ID, p.name)),
                                render=lambda values: values[-1] if values else "none")
        results.check("Last operation", self.describe_last_operation)
        report_section("Runtime and containers")
        if doctor:
            for utility in ("docker", "curl", "openssl", "ip", "ss"):
                found = shutil.which(utility)
                safe_line("Tool " + utility, "available" if found else "NOT AVAILABLE")
                if not found:
                    results.note("Attention", "Tool " + utility)

        docker = results.check("Docker daemon", lambda: call(
            ["docker", "version", "--format", "{{.Server.Version}}"], timeout=12).stdout.decode().strip())
        compose = results.check("Docker Compose", lambda: call(
            ["docker", "compose", "version", "--short"], timeout=12).stdout.decode().strip()) if doctor and docker else None
        workloads = None
        if docker and role:
            workloads = results.check("Project containers", lambda: project_containers(f"vpnshop-{role}"), render=len)
            results.workloads = workloads
            for identity, name, state, oneoff in workloads or ():
                if oneoff.lower() != "true":
                    safe_line(f"Container {name}", state)
                    if state in {"restarting", "paused", "dead"}:
                        if results.interactive:
                            results.evidence[f"Container {name}"] = state
                        results.note("Attention", f"Container {name}")
                    if state == "running":
                        health = results.check(f"Container {name} health", lambda: container_health(identity))
                        if health == "starting":
                            results.note("Attention", f"Container {name} health")
                        if doctor and name in {"public-api", "admin-api", "worker", "billing", "notifications"}:
                            results.check(f"{name} internal readiness", lambda: probe_container_readiness(identity, name),
                                          render=lambda _: "ready")
            if role != "edge":
                db = next((row for row in workloads or () if row[1] == "db" and row[2] == "running"), None)
                if db:
                    results.check("PostgreSQL server", lambda: call(
                        ["docker", "exec", db[0], "pg_isready", "-q", "-d", "vpnshop"], timeout=12),
                        render=lambda _: "accepting connections")
                else:
                    results.unavailable("PostgreSQL server", "database container is not running", error=workloads is not None)
        elif role != "edge":
            results.unavailable("PostgreSQL server", "Docker or project identity unavailable")
        if role == "edge":
            safe_line("PostgreSQL server", "NOT APPLICABLE")

        report_section("Configuration and network")
        if release:
            results.check("Git SHA", lambda: manifest(release)[0]["GIT_SHA"])
        model = None
        if release and role and saved is not None:
            model = results.check("Configuration", lambda: self.diagnostic_settings(release, role, saved["active"]),
                                  render=lambda _: "settings and topology policy accepted")
        elif not release or not role:
            results.unavailable("Configuration", "validated release and role required")
        elif saved is None:
            # Previously implicit omission; account for it in the rich index.
            results.note("Not checked", "Configuration")
        if model:
            api, settings, flags = model
            safe_line("Link", settings.get("LINK_MODE", "internal"))
            if role != "edge":
                safe_line("Admin access", settings["ADMIN_ACCESS_MODE"])
                safe_line("Admin 2FA policy", settings["ADMIN_2FA_POLICY"])
                if settings["ADMIN_ACCESS_MODE"] == "public" and settings["ADMIN_2FA_POLICY"] == "disabled":
                    results.note("Attention", ADMIN_2FA_FINDING)
        interfaces = results.check("Host interfaces", host_interfaces, render=lambda value: (
            len(value) if value is not None else "NOT CHECKED: ip is unavailable"),
            interpret=True) if doctor else None
        if doctor and model:
            self.diagnose_listeners(results, role, api, settings, flags, interfaces, bool(docker))
        elif doctor:
            results.unavailable("Configured listeners", "valid settings required")
            results.record("External access", "NOT CHECKED: verify from an intended remote client or proxy", interpret=True)

        report_section("Readiness and integrity")
        runtime = None
        if model and docker and (not doctor or compose):
            runtime = results.check("Compose rendering", lambda: Runtime(self, release, read_only=True, validate_mounts=False),
                                    render=lambda _: "OK")
        else:
            results.unavailable("Compose rendering", "settings and Docker Compose required")
        if runtime:
            self.diagnose_runtime(results, runtime, saved["active"], backups, doctor=doctor)
        else:
            results.unavailable("Secret mounts", "rendered configuration unavailable")
            results.unavailable("Running configuration", "rendered configuration unavailable")
            if doctor:
                results.unavailable("Published port conflicts", "rendered listener mappings unavailable")
        if doctor and docker and role:
            results.check("Docker subnet overlaps", lambda: self.check_network_overlaps(role, runtime, interfaces), interpret=True)
            self.diagnose_resources(results, workloads or (), runtime)
        results.summary(doctor=doctor)
        report_section("Result")
        safe_line("Status", "no failed checks" if results.good else "WARNING: incomplete or degraded")
        return 0 if results.good else 1

    def history(self, *, category="all", limit=30, interactive=False):
        checked_dir(self.root)
        checked_dir(self.state)
        rows, skipped, bounded = read_operation_history(self.state / "history.log")
        show_operation_history(rows, skipped, bounded, category=category, limit=limit, interactive=interactive)

    def describe_last_operation(self):
        path = self.state / "history.log"
        if not os.path.lexists(path):
            return "none"
        with path.open("rb") as stream:
            stream.seek(max(0, path.stat().st_size - 4096))
            lines = stream.read().splitlines()
        if not lines:
            return "none"
        event = json.loads(lines[-1])
        return " · ".join(str(event[key]) for key in ("operation", "result", "at", "stage", "service", "reason")
                          if event.get(key) and re.fullmatch(r"[A-Za-z0-9_.:+ -]{1,100}", str(event[key])))

    def diagnostic_settings(self, release, role, revision):
        api = module(release / "scripts/preflight.py")
        path, resources = self.config_paths(revision)
        private_regular(path)
        design = getattr(api, "design_recorded", api.design) if revision else api.design
        settings, _, flags = design(role, api.read_settings(path), self.secrets)
        selected = api.read_settings(resources) if resources.exists() and not resources.is_symlink() else {}
        demand(not resources.is_symlink() and not (selected.keys() - {"RESOURCE_PROFILE"})
               and selected.get("RESOURCE_PROFILE", "auto") in {"auto", *api.RESOURCE_PROFILES},
               "Invalid resources.env")
        safe_line("Requested resource profile", selected.get("RESOURCE_PROFILE", "auto") if role != "edge" else "NOT APPLICABLE")
        return api, settings, flags

    def diagnose_listeners(self, results, role, api, settings, flags, interfaces, docker_available):
        assigned = {address.ip for entries in (interfaces or {}).values() for address in entries}
        endpoints = {}
        for prefix in ("PUBLIC", "ADMIN"):
            if (prefix == "PUBLIC" and role == "core") or (prefix == "ADMIN" and role == "edge"):
                continue
            scope = prefix.lower()
            mode = settings.get(prefix + "_INGRESS_MODE", "direct")
            cert = scope + "_cert" if mode != "external-http" else None
            endpoints[scope + "-edge"] = (settings[prefix + "_BIND_IP"],
                                         settings.get(f"V2_{prefix}_INGRESS_PORT", settings[prefix + "_TLS_PORT"]),
                                         settings["PUBLIC_HOST" if prefix == "PUBLIC" else "ADMIN_HOSTNAME"], mode, cert)
            if mode.startswith("external-"):
                peers = len(settings.get(prefix + "_TRUSTED_PROXIES", "").split(","))
                safe_line(scope + " proxy policy", f"{peers} trusted selector(s); client ACL needs a remote test")
                if docker_available:
                    results.check(scope + " rejected peers", lambda: observed_ingress_peers(role, scope),
                                  render=lambda values: ", ".join(values) if values else "none in recent ingress events")
        if role == "core":
            gateway = "public-link" in flags
            endpoints["Core transport"] = (settings["CORE_LISTEN_IP"], settings["CORE_API_PORT"],
                                           settings.get("CORE_API_HOST"), settings["LINK_MODE"],
                                           "core_gw_cert" if gateway else None)
        for service, (address, port, host, mode, cert) in endpoints.items():
            safe_line(service + " bind", f"{address}:{port} · {mode}")
            ip = ipaddress.ip_address(address)
            if interfaces is None:
                results.unavailable(service + " interface", "host interface enumeration unavailable")
            elif ip.is_unspecified:
                safe_line(service + " interface", "NOT APPLICABLE: wildcard bind")
            elif ip not in assigned:
                results.unavailable(service + " interface",
                                    "configured address is absent; restore it before restarting the listener", error=True)
            else:
                safe_line(service + " interface", "configured address is present")
            results.check(service + " listener", lambda: check_tcp_listener(address, port),
                          render=lambda _: "reachable from this host")
            if cert:
                results.check(service + " served TLS", lambda: served_certificate(address, port, host, self.secrets / cert),
                              render=lambda _: "served leaf matches configured certificate")
            else:
                safe_line(service + " served TLS", "NOT APPLICABLE")
            results.record(service + " external access", "NOT CHECKED: verify from the intended remote client or proxy", interpret=True)
        certificates = {"public_cert", "admin_cert", "core_gw_cert", "edge_client_cert", "core_gw_ca", "core_gw_client_ca"}
        inventory = results.check("TLS inventory", api.schema_inventory, render=None)
        for name, roles, condition, *_ in inventory or ():
            if name in certificates and role in roles.split(",") and (condition == "always" or condition in flags):
                results.check(name + " file", lambda: certificate_expiry(self.secrets / name), interpret=True)

    def diagnose_runtime(self, results, runtime, revision, backups, *, doctor):
        def mounts():
            runtime.api.verify_secrets(runtime.config, runtime.role, runtime.settings, runtime.flags, runtime.secrets, None)
            if revision:
                self.verify_config_material(revision, runtime, require_complete=False)
            return runtime.check_owners_read_only() if doctor else "valid; runtime ownership not checked"

        results.check("Secret mounts", mounts, interpret=True)
        if not doctor:
            results.note("Not checked", "Runtime ownership")
        results.record("Selected resource profile", runtime.env.get("VPNSHOP_RESOURCE_PROFILE", "NOT CHECKED"),
                       interpret=True)
        billing = runtime.resolve_billing()
        if billing != "not-applicable":
            if billing == "unknown":
                results.note("Not checked", "Billing financial state")
            safe_line("Billing runtime", {
                "empty": "disabled · no financial footprint and provider admission closed",
                "retained": "retained · financial evidence present; provider contract blocked",
                "unknown": "retained · financial state unverified; provider contract blocked",
                "legacy": "legacy · always started by this release",
            }[billing])
        listed = results.check("Compose containers", runtime.containers, render=None)
        if listed is not None:
            drift = results.check("Running configuration", runtime.drift,
                                  render=lambda changes: ", ".join(sorted(changes)) if changes else "matches applied")
            if drift:
                results.fail("Running configuration")
            inactive = results.check("Unexpected running services", runtime.unexpected_live,
                                     render=lambda items: ", ".join(sorted({item[1] for item in items})) or "none")
            if inactive:
                results.fail("Unexpected running services")
            if doctor:
                results.check("Docker attachments", lambda: runtime.check_attachments(listed), interpret=True)
        if runtime.role != "edge":
            migrations = results.check("PostgreSQL migrations", runtime.inventory,
                                       render=lambda actual: tree_id(actual[0]) if actual[0] == runtime.history else "ERROR: history differs")
            if migrations and migrations[0] != runtime.history:
                results.fail("PostgreSQL migrations")
            if backups:
                results.check("Backup compatibility", lambda: self.backup_record(backups[-1], runtime), render=lambda _: "OK")
            public_env = runtime.services["public-api"].get("environment", {})
            if "panel" in runtime.flags:
                def worker_report():
                    script = """fetch('http://127.0.0.1:3002/panel',{signal:AbortSignal.timeout(3000)})
                      .then(r=>r.json()).then(d=>console.log(JSON.stringify(d)))"""
                    data = json.loads(runtime.compose("exec", "-T", "worker", "node", "-e", script, timeout=10).stdout)
                    if data.get("status") == "pending":
                        results.note("Not checked", "Remnawave")
                        return "pending"
                    demand(re.fullmatch(r"unknown|[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}", data["version"]) and
                           all(data[key] is None or type(data[key]) is bool for key in ("compatible", "authorized", "squads"))
                           and (data["reason"] is None or re.fullmatch(r"PANEL_[A-Z_]{1,40}", data["reason"])),
                           "Invalid worker panel report")
                    for key in ("checkedAt", "lastSuccess"):
                        if data[key] is not None:
                            data[key] = datetime.fromisoformat(data[key].replace("Z", "+00:00")).isoformat()
                    checked = datetime.fromisoformat(data["checkedAt"].replace("Z", "+00:00"))
                    stale = (datetime.now(timezone.utc) - checked).total_seconds() > (120 if data["reason"] else 360)
                    if stale or data["reason"]:
                        if doctor:
                            results.fail("Remnawave")
                        else:
                            results.note("Attention", "Remnawave")
                    return ("STALE " if stale else "") + " ".join(f"{key}={data[key]}" for key in
                        ("version", "compatible", "authorized", "squads", "checkedAt", "lastSuccess", "reason"))
                results.check("Remnawave", worker_report)
                if doctor and hasattr(runtime.api, "management_origin"):
                    for service in ("public-api", "admin-api"):
                        def probe(name=service):
                            output = runtime.compose("exec", "-T", name, "node", "dist/panel-check.js", timeout=25)
                            status = output.stdout.decode().strip()
                            demand(re.fullmatch(r"OK|PANEL_[A-Z_]{1,40}", status), "Invalid panel probe")
                            if status != "OK":
                                results.fail(name + " Remnawave")
                            return status
                        results.check(service + " Remnawave", probe)
            else:
                safe_line("Remnawave", "disabled")
            safe_line("SMTP", "configured" if public_env.get("MAIL_TRANSPORT_ENABLED") == "true" else "disabled")
            for provider in ("Google", "Telegram"):
                safe_line(provider + " sign-in", "configured" if public_env.get(provider.upper() + "_AUTH_ENABLED") == "true" else "disabled")
        if not doctor:
            return
        ports = runtime.listeners(runtime.active())
        if any(ports.values()):
            conflicts = results.check("Published port conflicts", lambda: runtime.listener_collisions(ports, ports),
                                      render=lambda value: "ERROR: " + ", ".join(f"{name} {ip}:{port}" for name, ip, port in value[0])
                                      if value[0] else ("none found" if value[2] else "Docker checked; system listeners NOT CHECKED"),
                                      interpret=True)
            if conflicts and conflicts[0]:
                results.fail("Published port conflicts")
                if not conflicts[2]:
                    results.note("Not checked", "System listeners")
        for service in ("public-edge", "admin-edge"):
            if service not in runtime.services:
                continue
            mode = runtime.ingress_endpoint(service)[3]
            if mode == "direct":
                results.check(service + " app route", lambda: runtime.https_health(service),
                              render=lambda value: "ready" if value else "NOT CHECKED: probe blocked by ACL", interpret=True)
            else:
                results.check(service + " direct-client guard", lambda: runtime.https_health(service, check_internal=False),
                              render=lambda _: "unforwarded request rejected")
                results.check(service + " internal route", lambda: runtime.internal_ingress(service), render=lambda _: "ready")
        if runtime.role != "edge":
            for flag in ("REGISTRATION_ENABLED", "SUPPORT_ENABLED", "MAINTENANCE_MODE"):
                safe_line(flag, public_env.get(flag, "NOT CONFIGURED"))
            safe_line("Payments", "disabled")
            safe_line("Platega", "contract blocked; sandbox not tested")
            results.check("PostgreSQL effective profile", lambda: runtime.sql(
                "SELECT current_setting('shared_buffers') || ' shared_buffers, ' || current_setting('work_mem') || ' work_mem';"))
            def payment_followup():
                outstanding = runtime.sql('''SELECT EXISTS (
                    SELECT 1 FROM "Payment" p LEFT JOIN "MerchantAccount" a ON a.id = p."accountId"
                    WHERE (a.environment <> 'MOCK' OR
                      (a.id IS NULL AND p."externalId" IS NOT NULL))
                    AND p.status IN ('PENDING','CREATED','SUBMITTING','AWAITING_CUSTOMER','PROCESSING','UNKNOWN'))''')
                return "WARNING: unresolved payments without a verified adapter" if outstanding == "t" else "none found"
            results.check("Payment follow-up", payment_followup, interpret=True)

    def diagnose_resources(self, results, workloads, runtime):
        if results.rich and any(oneoff.lower() != "true" for _, _, _, oneoff in workloads):
            report_section("Container resource limits")
            print(TerminalUI().resource_header(), flush=True)
        for identity, name, _, oneoff in workloads:
            if oneoff.lower() == "true":
                continue
            def resources():
                info = call(["docker", "inspect", "--type", "container", "--format",
                             "{{.HostConfig.NanoCpus}} {{.HostConfig.CpuQuota}} {{.HostConfig.CpuPeriod}} {{.HostConfig.Memory}}",
                             identity], timeout=15).stdout.decode().split()
                nano, quota, period, memory = map(int, info)
                cpus = nano / 1e9 or (quota / (period or 100000) if quota > 0 else 0)
                limits = f"CPU {cpus:g} cores" if cpus else "CPU no container limit"
                limits += f" · RAM {memory / (1024 * 1024):g} MiB" if memory else " · RAM no container limit"
                expected = runtime.services.get(name) if runtime else None
                if expected and (cpus != float(expected.get("cpus", 0)) or memory != int(expected.get("mem_limit", 0))):
                    limits += " · DIFFERS from rendered limits"
                    results.fail(f"Resources {name}")
                return limits
            results.check(f"Resources {name}", resources)
            if runtime is None:
                def mappings():
                    result = call(["docker", "inspect", "--type", "container", "--format",
                                   "{{json .NetworkSettings.Ports}}", identity], timeout=15)
                    bindings = json.loads(result.stdout) or {}
                    endpoints = [f"{ipaddress.ip_address(b['HostIp'] or '0.0.0.0')}:{int(b['HostPort'])}"
                                 for entries in bindings.values() for b in entries or ()]
                    return ", ".join(sorted(endpoints)) if endpoints else "none"
                results.check(f"Published {name}", mappings)

    def check_network_overlaps(self, role, runtime, interfaces):
        overlaps = docker_network_overlaps(f"vpnshop-{role}", runtime.config.get("networks", {}) if runtime else {}, interfaces)
        if overlaps:
            raise ReleaseError("; ".join(overlaps))
        return "none found" if interfaces is not None else "none among Docker networks; host networks NOT CHECKED"

    def local_admin(self, args):
        demand(self.role != "edge", "Administrative identity commands are available on Single and Core only")
        release = self.pointer("current")
        runtime = Runtime(self, release)
        demand(runtime.inventory()[0] == runtime.history, "Run vpnshop up and verify PostgreSQL migrations first")
        operation = args.admin_action
        data = {}
        if operation != "list":
            username = args.username
            if not username:
                username = tty_read("Staff username: ")
            demand(matches(r"[a-zA-Z0-9][a-zA-Z0-9._-]{2,47}", username), "Invalid staff username")
            username = username.lower()
            data = {"username": username, "correlationId": str(uuid4())}
            if operation == "bootstrap":
                fields = {"displayName": args.display_name, "contactEmail": args.contact_email}
                if not args.password_file and not args.password_stdin:
                    for field, label in (("displayName", "Display name"), ("contactEmail", "Contact email")):
                        if not fields[field]:
                            fields[field] = tty_read(f"{label} (optional): ")
                data.update({key: value for key, value in fields.items() if value})
            else:
                demand(matches(r"[A-Za-z0-9][A-Za-z0-9._-]{4,79}", args.incident), "Provide a nonsecret incident ID")
                demand(not args.adopt_legacy_owner or not (args.password_stdin or args.password_file or args.reset_totp or args.restore_status),
                       "Legacy promotion preserves credentials and status. Omit password and reset flags.")
                confirmation = args.confirm_username
                if confirmation is None:
                    ask(f"This action changes administrative access for {username}. Type the username to confirm.", phrase=username)
                else:
                    demand(confirmation == username, "Recovery confirmation must match the username")
                data["incident"] = args.incident
                if args.adopt_legacy_owner:
                    operation = "adopt-legacy-owner"
                else:
                    data.update(resetTotp=args.reset_totp, restoreStatus=args.restore_status)
            if operation != "adopt-legacy-owner":
                if args.password_file:
                    password = private_regular(args.password_file)
                elif args.password_stdin:
                    password = sys.stdin.readline(4097).removesuffix("\n").removesuffix("\r")
                    demand(not sys.stdin.read(1), "Provide a single password line")
                else:
                    password = tty_password()
                demand(12 <= len(password) <= 128 and not any(ord(ch) < 32 for ch in password), "Invalid password length or format")
                data["password"] = password
        response = runtime.compose("run", "-T", "--rm", "--no-deps", "--pull", "never",
                                   "admin-local", operation, input=json.dumps(data).encode(), check=False)
        codes = {"STAFF_ALREADY_INITIALIZED", "OWNER_NOT_FOUND", "OWNER_ALREADY_EXISTS", "LEGACY_ADMIN_NOT_ELIGIBLE",
                 "STAFF_USERNAME_IN_USE", "INVALID_LOCAL_INPUT"}
        if response.returncode:
            reason = next((line for line in response.stderr.decode(errors="replace").splitlines() if line in codes), "LOCAL_ADMIN_FAILED")
            raise OperationError("admin-" + operation, "admin-local", reason, reason)
        result = json.loads(response.stdout)
        if operation == "list":
            for row in result:
                safe_line(row["username"], f"{row['role']} · {row['status']} · {row['id']} · {row['contactEmail'] or '—'}")
        else:
            self.log("admin-" + operation, release.name, release.name, "ok", reason=data["correlationId"])
            safe_line("Staff account", result["username"])
            notify("Administrative command committed. Existing sessions are revoked where applicable.")

    def stop_project(self):
        project = self.project
        rows = project_containers(project)
        live = [(container, service) for container, service, state, _ in rows if state in LIVE_CONTAINER_STATES]
        # Preserve the database until all requests, writers and one-shot jobs have stopped.
        for group in ([row for row in live if row[1] != "db"], [row for row in live if row[1] == "db"]):
            if group:
                call(["docker", "stop", "--time", "120", *(container for container, _ in group)],
                     timeout=260, stage="stop", services=tuple(service for _, service in group))
        # Docker's list view can briefly retain "running" after stop has returned.
        # Require a fresh project-wide stopped inventory, with a bounded grace
        # period for convergence. Never suppress Docker errors or stop again.
        for attempt in range(6):
            remaining = [row for row in project_containers(project) if row[2] in LIVE_CONTAINER_STATES]
            if not remaining:
                break
            if attempt < 5:
                sleep(1)
        demand(not remaining, "Some Compose workloads are still active. Inspect the project and retry down.")
        self.log("down", None, None, "ok", changed=sorted({service for _, service in live}))
        notify("Compose project is stopped. Containers, networks and volumes were retained.")

    def service_operation(self, operation, service=None):
        release = self.pointer("current")
        self.record_existing_config(release)
        self.notify_unapplied_draft(self.config_state()["active"])
        runtime = Runtime(self, release)
        if service:
            demand(service in runtime.active(), "Unknown or inactive service")
            if runtime.services[service].get("ports"):
                interfaces = host_interfaces()
                if interfaces is not None:
                    assigned = {address.ip for entries in interfaces.values() for address in entries}
                    missing = [ip for ip, _ in runtime.listeners((service,))[service]
                               if not ip.is_unspecified and ip not in assigned]
                    demand(not missing, f"Listener address {missing[0]} is absent. Restore the interface and retry restart {service}."
                           if missing else "")
            if runtime.containers().get(service, {}).get("State") == "running":
                runtime.compose("restart", "--timeout", "120", service, timeout=260)
            runtime.compose("up", "-d", "--no-deps", "--pull", "never", "--wait", "--wait-timeout", "150",
                            service, timeout=260, stage="start", services=(service,))
        else:
            runtime.compose("--profile", "*", "stop", "--timeout", "120", timeout=260)
            self.up(warn_draft=False)
        if service in {"public-edge", "admin-edge", "core-gateway"}:
            runtime.verify_listener(service)
            safe_line("Listener", f"{service} is reachable at its configured bind; external reachability was not checked.")
            try:
                runtime.verify_live()
            except (ReleaseError, OSError, ValueError, subprocess.TimeoutExpired) as failure:
                detail = str(failure) if isinstance(failure, ReleaseError) else "readiness check unavailable"
                raise ReleaseError(f"Listener {service} was verified, but deployment readiness failed: {detail}. "
                                   "Run vpnshop doctor.") from None
        else:
            runtime.verify_live()
        self.log(operation, runtime.release.name, runtime.release.name, "ok")


class CancelConfiguration(Exception):
    pass


class LeaveConfigurationSection(Exception):
    pass


def rewrite_settings(text, edits):
    """Change only the selected keys in the operator's existing file."""
    def assignment(key, value):
        if value.startswith(("'", '"')):
            value = f"'{value}'"
        return f"{key}={value}"

    output = []
    remaining = dict(edits)
    for line in text.splitlines():
        key, separator, _ = line.strip().partition("=")
        if separator and key in remaining:
            output.append(assignment(key, remaining.pop(key)))
        else:
            output.append(line)
    output.extend(assignment(key, value) for key, value in remaining.items())
    return "\n".join(output)


def observed_ingress_peers(role, scope):
    service = scope.lower() + "-edge"
    containers = call(["docker", "ps", "-q", "--filter", f"label=com.docker.compose.project=vpnshop-{role}",
                       "--filter", f"label=com.docker.compose.service={service}"], check=False, timeout=10)
    if containers.returncode:
        return []
    peers = set()
    for container in containers.stdout.decode().split():
        demand(matches(CONTAINER_ID, container), "Invalid Docker container identity")
        output = call(["docker", "logs", "--since", "5m", "--tail", "100", container], check=False, timeout=10)
        if output.returncode:
            continue
        for line in output.stdout.splitlines():
            try:
                event = json.loads(line)
                if isinstance(event, dict) and event.get("event") == "untrusted-ingress-peer" and isinstance(event.get("peer"), str):
                    peer = ipaddress.ip_address(event["peer"])
                    if not (peer.is_unspecified or peer.is_multicast or peer.is_link_local):
                        peers.add(str(peer))
            except (ValueError, UnicodeError):
                continue
    return sorted(peers)


class ConfigurationEditor:
    def __init__(self, deployment, release):
        self.deployment = deployment
        self.release = release
        self.role = deployment.role
        self.api = module(release / "scripts/preflight.py")
        self.panel_files = {}
        self.initial_contents = deployment.draft_contents()
        self.initial_settings = self.api.read_settings(deployment.config)
        self.settings = self.initial_settings.copy()
        draft_resources = deployment.resources
        self.initial_resources = self.api.read_settings(draft_resources) if draft_resources.exists() else {}
        self.resources = self.initial_resources.copy()

    def input(self, prompt):
        answer = tty_read(prompt).strip()
        if answer in ("q", "/cancel"):
            raise CancelConfiguration()
        if answer == "/back":
            raise LeaveConfigurationSection()
        demand(all(ch.isprintable() for ch in answer) and "$" not in answer,
               "Use a printable value without shell interpolation.")
        return answer

    def value(self, key, label, default="", choices=(), *, optional=False, data=None):
        if data is None:
            data = self.settings
        current = data.get(key) or default
        # Only known non-secret fields reach the prompt. Replace terminal controls in older drafts.
        shown = "".join(ch if ch.isprintable() else "?" for ch in current) or "unset"
        options = f" ({'/'.join(choices)})" if choices else ""
        clear = ", /clear to omit" if optional else ""
        while True:
            answer = self.input(f"{label}{options} [{shown}]{clear}: ")
            value = "" if optional and answer == "/clear" else answer or current
            if (value or optional) and (not choices or value in choices):
                data[key] = value
                return value
            safe_line("Input", "Choose a listed value." if choices else "A value is required.")

    def ingress(self, scope):
        admin = scope == "ADMIN"
        host_key = "ADMIN_HOSTNAME" if admin else "PUBLIC_HOST"
        former_host = self.settings.get(host_key)
        former_mode = self.settings.get(scope + "_INGRESS_MODE") or "direct"
        modes = ("direct", "external-http", "external-https")
        mode = self.value(scope + "_INGRESS_MODE", "Ingress", "direct", modes) if hasattr(self.api, "ingress") else "direct"
        hostname = self.value(host_key, "Public hostname")
        origin_key = scope + "_ORIGIN"
        if self.role != "edge" or mode != "direct":
            if hostname != former_host:
                self.settings.pop(origin_key, None)
            self.value(origin_key, "Browser HTTPS origin", "https://" + hostname)
        policy = ""
        initial_admin = admin and not any((former_host, self.settings.get("ADMIN_BIND_IP"), self.settings.get("ADMIN_CLIENT_CIDRS")))
        if admin:
            if initial_admin and self.settings.get("ADMIN_ACCESS_MODE", "private") == "private":
                self.settings["ADMIN_ACCESS_MODE"] = "local"
            policy = self.value(scope + "_ACCESS_MODE", "Admin client policy", "private", ("local", "private", "public"))
        ip_key = scope + "_BIND_IP"
        fallback = "127.0.0.1" if not admin or mode != "direct" or policy == "local" else ""
        if self.settings.get(ip_key) in ("0.0.0.0", "::") and former_mode == "direct" and mode != "direct":
            self.settings.pop(ip_key)
        bind = self.value(ip_key, "Listener IP (loopback for Local)", fallback)
        if mode == "external-http":
            listener = self.value(scope + "_HTTP_PORT", "Internal HTTP port", "18081" if admin else "18080")
        else:
            port_key = scope + "_TLS_PORT"
            suggested = self.settings.get(port_key) or "443"
            if (self.role == "single" and initial_admin and policy == "local"
                    and bind == (self.settings.get("PUBLIC_BIND_IP") or "127.0.0.1")
                    and self.settings.get("PUBLIC_INGRESS_MODE") != "external-http"
                    and suggested == (self.settings.get("PUBLIC_TLS_PORT") or "443")):
                suggested = "18444" if suggested != "18444" else "18445"
                self.settings[port_key] = suggested
            listener = self.value(port_key, "Listener TLS port", suggested)
            safe_line("TLS", "Provision the applicable certificate files. Keep prior approved files for rollback.")
        if mode != "direct":
            safe_line("Reverse proxy", "Overwrite forwarding headers and preserve the browser HTTPS origin.")
            try:
                local = ipaddress.ip_address(bind).is_loopback
            except ValueError:
                local = False
            if local:
                self.local_proxy(scope, hostname, mode, listener)
            self.value(scope + "_TRUSTED_PROXIES", "Verified proxy IP addresses or bounded CIDRs")
        if admin:
            default = "127.0.0.1/32" if policy == "local" else ""
            safe_line("Admin ACL", "Enter the allowed client CIDRs independently of the trusted proxy.")
            self.value("ADMIN_CLIENT_CIDRS", "Allowed admin client CIDRs", default)

    def local_proxy(self, scope, hostname, mode, listener):
        safe_line("Local probe", "Send a request without forwarding headers after the listener is running. Expect 403.")
        try:
            hostname = self.api.host(hostname, "Public hostname")
            authority = self.api.origin(self.settings[scope + "_ORIGIN"], scope + "_ORIGIN").netloc
            port = self.api.port(listener, "Listener port")
            address = self.settings[scope + "_BIND_IP"]
            address = f"[{address}]" if ":" in address else address
            if mode == "external-http":
                safe_line("Example", f"curl --noproxy '*' -i -H 'Host: {authority}' http://{address}:{port}/")
            else:
                safe_line("Example", f"curl --noproxy '*' -i --cacert /path/to/upstream-ca.pem "
                          f"--resolve '{hostname}:{port}:{address}' -H 'Host: {authority}' https://{hostname}:{port}/")
        except self.api.Invalid:
            pass
        try:
            peers = observed_ingress_peers(self.role, scope)
        except (OSError, subprocess.TimeoutExpired, ReleaseError):
            peers = []
        safe_line("Observed socket peers", ", ".join(peers) if peers else "none in recent ingress events")
        safe_line("Trust boundary", "Confirm which address belongs to the proxy after Docker NAT. "
                  "When sources share an address, isolate the listener before trusting that address.")

    def link(self):
        former = self.settings.get("LINK_MODE") or "private"
        mode = self.value("LINK_MODE", "Core–Edge transport", "private", ("private", "public"))
        if mode == "public":
            self.value("CORE_API_HOST", "Core gateway TLS hostname")
            safe_line("Link TLS", "Provision the mTLS materials for this role. Keep prior approved files for rollback.")
        else:
            self.settings.pop("CORE_API_HOST", None)
        if self.role == "edge":
            self.value("CORE_API_ADDR", "Core upstream address (host:port)")
            return
        self.value("PUBLIC_ORIGIN", "Storefront browser HTTPS origin")
        self.value("CORE_LISTEN_IP", "Core transport listener IP")
        if former != mode:
            self.settings.pop("CORE_API_PORT", None)
        self.value("CORE_API_PORT", "Core transport port", "3000" if mode == "private" else "8443")
        self.value("EDGE_PEER_IP", "Edge peer IP")
        if mode == "public":
            self.settings.pop("CORE_PROXY_PEER_IP", None)
            self.value("CORE_API_ALLOWED_IP", "Observed Edge source allowed by the mTLS gateway")
        else:
            self.settings.pop("CORE_API_ALLOWED_IP", None)
            self.value("CORE_PROXY_PEER_IP", "Override for the observed private Edge source", optional=True)

    def profile(self):
        self.value("RESOURCE_PROFILE", "Resource profile", "auto", ("auto", *self.api.RESOURCE_PROFILES), data=self.resources)

    def admission(self):
        safe_line("Password admission", "Experimental per-process native slots. 0 preserves legacy behavior. "
                  "Activation requires service recreation; full-stack resource qualification is still required.")
        self.value("PUBLIC_PASSWORD_ADMISSION_SLOTS", "Public password slots", getattr(self.api, "PASSWORD_ADMISSION_DEFAULT", "0"), ("0", "1", "2"))
        self.value("ADMIN_PASSWORD_ADMISSION_SLOTS", "Admin password slots", getattr(self.api, "PASSWORD_ADMISSION_DEFAULT", "0"), ("0", "1", "2"))
        if hasattr(self.api, "READ_ADMISSION"):
            self.value("READ_ADMISSION_MODE", "Verified read admission (experimental)", getattr(self.api, "READ_ADMISSION_DEFAULT", "legacy"), ("legacy", "verified-read-v1"))

    def mail(self):
        if self.value("MZT_ENABLE_SMTP_EGRESS", "SMTP egress (1=on, 0=off)", "0", ("0", "1")) == "1":
            self.value("MAIL_FROM", "Sender identity")
            safe_line("File", "Provision smtp_url in the secrets directory. The installer never asks for SMTP credentials.")
        else:
            self.settings.pop("MAIL_FROM", None)

    def panel(self):
        settings = self.settings
        choices = ("true", "false")
        previous = settings.get("REMNAWAVE_STAGING_INSTANCE")
        original = settings.get("REMNAWAVE_BINDING_ORIGIN") or settings.get("REMNAWAVE_STAGING_ORIGIN")
        default = "true" if settings.get("MZT_ENABLE_PANEL_EGRESS") == "1" else "false"
        active = self.value("REMNAWAVE_ENABLED", "Enable Remnawave", default, choices) == "true"
        settings["MZT_ENABLE_PANEL_EGRESS"] = "1" if active else "0"
        settings["REMNAWAVE_REVISION_MODE"] = (settings.get("MZT_DEPLOY_ENV") or "production") if active else "off"
        if not active:
            self.panel_files.clear()
            return
        instance = self.value("REMNAWAVE_STAGING_INSTANCE", "Stable panel ID (change for a different installation)")
        address = self.value("REMNAWAVE_STAGING_ORIGIN", "Management HTTP(S) origin")
        self.api.management_origin(address, "Management origin")
        settings["REMNAWAVE_BINDING_ORIGIN"] = original if previous == instance and original and original != address else ""
        if settings["REMNAWAVE_BINDING_ORIGIN"]:
            safe_line("Route change", "Existing bindings or pending operations require a confirmed profile on the same installation.")
        self.value("REMNAWAVE_STAGING_LINK_ORIGIN", "Subscription HTTPS origin")
        direct = address.startswith("http://")
        if direct:
            safe_line("Warning", "HTTP exposes credentials unless the network path is secured.")
        key = "REMNAWAVE_TRUSTED_PROXY_HEADERS"
        if not previous:
            settings.pop(key, None)
        self.value(key, "Trusted proxy headers", "true" if direct else "false", choices)
        self.value("REMNAWAVE_STAGING_SQUADS", "Default Internal Squad UUID (one for new profiles, existing lists are preserved)")
        self.value("REMNAWAVE_SYNC_INTERVAL_SECONDS", "Sync seconds", "60")
        self.value("REMNAWAVE_INVENTORY_INTERVAL_SECONDS", "Inventory seconds", "10")
        self.value("REMNAWAVE_TRUSTED_DISCOVERY_TAG", "Trusted discovery tag", optional=True)
        for flag in ("ACCESS_WRITES", "CONTACT_WRITES", "PROFILE_ADOPTION", "EXTENSION_IMPORT"):
            self.value("REMNAWAVE_" + flag + "_ENABLED", flag, "false", choices)
        files = ["remnawave_staging_token"]
        default = "true" if (self.deployment.secrets / "remnawave_staging_api_key").exists() else "false"
        if self.value("REMNAWAVE_USE_API_KEY", "Send X-Api-Key", default, choices) == "true":
            files.append("remnawave_staging_api_key")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            for name in files:
                try:
                    value = getpass.getpass(name + " (blank keeps file): ")
                except (getpass.GetPassWarning, EOFError):
                    raise ReleaseError("A terminal with hidden input is required for panel credentials.") from None
                if value == "/back":
                    raise LeaveConfigurationSection()
                if value in ("q", "/cancel"):
                    raise CancelConfiguration()
                if value:
                    data = (value + "\n").encode()
                    self.api.secret_format(name, "text", self.deployment.secrets / name, data)
                    self.panel_files[name] = data
        if len(files) == 1:
            self.panel_files.pop("remnawave_staging_api_key", None)

    def save_panel_files(self):
        if not self.panel_files:
            return
        owner = self.api.host_ownership(manifest(self.release)[0]["EDGE_IMAGE"], os.environ)("1000:1000")
        for name, data in self.panel_files.items():
            path = self.deployment.secrets / name
            if not path.is_symlink() and path.is_file() and path.read_bytes() == data:
                continue
            atomic(path, data, 0o400)
            os.chown(path, *map(int, owner.split(":")))

    def backup(self):
        self.value("MZT_ENABLE_LOCAL_BACKUP", "Local logical backup (1=on, 0=off)", "1", ("0", "1"))
        offsite = self.value("MZT_ENABLE_OFFSITE", "Off-site backup (1=on, 0=off)", "0", ("0", "1"))
        if offsite == "0":
            for key in self.api.OFFSITE | {"BACKUP_MONITOR"}:
                self.settings.pop(key, None)
            return
        for key, label in (("LOGICAL_S3_ENDPOINT", "S3 HTTPS endpoint"), ("LOGICAL_S3_BUCKET", "Bucket"),
                           ("LOGICAL_S3_REGION", "Region"), ("LOGICAL_KEY_VERSION", "Approved encryption key version")):
            self.value(key, label)
        self.value("BACKUP_MONITOR", "Monitor off-site backup", "false", ("false", "true"))

    def contents(self):
        updated = []
        for original, candidate, text in zip((self.initial_settings, self.initial_resources),
                                             (self.settings, self.resources), self.initial_contents):
            edits = {key: candidate.get(key, "") for key in sorted(original.keys() | candidate.keys())
                     if original.get(key, "") != candidate.get(key, "")}
            updated.append(rewrite_settings(text, edits))
        return tuple(updated)

    def prereqs(self):
        try:
            _, _, flags = self.api.design(self.role, self.settings, self.deployment.secrets)
        except self.api.Invalid as error:
            safe_line("Draft still needs work", str(error))
            return
        required = [name for name, roles, condition, source, *_ in self.api.schema_inventory()
                    if self.role in roles.split(",") and source == "operator"
                    and (condition == "always" or condition in flags)]
        missing = [name for name in required if not os.path.lexists(self.deployment.secrets / name)]
        safe_line("Missing operator files", ", ".join(missing) or "none detected")
        safe_line("Next", "Run vpnshop config check for full validation and vpnshop up to start the installation.")

    def changed_keys(self):
        # Compare in-memory drafts only. Never render arbitrary values or file
        # contents, including prepared credentials, in the presentation layer.
        return sorted({key for original, candidate in (
            (self.initial_settings, self.settings), (self.initial_resources, self.resources))
            for key in original.keys() | candidate.keys()
            if original.get(key, "") != candidate.get(key, "")})

    def review_edits(self):
        keys = self.changed_keys()
        report_section("Session changes")
        safe_line("Session changes", str(len(keys)))
        for key in keys:
            safe_line("Edited", terminal_text(key))
        safe_line("Credential replacements", str(len(self.panel_files)))
        safe_line("Impact", "Review & Apply runs the existing preflight and service-impact preview before confirmation.")

    def section_fields(self, section):
        """Editable leaves of the current topology; transitions stay guided.

        Changes of identity, transport mode, access policy, integration
        activation and credentials require the existing dependency workflow.
        A leaf edit still goes through normal draft preflight and apply.
        """
        fields = []
        def leaf(key, title, default="", choices=(), optional=False):
            fields.append((key, title, default, choices, optional))
        if section in ("p", "a"):
            scope = "PUBLIC" if section == "p" else "ADMIN"
            mode = self.settings.get(scope + "_INGRESS_MODE", "direct")
            if self.settings.get("PUBLIC_HOST" if scope == "PUBLIC" else "ADMIN_HOSTNAME"):
                if mode == "external-http":
                    leaf(scope + "_HTTP_PORT", "Internal HTTP port", "18080" if scope == "PUBLIC" else "18081")
                elif mode in ("direct", "external-https"):
                    leaf(scope + "_TLS_PORT", "Listener TLS port", "443")
                # Trusted proxy and client ACL edits stay guided so the
                # socket-peer observation and trust-boundary advice remain.
        elif section == "l" and self.settings.get("LINK_MODE") in ("private", "public"):
            if self.role != "edge":
                mode = self.settings["LINK_MODE"]
                leaf("CORE_API_PORT", "Core transport port", "3000" if mode == "private" else "8443")
        elif section == "w" and self.settings.get("REMNAWAVE_ENABLED") == "true":
            leaf("REMNAWAVE_SYNC_INTERVAL_SECONDS", "Sync interval (seconds)", "60")
            leaf("REMNAWAVE_INVENTORY_INTERVAL_SECONDS", "Inventory interval (seconds)", "10")
        elif section == "m" and self.settings.get("MZT_ENABLE_SMTP_EGRESS") == "1":
            leaf("MAIL_FROM", "Sender identity")
        elif section == "b":
            leaf("MZT_ENABLE_LOCAL_BACKUP", "Local logical backup", "1", ("0", "1"))
            if self.settings.get("MZT_ENABLE_OFFSITE") == "1":
                leaf("BACKUP_MONITOR", "Monitor off-site backup", "false", ("false", "true"))
        return fields

    def edit_section(self, ui, section, title, guided):
        fields = self.section_fields(section)
        # Preserve the established scripted/plain sequence, even on legacy
        # releases. Rich terminals can choose a single leaf or guided setup.
        if not ui.rich() or not fields:
            guided()
            return
        entries = [MenuEntry("g", "Guided setup", "Review dependent fields together, including changes of mode", "Setup")]
        for index, (key, label, default, choices, optional) in enumerate(fields, 1):
            # Avoid previewing arbitrary configuration values, even for
            # ostensibly non-secret leaves. The explicit field prompt is
            # the same one the guided editor already uses.
            badge = "set" if self.settings.get(key) else "default" if default else "unset"
            entries.append(MenuEntry(str(index), label, "Edit only this setting in the current topology", "Fields", badge))
        entries.append(MenuEntry("b", "Back", "Return without changing this section", "Navigation"))
        while True:
            choice = ui.choose(title, (f"{self.role.upper()}  /  Draft only",),
                               entries, "Mode and identity changes use guided setup. All edits require normal validation.",
                               self.input, "Select field · g guided · b back: ", escape="b").lower()
            if choice == "b":
                return
            if choice == "g":
                guided()
                return
            selected = next((field for index, field in enumerate(fields, 1) if choice == str(index)), None)
            if selected:
                key, label, default, choices, optional = selected
                self.value(key, label, default, choices, optional=optional)
                return
            safe_line("Input", "Choose a listed field.")

    def quick_edit(self, ui):
        # Only explicit independent fields use this path. Ingress, Remnawave
        # and mail dependency changes keep their existing guided workflows.
        fields = {
            "r": ("RESOURCE_PROFILE", "Resource profile", "auto", ("auto", *self.api.RESOURCE_PROFILES), self.resources),
        }
        if hasattr(self.api, "PASSWORD_ADMISSION"):
            fields.update(
                p=("PUBLIC_PASSWORD_ADMISSION_SLOTS", "Public password slots", getattr(self.api, "PASSWORD_ADMISSION_DEFAULT", "0"), ("0", "1", "2"), self.settings),
                a=("ADMIN_PASSWORD_ADMISSION_SLOTS", "Admin password slots", getattr(self.api, "PASSWORD_ADMISSION_DEFAULT", "0"), ("0", "1", "2"), self.settings),
            )
            if hasattr(self.api, "READ_ADMISSION"):
                fields["g"] = ("READ_ADMISSION_MODE", "Verified read admission", getattr(self.api, "READ_ADMISSION_DEFAULT", "legacy"), ("legacy", "verified-read-v1"), self.settings)
        rows = [MenuEntry(key, field[1], "Edit this field only", "Independent settings",
                          str(field[4].get(field[0]) or field[2]) if (field[4].get(field[0]) or field[2]) in field[3] else "unrecognized")
                for key, field in fields.items()]
        rows.append(MenuEntry("b", "Back", "Return without changing a field", "Navigation"))
        while True:
            selection = ui.choose("Quick edit", (f"{self.role.upper()}  /  Draft only",), rows,
                                  "Only these independent settings support direct editing.",
                                  self.input, "Select field · b back · q discard: ", escape="b").lower()
            if selection == "q":
                raise CancelConfiguration()
            if selection == "b":
                return
            field = fields.get(selection)
            if field:
                key, label, default, choices, data = field
                self.value(key, label, default, choices, data=data)
                return
            safe_line("Input", "Choose a listed field.")

    def run(self, *, draft_only=False, plain=False):
        ui = TerminalUI(plain=plain)
        menu = {}
        def section(key, title, detail, group, action):
            menu[key] = (MenuEntry(key,title,detail,group),action)
        if self.role != "core":
            section("p", "Storefront", "Browser origin, listener and trusted proxy", "Connection", lambda: self.ingress("PUBLIC"))
        if self.role != "edge":
            section("a", "Administration", "Admin ingress and client access policy", "Connection", lambda: self.ingress("ADMIN"))
        if self.role != "single":
            section("l", "Core–Edge link", "Private transport or authenticated TLS", "Connection", self.link)
        if self.role != "edge":
            if hasattr(self.api, "management_origin"):
                section("w", "Remnawave", "Panel binding, sync and credentials", "Integrations", self.panel)
            section("m", "Mail", "SMTP egress and sender identity", "Integrations", self.mail)
            section("r", "Resources", "CPU and memory profile", "Runtime", self.profile)
            if hasattr(self.api, "PASSWORD_ADMISSION"):
                section("g", "Admission policy", "Password slots and verified read mode", "Runtime", self.admission)
            section("b", "Backups", "Local and off-site policy", "Runtime", self.backup)
            section("f", "Quick edit", "Choose a single independent setting", "Runtime", lambda: self.quick_edit(ui))
        active = self.deployment.config_state()["active"]
        can_apply = not draft_only and active is not None
        preexisting = bool(active and not self.deployment.draft_matches(active))
        if preexisting:
            safe_line("Editable draft", "It already contains unapplied edits. Review & Apply compares the entire draft with the applied revision.")
        safe_line("Navigation", "Use /back to discard edits in the open section and return to the menu. Use q to discard the session.")
        actions = [MenuEntry("v", "Review session edits", "See changed field names; no secrets or writes", "Draft actions"),
                   MenuEntry("s", "Save draft", "Write draft files; do not restart services", "Draft actions")]
        if can_apply:
            actions.append(MenuEntry("y", "Review & apply", "Preflight, affected services and confirmation", "Draft actions"))
        actions.append(MenuEntry("q", "Discard session", "Leave without saving this session", "Draft actions"))
        prompt = "Select section · s save draft" + (" · y review & apply" if can_apply else "") + " · q discard: "
        selected = None
        try:
            while True:
                meta = (f"{self.role.upper()}  /  {self.release.name}",
                        ("Applied baseline recorded" if can_apply else "Draft only") +
                        ("  ·  prior unapplied edits" if preexisting else ""),
                        f"{len(self.changed_keys())} fields changed  ·  {len(self.panel_files)} credential replacements")
                try:
                    selection = ui.choose("Configuration", meta, [entry for entry,_ in menu.values()] + actions,
                                          "Edits remain in memory until Save draft or Review & apply.",
                                          self.input,prompt,default=selected,escape="q").lower()
                except LeaveConfigurationSection:
                    continue
                selected = selection
                if selection == "q":
                    raise CancelConfiguration()
                if selection == "v":
                    self.review_edits()
                    if ui.rich():
                        self.input("Press Enter to return to configuration: ")
                elif selection in menu:
                    former = self.settings.copy(), self.resources.copy(), self.panel_files.copy()
                    safe_line("Section", menu[selection][0].title)
                    try:
                        self.edit_section(ui, selection, menu[selection][0].title, menu[selection][1])
                    except LeaveConfigurationSection:
                        self.settings, self.resources, self.panel_files = former
                        safe_line("Section", "Edits in this section discarded. Other sections are unchanged.")
                elif selection == "s" or selection == "y" and can_apply:
                    demand(self.deployment.draft_contents() == self.initial_contents,
                           "The draft changed outside this session. Reopen configure to preserve those edits.")
                    if self.panel_files:
                        safe_line("Credentials", "Saving replaces the selected files now. Keep prior values securely for rollback.")
                        ask("Replace Remnawave secret files?")
                    self.save_panel_files()
                    if selection == "s":
                        self.deployment.save_draft(self.contents())
                        notify("Draft saved. Running services were not changed.")
                        if not can_apply:
                            self.prereqs()
                        else:
                            safe_line("Next", "Run vpnshop config diff and vpnshop config apply.")
                    else:
                        self.deployment.config_change(self.release, contents=self.contents())
                    return
                else:
                    safe_line("Input", "Choose a listed section or action.")
        except CancelConfiguration:
            self.panel_files.clear()
            notify("Configuration editing discarded. The draft and running services were unchanged.", "33")


def maintenance_menu(ui, role, release, pending):
    """Return argv for an explicitly selected operation, never execute it.

    Re-read/validate all state in the existing dispatcher, with no --yes
    option or shortcut around the operation's real authorization prompts.
    """
    entries = []
    commands = {}
    def option(key, title, detail, group, argv=None):
        entries.append(MenuEntry(key, title, detail, group))
        if argv is not None:
            commands[key] = argv
    if not release:
        option("g", "Installation guide", "Choose the deployment role and follow signed-release installation instructions", "Guide")
    elif pending:
        if pending.get("operation") == "restore" and pending.get("phase") == RESTORE_REVIEW:
            option("f", "Finish reconciled restore", "Requires reconciliation of account, payment and external state", "Recovery")
        else:
            option("r", "Resume interrupted operation", "Resume the recorded journal through its existing confirmation", "Recovery", ["recover"])
            if pending.get("operation", "").startswith("config-"):
                can_cancel = pending.get("fromConfig") and pending.get("phase") != "config-verified"
            else:
                can_cancel = pending.get("switched") is False
            if can_cancel:
                option("c", "Attempt cancellation", "Existing recovery checks decide whether returning to the original state is safe",
                       "Recovery", ["recover", "--cancel"])
        option("g", "Recovery guide", "Read status and the release recovery notes before acting", "Guide")
    else:
        option("p", "Preview signed update", "Resolve target and check archive, provenance and compatibility", "Release")
        option("u", "Update release", "Run normal verified update with existing impact review and confirmation", "Release")
        option("r", "Rollback release", "Existing migration and Core/Edge compatibility checks remain mandatory", "Release")
        if role != "edge":
            option("s", "Restore backup", "Replaces the active dataset only after backup verification and typed ID", "Database")
        option("c", "Check draft", "Read-only preflight, listener and ownership checks", "Configuration", ["config", "check"])
        option("a", "Apply saved draft", "Review affected services and confirm convergence", "Configuration", ["config", "apply"])
        option("v", "Rollback configuration", "Restore the previous recorded revision through existing checks", "Configuration", ["config", "rollback"])
        option("t", "Start or reconcile services", "Run the normal up command and check readiness", "Services")
        option("d", "Stop services", "Stops the project; storefront and administration may become unavailable", "Services")
        option("n", "Restart services", "Restart all or one existing service through the normal lifecycle", "Services")
        option("g", "Lifecycle guide", "Commands for installation, service control and administrative recovery", "Guide")
    option("b", "Back", "Return without starting an operation", "Navigation")
    while True:
        key = ui.choose("Maintenance", ((f"{role.upper()}  /  {release.name}" if release else "No installation recorded"),
                        ("Pending: " + pending["phase"] if pending else "Choose an operation; no automatic apply")),
                        entries, "Confirmations, locks and recovery checks remain authoritative.",
                        tty_read, "Select action · b back: ", escape="b").strip().lower()
        if key == "b":
            return None
        if key == "g":
            safe_line("Installation", "sudo vpnshop install VERSION --role single|core|edge --attest --configure")
            safe_line("Preview", "sudo vpnshop update VERSION --dry-run --attest")
            safe_line("Service control", "sudo vpnshop up / down / restart SERVICE")
            safe_line("Recovery", "sudo vpnshop status, then sudo vpnshop recover. Follow the release notes.")
            safe_line("Admin recovery", "Use the dedicated vpnshop admin commands and credential recovery runbook.")
            return None
        if key in commands:
            return commands[key]
        if not release or key not in {entry.key for entry in entries}:
            safe_line("Input", "Choose a listed action.")
            continue
        if key in ("p", "u") and not pending:
            target = tty_read("Release version (e.g. v2.6.9 or latest; blank cancels): ").strip()
            if not target:
                return None
            if target != "latest":
                version(target)
            return ["preview", target, "--attest", "--interactive"] if key == "p" else ["update", target, "--attest"]
        if key == "r" and not pending:
            argv = ["rollback"]
            if role != "single":
                order = tty_read("Reviewed Core/Edge order (core-first / edge-first / auto; blank cancels): ").strip()
                if not order:
                    return None
                demand(order in ("core-first", "edge-first", "auto"), "Choose a listed rollout order")
                if order != "auto":
                    argv += ["--order", order]
            return argv
        if key == "s" and not pending:
            tag = tty_read("Approved backup ID (blank cancels): ").strip()
            if not tag:
                return None
            demand(matches(BACKUP_ID, tag), "Invalid backup ID")
            return ["restore", tag]
        if key in ("t", "d", "n") and not pending:
            if key == "n":
                service = tty_read("Service name (all for entire project; blank cancels): ").strip()
                if not service:
                    return None
                demand(matches(r"[a-z][a-z0-9-]{0,63}", service), "Invalid service name")
                ask("Type yes to restart the selected services.")
                return ["restart"] + ([] if service == "all" else [service])
            ask("Type yes to " + ("start/reconcile the project." if key == "t" else "stop the project."))
            return ["up" if key == "t" else "down"]
        if key == "f" and pending:
            tag = tty_read("Restore confirmation ID from status (blank cancels): ").strip()
            if not tag:
                return None
            demand(matches(r"mzt_restore_[0-9a-f]{12}", tag), "Invalid restore confirmation ID")
            return ["restore-finish", tag]
        safe_line("Input", "Choose a listed action.")


def storage_menu(ui):
    entries = [
        MenuEntry("p", "Preview cleanup", "Inspect Docker usage and exact eligible objects without deleting", "Storage"),
        MenuEntry("a", "Clean old containers and images", "Preview, then type cleanup to approve the listed objects", "Storage"),
        MenuEntry("i", "Clean unused images only", "Keep every container, current and rollback images", "Storage"),
        MenuEntry("c", "Clean old stopped containers only", "Keep every image; never remove data mounts", "Storage"),
        MenuEntry("b", "Preview build cache", "Host-wide cache totals; separate from VPNShop objects", "Build cache"),
        MenuEntry("k", "Clean dangling build cache", "Host-wide cache older than seven days; separate typed confirmation", "Build cache"),
        MenuEntry("q", "Back", "No changes", "Navigation"),
    ]
    choices = {"p": [], "a": ["--apply"], "i": ["--apply", "--images-only"],
               "c": ["--apply", "--containers-only"], "b": ["--build-cache-only"],
               "k": ["--build-cache-only", "--apply"]}
    while True:
        key = ui.choose("Storage maintenance", ("Preview first; no automatic deletion",), entries,
                        "Current and rollback releases are protected.", tty_read, "Select action · q back: ", escape="q").strip().lower()
        if key == "q":
            return None
        if key in choices:
            return ["cleanup", *choices[key]]
        safe_line("Input", "Choose a listed action.")


def control_menu(deployment, *, plain=False, source_factory=ReleaseSource):
    """Optional manager. Reuse the existing dispatcher, never invoke a shell."""
    ui = TerminalUI(plain=plain)
    selected = None
    last_result = 0
    while True:
        try:
            release = deployment.pointer("current", required=False)
            role = deployment.role if release else None
            pending = deployment.read_pending() if release else None
            meta = (f"{role.upper()}  /  {release.name}" if release else "No installation recorded",
                    "Pending operation: " + pending["phase"] if pending else "Open Status to check live health")
        except (ReleaseError, OSError, KeyError, ValueError, TypeError):
            release = role = None
            pending = None
            meta = ("Installation state needs review", "Open Status or Doctor before changing anything")
        entries = [MenuEntry("1","Status","Release, containers, configuration","Overview"),
                   MenuEntry("2","Doctor","Read-only readiness checks","Overview")]
        commands = {"1":["status"],"2":["doctor"]}
        entries.append(MenuEntry("9","Interactive Doctor","Inspect findings from one local diagnostic snapshot","Overview"))
        commands["9"] = ["doctor", "--interactive"]
        if release:
            entries.append(MenuEntry("h","Operations history","Read-only release, backup, config and service journal","Overview"))
            commands["h"] = ["history", "--interactive"]
        if release and not pending:
            entries += [MenuEntry("3","Configure","Role-aware settings and drafts","Configuration"),
                        MenuEntry("4","Review draft","Read-only preflight, affected services","Configuration"),
                        MenuEntry("5","Configuration history","Applied revision history","Configuration")]
            commands.update({"3":["configure"] + (["--plain"] if plain else []),
                             "4":["config","diff"],"5":["config","history"]})
            if role != "edge":
                entries.append(MenuEntry("6","Create backup","Create a local PostgreSQL backup","Maintenance"))
                commands["6"]=["backup"]
        entries.append(MenuEntry("7","Maintenance & recovery","Release, config and recovery","Maintenance"))
        if release and not pending:
            entries.append(MenuEntry("8", "Storage maintenance", "Preview / safe Docker cleanup", "Maintenance"))
        entries.append(MenuEntry("q","Exit","Return to the shell","Navigation"))
        key = ui.choose("Operator workspace",meta,entries,
                        "Existing confirmations still apply.",
                        tty_read,"Select action · q exit: ",default=selected,escape="q").strip().lower()
        selected = key
        if key == "q":
            return last_result
        if key == "8" and release and not pending:
            argv = storage_menu(ui)
            if argv is not None:
                child = parser().parse_args(argv)
                cli_requirements(child)
                result = execute(child, deployment, source_factory)
                if result:
                    return result
        elif key == "7":
            argv = maintenance_menu(ui, role, release, pending)
            if argv is not None:
                child = parser().parse_args(argv)
                cli_requirements(child)
                result = execute(child, deployment, source_factory)
                if result:
                    return result
        elif key in commands:
            if key == "6":
                ask("Type yes to create a local database backup.")
            child = parser().parse_args(commands[key])
            cli_requirements(child)
            result = execute(child, deployment, source_factory)
            if key in ("1", "2", "9"):
                last_result = result or 0
                if result:
                    safe_line("Diagnostic result", "Some checks failed. You can review recovery actions in the workspace.")
            elif result:
                return result
        else:
            safe_line("Input","Choose a listed action.")
            continue
        if tty_read("Press Enter to return to the workspace, or q to exit: ").strip().lower() == "q":
            return last_result


def parser():
    result = argparse.ArgumentParser(prog="vpnshop", description="MZT / VPNSHOP deployment CLI")
    commands = result.add_subparsers(dest="command", required=True)
    add = commands.add_parser
    for name in ("install", "update"):
        command = add(name)
        command.add_argument("selection", metavar="version|latest")
        command.add_argument("--github-token-file", type=Path)
        command.add_argument("--sha256", metavar="ARCHIVE_SHA256")
        command.add_argument("--attest", action="store_true", help="require GitHub Actions provenance verification")
        if name == "install":
            command.add_argument("--role", required=True, choices=["single", "core", "edge"])
            command.add_argument("--configure", action="store_true", help="open the optional initial draft editor")
        else:
            command.add_argument("--yes", action="store_true")
            command.add_argument("--dry-run", action="store_true")
    for name in ("rollback", "recover"):
        command = add(name)
        command.add_argument("--yes", action="store_true")
        if name == "recover":
            command.add_argument("--cancel", action="store_true")
        else:
            command.add_argument("--order", choices=["core-first", "edge-first"])
    for name in ("up", "down", "status", "backup", "version", "help"):
        add(name)
    doctor = add("doctor")
    doctor.add_argument("--interactive", action="store_true", help="inspect the findings from this read-only snapshot")
    history = add("history", help="read the existing local operations journal")
    history.add_argument("--category", choices=["all", *HISTORY_GROUPS, "other"], default="all")
    history.add_argument("--limit", type=int, choices=range(1, HISTORY_LIMIT+1), default=30, metavar="1..100")
    history.add_argument("--interactive", action="store_true", help="browse and filter the same journal snapshot")
    preview = add("preview", help="verify a candidate release and show impact without applying")
    preview.add_argument("selection", metavar="version|latest")
    preview.add_argument("--github-token-file", type=Path)
    preview.add_argument("--sha256", metavar="ARCHIVE_SHA256")
    preview.add_argument("--attest", action="store_true", help="require GitHub Actions provenance verification")
    preview.add_argument("--interactive", action="store_true", help="browse the verified manifest references after planning")
    preview.set_defaults(dry_run=True, yes=False, preview_details=True)
    cleanup = add("cleanup", help="preview safe Docker storage maintenance")
    execution = cleanup.add_mutually_exclusive_group()
    execution.add_argument("--apply", action="store_true", help="require a typed confirmation after preview")
    execution.add_argument("--dry-run", action="store_true", help="preview only (default)")
    scope = cleanup.add_mutually_exclusive_group()
    scope.add_argument("--images-only", action="store_true")
    scope.add_argument("--containers-only", action="store_true")
    scope.add_argument("--build-cache-only", action="store_true", help="separate host-wide dangling cache scope")
    cleanup.add_argument("--image-id", help="select one eligible full sha256 ID with --images-only")
    cleanup.add_argument("--container-id", help="select one eligible full container ID with --containers-only")
    cleanup.add_argument("--details", action="store_true", help="show full candidate IDs and repository digests in preview")
    add("restart").add_argument("service", nargs="?")
    config_editor = add("configure")
    config_editor.add_argument("--draft-only", action="store_true", help="edit and save without offering to apply")
    config_editor.add_argument("--plain", action="store_true", help="use the line-oriented SSH menu")
    add("menu", help="open the interactive operator workspace").add_argument("--plain", action="store_true", help="use the line-oriented SSH menu")
    add("restore").add_argument("backup")
    add("restore-finish").add_argument("restore_id")
    add("compose").add_argument("compose_args", nargs=argparse.REMAINDER)
    config = add("config").add_subparsers(dest="config_action", required=True)
    for action in ("show", "check", "diff", "history"):
        config.add_parser(action)
    for action in ("apply", "rollback"):
        config.add_parser(action).add_argument("--yes", action="store_true")
    admin = add("admin").add_subparsers(dest="admin_action", required=True)
    admin.add_parser("list")
    for name in ("bootstrap", "recover"):
        command = admin.add_parser(name)
        command.add_argument("--username")
        credentials = command.add_mutually_exclusive_group()
        credentials.add_argument("--password-stdin", action="store_true")
        credentials.add_argument("--password-file", type=Path)
        if name == "bootstrap":
            command.add_argument("--display-name")
            command.add_argument("--contact-email")
        else:
            command.add_argument("--incident", required=True)
            command.add_argument("--confirm-username")
            command.add_argument("--reset-totp", action="store_true")
            command.add_argument("--restore-status", action="store_true")
            command.add_argument("--adopt-legacy-owner", action="store_true")
    return result


def execute(args, deployment, source_factory=ReleaseSource):
    if args.command == "version":
        current = deployment.pointer("current", required=False)
        print(f"vpnshop CLI 2 (PASS 02) · {current.name if current else 'not installed'}")
        return 0
    if args.command == "menu":
        return control_menu(deployment, plain=args.plain, source_factory=source_factory)
    if args.command == "install":
        if args.configure:
            try:
                with open("/dev/tty", encoding="utf-8"):
                    pass
            except OSError:
                raise ReleaseError("Install --configure requires a terminal. Omit --configure for automation.") from None
        if args.selection != "latest":
            version(args.selection)
        deployment.install(args.selection, args.role, source_factory(args.github_token_file), pinned=args.sha256, attest=args.attest)
        if args.configure:
            with deployment.lock():
                demand(not deployment.read_pending(), "Another deployment operation is pending")
                ConfigurationEditor(deployment, deployment.pointer("current")).run(draft_only=True)
        return 0
    if args.command in {"status", "doctor"}:
        notify("MZT CONTROL  /  " + args.command.upper() if TerminalUI().rich() else "MZT / VPNSHOP", "35")
        return deployment.status(doctor=args.command == "doctor", interactive=getattr(args, "interactive", False))
    if args.command == "history":
        deployment.history(category=args.category, limit=args.limit, interactive=args.interactive)
        return 0
    if args.command == "preview":
        # Reuse the exact update planning path including lock, pending-state,
        # archive verification and compatibility gates, with no apply option.
        plan = argparse.Namespace(**(vars(args) | {"command": "update", "preview_snapshot": None}))
        result = execute(plan, deployment, source_factory)
        if args.interactive and result == 0:
            review_release_preview(plan.preview_snapshot)
        return result
    if args.command == "down":
        checked_dir(deployment.root)
        checked_dir(deployment.state)
        with deployment.lock():
            return mutate(args, deployment, source_factory)
    deployment.verify_layout()
    if args.command == "cleanup":
        with deployment.lock():
            return storage_cleanup(deployment, args)
    if args.command == "config" and args.config_action in {"show", "check", "diff", "history"}:
        deployment.show_config(deployment.pointer("current"), args.config_action)
        return 0
    with deployment.lock():
        try:
            return mutate(args, deployment, source_factory)
        except (ReleaseError, OSError, ValueError, subprocess.TimeoutExpired) as problem:
            if args.command != "compose" and not getattr(args, "dry_run", False):
                pending = deployment.read_pending()
                source = deployment.pointer("current", required=False)
                operation = "config-" + args.config_action if args.command == "config" else args.command
                deployment.log(operation, pending["source"] if pending else source.name if source else None,
                               pending["target"] if pending else None, "failed",
                               pending.get("backup") if pending else None,
                               pending.get("changed", ()) if pending else (),
                               reason=getattr(problem, "code", type(problem).__name__),
                               stage=getattr(problem, "stage", None), service=getattr(problem, "service", None))
            raise


def mutate(args, deployment, source_factory):
    if args.command == "recover":
        deployment.recover(args)
        return 0
    if args.command == "restore-finish":
        deployment.finish_restore(args.restore_id)
        return 0
    pending = deployment.read_pending()
    if pending and pending["operation"] == "restore" and pending["phase"] == RESTORE_REVIEW:
        if args.command == "admin" and args.admin_action in {"list", "recover"}:
            demand(not getattr(args, "adopt_legacy_owner", False), "Only existing OWNER recovery is allowed during reconciliation")
            deployment.local_admin(args)
            return 0
        raise ReleaseError("Restore is awaiting reconciliation. Run vpnshop status and vpnshop restore-finish.")
    demand(not pending, "An operation is interrupted. Run vpnshop status and vpnshop recover.")
    if args.command == "down":
        deployment.stop_project()
        return 0
    current = deployment.pointer("current")
    if args.command == "admin":
        deployment.local_admin(args)
    elif args.command == "configure":
        ConfigurationEditor(deployment, current).run(draft_only=args.draft_only, plain=getattr(args,"plain",False))
    elif args.command == "config":
        deployment.config_change(current, rollback=args.config_action == "rollback", yes=args.yes)
    elif args.command == "up":
        deployment.up()
    elif args.command == "restart":
        deployment.service_operation(args.command, getattr(args, "service", None))
    elif args.command == "update":
        deployment.update(args, source_factory(args.github_token_file))
    elif args.command == "rollback":
        deployment.rollback(args)
    elif args.command == "backup":
        demand(deployment.role != "edge", "This Edge has no local PostgreSQL database")
        with progress("Create and verify encrypted database backup", operation="Backup"):
            deployment.backup(Runtime(deployment, current, allow_pull=True))
    elif args.command == "restore":
        deployment.restore(args.backup)
    elif args.command == "compose":
        command = args.compose_args
        # Expose a bounded operator view. Workload mutations go through the recovery-aware commands.
        read_commands = {"ps", "top", "images", "port"}
        demand(command and (command[0] in read_commands or command == ["config", "--services"]) and
               not any(arg.startswith(("--env", "--file", "--project")) or arg in ("-f", "-p") for arg in command[1:]),
               "Use compose ps, top, images, port or config --services. Workload changes use the VPNShop lifecycle commands.")
        runtime = Runtime(deployment, current, read_only=True)
        runtime.resolve_billing()
        runtime.compose(*command, stdout=None)
    return 0


def cli_requirements(args):
    if args.command != "version":
        demand(os.geteuid() == 0, "Run administrative VPNShop commands with sudo/root")
        required = () if args.command in {"status", "doctor", "menu", "history"} else ("docker",) if args.command in {"down", "cleanup"} else (
            "docker", "curl", "tar", "sha256sum", "openssl", "flock")
        for name in required:
            demand(shutil.which(name), f"Required tool is unavailable: {name}")


def main(argv=None):
    cli = parser()
    args = cli.parse_args(argv)
    if args.command == "help":
        cli.print_help()
        return 0
    cli_requirements(args)
    if getattr(args, "plain", False):
        os.environ["VPNSHOP_PLAIN"] = "1"
    return execute(args, Deployment())


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ReleaseError as problem:
        sys.exit(f"MZT / VPNSHOP · ERROR · {problem}")
    except (OSError, ValueError, KeyError, TypeError, AttributeError, tarfile.TarError, subprocess.TimeoutExpired):
        sys.exit("MZT / VPNSHOP · ERROR · Invalid installation state, inaccessible data or operation timed out.")
    except Exception as problem:
        if type(problem).__module__ == "vpnshop_preflight" and type(problem).__name__ == "Invalid":
            sys.exit(f"MZT / VPNSHOP · PREFLIGHT · {problem}")
        raise
