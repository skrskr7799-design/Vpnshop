# MZT readiness probe

The application image contains the static Linux executable `/usr/local/bin/mzt-probe`.
Compose invokes it directly with one service name. A successful final HTTP 2xx
status returns exit code 0. A failed check returns 1. An invalid invocation
returns 2. The process writes no diagnostic payload, contact data, headers or
response bodies. Use the existing CLI diagnostics to inspect an unavailable
service.

| Argument | Fixed loopback endpoint |
| --- | --- |
| `public-api` | `http://127.0.0.1:3000/api/ready` |
| `admin-api` | `http://127.0.0.1:3001/ready` |
| `worker` | `http://127.0.0.1:3002/ready` |
| `billing` | `http://127.0.0.1:3003/ready` |
| `notifications` | `http://127.0.0.1:3004/ready` |

The probe has a 3.5-second total deadline, leaving 0.5 seconds within Docker's
existing timeout. It ignores system proxy configuration and closes the response
after receiving headers. A 2xx response with a stalled body remains successful.
The former Node fetch command followed redirects. The fixed production readiness
routes return their own status, so the new probe rejects every 3xx response,
including same-origin redirects and loops. Network or status failures do not
trigger retries within the probe. Compose retains its 5-second interval,
4-second timeout and 15 failures. PostgreSQL keeps `pg_isready`.

Build inputs are the Go standard library from the digest-pinned Go toolchain
image and the checked-in probe source. The builder uses `CGO_ENABLED=0`, disables
module and toolchain downloads and compiles without network access. The
application image receives only the executable from the Go stage. Test CI
compares two independent builds byte for byte and verifies static linkage.

Deploy and roll back the application image and Compose files from the same
bundle. The old application image has the old Node healthcheck in its matching
bundle. The probe introduces no operator settings, database changes, secrets,
volumes or backup format changes. Edge deployments have no services that use
it. Operator CLI readiness checks retain their existing rules and deadlines.

The production-probe workflow uses the pinned RTE-01 test harness to compare
both clients inside the candidate application image. It retains the same
loopback fixture, limits, timing, sampling and process accounting. The native
Docker health state and recovery after PostgreSQL failure are verified separately
on an isolated deployment. The GitHub runner results describe that host. A
busy production VPS, the cost of active request handling and changes to
background scheduling require separate measurements.
