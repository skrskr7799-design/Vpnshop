// Research-only readiness probe. Its input is a fixed loopback HTTP endpoint.
package main

import (
	"errors"
	"net/http"
	"net/url"
	"os"
)

func main() {
	if len(os.Args) != 2 {
		os.Exit(2)
	}
	target, err := url.Parse(os.Args[1])
	if err != nil || target.Scheme != "http" || target.Hostname() != "127.0.0.1" || target.User != nil {
		os.Exit(2)
	}
	client := http.Client{
		Transport: &http.Transport{DisableKeepAlives: true},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) > 20 || req.URL.Scheme != "http" || req.URL.Host != target.Host {
				return errors.New("redirect outside readiness endpoint")
			}
			return nil
		},
	}
	response, err := client.Get(target.String())
	if err != nil {
		os.Exit(1)
	}
	response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode > 299 {
		os.Exit(1)
	}
}
