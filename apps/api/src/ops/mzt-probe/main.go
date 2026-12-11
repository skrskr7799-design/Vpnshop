// mzt-probe checks the fixed HTTP readiness endpoint of a local MZT service.
package main

import (
	"net/http"
	"os"
	"time"
)

// Leave time for scheduling and process exit within Docker's four-second limit.
const deadline = 3500 * time.Millisecond

func endpoint(service string) string {
	switch service {
	case "public-api":
		return "http://127.0.0.1:3000/api/ready"
	case "admin-api":
		return "http://127.0.0.1:3001/ready"
	case "worker":
		return "http://127.0.0.1:3002/ready"
	case "billing":
		return "http://127.0.0.1:3003/ready"
	case "notifications":
		return "http://127.0.0.1:3004/ready"
	default:
		return ""
	}
}

func ready(target string, timeout time.Duration) bool {
	client := http.Client{
		Transport: &http.Transport{DisableKeepAlives: true},
		Timeout:   timeout,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	response, err := client.Get(target)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	// Readiness is established by the headers. Closing without draining also
	// handles a server that sent a valid status and stalled while writing.
	return response.StatusCode >= 200 && response.StatusCode <= 299
}

func run(args []string) int {
	if len(args) != 1 {
		return 2
	}
	target := endpoint(args[0])
	if target == "" {
		return 2
	}
	if !ready(target, deadline) {
		return 1
	}
	return 0
}

func main() {
	os.Exit(run(os.Args[1:]))
}
