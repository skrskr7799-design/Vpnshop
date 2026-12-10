#!/usr/bin/env python3
"""Regression checks for the VPS command failures."""
import errno
import os
import pty
from pathlib import Path
import socket
import select
import subprocess
import unittest
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import Mock, patch

import vpnshop_cli as cli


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
             patch.object(runtime, "compose") as compose:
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
        self.deployment.save_config_tls(self.original, self.runtime(self.original))
        self.deployment.save_config_tls(self.candidate, self.runtime(self.candidate))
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
            converge_config=converge, tls_material=lambda: self.material.get(revision, {}),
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

    def test_older_release_requires_configuration_aware_installed_launcher(self):
        cli.atomic(self.release / "vpnshop.sh", b"old release")
        with self.assertRaisesRegex(cli.ReleaseError, "configuration-aware"):
            self.deployment.check_release_launcher(self.release)
        cli.atomic(self.deployment.binary, cli.CONFIG_LIFECYCLE.encode())
        self.deployment.check_release_launcher(self.release)
        self.assertFalse(self.deployment.release_has_config_lifecycle(self.release))

if __name__ == "__main__":
    unittest.main()
