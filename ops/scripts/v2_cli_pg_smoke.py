#!/usr/bin/env python3
"""Exercise the CLI's logical recovery against only the disposable V2 Compose project."""
import os
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, Request
from urllib.error import HTTPError
import sys
from unittest.mock import patch

import vpnshop_cli as cli
import v2_release as release
from release_bundle import NOTE_FIELDS, demand, unpack


def main(arguments):
    project = os.environ["COMPOSE_PROJECT_NAME"]
    demand(project.startswith("mzt-ci-single-"), "Use only a disposable V2 Single project")
    scratch = Path(arguments[0])
    class SmokeDeployment(cli.Deployment):
        @property
        def project(self):
            return project

    deployment = SmokeDeployment(scratch / "installation", scratch / "not-installed")
    for path in (deployment.root, deployment.state, deployment.releases, deployment.backups,
                 deployment.secrets, deployment.config.parent):
        path.mkdir(mode=0o700)
    cli.atomic(deployment.config, b"# Disposable restore fixture\n")
    (deployment.state / "role").write_text("single\n")
    (deployment.state / "role").chmod(0o600)
    sha = release.git("rev-parse", "HEAD")
    notes = dict.fromkeys(NOTE_FIELDS, "Disposable PostgreSQL 17 recovery smoke.")
    notes["coordination"] = "compatible"
    archive = release.make_bundle(scratch / "candidate", "v0.0.0", sha,
                                  release.fixture_entries(sha, release.fingerprints()),
                                  release.migration_history(), None, notes)
    selected = deployment.releases / "v0.0.0"
    selected.mkdir()
    unpack(archive, selected)
    deployment.switch("current", selected)
    original = cli.Runtime

    class FixtureRuntime(original):
        stack = arguments[1:]

        def __init__(self, installed, path, **kwargs):
            self.command, self.env = ["docker", "compose", *self.stack], os.environ.copy()
            self.project = project
            self.release, self.role, self.secrets = path, installed.role, installed.secrets
            config = self.compose("--profile", "*", "config", "--format", "json")
            self.config = cli.json.loads(config.stdout)
            self.services = self.config["services"]
            self.values, self.history, self.metadata = cli.manifest(path)
            self.flags, self.settings = set(), {}

        def config_material(self):
            return {}

        def https_health(self, service, **kwargs):
            # TLS/ACL is independently covered in the same smoke. Passwords never reach the host.
            return True

        def verify_served_tls(self):
            # This fixture does not read the operator files mounted by the CI host.
            pass

        def verify_listener(self, service):
            # The recovery scenario checks the published private bind independently.
            # The standalone package job checks the real listener protocol and files.
            self.https_health(service, check_internal=False)

    with patch.object(cli, "Runtime", FixtureRuntime), patch.object(cli, "ask"):
        runtime = cli.Runtime(deployment, selected)
        demand(runtime.inventory()[0] == runtime.history, "Live migration checksums differ")
        demand(runtime.resolve_billing() == "empty", "Fresh fixture unexpectedly has a financial footprint")
        runtime.reconcile_inactive()
        demand("billing" not in runtime.active(), "Empty fixture still expects Billing")
        mail_at = FixtureRuntime.stack.index("ops/compose/mail.yml")
        demand(FixtureRuntime.stack[mail_at - 1] == "-f", "Mail overlay must be a separate Compose file")

        class NoMailRuntime(FixtureRuntime):
            stack = FixtureRuntime.stack[:mail_at - 1] + FixtureRuntime.stack[mail_at + 1:]

        class ConfigRuntime(FixtureRuntime):
            def __init__(self, installed, path, *, revision=None, draft=False, **kwargs):
                revision = None if draft else revision or installed.config_state()["active"]
                operator, _ = installed.config_paths(revision)
                self.api = cli.module(release.ROOT / "ops/scripts/preflight.py")
                selected_settings = self.api.read_settings(operator)
                mode = selected_settings["PUBLIC_INGRESS_MODE"]
                stack = self.stack[:]
                if mode == "external-http":
                    index = stack.index("ops/compose/ingress.monitor.public.yml")
                    stack[index] = "ops/compose/ingress.public.http.yml"
                self.stack = stack
                self.external_env = {}
                if mode == "external-http":
                    self.external_env = {"PUBLIC_INGRESS_MODE": mode, "PUBLIC_TRUSTED_PROXIES": "127.0.0.1",
                                         "V2_PUBLIC_INGRESS_AUTHORITY": "public.mzt.test:18443",
                                         "V2_PUBLIC_INGRESS_TARGET": "8080",
                                         "V2_PUBLIC_INGRESS_PORT": selected_settings["PUBLIC_HTTP_PORT"]}
                if selected_settings.get("PUBLIC_BIND_IP"):
                    self.external_env["PUBLIC_BIND_IP"] = selected_settings["PUBLIC_BIND_IP"]
                super().__init__(installed, path, **kwargs)
                self.env.update(self.external_env)
                self.settings = selected_settings

            def compose(self, *args, **kwargs):
                self.env.update(self.external_env)
                return super().compose(*args, **kwargs)

            def ensure_images(self, **kwargs):
                images = {self.services[name]["image"] for name in self.active()}
                cli.call(["docker", "image", "inspect", *sorted(images)])

            def validate_owners(self):
                # The real Single smoke already validated the files against the daemon and
                # assigned runtime ownership. This fixture cannot read the keys as the CI UID.
                pass

        def live_ids(view):
            return {name: item["ID"] for name, item in view.containers().items() if item["State"] == "running"}

        def database_identity(view, container):
            # Docker does not guarantee order in .Mounts. Compare the actual PostgreSQL
            # named volume, its source and the database OID independently of TLS binds.
            data_mount = cli.call(["docker", "inspect", "--format",
                                   '{{range .Mounts}}{{if eq .Destination "/state/db"}}'
                                   '{{.Type}}|{{.Name}}|{{.Source}}{{end}}{{end}}', container]).stdout.strip()
            demand(data_mount.startswith(b"volume|") and data_mount.split(b"|")[1], "Missing PostgreSQL named volume")
            oid = view.sql("SELECT oid FROM pg_database WHERE datname='vpnshop';", "postgres")
            demand(oid.isdecimal(), "Missing PostgreSQL database OID")
            return data_mount, oid

        print("Apply and roll back a selective ingress configuration through the CLI.", flush=True)
        with patch.object(cli, "Runtime", ConfigRuntime):
            def configure(action):
                args = cli.parser().parse_args(["config", action, "--yes"])
                return cli.execute(args, deployment)

            cli.atomic(deployment.config, b"PUBLIC_INGRESS_MODE=direct\n")
            deployment.record_existing_config(selected)
            before = live_ids(cli.Runtime(deployment, selected))
            database_before = database_identity(runtime, before["db"])
            old_revision = deployment.config_state()["active"]
            cli.atomic(deployment.config, b"PUBLIC_INGRESS_MODE=external-http\nPUBLIC_HTTP_PORT=18080\n")
            configure("apply")
            view = cli.Runtime(deployment, selected)
            applied = live_ids(view)
            expected_changed = {"public-edge", "exporter"}
            demand({name for name in before if before[name] != applied[name]} == expected_changed,
                   "Ingress apply recreated unrelated services or missed affected services")
            demand(view.compose("exec", "-T", "public-edge", "wget", "-q", "-O", "/dev/null",
                                "http://127.0.0.1:8082/api/ready").returncode == 0, "Internal readiness failed")
            request = Request("http://127.0.0.1:18080/", headers={"Host": "public.mzt.test:18443"})
            try:
                build_opener(ProxyHandler({})).open(request, timeout=5).close()
            except HTTPError as error:
                demand(error.code == 403, "Public listener did not reject an unforwarded connection")
            else:
                raise AssertionError("Public listener accepted an unforwarded connection")
            configure("apply")
            demand(live_ids(view) == applied, "Identical config unexpectedly recreated containers")
            view.compose("stop", "public-edge")
            configure("apply")
            demand(live_ids(view) == applied, "Drift recovery did not restart the same stopped container")
            cli.atomic(deployment.config, b"PUBLIC_INGRESS_MODE=external-http\nPUBLIC_HTTP_PORT=bad-draft\n")
            configure("rollback")
            demand(deployment.config_state()["active"] == old_revision and b"bad-draft" in deployment.config.read_bytes(),
                   "Rollback lost the revision or edited draft")
            rolled_back = live_ids(cli.Runtime(deployment, selected))
            demand({name for name in before if before[name] != rolled_back[name]} == expected_changed,
                   "Ingress rollback recreated unrelated services")
            demand(database_identity(runtime, rolled_back["db"]) == database_before,
                   "Ingress transition changed PostgreSQL volume or database OID")

        # Use a temporary local address on the disposable CI host to reproduce a
        # missing private interface and its late return. Never widen the listener.
        address = "10.246.237.63"
        interfaces = cli.host_interfaces()
        demand(interfaces is not None and not any(str(item.ip) == address
               for entries in interfaces.values() for item in entries), "Private-bind fixture address is not free")
        addr = ["sudo", "-n", "ip", "address"]
        with patch.object(cli, "Runtime", ConfigRuntime):
            args = cli.parser().parse_args(["config", "apply", "--yes"])
            restart = cli.parser().parse_args(["restart", "public-edge"])
            rollback = cli.parser().parse_args(["config", "rollback", "--yes"])
            cli.atomic(deployment.config, f"PUBLIC_INGRESS_MODE=external-http\nPUBLIC_BIND_IP={address}\n"
                       "PUBLIC_HTTP_PORT=18080\n".encode())
            try:
                cli.execute(args, deployment)
            except cli.ReleaseError as error:
                demand("cannot bind" in str(error), str(error))
            else:
                raise AssertionError("A missing interface passed configuration preflight")
            cli.call(addr + ["add", f"{address}/32", "dev", "lo"])
            try:
                cli.execute(args, deployment)
                view = cli.Runtime(deployment, selected)
                view.compose("stop", "public-edge")
                cli.call(addr + ["del", f"{address}/32", "dev", "lo"])
                try:
                    cli.execute(restart, deployment)
                except cli.ReleaseError as error:
                    demand("address" in str(error) and "absent" in str(error), str(error))
                else:
                    raise AssertionError("A missing private interface started the listener")
                demand(view.containers()["public-edge"]["State"] != "running", "Listener started without its private address")
                cli.call(addr + ["add", f"{address}/32", "dev", "lo"])
                cli.execute(restart, deployment)
                mapping = view.compose("port", "public-edge", "8080").stdout.decode().strip()
                demand(mapping == address + ":18080", "Listener recovery changed the bind address")
                demand(live_ids(view)["db"] == rolled_back["db"], "Listener recovery restarted PostgreSQL")
            finally:
                try:
                    if deployment.config_state()["active"] != old_revision:
                        cli.execute(rollback, deployment)
                finally:
                    cli.call(addr + ["del", f"{address}/32", "dev", "lo"], check=False)

        queue = "SELECT id FROM \"NotificationOutbox\" ORDER BY id;"
        queued_messages = runtime.sql(queue)
        demand(queued_messages and runtime.containers()["notifications"]["State"] == "running", "Mail fixture is not active")
        no_mail = NoMailRuntime(deployment, selected)
        no_mail.start()
        no_mail.verify_live()
        demand(not any(row[1] == "notifications" for row in no_mail.project_containers()), "SMTP worker survived overlay removal")
        demand(runtime.sql(queue) == queued_messages, "Enabling or disabling SMTP changed the persisted queue")
        runtime.start()
        runtime.verify_live()
        demand(runtime.containers()["notifications"]["State"] == "running", "SMTP worker did not restart after re-enabling")

        runtime.sql("""INSERT INTO "Plan"(id,code,name,"deviceLimit")
                    VALUES ('cli-backup-baseline','cli-backup-baseline','CLI backup baseline',3);""")
        original_oid = runtime.sql("SELECT oid FROM pg_database WHERE datname='vpnshop';", "postgres")
        volume = runtime.compose("ps", "-q", "db").stdout
        print("Verify and export the synthetic backup.", flush=True)
        backup = deployment.backup(runtime)
        runtime.sql("""INSERT INTO "Plan"(id,code,name,"deviceLimit")
                    VALUES ('cli-after-backup','cli-after-backup','CLI after backup',3);""")
        def fails(action, message):
            try:
                action()
            except cli.ReleaseError as problem:
                demand(message in str(problem), str(problem))
            else:
                raise AssertionError("Expected failure: " + message)

        def only_database():
            demand({row[1] for row in runtime.project_containers()} == {"db"}, "Restore left restartable workloads")

        print("Interrupt restore before and after the database swap.", flush=True)
        sql = FixtureRuntime.sql

        def interrupt_swap(apply_swap):
            def interrupted(instance, statement, *args, **kwargs):
                if "RENAME TO vpnshop" in statement:
                    if apply_swap:
                        sql(instance, statement, *args, **kwargs)
                    raise cli.ReleaseError("Injected interruption at database swap")
                return sql(instance, statement, *args, **kwargs)
            return patch.object(FixtureRuntime, "sql", interrupted)

        recover = cli.parser().parse_args(["recover"])
        with interrupt_swap(False):
            fails(lambda: deployment.restore(backup), "Injected interruption")
        only_database()
        demand(runtime.sql("SELECT oid FROM pg_database WHERE datname='vpnshop';", "postgres") == original_oid,
               "Database swapped before the injected failure")
        with interrupt_swap(True):
            fails(lambda: deployment.recover(recover), "Injected interruption")
        only_database()
        pending = deployment.read_pending()
        demand(pending["phase"] == "swap-prepared" and pending["oldOid"] == original_oid, "Missing recovery journal")
        safe_backup = pending["safetyBackup"]
        demand(safe_backup and safe_backup != backup, "Missing defensive backup")
        deployment.recover(recover)
        deployment.recover(recover)
        demand(deployment.read_pending()["phase"] == cli.RESTORE_REVIEW, "Recovery bypassed reconciliation")
        only_database()
        for args in (["up"], ["restart"], ["restart", "public-api"], ["update", "latest"], ["backup"]):
            fails(lambda: cli.execute(cli.parser().parse_args(args), deployment), "awaiting reconciliation")
        fails(lambda: deployment.recover(cli.parser().parse_args(["recover", "--cancel", "--yes"])), "Cannot cancel")
        fails(lambda: deployment.finish_restore("wrong-operation"), "Confirmation ID")
        runtime.compose("restart", "db")
        runtime.start("db")
        only_database()
        demand(runtime.compose("ps", "-q", "db").stdout == volume, "Database container changed during logical restore")
        demand(runtime.sql("""SELECT count(*)=1 AND bool_and(id='cli-backup-baseline')
                    FROM "Plan" WHERE id IN ('cli-backup-baseline','cli-after-backup');""") == "t", "Restored dataset differs")
        demand(runtime.sql("SELECT oid FROM pg_database WHERE datname='vpnshop';", "postgres") != original_oid,
               "Recovery did not switch database identity")
        demand(runtime.sql(f"SELECT oid FROM pg_database WHERE datname='{pending['retained']}' AND NOT datallowconn;",
                           "postgres") == original_oid, "Original database was not retained with connections disabled")
        demand(runtime.inventory()[0] == runtime.history, "Restored PostgreSQL history did not verify")
        deployment.backup_record(safe_backup, runtime)
        restore_id = pending["scratch"]
        with patch.object(FixtureRuntime, "verify_live", side_effect=cli.ReleaseError("Injected readiness failure")):
            fails(lambda: deployment.finish_restore(restore_id), "Injected readiness failure")
        only_database()
        demand(deployment.read_pending()["phase"] == cli.RESTORE_REVIEW, "Readiness failure dropped the restore barrier")
        with patch.object(cli, "ask", side_effect=cli.ReleaseError("Operation was not confirmed")) as confirm:
            fails(lambda: deployment.finish_restore(restore_id), "not confirmed")
            demand(confirm.call_args.kwargs.get("phrase") == restore_id, "Confirmation is not tied to this restore")
        only_database()
        deployment.finish_restore(restore_id)
        demand(deployment.read_pending() is None, "Successful finish left a pending operation")
        runtime = cli.Runtime(deployment, selected)
        demand(runtime.resolve_billing() == "retained", "Retained PostgreSQL database must keep Billing active")
        runtime.verify_live()
        smoke_stop(deployment, runtime)
    print("PASS: SMTP reconciliation, PostgreSQL 17 backup, interrupted swap, durable review and explicit restore completion.")


def smoke_stop(deployment, runtime):
    images = runtime.config["services"]["public-api"]["image"]
    unrelated = cli.call(["docker", "run", "-d", "--label", f"com.docker.compose.project={deployment.project}-unrelated",
                          "--entrypoint", "node", images, "-e", "setInterval(() => {}, 1000)"],
                         timeout=30).stdout.decode().strip()
    operator, _ = deployment.config_paths(deployment.config_state()["active"])
    original = operator.read_bytes()
    running = {row[0] for row in cli.project_containers(deployment.project) if row[2] == "running"}
    try:
        cli.atomic(operator, b"broken applied settings\n")
        with patch.object(cli, "Runtime", side_effect=AssertionError("down attempted to build Runtime")):
            cli.execute(cli.parser().parse_args(["down"]), deployment)
        demand(cli.call(["docker", "inspect", "--format", "{{.State.Running}}", unrelated]).stdout.strip() == b"true",
               "Scoped down stopped a container owned by another Compose project")
        stopped = {row[0] for row in cli.project_containers(deployment.project) if row[2] == "exited"}
        demand(running <= stopped, "Scoped down removed or failed to stop an installed workload")
    finally:
        cli.atomic(operator, original)
        cli.call(["docker", "rm", "-f", unrelated], check=False)
        runtime.start()
        runtime.verify_live()


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (cli.ReleaseError, AssertionError, OSError) as problem:
        if os.environ.get("GITHUB_ACTIONS") == "true":
            # All paths and input data in this job are disposable fixtures.
            print("::error::V2 restore smoke: " + str(problem).replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A"),
                  file=sys.stderr)
        sys.exit(str(problem))
