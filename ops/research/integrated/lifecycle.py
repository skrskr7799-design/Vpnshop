"""Resolve the actual candidate policy using the smoke project's running database."""
import json
import os
import sys
from vpnshop_cli import Runtime

runtime = Runtime.__new__(Runtime)
runtime.services = json.load(open(sys.argv[1]))
runtime.command = ["docker", "compose", "--env-file", sys.argv[2], "--profile", "monitoring", *sys.argv[3:]]
runtime.env = os.environ.copy()
print(runtime.resolve_billing())
