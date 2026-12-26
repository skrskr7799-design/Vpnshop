#!/usr/bin/env python3
"""Regression checks for the VPS command failures."""
import errno
import contextlib
import io
import ipaddress
import json
import os
import pty
import re
import sys
from pathlib import Path
import socket
import select
import subprocess
import unittest
from tempfile import TemporaryDirectory
from threading import Event
from types import SimpleNamespace
from unittest.mock import Mock, PropertyMock, patch

import preflight
import vpnshop_cli as cli


class BillingLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.runtime = object.__new__(cli.Runtime)
        self.runtime.env = {}
        self.runtime.services = {
            "billing": {"profiles": ["monitoring"], "environment": {"BILLING_MODE": "disabled"}},
            "db": {}, "public-api": {"environment": {"PAYMENTS_ENABLED": "false"}},
        }

    def test_only_positive_empty_evidence_suspends_the_service(self):
        with patch.object(self.runtime, "sql", side_effect=["empty", "retained"]) as query:
            self.assertNotIn("billing", self.runtime.active())
            self.assertEqual(self.runtime.env["V2_BILLING_PROFILE"], "billing-dormant")
            self.assertNotIn("billing", self.runtime.active())
            query.assert_called_once()
            self.assertIn("BEGIN READ ONLY", query.call_args.args[0])
            self.assertIn('public."WebhookEvent"', query.call_args.args[0])
            for obligation in ('public."RefundDecision"', 'public."ReversalWork"', 'public."DisputeEvidence"',
                               'mzt_finance.scope', 'mzt_finance.task', 'mzt_finance.flight', 'mzt_finance.progress'):
                self.assertIn(obligation, query.call_args.args[0])
            self.assertIn("'mzt_retained_'", query.call_args.args[0])
            self.assertEqual(self.runtime.resolve_billing(refresh=True), "retained")
            self.assertIn("billing", self.runtime.active())
            self.assertNotIn("V2_BILLING_PROFILE", self.runtime.env)

    def test_unknown_and_error_keep_finance_in_expected_topology(self):
        for value in ("unexpected", cli.ReleaseError("database unavailable"), subprocess.TimeoutExpired("sql", 8)):
            with self.subTest(value=value), patch.object(self.runtime, "sql", side_effect=[value]):
                self.assertEqual(self.runtime.resolve_billing(refresh=True), "unknown")
                self.assertIn("billing", self.runtime.active())

    def test_admission_or_legacy_release_never_uses_empty_database_to_disable(self):
        with patch.object(self.runtime, "sql") as query:
            self.runtime.services["public-api"]["environment"]["PAYMENTS_ENABLED"] = "true"
            self.assertEqual(self.runtime.resolve_billing(), "unknown")
            self.assertIn("billing", self.runtime.active())
            del self.runtime.services["billing"]["profiles"]
            self.assertEqual(self.runtime.resolve_billing(), "legacy")
            self.assertIn("billing", self.runtime.active())
            query.assert_not_called()


class ContainerAttachmentTests(unittest.TestCase):
    def setUp(self):
        self.runtime = object.__new__(cli.Runtime)
        self.runtime.env = {}
        self.runtime.services = {"web": {"networks": {"assets": {}}}}
        self.runtime.config = {"networks": {"assets": {"name": "vpnshop-single_assets"}}}

    def test_compose_json_formats_and_container_ids(self):
        for size in (12, 64):
            row = {"Service": "web", "ID": "a" * size, "State": "running", "Name": "vpnshop-single-web-1"}
            oneoff = row | {"Name": "vpnshop-single-web-run-oneoff"}
            for output in (json.dumps([row, oneoff]), "\n" + json.dumps(oneoff) + "\n  \n" + json.dumps(row)):
                with self.subTest(size=size, output=output), \
                     patch.object(self.runtime, "compose", return_value=SimpleNamespace(stdout=output.encode())) as compose, \
                     patch.object(cli, "call", return_value=SimpleNamespace(
                         stdout=b'{"vpnshop-single_assets":{}}')) as inspect:
                    listed = self.runtime.containers()
                    self.assertEqual(listed, {"web": row})
                    compose.assert_called_once_with("ps", "--all", "--format", "json")
                    self.assertIn("checked 1/1", self.runtime.check_attachments(listed))
                    self.assertEqual(inspect.call_args.args[0][0:4], ["docker", "inspect", "--type", "container"])
                    self.assertEqual(inspect.call_args.args[0][-1], row["ID"])

    def test_invalid_ids_cannot_reach_docker_inspect(self):
        for identity in ("a" * 11, "1" * 65, "g" * 12, "--format=json", "", None):
            with self.subTest(identity=identity), patch.object(cli, "call") as inspect:
                with self.assertRaisesRegex(cli.ReleaseError, "Invalid Docker container identity"):
                    self.runtime.check_attachments({"web": {"State": "running", "ID": identity}})
                inspect.assert_not_called()
        self.assertFalse(cli.matches(cli.HEX, "1" * 12))

    def test_missing_and_stopped_containers_report_check_not_performed(self):
        for containers in ({}, {"web": {"State": "exited"}}):
            with patch.object(cli, "call") as inspect:
                self.assertEqual(self.runtime.check_attachments(containers), "NOT CHECKED: no running services")
                inspect.assert_not_called()

    def test_inspect_errors_and_network_mismatches_remain_diagnostic_errors(self):
        containers = {"web": {"State": "running", "ID": "a" * 12}}
        outputs = [(1, b"", "docker operation failed"), (0, b"{}", "network attachments differ"),
                   (0, b'{"vpnshop-single_assets":{}, "unexpected":{}}', "network attachments differ"),
                   (0, b"null", "invalid Docker network attachments")]
        for code, body, message in outputs:
            with self.subTest(message=message, body=body), patch.object(
                    cli.subprocess, "run", return_value=SimpleNamespace(returncode=code, stdout=body, stderr=b"secret-dsn")):
                results = cli.DiagnosticChecks()
                with contextlib.redirect_stdout(io.StringIO()) as output:
                    results.check("Docker attachments", lambda: self.runtime.check_attachments(containers))
                self.assertFalse(results.good)
                self.assertIn(message, output.getvalue())
                self.assertNotIn("secret-dsn", output.getvalue())


class OAuthConfigurationTests(unittest.TestCase):
    def test_recorded_topology_ignores_only_unmounted_oauth_material(self):
        baseline = {"PUBLIC_HOST": "shop.example.test", "PUBLIC_ORIGIN": "https://shop.example.test",
                    "ADMIN_HOSTNAME": "admin.example.test", "ADMIN_ORIGIN": "https://admin.example.test",
                    "ADMIN_BIND_IP": "127.0.0.1", "ADMIN_ACCESS_MODE": "local", "ADMIN_CLIENT_CIDRS": "127.0.0.1/32",
                    "ADMIN_TLS_PORT": "8443"}
        with TemporaryDirectory() as folder:
            secrets = Path(folder)
            for provider in ("google", "telegram"):
                with self.subTest(provider=provider):
                    material = secrets / f"{provider}_client_secret"
                    material.write_text("synthetic-provider-material")
                    with self.assertRaisesRegex(preflight.Invalid, f"{provider} client ID and secret"):
                        preflight.design("single", baseline, secrets)
                    _, modules, flags = preflight.design_recorded("single", baseline, secrets)
                    self.assertNotIn(f"oauth.{provider}", modules)
                    self.assertNotIn(provider, flags)
                    candidate = baseline | {provider.upper() + "_CLIENT_ID": "123456",
                                            provider.upper() + "_AUTH_ENABLED": "true",
                                            "TELEGRAM_OIDC_VERIFIED": "true", "MZT_ENABLE_OAUTH_EGRESS": "1"}
                    _, modules, flags = preflight.design("single", candidate, secrets)
                    self.assertIn(f"oauth.{provider}", modules)
                    self.assertIn(provider, flags)
                    candidate.pop(provider.upper() + "_CLIENT_ID")
                    with self.assertRaises(preflight.Invalid):
                        preflight.design_recorded("single", candidate, secrets)
                    material.unlink()


class StartupFeedbackTests(unittest.TestCase):
    def test_heartbeat_stops_on_failure_and_reports_only_safe_phase(self):
        seen = Event()
        output = []
        def emit(label, message):
            output.append((label, message))
            if "still running" in message:
                seen.set()

        with patch.object(cli, "safe_line", side_effect=emit):
            with self.assertRaisesRegex(cli.ReleaseError, "secret failure details"):
                with cli.progress("Fixed phase", interval=0.01, operation="Up"):
                    self.assertTrue(seen.wait(1))
                    raise cli.ReleaseError("secret failure details")
        self.assertEqual(output[0], ("Up", "Fixed phase"))
        self.assertEqual(output[-1], ("Up", "Fixed phase · FAILED"))
        self.assertNotIn("secret", str(output))

    def test_pulls_number_only_missing_unique_images_and_redacts_process_output(self):
        runtime = object.__new__(cli.Runtime)
        runtime.config = {"services": {"cached": {"image": "cached"}, "web": {"image": "missing1"},
                                       "api": {"image": "missing1"}, "db": {"image": "missing2"}}}
        def docker(args, **kwargs):
            missing = args[1:3] == ["image", "inspect"] and args[-1] != "cached"
            fails = args[1] == "pull" and args[-1] == "missing2"
            return SimpleNamespace(returncode=int(missing or fails), stdout=b"secret-dsn",
                                   stderr=b"pull access denied: secret-token")
        with patch.object(cli.subprocess, "run", side_effect=docker) as runner, \
             contextlib.redirect_stdout(io.StringIO()) as output:
            with self.assertRaisesRegex(cli.ReleaseError, "Registry access was refused"):
                runtime.ensure_images(show_progress=True, operation="Up")
        self.assertEqual([op.args[0][-1] for op in runner.call_args_list if op.args[0][1] == "pull"],
                         ["missing1", "missing2"])
        self.assertIn("Pull image 1/2 · api, web · OK", output.getvalue())
        self.assertIn("Pull image 2/2 · db · FAILED", output.getvalue())
        self.assertNotIn("secret-", output.getvalue())

    def test_clean_and_repeat_start_use_same_lifecycle_and_report_skips_truthfully(self):
        for fresh in (True, False):
            with self.subTest(fresh=fresh):
                release = Path("v2.4.0")
                deployment = cli.Deployment(Path("/unused"))
                runtime = Mock(history={"migration": "digest"})
                runtime.inventory.return_value = ({} if fresh else runtime.history, 0, 170000)
                with patch.object(cli.Deployment, "role", new_callable=PropertyMock, return_value="single"), \
                     patch.object(deployment, "pointer", return_value=release), \
                     patch.object(deployment, "config_state", return_value={"active": None if fresh else "recorded"}), \
                     patch.object(deployment, "notify_unapplied_draft"), \
                     patch.object(deployment, "stage_config", return_value="baseline"), \
                     patch.object(deployment, "save_config_material"), patch.object(deployment, "prune_config"), \
                     patch.object(deployment, "commit_config") as commit, patch.object(deployment, "completed"), \
                     patch.object(cli, "Runtime", return_value=runtime), \
                     contextlib.redirect_stdout(io.StringIO()) as output:
                    deployment.up()
                self.assertEqual(runtime.migrate.call_count, int(fresh))
                self.assertEqual(commit.call_count, int(fresh))
                self.assertEqual([item.args for item in runtime.start.call_args_list], [("db",), ()])
                self.assertIn("Check service readiness and ingress · OK", output.getvalue())
                if fresh:
                    self.assertIn("Initialize database and verify migrations · OK", output.getvalue())
                else:
                    self.assertIn("Apply migrations · SKIPPED", output.getvalue())
                    self.assertNotIn("Initialize database", output.getvalue())


class OperationsTests(unittest.TestCase):
    def test_docker_diagnostics_only_print_trusted_details(self):
        for detail, code, service in (
            (b"vpnshop-single-db-1 Error: range of CPUs is from 0.01 to 1.00", "RESOURCE_LIMIT", "db"),
            (b"vpnshop-single-admin-api-1 is unhealthy", "UNHEALTHY", "admin-api"),
            (b"unexpected test DSN", "DOCKER_FAILED", None),
        ):
            failure = cli.docker_failure(subprocess.CompletedProcess([], 1, b"", detail + b" fixture-sensitive-body"),
                                         "start", ("db", "admin-api", "api"))
            self.assertEqual((failure.stage, failure.code, failure.service), ("start", code, service))
            self.assertNotIn("fixture-sensitive-body", str(failure))
        failure = cli.docker_failure(subprocess.CompletedProcess([], 1, b"", b"unauthorized"), "pull", ("web",))
        self.assertEqual((failure.stage, failure.code, failure.service), ("pull", "REGISTRY_AUTH", "web"))

    def test_external_http_readiness_needs_no_tls_or_external_proxy(self):
        runtime = object.__new__(cli.Runtime)
        runtime.services = {"public-edge": {"ports": [{"host_ip": "127.0.0.1", "published": "18080"}]}}
        runtime.settings = {"PUBLIC_HOST": "shop.example.test", "PUBLIC_INGRESS_MODE": "external-http",
                            "V2_PUBLIC_INGRESS_AUTHORITY": "shop.example.test:9443"}
        runtime.config = {"secrets": {}}
        with patch.object(cli, "call", return_value=SimpleNamespace(returncode=0, stdout=b"403")) as curl, \
             patch.object(runtime, "compose", return_value=SimpleNamespace(
                 returncode=0, stderr=b"  HTTP/1.1 200 OK\r\n")) as compose:
            self.assertFalse(runtime.https_health("public-edge"))
            command, = curl.call_args.args
            self.assertNotIn("--cacert", command)
            self.assertIn("Host: shop.example.test:9443", command)
            self.assertEqual(command[-1], "http://shop.example.test:18080/")
            self.assertEqual([item.args[-1] for item in compose.call_args_list],
                             ["http://127.0.0.1:8082/", "http://127.0.0.1:8082/api/ready"])
        with patch.object(cli, "call", return_value=SimpleNamespace(returncode=0, stdout=b"200")), \
             patch.object(runtime, "compose") as compose:
            with self.assertRaisesRegex(cli.ReleaseError, "HTTP readiness probe failed"):
                runtime.https_health("public-edge")
            compose.assert_not_called()

    def recovery_runtime(self):
        runtime = object.__new__(cli.Runtime)
        runtime.services = {
            "db": {"image": "db"},
            "public-api": {"image": "app"},
            "public-edge": {"image": "edge", "ports": [{"host_ip": "127.0.0.1", "published": "18080"}]},
        }
        runtime.settings = {"PUBLIC_HOST": "shop.example.test", "PUBLIC_INGRESS_MODE": "external-http",
                            "V2_PUBLIC_INGRESS_AUTHORITY": "shop.example.test"}
        runtime.config = {"secrets": {}}
        runtime.containers = Mock(return_value={
            name: {"State": "running", "Health": "healthy", "Image": definition["image"], "ID": "a" * 64}
            for name, definition in runtime.services.items()
        })
        runtime.unexpected_live = Mock(return_value=[])
        runtime.verify_served_tls = Mock()
        return runtime

    def test_database_recovery_waits_for_fresh_app_and_ingress(self):
        runtime = self.recovery_runtime()
        # Both the direct API and the route through Nginx must actually recover,
        # even though Docker's cached health status is already healthy.
        app_statuses = iter((b"503", b"200", b"200"))
        ingress_statuses = iter((b"200", b"503", b"200", b"200"))
        now = [0.0]

        def probe(args, **_):
            return SimpleNamespace(returncode=0, stdout=next(app_statuses) if args[0] == "docker" else b"403")

        def ingress(*args, **_):
            status = next(ingress_statuses)
            return SimpleNamespace(returncode=int(status != b"200"), stderr=b"  HTTP/1.1 " + status + b" fixture\r\n")

        with patch.object(cli, "call", side_effect=probe), \
             patch.object(runtime, "compose", side_effect=ingress) as compose, \
             patch.object(cli, "monotonic", side_effect=lambda: now[0]), \
             patch.object(cli, "sleep", side_effect=lambda seconds: now.__setitem__(0, now[0] + seconds)) as wait:
            runtime.verify_live(wait_for_database=True)
        self.assertEqual(wait.call_count, 2)
        self.assertEqual(compose.call_count, 4)
        runtime.verify_served_tls.assert_called_once()

    def test_database_recovery_has_bounded_window(self):
        runtime = self.recovery_runtime()
        now = [0.0]

        def probe(args, **_):
            return SimpleNamespace(returncode=0, stdout=b"200" if args[0] == "docker" else b"403")

        def ingress(*args, **_):
            status = b"503" if args[-1].endswith("/api/ready") else b"200"
            return SimpleNamespace(returncode=int(status != b"200"),
                                   stderr=b"  HTTP/1.1 " + status + b" fixture\r\nX-Private: hidden-value\r\n")

        with patch.object(cli, "call", side_effect=probe), \
             patch.object(runtime, "compose", side_effect=ingress), \
             patch.object(cli, "DATABASE_RECOVERY_SECONDS", 4), \
             patch.object(cli, "monotonic", side_effect=lambda: now[0]), \
             patch.object(cli, "sleep", side_effect=lambda seconds: now.__setitem__(0, now[0] + seconds)) as wait:
            with self.assertRaises(cli.OperationError) as error:
                runtime.verify_live(wait_for_database=True)
        self.assertEqual(error.exception.code, "READINESS_TIMEOUT")
        self.assertIn("/api/ready: HTTP 503", str(error.exception))
        self.assertNotIn("hidden-value", str(error.exception))
        self.assertEqual(wait.call_count, 2)
        runtime.verify_served_tls.assert_not_called()

    def test_database_recovery_caps_each_subprocess_by_remaining_budget(self):
        runtime = self.recovery_runtime()
        now = [0.0]
        timeouts = []

        def run(args, **kwargs):
            timeouts.append(kwargs["timeout"])
            now[0] += 3
            return subprocess.CompletedProcess(args, 0, b"", b"")

        def verify(**_):
            cli.call(["docker", "ps"], timeout=20)
            cli.call(["openssl", "x509"], timeout=10)

        with patch.object(cli, "DATABASE_RECOVERY_SECONDS", 5), \
             patch.object(cli, "monotonic", side_effect=lambda: now[0]), \
             patch.object(cli.subprocess, "run", side_effect=run), \
             patch.object(runtime, "verify_live_once", side_effect=verify):
            with self.assertRaises(cli.OperationError) as error:
                runtime.verify_live(wait_for_database=True)
        self.assertEqual(error.exception.code, "READINESS_TIMEOUT")
        self.assertEqual(timeouts, [5, 2])
        self.assertIsNone(cli.READINESS_DEADLINE.get())

    def test_database_recovery_subprocess_timeout_releases_budget_for_rollback(self):
        runtime = self.recovery_runtime()

        def run(args, **kwargs):
            raise subprocess.TimeoutExpired(args, kwargs["timeout"], stderr=b"private fixture")

        with patch.object(cli, "DATABASE_RECOVERY_SECONDS", 5), \
             patch.object(cli, "monotonic", return_value=0), \
             patch.object(cli.subprocess, "run", side_effect=run) as command, \
             patch.object(runtime, "verify_live_once", side_effect=lambda **_: cli.call(
                 ["docker", "exec"], timeout=20, stage="ingress-probe", services=("public-edge",))):
            with self.assertRaises(cli.OperationError) as error:
                runtime.verify_live(wait_for_database=True)
            self.assertEqual(error.exception.code, "READINESS_TIMEOUT")
            self.assertEqual(error.exception.service, "public-edge")
            self.assertNotIn("private fixture", str(error.exception))
            self.assertIsNone(cli.READINESS_DEADLINE.get())
            with self.assertRaises(subprocess.TimeoutExpired):
                cli.call(["docker", "ps"], timeout=20)
        self.assertEqual([entry.kwargs["timeout"] for entry in command.call_args_list], [5, 20])

    def test_database_recovery_rejects_late_success_even_without_subprocess(self):
        runtime = self.recovery_runtime()
        now = [0.0]

        def verify(**_):
            now[0] = 60

        with patch.object(cli, "monotonic", side_effect=lambda: now[0]), \
             patch.object(runtime, "verify_live_once", side_effect=verify), patch.object(cli, "sleep") as wait:
            with self.assertRaises(cli.OperationError) as error:
                runtime.verify_live(wait_for_database=True)
        self.assertEqual(error.exception.code, "READINESS_TIMEOUT")
        wait.assert_not_called()
        self.assertIsNone(cli.READINESS_DEADLINE.get())

    def test_database_recovery_never_starts_subprocess_after_budget_expires(self):
        token = cli.READINESS_DEADLINE.set(10)
        try:
            with patch.object(cli, "monotonic", return_value=10), \
                 patch.object(cli.subprocess, "run") as command:
                with self.assertRaises(cli.OperationError) as error:
                    cli.call(["docker", "ps"], timeout=20)
            self.assertEqual(error.exception.code, "READINESS_TIMEOUT")
            command.assert_not_called()
        finally:
            cli.READINESS_DEADLINE.reset(token)

    def test_database_recovery_never_retries_external_guard_or_bad_internal_status(self):
        runtime = self.recovery_runtime()
        with patch.object(cli, "call", return_value=SimpleNamespace(returncode=0, stdout=b"200")), \
             patch.object(runtime, "compose") as compose, patch.object(cli, "sleep") as wait:
            with self.assertRaisesRegex(cli.ReleaseError, "HTTP readiness probe failed"):
                runtime.verify_live(wait_for_database=True)
            compose.assert_not_called()
            wait.assert_not_called()

        for stderr, code in (
            (b"  HTTP/1.1 403 Forbidden\r\nwget: server returned error: HTTP/1.1 403 Forbidden\r\n", 1),
            (b"  HTTP/1.1 302 Found\r\n  HTTP/1.1 200 OK\r\n", 0),
            (b"unrecognized output with a private marker", 1),
        ):
            with self.subTest(stderr=stderr), \
                 patch.object(runtime, "compose", return_value=SimpleNamespace(returncode=code, stderr=stderr)):
                with self.assertRaises(cli.OperationError) as error:
                    runtime.internal_ingress("public-edge")
                self.assertEqual(error.exception.code, "READINESS_FAILED")
                self.assertNotIn("private marker", str(error.exception))

    def test_database_recovery_never_retries_tls_failure(self):
        runtime = self.recovery_runtime()
        runtime.verify_served_tls.side_effect = cli.ReleaseError("Served TLS leaf differs from the configured certificate")
        with patch.object(cli, "call", side_effect=lambda args, **_: SimpleNamespace(
                returncode=0, stdout=b"200" if args[0] == "docker" else b"403")), \
             patch.object(runtime, "compose", return_value=SimpleNamespace(
                 returncode=0, stderr=b"  HTTP/1.1 200 OK\r\n")), patch.object(cli, "sleep") as wait:
            with self.assertRaisesRegex(cli.ReleaseError, "Served TLS leaf differs"):
                runtime.verify_live(wait_for_database=True)
        wait.assert_not_called()

    def test_database_recovery_only_requested_for_database_convergence(self):
        runtime = self.recovery_runtime()
        runtime.reconcile_inactive = Mock()
        runtime.drift = Mock(return_value={})
        runtime.verify_live = Mock()
        runtime.compose = Mock()
        runtime.converge_config(["db"], {})
        runtime.verify_live.assert_called_once_with(wait_for_database=True)
        self.assertEqual(runtime.compose.call_args.args[-1], "db")
        self.assertIn("--no-deps", runtime.compose.call_args.args)

    def test_new_port_conflicts_even_when_original_service_is_running(self):
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            occupied = listener.getsockname()[1]
            new = object.__new__(cli.Runtime)
            new.services = {"public-edge": {"ports": [{"host_ip": "127.0.0.1", "published": str(occupied)}]}}
            new.env, new.project = {}, "vpnshop-edge"
            old = object.__new__(cli.Runtime)
            old.services = {"public-edge": {"ports": [{"host_ip": "127.0.0.1", "published": "18443"}]}}
            with patch.object(cli, "call", return_value=SimpleNamespace(stdout=b"")), \
                 patch.object(cli.Runtime, "local_listeners", return_value=[]):
                with self.assertRaisesRegex(cli.ReleaseError, "cannot bind"):
                    new.check_new_listeners(["public-edge"], old)

    def test_config_convergence_recreates_only_the_changed_tls_consumer(self):
        runtime = object.__new__(cli.Runtime)
        runtime.services = {"db": {}, "public-edge": {}, "admin-edge": {}}
        runtime.containers = lambda: {"public-edge": {"ID": "b" * 64}}
        runtime.reconcile_inactive = Mock()
        runtime.drift = Mock(return_value={})
        runtime.verify_live = Mock()
        runtime.compose = Mock()
        runtime.converge_config(["public-edge"], {"public-edge": "b" * 64})
        args = runtime.compose.call_args.args
        self.assertIn("--force-recreate", args)
        self.assertIn("--no-deps", args)
        self.assertEqual(args[-1], "public-edge")
        self.assertNotIn("db", args)
        runtime.verify_live.assert_called_once()

    def terminal(self, dialogs, child):
        pid, fd = pty.fork()
        if not pid:
            try:
                child()
            except Exception:
                os._exit(1)
            os._exit(0)
        transcript = b""
        try:
            for prompt, value in dialogs:
                offset = len(transcript)
                while prompt not in transcript[offset:]:
                    readable, _, _ = select.select([fd], [], [], 5)
                    self.assertTrue(readable, "Expected interactive prompt")
                    transcript += os.read(fd, 4096)
                os.write(fd, value)
            while True:
                readable, _, _ = select.select([fd], [], [], 5)
                self.assertTrue(readable, "Interactive command did not exit")
                try:
                    chunk = os.read(fd, 4096)
                except OSError as error:
                    if error.errno != errno.EIO:
                        raise
                    break
                if not chunk:
                    break
                transcript += chunk
        finally:
            os.close(fd)
            _, status = os.waitpid(pid, 0)
        self.assertEqual(os.waitstatus_to_exitcode(status), 0)
        return transcript

    def test_migration_prompt_shows_exact_version_and_retries(self):
        prompt = b"Type 'v2.0.2' to continue"
        transcript = self.terminal([(prompt, b"yes\n"), (prompt, b"v2.0.2\n")],
                                   lambda: cli.ask("Migration changes PostgreSQL.", phrase="v2.0.2", retry=True))
        self.assertIn(b"did not match", transcript)

    def test_interactive_owner_prompts_do_not_echo_password(self):
        password = b"pty-fixture-password-41"

        def read_owner():
            assert cli.tty_read("Staff username: ") == "owner"
            assert cli.tty_password() == password.decode()

        terminal = self.terminal([
            (b"Staff username:", b"owner\n"), (b"New password", password + b"\n"),
            (b"Confirm password:", password + b"\n"),
        ], read_owner)
        self.assertNotIn(password, terminal)

    def test_recovery_prompts_confirm_identity_and_hide_password(self):
        password = b"pty-recovery-fixture-17"
        command = cli.parser().parse_args(["admin", "recover", "--incident", "VPS-1234"])
        deployment = SimpleNamespace(role="single", pointer=lambda _: cli.Path("v2.0.1"), log=lambda *_a, **_kw: None)
        def recover():
            def compose(*args, input, check):
                data = cli.json.loads(input)
                assert args[-2:] == ("admin-local", "recover")
                assert data["username"] == "owner" and data["password"] == password.decode()
                return subprocess.CompletedProcess(args, 0, b'{"username":"owner"}', b"")
            runtime = SimpleNamespace(inventory=lambda: ({},), history={}, compose=compose)
            with patch.object(cli, "Runtime", return_value=runtime):
                cli.Deployment.local_admin(deployment, command)
        transcript = self.terminal([
            (b"Staff username:", b"owner\n"), (b"Type the username", b"owner\n"),
            (b"New password", password + b"\n"), (b"Confirm password:", password + b"\n"),
        ], recover)
        self.assertNotIn(password, transcript)
        self.assertIn(b"Administrative command committed", transcript)

    def test_initial_configure_pty_keeps_only_applicable_prompts_and_saves_draft(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            deployment = cli.Deployment(root, root / "vpnshop")
            release = root / "v2.3.0"
            for directory in (deployment.config.parent, deployment.state, deployment.secrets):
                directory.mkdir(mode=0o700)
            cli.atomic(deployment.config, b"LINK_MODE=private\nCORE_API_ADDR=100.64.1.2:3000\n")
            cli.atomic(deployment.state / "role", b"edge\n")

            def child():
                with patch.object(cli, "module", return_value=preflight), \
                     patch.object(cli, "observed_ingress_peers", return_value=["172.30.72.1"]):
                    cli.ConfigurationEditor(deployment, release).run(draft_only=True)

            output = self.terminal([
                (b"q discard", b"p\n"),
                (b"Ingress", b"external-http\n"),
                (b"Public hostname", b"shop.example.test\n"),
                (b"Browser HTTPS origin", b"\n"),
                (b"Listener IP", b"\n"),
                (b"Internal HTTP port", b"\n"),
                (b"Verified proxy IP", b"172.30.72.1\n"),
                (b"q discard", b"s\n"),
            ], child)
            self.assertIn(b"Observed socket peers", output)
            self.assertIn(b"curl --noproxy", output)
            self.assertIn(b"Draft saved", output)
            self.assertNotIn(b"Listener TLS port", output)
            self.assertNotIn(b"public_cert", output)
            self.assertNotIn(b"administration", output)
            self.assertIn("PUBLIC_TRUSTED_PROXIES=172.30.72.1", deployment.config.read_text())
            self.assertIn("CORE_API_ADDR=100.64.1.2:3000", deployment.config.read_text())
            self.assertIsNone(deployment.config_state()["active"])

    def test_local_proxy_source_diagnostic_uses_only_scoped_events(self):
        container = b"f" * 12
        outputs = [
            SimpleNamespace(returncode=0, stdout=container),
            SimpleNamespace(returncode=0, stdout=b'not JSON\n{"event":"something","peer":"198.51.100.1"}\n'
                            b'{"event":"untrusted-ingress-peer","peer":"0.0.0.0"}\n'
                            b'{"event":"untrusted-ingress-peer","peer":"172.30.74.1","ignored":"fixture-secret"}\n'
                            b'{"event":"untrusted-ingress-peer","peer":"172.30.74.1"}\n'),
        ]
        with patch.object(cli, "call", side_effect=outputs) as command:
            self.assertEqual(cli.observed_ingress_peers("single", "ADMIN"), ["172.30.74.1"])
        self.assertIn("label=com.docker.compose.project=vpnshop-single", command.call_args_list[0].args[0])
        self.assertIn("label=com.docker.compose.service=admin-edge", command.call_args_list[0].args[0])

    def test_interrupted_terminal_and_missing_terminal_fail_closed(self):
        def eof():
            try:
                cli.tty_read("Username: ")
            except cli.ReleaseError:
                return
            raise AssertionError("EOF must not be accepted")

        self.terminal([(b"Username:", b"\x04")], eof)
        process = subprocess.run(
            [cli.sys.executable, "-c", "from vpnshop_cli import tty_password; tty_password()"],
            cwd=cli.Path(__file__).parent, start_new_session=True, capture_output=True, check=False,
        )
        self.assertNotEqual(process.returncode, 0)
        self.assertIn(b"Hidden password input unavailable", process.stderr)


class Interrupted(BaseException):
    pass


class ConfigurationTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.deployment = cli.Deployment(root, root / "vpnshop")
        self.release = self.deployment.releases / "v2.3.0"
        for directory in (self.deployment.config.parent, self.deployment.backups, self.deployment.state,
                          self.deployment.secrets, self.release):
            directory.mkdir(mode=0o700, parents=True)
        cli.atomic(self.deployment.state / "role", b"edge\n")
        self.deployment.switch("current", self.release)
        installed = patch.object(cli, "manifest", return_value=({"VPNSHOP_VERSION": self.release.name}, {}, {}))
        installed.start()
        self.addCleanup(installed.stop)
        self.deployment.log = Mock()
        cli.atomic(self.deployment.config, b"PUBLIC_INGRESS_MODE=direct\n")
        cli.atomic(self.deployment.resources, b"RESOURCE_PROFILE=micro\n")
        self.original = self.deployment.stage_config()
        self.live = self.original
        self.calls = []
        self.problem = {}
        self.material = {}
        self.deployment.commit_config(self.original, None)
        cli.atomic(self.deployment.config, b"PUBLIC_INGRESS_MODE=external-http\n")
        cli.atomic(self.deployment.resources, b"RESOURCE_PROFILE=small\n")
        self.candidate = self.deployment.stage_config()
        self.deployment.save_config_material(self.original, self.runtime(self.original))
        self.deployment.save_config_material(self.candidate, self.runtime(self.candidate))
        shim = patch.object(cli, "Runtime", side_effect=lambda _deployment, _release, revision=None, **_kwargs:
                                 self.runtime(revision or self.deployment.config_state()["active"]))
        shim.start()
        self.addCleanup(shim.stop)

    def runtime(self, revision):
        def converge(services, previous_ids):
            self.calls.append((revision, list(services)))
            self.live = revision
            if revision in self.problem:
                raise self.problem[revision]

        return SimpleNamespace(
            converge_config=converge, config_material=lambda: self.material.get(revision, {}),
            verify_live=Mock(), drift=lambda **_kwargs: {} if revision == self.live else {"public-edge": "d" * 12},
            inactive_containers=lambda: [],
            containers=lambda: {"public-edge": {"ID": "d" * 12}},
        )

    def pending(self):
        return {"operation": "config-apply", "source": self.release.name, "target": self.release.name,
                "fromConfig": self.original, "toConfig": self.candidate,
                "changed": ["public-edge"], "materialBefore": {}}

    def recover(self, *args):
        return cli.execute(cli.parser().parse_args(["recover", "--yes", *args]), self.deployment)

    def test_interruption_after_prepare_and_after_container_changes(self):
        pending = self.pending()
        self.deployment.set_pending(pending, "config-prepared")
        with self.assertRaisesRegex(cli.ReleaseError, "interrupted"):
            cli.execute(cli.parser().parse_args(["up"]), self.deployment)
        self.problem[self.candidate] = Interrupted()
        with self.assertRaises(Interrupted):
            self.recover()
        self.assertEqual(self.deployment.read_pending()["phase"], "config-applying")
        self.assertEqual(self.deployment.config_state()["active"], self.original)
        cli.atomic(self.deployment.config, b"INVALID_DRAFT_AFTER_INTERRUPTION=1\n")
        del self.problem[self.candidate]
        self.recover()
        self.assertEqual(self.deployment.config_state(), {"active": self.candidate, "previous": self.original})
        self.assertEqual(self.deployment.config_paths(self.candidate)[1].read_text(), "RESOURCE_PROFILE=small\n")
        self.assertIn(b"INVALID_DRAFT", self.deployment.config.read_bytes())
        self.assertIsNone(self.deployment.read_pending())

    def test_recover_after_verified_and_after_applied_pointer(self):
        self.deployment.set_pending(self.pending(), "config-verified")
        self.live = self.candidate
        with patch.object(self.deployment, "finish_pending", side_effect=Interrupted):
            with self.assertRaises(Interrupted):
                self.recover()
        self.assertEqual(self.deployment.config_state()["active"], self.candidate)
        with self.assertRaisesRegex(cli.ReleaseError, "Cannot cancel"):
            self.recover("--cancel")
        self.recover()
        self.assertEqual(self.calls, [])
        self.assertIsNone(self.deployment.read_pending())

    def test_verified_recovery_repairs_drift_and_preserves_rollback_point(self):
        self.deployment.commit_config(self.candidate, self.original)
        self.live = self.original
        pending = self.pending() | {"fromConfig": self.candidate}
        self.deployment.set_pending(pending, "config-verified")
        self.recover()
        self.assertEqual(self.calls, [(self.candidate, [])])
        self.assertEqual(self.deployment.config_state(), {"active": self.candidate, "previous": self.original})
        self.assertIsNone(self.deployment.read_pending())

    def test_failure_reverts_and_recovery_resumes_interrupted_revert(self):
        self.deployment.set_pending(self.pending(), "config-prepared")
        self.problem[self.candidate] = cli.ReleaseError("Injected readiness failure")
        self.problem[self.original] = Interrupted()
        with self.assertRaises(Interrupted):
            self.recover()
        self.assertEqual(self.deployment.read_pending()["phase"], "config-reverting")
        self.assertEqual(self.deployment.config_state()["active"], self.original)
        del self.problem[self.original]
        self.recover()
        self.assertEqual(self.live, self.original)
        self.assertIsNone(self.deployment.read_pending())
        self.assertEqual(self.deployment.log.call_args.args[3], "reverted")

    def test_readiness_timeout_rolls_back_and_preserves_applied_revision(self):
        self.deployment.set_pending(self.pending(), "config-prepared")
        self.problem[self.candidate] = cli.OperationError(
            "ingress-probe", "public-edge", "READINESS_TIMEOUT", "/api/ready: HTTP 503; database recovery window expired")
        with self.assertRaises(cli.OperationError) as error:
            self.recover()
        self.assertEqual(error.exception.code, "READINESS_TIMEOUT")
        self.assertEqual(self.live, self.original)
        self.assertEqual(self.deployment.config_state(), {"active": self.original, "previous": None})
        self.assertIsNone(self.deployment.read_pending())
        self.assertIn("reverted", [entry.args[3] for entry in self.deployment.log.call_args_list])
        self.assertEqual(self.deployment.log.call_args.args[3], "failed")

    def test_cancel_keeps_pending_when_original_tls_cannot_be_restored(self):
        self.deployment.set_pending(self.pending(), "config-applying")
        self.material[self.original] = {"public_cert": "different"}
        with self.assertRaisesRegex(cli.ReleaseError, "rollback is still pending"):
            self.recover("--cancel")
        self.assertEqual(self.deployment.read_pending()["phase"], "config-reverting")
        self.assertEqual(self.calls, [])
        self.material.clear()
        self.recover()
        self.assertEqual(self.live, self.original)
        self.assertIsNone(self.deployment.read_pending())

    def test_panel_secret_back_reentry_and_cancel(self):
        cli.atomic(self.deployment.state / "role", b"single\n")
        cli.atomic(self.deployment.config, b"REMNAWAVE_ENABLED=true\nREMNAWAVE_STAGING_INSTANCE=primary\n"
                   b"REMNAWAVE_STAGING_ORIGIN=https://panel.test\nREMNAWAVE_STAGING_LINK_ORIGIN=https://links.test\n"
                   b"REMNAWAVE_STAGING_SQUADS=11111111-1111-4111-8111-111111111111\nREMNAWAVE_USE_API_KEY=true\n")
        token = self.deployment.secrets / "remnawave_staging_token"
        cli.atomic(token, b"original\n", 0o400)
        section = ["w"] + [""] * 14
        for menu, secrets, expected in (
            (section + ["s"], ["discarded", "/back"], "original"),
            (section + section + ["q"], ["prepared", "", "discarded", "/back"], "original"),
            (section + section + ["s"], ["prepared", "", "discarded", "/back"], "prepared"),
        ):
            with patch.object(cli, "module", return_value=preflight), patch.object(cli, "ask") as ask, \
                 patch.object(cli, "tty_read", side_effect=menu), patch.object(cli.getpass, "getpass", side_effect=secrets), \
                 patch.object(cli, "manifest", return_value=({"EDGE_IMAGE": "fixture"}, {}, {})), \
                 patch.object(preflight, "host_ownership", return_value=lambda value: value), patch.object(cli.os, "chown"):
                inode = token.stat().st_ino
                cli.ConfigurationEditor(self.deployment, self.release).run(draft_only=True)
                self.assertEqual(token.read_text(), expected + "\n")
                if expected == "original":
                    ask.assert_not_called()
                    self.assertEqual(inode, token.stat().st_ino)
                self.assertFalse((self.deployment.secrets / "remnawave_staging_api_key").exists())

    def test_panel_configure_route_and_secret_lifecycle(self):
        for role in ("single", "core"):
            cli.atomic(self.deployment.state / "role", (role + "\n").encode())
            with patch.object(cli, "module", return_value=preflight):
                editor = cli.ConfigurationEditor(self.deployment, self.release)
            squad = "11111111-1111-4111-8111-111111111111"
            answers = ["true", "primary", "http://panel:3000", "https://links.example.test", "", squad] + [""] * 7 + ["true"]
            with patch.object(cli, "tty_read", side_effect=answers), patch.object(cli.getpass, "getpass",
                    side_effect=["opaque-token", "opaque-key"]):
                editor.panel()
            self.assertEqual(editor.settings["REMNAWAVE_REVISION_MODE"], "production")
            self.assertEqual(editor.settings["REMNAWAVE_TRUSTED_PROXY_HEADERS"], "true")
            self.assertNotIn("opaque", str(editor.contents()))
            with patch.object(cli, "manifest", return_value=({"EDGE_IMAGE": "fixture"}, {}, {})), \
                 patch.object(preflight, "host_ownership", return_value=lambda value: value), patch.object(cli.os, "chown"):
                editor.save_panel_files()
                token = self.deployment.secrets / "remnawave_staging_token"
                self.assertEqual(token.read_text(), "opaque-token\n")
                self.assertEqual(token.stat().st_mode & 0o777, 0o400)
                inode = token.stat().st_ino
                editor.save_panel_files()
                self.assertEqual(token.stat().st_ino, inode)
                with patch.object(cli, "tty_read", side_effect=["", "", "https://panel.example.test"] + [""] * 11), \
                     patch.object(cli.getpass, "getpass", side_effect=["replacement", ""]):
                    editor.panel()
                editor.save_panel_files()
                self.assertEqual(token.read_text(), "replacement\n")
            self.assertEqual(editor.settings["REMNAWAVE_BINDING_ORIGIN"], "http://panel:3000")
            preferences = {"REMNAWAVE_TRUSTED_DISCOVERY_TAG": "SHOP", **{
                "REMNAWAVE_" + key + "_ENABLED": "true" for key in
                ("ACCESS_WRITES", "CONTACT_WRITES", "PROFILE_ADOPTION", "EXTENSION_IMPORT")}}
            editor.settings.update(preferences)
            with patch.object(cli, "tty_read", return_value="false"):
                editor.panel()
            self.assertLessEqual(preferences.items(), editor.settings.items())
            self.assertEqual(editor.settings["MZT_ENABLE_PANEL_EGRESS"], "0")
            self.assertEqual(editor.settings["REMNAWAVE_REVISION_MODE"], "off")
            with patch.object(cli, "tty_read", side_effect=["true"] + [""] * 13), patch.object(
                    cli.getpass, "getpass", return_value=""):
                editor.panel()
            self.assertLessEqual(preferences.items(), editor.settings.items())
            self.assertEqual(editor.settings["REMNAWAVE_REVISION_MODE"], "production")

    def test_configure_password_admission_uses_existing_draft_and_apply(self):
        cli.atomic(self.deployment.state / "role", b"single\n")
        cli.atomic(self.deployment.config, b"# preserve\nBRAND_NAME=MZT\n")
        with patch.object(cli, "module", return_value=preflight), \
             patch.object(cli, "tty_read", side_effect=["3", "2", "1", "verified-read-v1"]):
            editor = cli.ConfigurationEditor(self.deployment, self.release)
            editor.admission()
        self.assertEqual(editor.settings["PUBLIC_PASSWORD_ADMISSION_SLOTS"], "2")
        self.assertEqual(editor.settings["ADMIN_PASSWORD_ADMISSION_SLOTS"], "1")
        self.assertIn("BRAND_NAME=MZT", editor.contents()[0])
        self.assertIn("PUBLIC_PASSWORD_ADMISSION_SLOTS=2", editor.contents()[0])
        self.assertIn("ADMIN_PASSWORD_ADMISSION_SLOTS=1", editor.contents()[0])
        self.assertEqual(editor.settings["READ_ADMISSION_MODE"], "verified-read-v1")
        self.assertIn("READ_ADMISSION_MODE=verified-read-v1", editor.contents()[0])

    def test_admission_editor_defaults_and_explicit_legacy(self):
        cli.atomic(self.deployment.state / "role", b"single\n")
        cli.atomic(self.deployment.config, b"BRAND_NAME=MZT\n")
        with patch.object(cli, "module", return_value=preflight), \
             patch.object(cli, "tty_read", side_effect=["", "", ""]):
            editor = cli.ConfigurationEditor(self.deployment, self.release)
            editor.admission()
        self.assertEqual(editor.settings["PUBLIC_PASSWORD_ADMISSION_SLOTS"], "1")
        self.assertEqual(editor.settings["ADMIN_PASSWORD_ADMISSION_SLOTS"], "1")
        self.assertEqual(editor.settings["READ_ADMISSION_MODE"], "verified-read-v1")
        with patch.object(cli, "tty_read", side_effect=["0", "0", "legacy"]):
            editor.admission()
        self.assertEqual(editor.settings["PUBLIC_PASSWORD_ADMISSION_SLOTS"], "0")
        self.assertEqual(editor.settings["ADMIN_PASSWORD_ADMISSION_SLOTS"], "0")
        self.assertEqual(editor.settings["READ_ADMISSION_MODE"], "legacy")

    def test_configure_discard_keeps_both_draft_files_and_avoids_apply(self):
        before = self.deployment.draft_contents()
        cli.atomic(self.deployment.state / "role", b"single\n")
        with patch.object(cli, "module", return_value=preflight), \
             patch.object(cli, "tty_read", side_effect=["r", "large", "q"]), \
             patch.object(self.deployment, "config_change") as apply:
            cli.execute(cli.parser().parse_args(["configure"]), self.deployment)
        apply.assert_not_called()
        self.assertEqual(self.deployment.draft_contents(), before)
        self.assertIsNone(self.deployment.read_pending())

    def test_initial_local_admin_suggests_a_port_distinct_from_storefront(self):
        cli.atomic(self.deployment.state / "role", b"single\n")
        cli.atomic(self.deployment.config, b"ADMIN_ACCESS_MODE=private\nADMIN_TLS_PORT=443\nPUBLIC_TLS_PORT=443\n")
        with patch.object(cli, "module", return_value=preflight), \
             patch.object(cli, "tty_read", side_effect=["", "admin.example.test", "", "", "", "", ""]) as tty:
            editor = cli.ConfigurationEditor(self.deployment, self.release)
            editor.ingress("ADMIN")
        self.assertEqual(editor.settings["ADMIN_ACCESS_MODE"], "local")
        self.assertEqual(editor.settings["ADMIN_BIND_IP"], "127.0.0.1")
        self.assertEqual(editor.settings["ADMIN_TLS_PORT"], "18444")
        self.assertIn("[18444]", tty.call_args_list[5].args[0])

    def test_configure_passes_only_selected_edits_to_shared_apply(self):
        cli.atomic(self.deployment.state / "role", b"single\n")
        cli.atomic(self.deployment.config, b"# preserve this comment\nBRAND_NAME=MZT\n")
        with patch.object(cli, "module", return_value=preflight), \
             patch.object(cli, "tty_read", side_effect=["r", "", "y"]) as tty, \
             patch.object(self.deployment, "config_change") as apply:
            cli.execute(cli.parser().parse_args(["configure"]), self.deployment)
        apply.assert_called_once_with(self.release, contents=("# preserve this comment\nBRAND_NAME=MZT",
                                                             "RESOURCE_PROFILE=small"))
        self.assertIn("[small]", tty.call_args_list[1].args[0])
        self.assertIsNone(self.deployment.read_pending())

    def test_config_preview_distinguishes_creation_and_live_downtime_without_changing_plan(self):
        for containers, expected, maintenance in (
            ({}, "Initial service creation", False),
            ({"db": {"State": "exited"}}, "affected services are stopped", False),
            ({"db": {"State": "running"}}, "Affected running services", True),
            ({"db": {"State": "running"}, "web": {"State": "running"}}, "Affected running services", True),
        ):
            with self.subTest(containers=containers):
                previous = self.runtime(self.original)
                candidate = self.runtime(self.candidate)
                previous.service_hashes = lambda: {"db": "old"}
                candidate.service_hashes = lambda: {"db": "new", "web": "added"}
                candidate.drift = lambda: {"web": ""}
                candidate.containers = lambda: containers
                candidate.api = preflight
                candidate.services = {}
                with patch.object(cli, "Runtime", side_effect=[candidate, previous]), \
                     contextlib.redirect_stdout(io.StringIO()) as output:
                    _, _, affected, _ = self.deployment.prepare_config(self.release, self.candidate, self.original)
                self.assertEqual(affected, ["db", "web"])
                self.assertIn(expected, output.getvalue())
                self.assertEqual("Plan a maintenance window" in output.getvalue(), maintenance)

    def test_up_and_restart_preserve_applied_config_and_explain_unapplied_draft(self):
        self.deployment.completed = Mock()
        active = self.runtime(self.original)
        active.release = self.release
        active.start = Mock()
        active.compose = Mock()
        active.active = lambda: ["public-edge"]
        active.services = {"public-edge": {}}
        active.reconcile_inactive = Mock()
        active.verify_listener = Mock()
        for command in (["up"], ["restart", "public-edge"], ["restart"]):
            with patch.object(cli, "Runtime", return_value=active) as runtime, \
                 contextlib.redirect_stdout(io.StringIO()) as output:
                cli.execute(cli.parser().parse_args(command), self.deployment)
            self.assertTrue(runtime.called)
            self.assertEqual(output.getvalue().count("Run vpnshop config apply"), 1)
            self.assertEqual(self.deployment.config_state()["active"], self.original)
        self.assertEqual(self.deployment.resources.read_text(), "RESOURCE_PROFILE=small\n")

    def test_targeted_restart_reports_verified_listener_even_when_other_services_are_down(self):
        runtime = self.runtime(self.original)
        runtime.active = lambda: ["public-edge", "admin-edge"]
        runtime.services = {"public-edge": {}, "admin-edge": {}}
        runtime.compose = Mock()
        runtime.verify_listener = Mock()
        runtime.verify_live = Mock(side_effect=cli.ReleaseError("Service is not ready: worker"))
        for service in runtime.active():
            with patch.object(cli, "Runtime", return_value=runtime), contextlib.redirect_stdout(io.StringIO()) as output:
                with self.assertRaisesRegex(cli.ReleaseError, f"Listener {service} was verified.*worker"):
                    cli.execute(cli.parser().parse_args(["restart", service]), self.deployment)
            self.assertIn(f"{service} is reachable at its configured bind", output.getvalue())
            runtime.verify_listener.assert_called_with(service)
            call = runtime.compose.call_args
            self.assertIn("--no-deps", call.args)
            self.assertEqual(call.args[-1], service)
        self.assertEqual(runtime.verify_live.call_count, 2)
        self.assertFalse(any(entry.args[3] == "ok" for entry in self.deployment.log.call_args_list))

    def test_recovery_cannot_report_reverted_with_changed_provider_credential(self):
        self.material[self.original] = {"smtp_url": "original"}
        self.deployment.save_config_material(self.original, self.runtime(self.original))
        self.material[self.original] = {"smtp_url": "replacement"}
        self.deployment.set_pending(self.pending(), "config-applying")
        with self.assertRaisesRegex(cli.ReleaseError, "rollback is still pending"):
            self.recover("--cancel")
        self.assertEqual(self.deployment.read_pending()["phase"], "config-reverting")
        self.assertEqual(self.calls, [])
        self.assertFalse(any(entry.args[3] == "reverted" for entry in self.deployment.log.call_args_list))

    def test_down_uses_exact_project_and_does_not_construct_runtime(self):
        self.deployment.config.unlink()
        self.deployment.config_paths(self.original)[0].unlink()
        self.deployment.secrets.rmdir()
        rows = [[("a" * 64), "db", "running", "False"], [("b" * 64), "public-edge", "running", "False"]]
        active_runtime = Mock(side_effect=AssertionError("Runtime should never be built"))
        with patch.object(cli, "Runtime", active_runtime), \
             patch.object(cli, "project_containers", side_effect=[rows, []]) as inventory, \
             patch.object(cli, "call") as docker:
            cli.execute(cli.parser().parse_args(["down"]), self.deployment)
        self.assertEqual([entry.args[0] for entry in inventory.call_args_list], ["vpnshop-edge", "vpnshop-edge"])
        self.assertEqual([entry.args[0] for entry in docker.call_args_list],
                         [["docker", "stop", "--time", "120", "b" * 64], ["docker", "stop", "--time", "120", "a" * 64]])

    def test_down_waits_for_stale_docker_listing_to_converge(self):
        rows = [["a" * 64, "db", "running", "False"], ["b" * 64, "worker", "running", "False"]]
        stale = [["a" * 64, "db", "running", "False"], ["b" * 64, "worker", "exited", "False"]]
        stopped = [["a" * 64, "db", "exited", "False"], ["b" * 64, "worker", "exited", "False"]]
        with patch.object(cli, "project_containers", side_effect=[rows, stale, stopped]) as inventory, \
             patch.object(cli, "call") as docker, patch.object(cli, "sleep") as wait:
            cli.execute(cli.parser().parse_args(["down"]), self.deployment)
        self.assertEqual(inventory.call_count, 3)
        wait.assert_called_once_with(1)
        self.assertEqual([entry.args[0] for entry in docker.call_args_list],
                         [["docker", "stop", "--time", "120", "b" * 64], ["docker", "stop", "--time", "120", "a" * 64]])
        self.deployment.log.assert_called_once_with("down", None, None, "ok", changed=["db", "worker"])

    def test_down_fails_closed_when_workload_remains_live(self):
        for state in ("running", "restarting", "paused"):
            with self.subTest(state=state):
                self.deployment.log.reset_mock()
                rows = [["b" * 64, "worker", state, "False"]]
                with patch.object(cli, "project_containers", return_value=rows) as inventory, \
                     patch.object(cli, "call") as docker, patch.object(cli, "sleep") as wait, \
                     self.assertRaisesRegex(cli.ReleaseError, "Some Compose workloads are still active"):
                    cli.execute(cli.parser().parse_args(["down"]), self.deployment)
                self.assertEqual(inventory.call_count, 7)
                self.assertEqual(wait.call_count, 5)
                docker.assert_called_once()
                self.deployment.log.assert_not_called()

    def test_down_respects_restore_quarantine_without_touching_docker(self):
        self.deployment.set_pending({"operation": "restore", "source": self.release.name, "target": self.release.name},
                                    cli.RESTORE_REVIEW)
        with patch.object(cli, "project_containers") as inventory, \
             self.assertRaisesRegex(cli.ReleaseError, "awaiting reconciliation"):
            cli.execute(cli.parser().parse_args(["down"]), self.deployment)
        inventory.assert_not_called()

    def test_diagnostics_continue_without_docker_or_config(self):
        self.deployment.config_paths(self.original)[0].unlink()
        with patch.object(cli, "call", side_effect=FileNotFoundError), \
             patch.object(cli, "host_interfaces", return_value={}), \
             patch.object(cli, "module", return_value=preflight), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            result = cli.execute(cli.parser().parse_args(["doctor"]), self.deployment)
        display = output.getvalue()
        self.assertEqual(result, 1)
        self.assertIn("Docker daemon", display)
        self.assertIn("Configuration            ERROR", display)
        self.assertIn("Host interfaces", display)
        self.assertIn("External access          NOT CHECKED", display)
        self.assertIn("PostgreSQL server        NOT APPLICABLE", display)

    def test_diagnostics_keep_listener_resource_and_database_checks_after_cert_and_runtime_failures(self):
        cli.atomic(self.deployment.state / "role", b"single\n")
        model = {"PUBLIC_HOST": "shop.example.test", "ADMIN_HOSTNAME": "admin.example.test",
                 "PUBLIC_BIND_IP": "100.80.10.1", "ADMIN_BIND_IP": "127.0.0.1",
                 "PUBLIC_TLS_PORT": "18443", "ADMIN_TLS_PORT": "18444", "ADMIN_ACCESS_MODE": "local",
                 "ADMIN_2FA_POLICY": "required", "PUBLIC_INGRESS_MODE": "external-http",
                 "V2_PUBLIC_INGRESS_PORT": "18080"}
        containers = [["a" * 64, "db", "running", "False"], ["b" * 64, "admin-edge", "running", "False"],
                      ["c" * 64, "public-api", "running", "False"]]

        def docker(args, **_):
            if args[1:2] == ["exec"]:
                if "pg_isready" in args:
                    raise cli.ReleaseError("Docker read-only command failed")
                return SimpleNamespace(returncode=0, stdout=b"200" if "node" in args else b"")
            if args[1:2] == ["inspect"] and "NanoCpus" in args[-2]:
                return SimpleNamespace(stdout=b"750000000 0 0 268435456")
            if args[1] in {"version", "compose"}:
                return SimpleNamespace(stdout=b"24.0.0")
            return SimpleNamespace(stdout=b"")

        with patch.object(self.deployment, "diagnostic_settings", return_value=(preflight, model, {"admin-tls"})), \
             patch.object(cli, "Runtime", side_effect=cli.ReleaseError("render failed")), \
             patch.object(cli, "project_containers", return_value=containers), \
             patch.object(cli, "call", side_effect=docker), \
             patch.object(cli, "host_interfaces", return_value={"lo": [ipaddress.ip_interface("127.0.0.1/8")]}), \
             patch.object(cli, "check_tcp_listener", side_effect=[ConnectionRefusedError, None]), \
             patch.object(cli, "served_certificate", side_effect=cli.ReleaseError("missing certificate")), \
             patch.object(cli, "certificate_expiry", side_effect=cli.ReleaseError("missing")), \
             patch.object(cli, "docker_network_overlaps", return_value=[]), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(self.deployment.status(doctor=True), 1)
        display = output.getvalue()
        self.assertRegex(display, r"public-edge interface +ERROR: configured address is absent")
        self.assertRegex(display, r"public-edge served TLS +NOT APPLICABLE")
        self.assertRegex(display, r"admin-edge listener +reachable")
        self.assertRegex(display, r"admin-edge served TLS +ERROR: missing certificate")
        self.assertRegex(display, r"PostgreSQL server +ERROR")
        self.assertRegex(display, r"public-api internal readiness +ready")
        self.assertIn("CPU 0.75 cores · RAM 256 MiB", display)

    def diagnostic_presentation(self, *, rich, doctor=True, degraded=False, pending=False, edge=False, public_without_2fa=False, interactive=False):
        role = "edge" if edge else "single"
        cli.atomic(self.deployment.state / "role", (role + "\n").encode())
        model = {"PUBLIC_HOST": "shop.example.test", "ADMIN_HOSTNAME": "admin.example.test",
                 "PUBLIC_BIND_IP": "127.0.0.1", "ADMIN_BIND_IP": "127.0.0.1",
                 "PUBLIC_TLS_PORT": "18443", "ADMIN_TLS_PORT": "18444", "ADMIN_ACCESS_MODE": "local",
                 "ADMIN_2FA_POLICY": "required", "PUBLIC_INGRESS_MODE": "external-http",
                 "V2_PUBLIC_INGRESS_PORT": "18080"}
        if public_without_2fa:
            model["ADMIN_ACCESS_MODE"] = "public"
            model["ADMIN_2FA_POLICY"] = "disabled"
        workloads = [["b" * 64, "public-edge", "running", "False"],
                     ["f" * 64, "setup", "exited", "True"]]
        if not edge:
            workloads += [["a" * 64, "db", "running", "False"],
                          ["c" * 64, "public-api", "running", "False"],
                          ["d" * 64, "billing", "exited", "False"]]
        runtime = Mock()
        runtime.role = role
        runtime.settings = model
        runtime.flags = set()
        runtime.services = {"public-edge": {"cpus": 0.75, "mem_limit": 268435456}}
        if not edge:
            runtime.services["db"] = {"cpus": 0.75, "mem_limit": 268435456}
            runtime.services["public-api"] = {"cpus": 0.75, "mem_limit": 268435456, "environment": {}}
        runtime.env = {"VPNSHOP_RESOURCE_PROFILE": "small"}
        runtime.resolve_billing.return_value = "not-applicable" if edge else ("unknown" if degraded else "empty")
        runtime.containers.return_value = {}
        runtime.drift.return_value = {"public-edge": "b" * 64} if degraded else {}
        runtime.unexpected_live.return_value = []
        runtime.check_owners_read_only.return_value = "NOT CHECKED: namespace mapping is verified at deployment time"
        runtime.history = {"migration": "checksum"}
        runtime.inventory.return_value = ({"old": "checksum"} if degraded else runtime.history, 1, 170000)
        runtime.check_attachments.return_value = "OK: checked 1/1 active services (running only)"
        runtime.listeners.return_value = {"public-edge": [("127.0.0.1", 18080)]}
        runtime.active.return_value = list(runtime.services)
        runtime.listener_collisions.return_value = ([], [], False)
        runtime.ingress_endpoint.return_value = ("127.0.0.1", 18080, "shop.example.test", "external-http")
        runtime.sql.side_effect = ["128MB shared_buffers, 4MB work_mem", "t" if degraded else "f"]
        runtime.config = {"networks": {}}
        runtime.secrets = self.deployment.secrets
        if pending:
            self.deployment.set_pending({"operation": "update", "source": self.release.name,
                                         "target": self.release.name}, "starting")
        records = []
        def docker(args, **kwargs):
            if "NanoCpus" in " ".join(args):
                return SimpleNamespace(stdout=b"750000000 0 0 268435456")
            if args[1:2] == ["version"] or args[1:2] == ["compose"]:
                return SimpleNamespace(stdout=b"24.0.0")
            return SimpleNamespace(stdout=b"")
        history = []
        with patch.object(cli.TerminalUI, "rich", return_value=rich), \
             patch.object(cli, "safe_line", side_effect=lambda label, value: records.append((label, value))), \
             patch.object(cli, "manifest", return_value=({"GIT_SHA": "a" * 40, "VPNSHOP_VERSION": self.release.name}, {}, {})), \
             patch.object(self.deployment, "diagnostic_settings", return_value=(preflight, model, {"admin-tls"})), \
             patch.object(self.deployment, "verify_config_material"), \
             patch.object(cli, "Runtime", return_value=runtime), \
             patch.object(cli, "project_containers", return_value=workloads), \
             patch.object(cli, "call", side_effect=docker) as calls, \
             patch.object(cli, "host_interfaces", return_value={"lo": [ipaddress.ip_interface("127.0.0.1/8")]}), \
             patch.object(cli, "observed_ingress_peers", return_value=[]), \
             patch.object(cli, "container_health", return_value="starting" if degraded else "healthy"), \
             patch.object(cli, "probe_container_readiness"), \
             patch.object(cli, "check_tcp_listener"), \
             patch.object(cli, "served_certificate"), \
             patch.object(cli, "certificate_expiry", return_value="WARNING: expires within 14 days" if degraded else "valid"), \
             patch.object(cli, "docker_network_overlaps", return_value=[]), \
             patch.object(cli.shutil, "which", return_value="/usr/bin/tool"), \
             patch.object(cli.shutil, "disk_usage", return_value=SimpleNamespace(free=100*1024*1024)), \
             contextlib.redirect_stdout(io.StringIO()):
            result = cli.execute(cli.parser().parse_args(["doctor" if doctor else "status"] +
                (["--interactive"] if interactive else [])), self.deployment)
            for call in runtime.sql.call_args_list:
                if 'FROM "Payment" p' in call.args[0]:
                    self.assertNotIn("PLATEGA", call.args[0])
                    self.assertIn("a.environment <> 'MOCK'", call.args[0])
            history = calls.call_args_list
        return result, records, history, runtime.mock_calls

    def test_diagnostic_summary_keeps_original_records_and_no_extra_probes(self):
        for doctor in (False, True):
            for degraded in (False, True):
                with self.subTest(doctor=doctor, degraded=degraded):
                    plain, rich = (self.diagnostic_presentation(rich=style, doctor=doctor, degraded=degraded)
                                   for style in (False, True))
                    self.assertEqual(plain[0], rich[0])
                    self.assertEqual(plain[0], int(degraded))
                    self.assertEqual(plain[2:], rich[2:])
                    iterator = iter(rich[1])
                    self.assertTrue(all(any(item == previous for item in iterator) for previous in plain[1]))
                    summary = dict(rich[1])
                    self.assertIn(("Container states", "3 running · 1 exited"), rich[1])
                    self.assertIn(("Remote access", "not verified by this command"), rich[1])
                    self.assertNotIn("Outcome", dict(plain[1]))
                    if degraded:
                        self.assertIn("Running configuration", summary["Failed (2)"])
                        self.assertIn("PostgreSQL migrations", summary["Failed (2)"])
                        self.assertIn("Container public-api health", next(v for k, v in rich[1] if k.startswith("Attention (")))
                        self.assertIn("Billing financial state", next(v for k, v in rich[1] if k.startswith("Not checked (")))
                        if doctor:
                            self.assertIn("Payment follow-up", next(v for k, v in rich[1] if k.startswith("Attention (")))
                    else:
                        self.assertFalse(any(k.startswith("Failed (") for k, v in rich[1]))
                        self.assertTrue(summary["Outcome"].startswith("No failed checks"))

    def test_interactive_doctor_reuses_exact_probe_snapshot_and_exit_code(self):
        for degraded in (False, True):
            plain = self.diagnostic_presentation(rich=False, degraded=degraded, public_without_2fa=True)
            review = self.diagnostic_presentation(rich=False, degraded=degraded, public_without_2fa=True, interactive=True)
            self.assertEqual(plain[0], review[0])
            self.assertEqual(plain[2:], review[2:])
            self.assertEqual(plain[1], review[1][:len(plain[1])])
            self.assertIn(("Finding", cli.ADMIN_2FA_FINDING), review[1])
            self.assertTrue(any(k == "Next step" and "config diff" in v for k, v in review[1]))
            self.assertTrue(any(k == "Category" and v == "Not checked" for k, v in review[1]))

    def test_edge_and_pending_summary_never_invents_database_failure(self):
        result, records, _, _ = self.diagnostic_presentation(rich=True, edge=True, pending=True)
        self.assertEqual(result, 1)
        self.assertIn(("Failed (1)", "Pending"), records)
        self.assertIn(("PostgreSQL server", "NOT APPLICABLE"), records)
        self.assertIn(("Container states", "1 running"), records)
        self.assertIn("vpnshop recover", dict(records)["Next"])
        self.assertIn("NOT APPLICABLE", dict(records)["PostgreSQL server"])

    def test_diagnostic_index_does_not_interpret_arbitrary_data_or_change_warning_exit(self):
        with patch.object(cli.TerminalUI, "rich", return_value=True), \
             patch.object(cli, "safe_line") as output, contextlib.redirect_stdout(io.StringIO()):
            results = cli.DiagnosticChecks()
            results.check("Release", lambda: "ERROR: arbitrary metadata")
            results.check("Certificate", lambda: "WARNING: soon", interpret=True)
            results.check("Route", lambda: "NOT CHECKED: ACL", interpret=True)
            results.check("Database", lambda: "NOT APPLICABLE", interpret=True)
            results.summary(doctor=True)
            self.assertTrue(results.good)
            output.assert_any_call("Attention (1)", "Certificate")
            output.assert_any_call("Not checked (1)", "Route")
            self.assertFalse(any(c.args[0].startswith("Failed (") for c in output.call_args_list))

    def test_public_admin_without_2fa_is_reported_once_without_new_probes(self):
        for doctor in (False, True):
            plain, rich = (self.diagnostic_presentation(rich=style, doctor=doctor, public_without_2fa=True)
                           for style in (False, True))
            self.assertEqual((plain[0], rich[0]), (0, 0))
            self.assertEqual(plain[2:], rich[2:])
            warnings = next(value for label, value in rich[1] if label.startswith("Attention ("))
            self.assertEqual(warnings.split(" · ").count(cli.ADMIN_2FA_FINDING), 1)
            self.assertIn(("Outcome", "No failed checks; review observations"), rich[1])
            self.assertIn(("Admin 2FA policy", "disabled"), rich[1])
        _, edge, _, _ = self.diagnostic_presentation(rich=True, edge=True, public_without_2fa=True)
        self.assertNotIn(cli.ADMIN_2FA_FINDING, str(edge))

    def test_warning_stream_deduplicates_only_exact_warning_and_preserves_stderr(self):
        class TTY(io.StringIO):
            def isatty(self):
                return True
        stream = TTY()
        with patch.object(cli.TerminalUI, "rich", return_value=True):
            results = cli.DiagnosticChecks()
            proxy = cli.DiagnosticWarningStream(stream, results)
            with contextlib.redirect_stderr(proxy):
                print(cli.ADMIN_2FA_WARNING, file=sys.stderr)
                print("unrelated warning", file=sys.stderr)
                print(cli.ADMIN_2FA_WARNING, file=sys.stderr)
                sys.stderr.write(cli.ADMIN_2FA_WARNING + "\n")
                print("other diagnostic", file=sys.stderr)
            self.assertEqual(stream.getvalue().count(cli.ADMIN_2FA_WARNING), 1)
            self.assertIn("unrelated warning\nother diagnostic\n", stream.getvalue())
            self.assertEqual(list(results.findings["Attention"]), [cli.ADMIN_2FA_FINDING])
            self.assertTrue(results.good)

    def test_tcp_port_collision_considers_ipv4_ipv6_wildcards_and_port(self):
        def bind(ip, port=443):
            return ipaddress.ip_address(ip), port
        self.assertTrue(cli.listeners_overlap(bind("::"), bind("127.0.0.1")))
        self.assertTrue(cli.listeners_overlap(bind("::1"), bind("::")))
        self.assertFalse(cli.listeners_overlap(bind("::1"), bind("0.0.0.0")))
        self.assertFalse(cli.listeners_overlap(bind("0.0.0.0", 80), bind("127.0.0.1")))
        self.assertTrue(cli.listeners_overlap(bind("0.0.0.0"), bind("100.64.10.2")))

    def test_network_overlap_checks_foreign_docker_and_host_interfaces(self):
        identity = "a" * 64
        configured = {"public": {"name": "vpnshop-single_public",
                                  "ipam": {"config": [{"subnet": "172.30.72.0/28"}, {"subnet": "fd12:34::/64"}]}}}
        interfaces = {"eth0": [ipaddress.ip_interface("fd12:34::90/64")],
                      "br-" + identity[:12]: [ipaddress.ip_interface("172.30.72.1/24")]}
        outputs = [
            SimpleNamespace(stdout=identity.encode()),
            SimpleNamespace(stdout=f'{identity}|unrelated|bridge|elsewhere|{{}}|[{{"Subnet":"172.30.72.0/24"}}]'.encode()),
        ]
        with patch.object(cli, "call", side_effect=outputs):
            result = cli.docker_network_overlaps("vpnshop-single", configured, interfaces)
        self.assertEqual(result, [
            "vpnshop-single_public 172.30.72.0/28 overlaps unrelated 172.30.72.0/24",
            "vpnshop-single_public fd12:34::/64 overlaps eth0 fd12:34::/64",
        ])

    def test_editor_back_discards_only_current_section_and_warns_about_existing_edits(self):
        cli.atomic(self.deployment.state / "role", b"single\n")
        cli.atomic(self.deployment.config, b"PUBLIC_INGRESS_MODE=direct\nBRAND_NAME=Existing edit\n")
        with patch.object(cli, "module", return_value=preflight), \
             patch.object(cli, "tty_read", side_effect=["r", "large", "p", "external-http", "/back", "y"]), \
             patch.object(self.deployment, "config_change") as apply, \
             contextlib.redirect_stdout(io.StringIO()) as output:
            cli.execute(cli.parser().parse_args(["configure"]), self.deployment)
        apply.assert_called_once_with(self.release, contents=("PUBLIC_INGRESS_MODE=direct\nBRAND_NAME=Existing edit",
                                                             "RESOURCE_PROFILE=large"))
        self.assertIn("already contains unapplied edits", output.getvalue())

    def test_config_diff_shows_only_allowlisted_values(self):
        cli.atomic(self.deployment.config, b"PUBLIC_HTTP_PORT=18080\nLOGICAL_S3_ENDPOINT=https://private.example\n")
        revision = self.deployment.stage_config()
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.deployment.describe_config_diff(preflight, self.original, revision)
        self.assertIn("(default) → 18080", output.getvalue())
        self.assertRegex(output.getvalue(), r"LOGICAL_S3_ENDPOINT +changed")
        self.assertNotIn("private.example", output.getvalue())

    def test_older_release_requires_configuration_aware_installed_launcher(self):
        cli.atomic(self.release / "vpnshop.sh", b"old release")
        with self.assertRaisesRegex(cli.ReleaseError, "configuration-aware"):
            self.deployment.check_release_launcher(self.release)
        cli.atomic(self.deployment.binary, cli.CONFIG_LIFECYCLE.encode())
        self.deployment.check_release_launcher(self.release)
        self.assertFalse(self.deployment.release_has_config_lifecycle(self.release))

class UpdatePresentationTests(unittest.TestCase):
    def run_update(self, *, rich, dry=False, fail=False, role="single", db_change=False, selection="v2.7.1", reject=False, preview=False):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            deployment = cli.Deployment(root, root / "vpnshop")
            for directory in (deployment.state, deployment.releases):
                directory.mkdir(mode=0o700)
            cli.atomic(deployment.state / "role", (role + "\n").encode())
            former = deployment.releases / "v2.7.0"
            former.mkdir(mode=0o700)
            (former / "NOTES.md").write_text("Fixture release notes\n")
            (former / "vpnshop.sh").write_text(cli.CONFIG_LIFECYCLE)
            deployment.switch("current", former)
            values = {key: "old-" + key for key in cli.IMAGE_KEYS.values()}
            current, candidate = Mock(), Mock()
            current.values = values
            candidate.values = values if selection == former.name else values | {cli.IMAGE_KEYS["application"]: "new-app"}
            if db_change:
                candidate.values[cli.IMAGE_KEYS["db"]] = "new-db"
            for runtime in (current, candidate):
                runtime.history = {"migration": "checksum"}
                runtime.inventory.return_value = (runtime.history, 10, 170000)
                runtime.containers.return_value = {"db": {"State": "running"}}
            current.services = {"web": {"image": "old"}, "side": {"image": "same", "environment": {"secret": "PRIVATEVALUE"}}}
            candidate.services = {"web": {"image": "new"}, "side": {"image": "same", "environment": {"secret": "NEWPRIVATEVALUE"}}}
            candidate.metadata = {"coordination": "coordinated"}
            candidate.ensure_images.return_value = {"pulled": 1, "cached": 2}
            candidate.check_owners_read_only.return_value = "OK"
            if fail:
                candidate.verify_live.side_effect = cli.ReleaseError("fixture private body")
            def stage(_, source, directory, args):
                staged = directory / "release"
                staged.mkdir(mode=0o700)
                (staged / "NOTES.md").write_text("Fixture release notes\n")
                (staged / "vpnshop.sh").write_text(cli.CONFIG_LIFECYCLE)
                return staged, selection
            def manifest(path):
                return ({"VPNSHOP_VERSION": path.name, "MIGRATION_TREE": "tree"}, {}, {})
            records = []
            arguments = ["update", selection, "--yes"] + (["--dry-run"] if dry else [])
            if preview:
                arguments = ["preview", selection]
                dry = True
            args = cli.parser().parse_args(arguments)
            with patch.object(cli.TerminalUI, "rich", return_value=rich), \
                 patch.object(cli, "safe_line", side_effect=lambda label, value: records.append((label, value))), \
                 patch.object(cli, "manifest", side_effect=manifest), \
                 patch.object(cli, "Runtime", side_effect=lambda _, path, **kw: current if path == former else candidate), \
                 patch.object(deployment, "stage", side_effect=stage), \
                 patch.object(deployment, "verify_layout"), \
                 patch.object(deployment, "min_space"), \
                 patch.object(deployment, "record_existing_config"), \
                 patch.object(deployment, "backup", return_value="fixture-backup"), \
                 patch.object(deployment, "backup_record"), \
                 patch.object(cli, "ask", side_effect=cli.ReleaseError("Operation was not confirmed") if reject else None) as ask, \
                 contextlib.redirect_stdout(io.StringIO()) as output:
                if fail or reject:
                    with self.assertRaises(cli.ReleaseError):
                        cli.execute(args, deployment, source_factory=Mock())
                else:
                    self.assertEqual(cli.execute(args, deployment, source_factory=Mock()), 0)
                if dry or reject:
                    self.assertEqual(deployment.pointer("current"), former)
                    candidate.ensure_images.assert_not_called()
                    candidate.start.assert_not_called()
                    self.assertIsNone(deployment.read_pending())
                    self.assertFalse(deployment.binary.exists())
                    if preview:
                        self.assertFalse((deployment.state / "history.log").exists())
                        self.assertEqual(list(deployment.releases.iterdir()), [former])
                elif fail:
                    self.assertEqual(deployment.read_pending()["phase"], "starting")
                    self.assertEqual(deployment.pointer("current").name, selection)
                    self.assertFalse(deployment.binary.exists())
                else:
                    self.assertIsNone(deployment.read_pending())
                    self.assertEqual(deployment.pointer("current").name, selection)
                    if selection != former.name:
                        self.assertEqual(deployment.pointer("previous"), former)
                        self.assertEqual(deployment.binary.read_text(), cli.CONFIG_LIFECYCLE)
                        candidate.verify_live.assert_called_once()
                if dry:
                    ask.assert_not_called()
                return records, output.getvalue()

    def test_update_rich_preserves_plain_records_and_shows_real_stage_and_image_totals(self):
        plain, _ = self.run_update(rich=False)
        rich, output = self.run_update(rich=True)
        iterator = iter((label, re.sub(r"( · (?:OK|FAILED)) · [0-9]+s$", r"\1", value)
                         if label in {"Update", "Install", "Up", "Backup"} else value)
                        for label, value in rich)
        self.assertTrue(all(any(item == previous for item in iterator) for previous in plain))
        self.assertIn(("Update progress", "8/8 stages complete"), rich)
        self.assertIn(("Manifest images", "1 changed · 6 unchanged"), rich)
        self.assertIn(("Preflight images", "1 pulled · 2 already present"), rich)
        self.assertIn(("Local readiness", "verified; remote ingress not checked"), rich)
        self.assertIn(("Next", "Run sudo vpnshop status and sudo vpnshop doctor; verify ingress from an intended remote client."), rich)
        self.assertIn("Fixture release notes", output)
        self.assertFalse(any(label == "Update progress" for label, _ in plain))

    def test_preview_and_already_current_stop_at_planning(self):
        rich, _ = self.run_update(rich=True, dry=True)
        self.assertIn(("Update progress", "2/2 stages complete"), rich)
        self.assertIn(("Result", "Preview complete; deployment not attempted."), rich)
        rich, _ = self.run_update(rich=True, selection="v2.7.0")
        self.assertIn(("Update progress", "2/8 stages complete"), rich)
        self.assertNotIn(("Result", "Update complete"), rich)

    def test_release_preview_uses_existing_plan_and_reports_only_rendered_differences(self):
        for role in ("single", "core", "edge"):
            with self.subTest(role=role):
                records, output = self.run_update(rich=True, preview=True, role=role, db_change=True)
                self.assertIn(("Service web", "image reference changed"), records)
                self.assertIn(("Service side", "other rendered service configuration differs"), records)
                self.assertIn(("Restart counts", "not predicted by manifest or rendered service differences"), records)
                self.assertIn(("Database impact", "not applicable to Edge" if role == "edge" else
                               "writer drain and verified backup required"), records)
                self.assertNotIn("PRIVATEVALUE", str(records) + output)
                self.assertIn(("Result", "Preview complete; deployment not attempted."), records)
        records, _ = self.run_update(rich=True, preview=True, selection="v2.7.0")
        self.assertTrue(any(k == "Result" and "Already on" in v for k, v in records))

    def test_preview_browser_runs_after_planner_releases_lock(self):
        events = []
        @contextlib.contextmanager
        def lock():
            events.append("locked")
            yield
            events.append("unlocked")
        deployment = Mock()
        deployment.lock.side_effect = lock
        def plan(args, depot, source):
            self.assertTrue(args.dry_run)
            self.assertFalse(args.yes)
            self.assertEqual(args.command, "update")
            args.preview_snapshot = [("web", "old", "new")]
            events.append("planned")
            return 0
        with patch.object(cli, "mutate", side_effect=plan), \
             patch.object(cli, "review_release_preview", side_effect=lambda snapshot: events.append(snapshot)):
            self.assertEqual(cli.execute(cli.parser().parse_args(["preview", "v2.7.4", "--interactive"]), deployment), 0)
        self.assertEqual(events, ["locked", "planned", "unlocked", [("web", "old", "new")]])

    def test_failed_readiness_reports_journal_and_never_claims_completion(self):
        rich, output = self.run_update(rich=True, fail=True)
        self.assertIn(("Completed stages", "6/8"), rich)
        self.assertIn(("Recovery journal", "update · starting"), rich)
        self.assertIn(("Current release", "v2.7.1"), rich)
        self.assertNotIn(("Result", "Update complete"), rich)
        self.assertNotIn("fixture private body", str(rich) + output)

    def test_confirmation_rejection_and_edge_and_backup_are_truthful(self):
        rejected, _ = self.run_update(rich=True, reject=True)
        self.assertIn(("Completed stages", "2/8"), rejected)
        self.assertIn(("Recovery journal", "none"), rejected)
        edge, _ = self.run_update(rich=True, role="edge")
        self.assertIn(("Safety backup", "not applicable to Edge"), edge)
        backup, _ = self.run_update(rich=True, db_change=True)
        self.assertIn(("Safety backup", "fixture-backup"), backup)
        self.assertIn(("Update progress", "8/8 stages complete"), backup)

    def test_image_counts_are_unique_and_only_successful_pulls_count(self):
        runtime = object.__new__(cli.Runtime)
        runtime.config = {"services": {"api": {"image": "same"}, "worker": {"image": "same"}, "web": {"image": "new"}}}
        def fake(args, **kwargs):
            return SimpleNamespace(returncode=int(args[1] == "image" and args[-1] == "new"), stdout=b"", stderr=b"")
        with patch.object(cli, "call", side_effect=fake), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(runtime.ensure_images(show_progress=True), {"cached": 1, "pulled": 1})


class InstallPresentationTests(unittest.TestCase):
    def run_install(self, rich, fail_at=None):
        with TemporaryDirectory() as folder:
            base = Path(folder)
            deployment = cli.Deployment(base / "installation", base / "vpnshop")
            source = Mock()
            source.fetch.return_value = ("v2.7.2", base / "archive")
            def unpack(archive, staged):
                (staged / "templates").mkdir()
                (staged / "templates/env.edge.example").write_text("FIXTURE=true\n")
                (staged / "vpnshop.sh").write_text("fixture launcher")
                return {"VPNSHOP_VERSION": "v2.7.2"}, {}, {}
            records = []
            with patch.object(cli.TerminalUI, "rich", return_value=rich), \
                 patch.object(cli, "safe_line", side_effect=lambda label, value: records.append((label, value))), \
                 patch.object(cli, "unpack", side_effect=unpack), \
                 patch.object(cli.Deployment, "check_existing_project") as check, \
                 patch.object(cli.Deployment, "generate") as generate, \
                 patch.object(cli.Deployment, "copy_cli", autospec=True, side_effect=cli.Deployment.copy_cli) as copy, \
                 contextlib.redirect_stdout(io.StringIO()):
                if fail_at == "fetch":
                    source.fetch.side_effect = cli.ReleaseError("private fixture failure")
                elif fail_at == "copy":
                    copy.side_effect = cli.ReleaseError("private fixture failure")
                if fail_at:
                    with self.assertRaisesRegex(cli.ReleaseError, "private fixture failure"):
                        deployment.install("v2.7.2", "edge", source)
                    self.assertFalse(deployment.binary.exists())
                    self.assertEqual(deployment.root.exists(), fail_at == "copy")
                else:
                    deployment.install("v2.7.2", "edge", source)
                    self.assertEqual(deployment.binary.read_text(), "fixture launcher")
                    self.assertEqual(deployment.role, "edge")
                    self.assertEqual(os.readlink(deployment.root / "current"), "releases/v2.7.2")
                    check.assert_called_once_with("edge")
                    generate.assert_called_once()
                    copy.assert_called_once()
                return records

    def test_install_real_layout_has_four_truthful_stages_and_preserves_plain(self):
        plain, rich = self.run_install(False), self.run_install(True)
        iterator = iter((label, re.sub(r"( · (?:OK|FAILED)) · [0-9]+s$", r"\1", value)
                         if label in {"Update", "Install", "Up", "Backup"} else value)
                        for label, value in rich)
        self.assertTrue(all(any(item == previous for item in iterator) for previous in plain))
        self.assertEqual([l for l,_ in rich if re.fullmatch(r"Stage [0-9]/4", l)],
                         ["Stage 1/4", "Stage 2/4", "Stage 3/4", "Stage 4/4"])
        self.assertIn(("Install progress", "4/4 stages complete"), rich)
        self.assertIn(("Result", "Installation prepared"), rich)
        self.assertIn(("Service readiness", "not verified; services not started"), rich)
        self.assertFalse(any(l == "Install progress" for l,_ in plain))

    def test_install_fetch_and_partial_publish_failures_do_not_claim_success(self):
        for fail_at, expected in (("fetch", "0/4"), ("copy", "3/4")):
            with self.subTest(fail_at=fail_at):
                records = self.run_install(True, fail_at)
                self.assertIn(("Completed stages", expected), records)
                self.assertNotIn(("Result", "Installation prepared"), records)
                self.assertNotIn("private fixture failure", str(records))


class StorageMaintenanceTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        self.deployment = cli.Deployment(root, root / "vpnshop")
        for directory in (root, self.deployment.state, self.deployment.releases, self.deployment.secrets,
                          self.deployment.backups, self.deployment.config.parent):
            directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        cli.atomic(self.deployment.state / "role", b"single\n")
        self.refs = {}
        for release, digest in (("v2.7.0", "a"), ("v2.6.9", "b"), ("v2.6.8", "c")):
            path = self.deployment.releases / release
            path.mkdir(mode=0o700)
            self.refs[release] = dict({"VPNSHOP_VERSION": release},
                **{key: f"{cli.STORAGE_REPOSITORY}/{kind}@sha256:{digest * 64}" for kind, key in cli.IMAGE_KEYS.items()})
        self.manifest = patch.object(cli, "manifest", side_effect=lambda path: (self.refs[path.name], {}, {}))
        self.manifest.start()
        self.addCleanup(self.manifest.stop)
        self.deployment.switch("current", self.deployment.releases / "v2.7.0")
        self.deployment.switch("previous", self.deployment.releases / "v2.6.9")
        cli.atomic(self.deployment.state / "last-successful-release", b"v2.6.8\n")
        self.images = {}
        self.containers = {}
        self.calls = []
        self.refuse = set()
        self.add_image("a", "a")  # current
        self.add_image("b", "b")  # previous
        self.add_image("c", "c")  # last successful
        self.add_image("d", "d")  # eligible old, used by eligible container
        self.add_image("e", "e")  # eligible unused
        self.add_image("f", "f", tags=["foreign:latest"])  # foreign alias
        self.add_image("1", "1")  # foreign container attachment
        self.add_image("2", "2")  # writable/data volume
        self.add_image("3", "3")  # database service
        self.add_image("4", "4", digests=[])  # no immutable ownership proof
        self.add_image("5", "5")  # running
        self.add_image("6", "6")  # other installation
        self.add_image("7", "a")  # same protected digest with other image ID
        self.add_container("d", "d")
        self.add_container("1", "1", project="unrelated")
        self.add_container("2", "2", mounts=[["volume", False]])
        self.add_container("3", "3", service="db")
        self.add_container("5", "5", state="running")
        self.add_container("6", "6", directory="/srv/other")
        self.add_container("a", "a")  # stopped current image
        self.add_container("b", "b")  # stopped rollback image
        self.add_container("c", "c")  # stopped last successful image

    def add_image(self, identity, digest, tags=None, digests=None):
        identity = "sha256:" + identity * 64
        ref = f"{cli.STORAGE_REPOSITORY}/web@sha256:{digest * 64}"
        self.images[identity] = [identity, tags or [], [ref] if digests is None else digests, 1024 ** 2]

    def add_container(self, identity, image, *, state="exited", project="vpnshop-single", directory=None,
                      service="web", mounts=None, readonly=True, oneoff="False"):
        identity *= 64
        self.containers[identity] = [identity, "sha256:" + image * 64, state, readonly, project,
                                     directory or str(self.deployment.root), service, oneoff, mounts or []]

    def fake_docker(self, args, **kwargs):
        if args[1:2] == ["--host"]:
            self.assertEqual(args[2], "unix:///var/run/docker.sock")
            self.assertNotIn("DOCKER_CONTEXT", kwargs["env"])
            self.assertNotIn("DOCKER_HOST", kwargs["env"])
            args = [args[0], *args[3:]]
        else:
            self.assertEqual(args[1:3], ["context", "inspect"])
        self.calls.append(args)
        command = args[1:3]
        def response(value="", status=0):
            return SimpleNamespace(stdout=value.encode(), stderr=b"", returncode=status)
        if command == ["context", "inspect"]:
            return response("unix:///var/run/docker.sock")
        if args[1] == "info":
            return response(json.dumps(str(self.deployment.root)) + "\t" + json.dumps("fixture-daemon"))
        if command == ["system", "df"]:
            return response("\n".join("\t".join(json.dumps(x) for x in
                (kind, "1", "0", "1MB", "1MB (100%)"))
                for kind in ("Images", "Containers", "Local Volumes", "Build Cache")))
        if command == ["builder", "prune"]:
            return response("Total reclaimed space: 1MB\n")
        objects = self.images if args[1] == "image" else self.containers
        if args[2] == "ls":
            identities = objects
            if "--filter" in args:
                image = args[-1].removeprefix("ancestor=")
                identities = [identity for identity, fields in objects.items() if fields[1] == image]
            return response("\n".join(identities))
        if args[2] == "inspect":
            return response("\n".join("\t".join(json.dumps(field) for field in objects[identity])
                                        for identity in args[5:]))
        if args[2] == "rm":
            identity = args[-1]
            if identity in self.refuse:
                return response(status=1)
            del objects[identity]
            return response(identity)
        raise AssertionError("Unexpected Docker call " + str(args[:3]))

    def run_cleanup(self, *args, confirm=None):
        with patch.object(cli, "call", side_effect=self.fake_docker), \
             patch.object(cli, "ask", side_effect=confirm) as approval, \
             patch.dict(os.environ, {"DOCKER_HOST": "", "DOCKER_CONTEXT": ""}), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            result = cli.execute(cli.parser().parse_args(["cleanup", *args]), self.deployment)
        return result, output.getvalue(), approval.call_args_list

    def rm_calls(self):
        return [command for command in self.calls if command[2:3] == ["rm"] or command[1:3] == ["builder", "prune"]]

    def test_preview_is_read_only_and_combined_removal_uses_only_confirmed_exact_ids(self):
        old_images, old_containers = set(self.images), set(self.containers)
        result, output, approval = self.run_cleanup()
        self.assertEqual((result, approval, self.rm_calls()), (0, [], []))
        self.assertIn("Preview only; no objects deleted", output)
        self.assertIn("v2.6.8, v2.6.9, v2.7.0", output)
        self.assertIn("shared layers", output)
        self.assertEqual((set(self.images), set(self.containers)), (old_images, old_containers))
        result, output, approval = self.run_cleanup("--apply")
        self.assertEqual(result, 0)
        self.assertEqual(approval[0].kwargs["phrase"], "cleanup")
        self.assertEqual(self.rm_calls(), [["docker", "container", "rm", "d" * 64],
                           ["docker", "image", "rm", "--no-prune", "sha256:" + "d" * 64],
                           ["docker", "image", "rm", "--no-prune", "sha256:" + "e" * 64]])
        self.assertEqual(set(self.images), old_images - {"sha256:" + x * 64 for x in ("d", "e")})
        self.assertEqual(set(self.containers), old_containers - {"d" * 64})
        self.assertIn("Removed containers", output)
        self.assertIn("Observed free-space change", output)

    def test_independent_scopes_and_refused_container_keep_image(self):
        self.refuse.add("d" * 64)
        result, output, _ = self.run_cleanup("--apply")
        self.assertEqual(result, 1)
        self.assertIn("sha256:" + "d" * 64, self.images)
        self.assertIn("d" * 64, self.containers)
        self.assertIn("Skipped image", output)
        self.assertNotIn(["docker", "image", "rm", "--no-prune", "sha256:" + "d" * 64], self.rm_calls())
        self.refuse.clear()
        self.calls.clear()
        self.run_cleanup("--apply", "--images-only")
        self.assertEqual(self.rm_calls(), [])
        self.run_cleanup("--apply", "--containers-only")
        self.assertEqual(self.rm_calls(), [["docker", "container", "rm", "d" * 64]])
        self.assertIn("sha256:" + "d" * 64, self.images)

    def test_plan_mutation_and_rejection_abort_before_removal(self):
        def mutate(*args, **kwargs):
            self.add_container("e", "e", project="foreign")
        with self.assertRaisesRegex(cli.ReleaseError, "plan changed"):
            self.run_cleanup("--apply", confirm=mutate)
        self.assertEqual(self.rm_calls(), [])
        with self.assertRaisesRegex(cli.ReleaseError, "cancelled"):
            self.run_cleanup("--apply", confirm=cli.ReleaseError("cancelled"))
        self.assertEqual(self.rm_calls(), [])

    def test_cache_is_separate_explicit_scope_and_pending_blocks_every_scope(self):
        self.assertEqual(self.run_cleanup("--build-cache-only")[2], [])
        self.assertEqual(self.rm_calls(), [])
        result, output, approval = self.run_cleanup("--build-cache-only", "--apply")
        self.assertEqual(result, 0)
        self.assertIn("Host-wide", output)
        self.assertEqual(approval[0].kwargs["phrase"], "cache")
        self.assertEqual(self.rm_calls(), [["docker", "builder", "prune", "--filter", "until=168h", "--force"]])
        self.deployment.set_pending({"operation": "update", "source": "v2.6.9", "target": "v2.7.0"}, "starting")
        self.calls.clear()
        for arguments in ((), ("--apply",), ("--build-cache-only", "--apply")):
            with self.assertRaisesRegex(cli.ReleaseError, "operation is interrupted"):
                self.run_cleanup(*arguments)
        self.assertEqual(self.calls, [])

    def test_malformed_inventory_fails_closed_and_remote_docker_rejected(self):
        self.images["sha256:" + "d" * 64][2] = "unknown payload"
        with self.assertRaisesRegex(cli.ReleaseError, "Invalid Docker image metadata"):
            self.run_cleanup("--apply")
        self.assertEqual(self.rm_calls(), [])
        with patch.dict(os.environ, {"DOCKER_HOST": "tcp://remote:2375"}), \
             patch.object(cli, "call") as docker, self.assertRaisesRegex(cli.ReleaseError, "local Docker socket"):
            cli.storage_local_endpoint()
        docker.assert_not_called()

    def test_targeted_cleanup_never_promotes_ineligible_objects(self):
        self.run_cleanup("--apply", "--images-only", "--image-id", "sha256:" + "a" * 64)
        self.run_cleanup("--apply", "--containers-only", "--container-id", "a" * 64)
        self.assertFalse(self.rm_calls())
        self.run_cleanup("--apply", "--images-only", "--image-id", "sha256:" + "e" * 64)
        self.assertEqual(self.rm_calls(), [["docker", "image", "rm", "--no-prune", "sha256:" + "e" * 64]])
        with self.assertRaisesRegex(cli.ReleaseError, "--image-id requires"):
            self.run_cleanup("--apply", "--image-id", "sha256:" + "d" * 64)

    def test_rich_cleanup_preview_compact_details_and_full_approval(self):
        stripped = lambda output: re.sub(r"\x1b\[[0-9;]*m", "", output)
        d, e = "sha256:" + "d"*64, "sha256:" + "e"*64
        with patch.object(cli.TerminalUI, "rich", return_value=True), \
             patch.object(cli.TerminalUI, "width", return_value=70):
            result, output, approval = self.run_cleanup()
            compact = stripped(output)
            self.assertEqual((result, approval, self.rm_calls()), (0, [], []))
            self.assertIn("ELIGIBLE UNUSED IMAGES", compact)
            self.assertIn("dddddddddddd", compact)
            self.assertNotIn("d"*64, compact)
            self.assertIn("vpnshop cleanup --details", compact)
            self.assertIn("shared layers", compact)
            self.assertIn("% free", compact)
            compact_calls = list(self.calls)
            self.calls.clear()
            result, output, approval = self.run_cleanup("--details")
            self.assertEqual((result, approval, self.rm_calls()), (0, [], []))
            self.assertEqual(compact_calls, self.calls)
            full = stripped(output)
            for identity in (d,e):
                self.assertIn(identity, re.sub(r"\s+", "", full))
            seen = []
            def confirm(*args, **kwargs):
                seen.append(stripped(sys.stdout.getvalue()))
                self.assertEqual(kwargs["phrase"], "cleanup")
                self.assertEqual(self.rm_calls(), [])
            result, output, approval = self.run_cleanup("--apply", confirm=confirm)
            self.assertEqual(result, 0)
            for identity in (d,e):
                self.assertIn(identity, re.sub(r"\s+", "", seen[0]))
            self.assertEqual(self.rm_calls(), [["docker", "container", "rm", "d"*64],
                             ["docker", "image", "rm", "--no-prune", d],
                             ["docker", "image", "rm", "--no-prune", e]])

    def test_short_id_collisions_expand_without_using_short_ids_for_mutation(self):
        first = "sha256:" + "1"*63 + "a"
        second = "sha256:" + "1"*63 + "b"
        self.assertEqual(cli.storage_short_id(first, (first, second)), first.removeprefix("sha256:"))
        self.assertEqual(cli.storage_short_id(second, (first, second)), second.removeprefix("sha256:"))
        self.assertEqual(cli.storage_short_id(first, (first,)), "1"*12)

    def test_storage_menu_routes_to_selected_scope_without_automatic_yes(self):
        ui = Mock()
        for choice, argv in (("p", ["cleanup"]), ("a", ["cleanup", "--apply"]),
            ("i", ["cleanup", "--apply", "--images-only"]), ("k", ["cleanup", "--build-cache-only", "--apply"]), ("q", None)):
            ui.choose.return_value = choice
            self.assertEqual(cli.storage_menu(ui), argv)


class OperationHistoryTests(unittest.TestCase):
    def test_history_uses_existing_journal_filters_bounds_and_never_writes(self):
        with TemporaryDirectory() as folder:
            deployment = cli.Deployment(Path(folder))
            deployment.state.mkdir(mode=0o700)
            deployment.log("update", "v2.7.2", "v2.7.3", "ok", changed=["web"])
            deployment.log("backup", "v2.7.3", "v2.7.3", "ok", "20261225T180000Z-abcdef123456")
            deployment.log("config-apply", "v2.7.3", "v2.7.3", "failed", reason="OPERATION_ERROR", stage="preflight")
            path = deployment.state / "history.log"
            with path.open("ab") as stream:
                stream.write(b'not-json\n{"at":"2026-12-25T18:00:00Z","operation":"restart","result":"ok","secret":"PRIVATEVALUE"}\n')
                stream.write(b'{"at":')
            original = path.read_bytes()
            rows, skipped, bounded = cli.read_operation_history(path)
            self.assertEqual([r["operation"] for r in rows], ["restart", "config-apply", "backup", "update"])
            self.assertEqual(skipped, 2)
            self.assertFalse(bounded)
            with contextlib.redirect_stdout(io.StringIO()) as output:
                args = cli.parser().parse_args(["history", "--category", "backup", "--limit", "1"])
                self.assertEqual(cli.execute(args, deployment), 0)
            self.assertIn("20261225T180000Z-abcdef123456", output.getvalue())
            self.assertNotIn("PRIVATEVALUE", output.getvalue() + str(rows))
            self.assertNotIn("config-apply", output.getvalue())
            self.assertEqual(path.read_bytes(), original)
            with patch.object(cli, "HISTORY_BYTES", 100):
                _, _, bounded = cli.read_operation_history(path)
                self.assertTrue(bounded)
            path.chmod(0o644)
            with self.assertRaises(cli.ReleaseError):
                cli.read_operation_history(path)
            path.unlink()
            self.assertEqual(cli.read_operation_history(path), ([], 0, False))
            path.symlink_to("/dev/null")
            with self.assertRaises(OSError):
                cli.read_operation_history(path)

    def test_doctor_and_history_real_terminal_line_mode(self):
        def interact():
            os.environ["VPNSHOP_PLAIN"] = "1"
            results = cli.DiagnosticChecks(interactive=True)
            results.record("Editable draft", "unapplied changes")
            results.note("Attention", "Editable draft")
            results.review()
            rows = [{"at":"2026-12-25T18:00:00Z","operation":"backup","result":"ok"}]
            cli.show_operation_history(rows, 0, False, category="all", limit=30, interactive=True)
            cli.review_release_preview([("web", "old-ref", "new-ref")])
            print("REVIEW COMPLETE", flush=True)
        transcript = OperationsTests.terminal(self, [
            (b"Finding number", b"1\n"), (b"Enter to review findings", b"q\n"),
            (b"Select entry or filter", b"1\n"), (b"Enter to return", b"q\n"),
            (b"Select image", b"1\n"), (b"Enter to return", b"q\n")], interact)
        self.assertIn(b"config diff", transcript)
        self.assertIn(b"Historical record", transcript)
        self.assertIn(b"new-ref", transcript)
        self.assertIn(b"REVIEW COMPLETE", transcript)

    def test_history_interactive_filters_and_selects_without_shell(self):
        rows = [{"at":"2026-12-25T18:00:00Z","operation":"backup","result":"ok"},
                {"at":"2026-12-25T17:00:00Z","operation":"update","result":"failed"}]
        with patch.object(cli.sys.stdin, "isatty", return_value=True), \
             patch.object(cli.sys.stdout, "isatty", return_value=True), \
             patch.object(cli.TerminalUI, "choose", side_effect=["b", "1", "q"]) as choose, \
             patch.object(cli, "tty_read", return_value=""), patch.object(cli, "safe_line") as output:
            cli.show_operation_history(rows, 0, False, category="all", limit=30, interactive=True)
            self.assertEqual(choose.call_count, 3)
            output.assert_any_call("Operation", "backup")
            self.assertNotIn(("Operation", "update"), [c.args for c in output.call_args_list])


class TerminalPresentationTests(unittest.TestCase):
    def test_rich_semantic_status_colors_and_adaptive_resource_rows(self):
        from vpnshop_terminal import TerminalUI
        ui = TerminalUI()
        strip = lambda value: re.sub(r"\x1b\[[0-9;]*m", "", value)
        with patch.object(ui, "rich", return_value=True), patch.dict(os.environ, {"TERM": "xterm-256color"}):
            for width in (44, 70, 80):
                with patch.object(ui, "width", return_value=width):
                    for label, value, tone in (("Status", "no failed checks", 114),
                        ("Attention (1)", cli.ADMIN_2FA_FINDING, 179),
                        ("Not checked (1)", "Runtime ownership", 109),
                        ("Failed (1)", "Resources db", 203),
                        ("Git SHA", "a"*40, 252)):
                        rendered = ui.record(label, value)
                        self.assertIn(f"38;5;{tone}m", rendered)
                        self.assertTrue(all(len(line) <= width for line in strip(rendered).splitlines()))
                    row = strip(ui.record("Resources admin-api", "CPU 0.75 cores · RAM 512 MiB"))
                    self.assertIn("admin-api", row)
                    self.assertIn("0.75", row)
                    self.assertIn("512", row)
                    self.assertNotIn("Resources", row)
                    self.assertTrue(all(len(line) <= width for line in row.splitlines()))
                    invalid = strip(ui.record("Resources db", "CPU no container limit · RAM no container limit · DIFFERS from rendered limits"))
                    self.assertIn("unlimited", invalid)
                    self.assertIn("DIFFERS from rendered limits", invalid)
                    self.assertIn("CPU (cores)", strip(ui.resource_header()))
                    self.assertIn("RAM (MiB)", strip(ui.resource_header()))
                    table = strip(ui.table_row(("application, migrator, backup", "a"*64, "120.0"), (15,12,12)))
                    self.assertTrue(all(len(line)<=width for line in table.splitlines()))
                    self.assertEqual(sum(line.count("a") for line in table.splitlines()), 64 + "application, migrator, backup".count("a"))
        plain = TerminalUI(plain=True)
        self.assertEqual(plain.record("Resources db", "CPU 1 cores · RAM 1024 MiB"),
                         f"{'Resources db':<24} CPU 1 cores · RAM 1024 MiB")

    def test_lifecycle_scale_and_notifications_use_shared_palette(self):
        from vpnshop_terminal import TerminalUI, display_width
        ui = TerminalUI()
        strip = lambda value: re.sub(r"\x1b\[[0-9;]*m", "", value)
        with patch.object(ui, "rich", return_value=True), patch.dict(os.environ, {"TERM": "xterm-256color"}):
            for width in (44, 74, 80):
                with patch.object(ui, "width", return_value=width):
                    stage = ui.record("Stage 4/8", "Prepare images and verify ownership")
                    for symbol, color in (("●",114), ("◉",183), ("○",246)):
                        self.assertIn(symbol, strip(stage))
                        self.assertIn(f"38;5;{color}m", stage)
                    self.assertEqual(strip(stage).count("●"), 3)
                    self.assertEqual(strip(stage).splitlines()[1].count("◉"), 1)
                    self.assertIn("3/8 stages complete", strip(stage))
                    self.assertIn("Stage 4/8", strip(stage))
                    self.assertIn("38;5;203m", ui.record("Stage stopped", "Verify readiness · 7s"))
                    self.assertIn("38;5;203m", ui.record("Update", "Verify readiness · FAILED"))
                    self.assertIn("38;5;114m", ui.record("Install", "Publish launcher · OK"))
                    self.assertIn("38;5;109m", ui.record("Install", "Fetch · still running (10s)"))
                    self.assertIn("38;5;179m", ui.notification("Confirmation required", "warning"))
                    self.assertNotIn("◉", strip(ui.record("Install progress", "4/4 stages complete")))
                    self.assertEqual(strip(ui.record("Install progress", "4/4 stages complete")).count("●"), 4)
                    for line in strip(stage).splitlines():
                        self.assertLessEqual(display_width(line), width)
        plain = TerminalUI(plain=True)
        self.assertEqual(plain.record("Update", "Fetch · FAILED"), f"{'Update':<24} Fetch · FAILED")
        self.assertEqual(plain.notification("Confirmed", "ok"), "Confirmed")

    def test_plain_menu_is_readable_narrow_and_escapes_untrusted_metadata(self):
        from vpnshop_terminal import TerminalUI, MenuEntry, display_width
        ui=TerminalUI(plain=True)
        entries=[MenuEntry("p","Storefront","Listener and proxy settings","Connection"),
                 MenuEntry("q","Discard session","No changes are written","Draft actions")]
        with patch("vpnshop_terminal.shutil.get_terminal_size",return_value=os.terminal_size((32,12))), \
             contextlib.redirect_stdout(io.StringIO()) as stream:
            key=ui.choose("Operator workspace",("single\x1b[2J",),entries,"Select a section.",
                          lambda prompt: "q","Select section · q discard: ")
        rendered=stream.getvalue()
        self.assertEqual(key,"q")
        self.assertNotIn("\x1b",rendered)
        self.assertIn("Storefront",rendered)
        self.assertIn("Discard session",rendered)
        self.assertTrue(all(display_width(line)<=32 for line in rendered.splitlines()))

    def test_phone_layout_phase_timing_and_image_count_without_duplicate_operation_label(self):
        from vpnshop_terminal import TerminalUI, display_width
        ui = TerminalUI()
        strip = lambda output: re.sub(r"\x1b\[[0-9;]*m", "", output)
        with patch.object(ui, "rich", return_value=True), patch.dict(os.environ, {"TERM": "xterm-256color"}):
            for width in (44, 54, 74, 100):
                with patch.object(ui, "width", return_value=width):
                    rendered = ui.record("Update", "Pull image 2/4 · api, web · OK · 7s")
                    self.assertIn("Pull image 2/4", strip(rendered))
                    self.assertIn("OK · 7s", strip(rendered))
                    self.assertNotIn("Update", strip(rendered))
                    self.assertIn("38;5;114m", rendered)
                    active = ui.record("Image progress", "2/4 available · 1 cached · 1 pulled")
                    done = ui.record("Image progress", "4/4 available · 2 cached · 2 pulled")
                    self.assertIn("38;5;183m", active)
                    self.assertIn("38;5;114m", done)
                    self.assertIn("38;5;203m", ui.record("Result", "Operation incomplete"))
                    record = strip(ui.record("Git SHA", "a"*40))
                    if width == 74:
                        self.assertLess(record.index("aaaa"), 20)
                    self.assertEqual(record.count("a") - "Git SHA".count("a"), 40)
                    for output in (rendered, active, done, record):
                        self.assertTrue(all(display_width(line) <= width for line in strip(output).splitlines()))
        plain = TerminalUI(plain=True)
        self.assertEqual(plain.record("Update", "Pull image 2/4 · api, web · OK"),
                         f"{'Update':<24} Pull image 2/4 · api, web · OK")

    def test_lifecycle_warning_is_amber_and_preserves_other_stderr_and_recommendation(self):
        class TTY(io.StringIO):
            def isatty(self):
                return True
        stream = TTY()
        with patch.object(cli.TerminalUI, "rich", return_value=True), \
             patch.object(cli.TerminalUI, "width", return_value=74), \
             patch.dict(os.environ, {"TERM": "xterm-256color"}), \
             contextlib.redirect_stderr(stream), contextlib.redirect_stdout(io.StringIO()) as output:
            report = cli.LifecycleReport("Update", 2)
            with cli.warning_stream(report):
                print(cli.ADMIN_2FA_WARNING, file=sys.stderr)
                print("unrelated diagnostic", file=sys.stderr)
                print(cli.ADMIN_2FA_WARNING, file=sys.stderr)
            report.advance("Validate")
            report.finish("Preview complete; deployment not attempted.",
                          next_step="Review plan before applying.")
        self.assertEqual(stream.getvalue().count(cli.ADMIN_2FA_WARNING), 1)
        self.assertIn("38;5;179m", stream.getvalue())
        self.assertIn("unrelated diagnostic\n", stream.getvalue())
        self.assertEqual(list(report.attention), [cli.ADMIN_2FA_FINDING])
        rendered = re.sub(r"\x1b\[[0-9;]*m", "", output.getvalue())
        self.assertIn("RECOMMENDATIONS", rendered)
        self.assertIn("ADMIN_2FA_POLICY=required", rendered)
        self.assertIn("sudo vpnshop config diff", " ".join(rendered.split()))
        self.assertIn("1/2 stages complete", rendered)
        plain = TTY()
        with patch.object(cli.TerminalUI, "rich", return_value=False), contextlib.redirect_stderr(plain):
            report = cli.LifecycleReport("Update", 2)
            with cli.warning_stream(report):
                print(cli.ADMIN_2FA_WARNING, file=sys.stderr)
                print(cli.ADMIN_2FA_WARNING, file=sys.stderr)
        self.assertEqual(plain.getvalue(), (cli.ADMIN_2FA_WARNING + "\n")*2)
        self.assertFalse(report.attention)

    def test_rich_image_progress_counts_only_cached_or_successful_pull_without_new_probes(self):
        runtime = object.__new__(cli.Runtime)
        runtime.config = {"services": {"api": {"image": "a"}, "worker": {"image": "a"},
                                      "web": {"image": "b"}, "db": {"image": "c"}}}
        def run(rich, failure=False):
            records = []
            def fake(args, **kwargs):
                absent = args[1] == "image" and args[-1] != "a"
                if failure and args[1] == "pull" and args[-1] == "c":
                    raise cli.OperationError("pull", "db", "IMAGE_MISSING", "not available")
                return SimpleNamespace(returncode=int(absent), stdout=b"private", stderr=b"private")
            with patch.object(cli.TerminalUI, "rich", return_value=rich), \
                 patch.object(cli, "safe_line", side_effect=lambda l,v: records.append((l,v))), \
                 patch.object(cli, "call", side_effect=fake) as calls:
                if failure:
                    with self.assertRaises(cli.OperationError):
                        runtime.ensure_images(show_progress=True)
                else:
                    self.assertEqual(runtime.ensure_images(show_progress=True), {"cached": 1, "pulled": 2})
                return records, calls.call_args_list
        plain, before = run(False)
        rich, after = run(True)
        self.assertEqual(before, after)
        self.assertNotIn("Image progress", [label for label,_ in plain])
        self.assertIn(("Image progress", "2/3 available · 1 cached · 1 pulled"), rich)
        self.assertEqual(rich.count(("Image progress", "3/3 available · 1 cached · 2 pulled")), 1)
        failed, _ = run(True, True)
        self.assertIn(("Image progress", "2/3 available · 1 cached · 1 pulled"), failed)
        self.assertNotIn(("Image progress", "3/3 available · 1 cached · 2 pulled"), failed)
        self.assertNotIn("private", str(rich) + str(failed))

    def test_reports_are_plain_when_noninteractive_and_progress_has_real_outcome(self):
        from vpnshop_terminal import TerminalUI
        self.assertEqual(TerminalUI(plain=True).record("Release","v2.6.9"),"Release                  v2.6.9")
        output=[]
        with patch.object(cli,"safe_line",side_effect=lambda label,message:output.append((label,message))):
            with cli.progress("Fetch candidate",operation="Update"):
                pass
            with self.assertRaises(cli.ReleaseError):
                with cli.progress("Verify candidate",operation="Update"):
                    raise cli.ReleaseError("fixture-private-data")
        self.assertIn(("Update","Fetch candidate · OK"),output)
        self.assertIn(("Update","Verify candidate · FAILED"),output)
        self.assertNotIn("fixture-private-data",str(output))

    def test_rich_menu_keys_select_but_never_execute(self):
        import curses
        from vpnshop_terminal import TerminalUI, MenuEntry
        rows=[MenuEntry("p","Storefront",group="Connection"), MenuEntry("a","Administration",group="Connection"),
              MenuEntry("q","Discard session",group="Draft")]
        for keys, expected in (((curses.KEY_DOWN,"\n"),"a"), (("q","\n"),"q"),
                               (("\x1b",curses.KEY_UP,"\n"),"a")):
            with self.subTest(keys=keys):
                screen=Mock()
                screen.getmaxyx.return_value=(24,80)
                screen.get_wch.side_effect=keys
                with patch.object(curses,"curs_set"),patch.object(curses,"has_colors",return_value=False):
                    result=TerminalUI._screen(screen,curses,"Configuration",("Single",),rows,"Draft only",None,"q")
                self.assertEqual(result,expected)
                self.assertEqual(screen.get_wch.call_count,len(keys))

    def test_real_pty_arrow_menu_and_restore_terminal(self):
        import fcntl, struct, termios
        from vpnshop_terminal import TerminalUI, MenuEntry
        def interact():
            os.environ["TERM"]="xterm-256color"
            os.environ.pop("NO_COLOR",None)
            os.environ.pop("VPNSHOP_PLAIN",None)
            fcntl.ioctl(1,termios.TIOCSWINSZ,struct.pack("HHHH",24,80,0,0))
            before=termios.tcgetattr(0)
            ui=TerminalUI()
            assert ui.rich()
            chosen=ui.choose("Configuration",("Single",),[MenuEntry("p","Storefront"),MenuEntry("a","Administration"),
                MenuEntry("q","Discard session")],"Draft only",lambda _: "fallback","Select",escape="q")
            assert chosen=="a",chosen
            assert termios.tcgetattr(0)==before
            print("PTY choice confirmed",flush=True)
        # Existing helper checks the actual child exit status and transcript.
        # curses keypad transmits application-mode Down (SS3).
        transcript=OperationsTests.terminal(self,[(b"MZT CONTROL",b"\x1bOB\n")],interact)
        self.assertIn(b"PTY choice confirmed",transcript)

    def test_menu_dispatches_existing_read_only_command_only(self):
        depot=SimpleNamespace(pointer=lambda *a,**k: Path("v2.6.9"),role="single",read_pending=lambda:None)
        with patch.object(cli,"tty_read",side_effect=["4","q"]),patch.object(cli,"cli_requirements") as checks, \
             patch.object(cli,"execute",return_value=0) as execute,contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(cli.control_menu(depot,plain=True),0)
        args=execute.call_args.args[0]
        self.assertEqual((args.command,args.config_action),("config","diff"))
        self.assertIs(execute.call_args.args[1],depot)
        checks.assert_called_once_with(args)

    def test_pending_operation_never_offers_mutation_shortcuts(self):
        depot=SimpleNamespace(pointer=lambda *a,**k: Path("v2.6.9"),role="single",
                              read_pending=lambda:{"phase":"config-applying"})
        with patch.object(cli,"tty_read",side_effect=["3","q"]),patch.object(cli,"execute") as execute, \
             contextlib.redirect_stdout(io.StringIO()) as stream:
            self.assertEqual(cli.control_menu(depot,plain=True),0)
        execute.assert_not_called()
        self.assertIn("config-applying",stream.getvalue())
        self.assertNotIn("Create backup",stream.getvalue())

    def test_degraded_status_allows_recovery_navigation_and_keeps_exit_result(self):
        depot = SimpleNamespace(pointer=lambda *a, **k: Path("v2.6.9"), role="single", read_pending=lambda: None)
        with patch.object(cli, "tty_read", side_effect=["1", "", "q"]), \
             patch.object(cli, "cli_requirements"), patch.object(cli, "execute", return_value=1), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(cli.control_menu(depot, plain=True), 1)
        self.assertIn("Some checks failed", output.getvalue())

    def test_maintenance_routes_signed_update_and_preserves_confirmation(self):
        for choice, expected in (("p", ["preview", "v2.7.0", "--attest", "--interactive"]),
                                 ("u", ["update", "v2.7.0", "--attest"])):
            with self.subTest(choice=choice):
                ui = Mock()
                ui.choose.return_value = choice
                with patch.object(cli, "tty_read", return_value="v2.7.0"):
                    argv = cli.maintenance_menu(ui, "single", Path("v2.6.9"), None)
                self.assertEqual(argv, expected)
                args = cli.parser().parse_args(argv)
                self.assertTrue(args.attest)
                self.assertFalse(args.yes)
        ui = Mock()
        ui.choose.return_value = "u"
        with patch.object(cli, "tty_read", return_value=""):
            self.assertIsNone(cli.maintenance_menu(ui, "single", Path("v2.6.9"), None))

    def test_maintenance_pending_restore_hides_unrelated_actions(self):
        ui = Mock()
        ui.choose.return_value = "f"
        pending = {"operation": "restore", "phase": cli.RESTORE_REVIEW, "switched": False}
        tag = "mzt_restore_123456abcdef"
        with patch.object(cli, "tty_read", return_value=tag):
            argv = cli.maintenance_menu(ui, "single", Path("v2.6.9"), pending)
        self.assertEqual(argv, ["restore-finish", tag])
        self.assertEqual([entry.key for entry in ui.choose.call_args.args[2]], ["f", "g", "b"])
        ui.choose.return_value = "b"
        self.assertIsNone(cli.maintenance_menu(ui, "edge", Path("v2.6.9"), None))
        self.assertNotIn("s", [entry.key for entry in ui.choose.call_args.args[2]])

    def test_maintenance_service_controls_require_explicit_confirmation(self):
        ui = Mock()
        ui.choose.return_value = "d"
        with patch.object(cli, "ask", side_effect=cli.ReleaseError("Operation was not confirmed")):
            with self.assertRaises(cli.ReleaseError):
                cli.maintenance_menu(ui, "single", Path("v2.6.9"), None)
        with patch.object(cli, "ask") as confirm:
            self.assertEqual(cli.maintenance_menu(ui, "single", Path("v2.6.9"), None), ["down"])
        confirm.assert_called_once()

    def test_dependent_editor_leaves_keep_identity_and_trust_changes_guided(self):
        editor = cli.ConfigurationEditor.__new__(cli.ConfigurationEditor)
        editor.role = "single"
        editor.settings = {"PUBLIC_HOST": "shop.example", "PUBLIC_INGRESS_MODE": "external-http",
                           "PUBLIC_HTTP_PORT": "18080", "PUBLIC_TRUSTED_PROXIES": "127.0.0.1",
                           "REMNAWAVE_ENABLED": "true", "REMNAWAVE_STAGING_INSTANCE": "private-instance",
                           "REMNAWAVE_SYNC_INTERVAL_SECONDS": "60", "MZT_ENABLE_SMTP_EGRESS": "0"}
        self.assertEqual([f[0] for f in editor.section_fields("p")], ["PUBLIC_HTTP_PORT"])
        self.assertEqual([f[0] for f in editor.section_fields("w")],
                         ["REMNAWAVE_SYNC_INTERVAL_SECONDS", "REMNAWAVE_INVENTORY_INTERVAL_SECONDS"])
        self.assertEqual(editor.section_fields("m"), [])
        ui = Mock()
        ui.rich.return_value = True
        ui.choose.return_value = "1"
        guided = Mock()
        with patch.object(cli, "tty_read", return_value="90"):
            editor.edit_section(ui, "w", "Remnawave", guided)
        self.assertEqual(editor.settings["REMNAWAVE_SYNC_INTERVAL_SECONDS"], "90")
        self.assertEqual(editor.settings["REMNAWAVE_STAGING_INSTANCE"], "private-instance")
        self.assertNotIn("private-instance", str(ui.choose.call_args))
        guided.assert_not_called()
        ui.choose.return_value = "g"
        editor.edit_section(ui, "w", "Remnawave", guided)
        guided.assert_called_once_with()
        ui.choose.return_value = "b"
        editor.edit_section(ui, "w", "Remnawave", guided)
        guided.assert_called_once_with()

    def test_dependent_editor_legacy_plain_keeps_guided_workflow(self):
        editor = cli.ConfigurationEditor.__new__(cli.ConfigurationEditor)
        editor.role = "single"
        editor.settings = {"PUBLIC_HOST": "shop.example", "PUBLIC_INGRESS_MODE": "direct"}
        ui = Mock()
        ui.rich.return_value = False
        guided = Mock()
        editor.edit_section(ui, "p", "Storefront", guided)
        guided.assert_called_once_with()
        ui.choose.assert_not_called()

    def test_quick_edit_changes_only_one_independent_field_and_q_discards(self):
        with TemporaryDirectory() as folder:
            root=Path(folder)
            deployment=cli.Deployment(root,root/"vpnshop")
            for path in (deployment.config.parent,deployment.state,deployment.secrets):
                path.mkdir(parents=True,exist_ok=True)
            cli.atomic(deployment.state/"role",b"single\n")
            cli.atomic(deployment.config,b"PUBLIC_PASSWORD_ADMISSION_SLOTS=0\nADMIN_PASSWORD_ADMISSION_SLOTS=0\n")
            with patch.object(cli,"module",return_value=preflight),patch.object(cli,"tty_read",
                    side_effect=["f","p","2","q"]),contextlib.redirect_stdout(io.StringIO()):
                editor=cli.ConfigurationEditor(deployment,root/"v2.6.9")
                editor.run(draft_only=True,plain=True)
            self.assertEqual(editor.settings["PUBLIC_PASSWORD_ADMISSION_SLOTS"],"2")
            self.assertEqual(editor.settings["ADMIN_PASSWORD_ADMISSION_SLOTS"],"0")
            self.assertIn("PUBLIC_PASSWORD_ADMISSION_SLOTS=0",deployment.config.read_text())


if __name__ == "__main__":
    unittest.main()
