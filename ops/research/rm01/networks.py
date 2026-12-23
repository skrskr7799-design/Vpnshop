"""Offline check of RM-03 IPv4 overlaps. Only reads operator-supplied JSON."""
import ipaddress
import json
import sys

net = ipaddress.ip_network
ranges = {net(f"172.30.{i}.0/27"): name + "-metrics"
          for i, name in [(78, "worker"), (79, "notifications")]}


def conflicts(project, networks, routes, addresses):
    bridges = {}
    for network in networks:
        labels = network.get("Labels") or {}
        for config in network["IPAM"]["Config"] or []:
            if "Subnet" not in config:
                continue
            subnet = net(config["Subnet"])
            if not any(subnet.overlaps(block) for block in ranges):
                continue
            if (subnet in ranges and subnet not in bridges and network["Driver"] == "bridge"
                    and labels.get("com.docker.compose.project") == project
                    and labels.get("com.docker.compose.network") == ranges[subnet]):
                bridges[subnet] = (network.get("Options") or {}).get(
                    "com.docker.network.bridge.name", "br-" + network["Id"][:12])
            else:
                yield "docker", subnet
    for link in addresses:
        for address in link["addr_info"]:
            if address["family"] == "inet":
                prefix = net(f"{address['local']}/{address['prefixlen']}", strict=False)
                if any(prefix.overlaps(block) for block in ranges) and bridges.get(prefix) != link["ifname"]:
                    yield "address", prefix
    for route in routes:
        if route.get("dst", "default") in ("default", "0.0.0.0/0"):
            continue
        prefix = net(route["dst"])
        for block, name in ranges.items():
            if not prefix.overlaps(block):
                continue
            if (block in bridges and bridges[block] == route.get("dev")
                    and route.get("protocol") == "kernel" and "gateway" not in route
                    and (prefix == block or (route.get("type") in ("local", "broadcast")
                                              and prefix.subnet_of(block)))):
                continue
            yield "route", prefix


def tests():
    own = dict(Driver="bridge", Id="f"*64, Labels={"com.docker.compose.project": "lab",
               "com.docker.compose.network": "worker-metrics"}, IPAM={"Config": [{"Subnet": "172.30.78.0/27"}]})
    route = dict(dev="br-"+"f"*12, protocol="kernel", dst="172.30.78.0/27")
    assert not list(conflicts("lab", [own], [route, dict(route, dst="172.30.78.1", type="local")], []))
    assert list(conflicts("other", [own], [], []))
    assert list(conflicts("lab", [own], [dict(route, dev="wg0")], []))
    assert list(conflicts("lab", [], [dict(dst="172.30.0.0/16", dev="tun0")], []))
    assert list(conflicts("lab", [], [], [dict(ifname="eth0", addr_info=[
        dict(family="inet", local="172.30.79.3", prefixlen=24)])]))
    assert not list(conflicts("lab", [], [dict(dst="default"), dict(dst="172.30.79.32/27")], []))


if __name__ == "__main__":
    if sys.argv[1:] == ["--test"]:
        tests()
    else:
        project, *files = sys.argv[1:]
        if not project or len(files) != 3:
            sys.exit("Expected project networks.json routes.json addresses.json")
        data = []
        for path in files:
            with open(path, encoding="utf8") as stream:
                data.append(json.load(stream))
        if not all(isinstance(rows, list) and rows for rows in data):
            sys.exit("Missing network evidence")
        issues = list(conflicts(project, *data))
        for kind, block in issues:
            print(kind, block)
        sys.exit(int(bool(issues)))
