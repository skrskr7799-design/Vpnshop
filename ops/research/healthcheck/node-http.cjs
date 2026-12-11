const http = require("node:http");
const origin = new URL(process.argv[2]);
function check(url, remaining) {
  http.get(url, { agent: false }, (response) => {
    const status = response.statusCode;
    if ([301, 302, 303, 307, 308].includes(status) && response.headers.location && remaining) {
      const next = new URL(response.headers.location, url);
      response.destroy();
      if (next.origin !== origin.origin) process.exit(1);
      return check(next, remaining - 1);
    }
    process.exit(status >= 200 && status < 300 ? 0 : 1);
  }).on("error", () => process.exit(1));
}
check(origin, 20);
