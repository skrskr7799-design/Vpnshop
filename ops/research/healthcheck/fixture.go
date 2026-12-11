// Research scheduler and HTTP fixture. The installable probe is built separately.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
)

const period = 5 * time.Second

func endpoint(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/api/ready", "/ready":
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintln(w, `{"ok":true}`)
	case "/204":
		w.WriteHeader(204)
	case "/bare302":
		w.WriteHeader(302)
	case "/redirect":
		http.Redirect(w, r, "/api/ready", 302)
	case "/redirect503":
		http.Redirect(w, r, "/503", 307)
	case "/loop":
		http.Redirect(w, r, "/loop", 302)
	case "/401":
		w.WriteHeader(401)
	case "/503":
		w.WriteHeader(503)
	case "/hang":
		<-r.Context().Done()
	case "/partial":
		w.Header().Set("Content-Length", "100")
		w.WriteHeader(200)
		fmt.Fprint(w, "x")
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	default:
		w.WriteHeader(404)
	}
}

func millis(t syscall.Timeval) float64 {
	return float64(t.Sec)*1000 + float64(t.Usec)/1000
}

func execute(command []string, epoch time.Time, scheduled time.Time) error {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, command[0], command[1:]...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	start := time.Now()
	err := cmd.Run()
	if cmd.ProcessState == nil {
		return err
	}
	usage := cmd.ProcessState.SysUsage().(*syscall.Rusage)
	return json.NewEncoder(os.Stdout).Encode(map[string]any{
		"phase_start_ns": epoch.UnixNano(), "scheduled_ns": scheduled.UnixNano(),
		"started_ns": start.UnixNano(), "wall_ms": float64(time.Since(start)) / float64(time.Millisecond),
		"user_ms": millis(usage.Utime), "system_ms": millis(usage.Stime), "rss_kib": usage.Maxrss,
		"exit": cmd.ProcessState.ExitCode(), "deadline": ctx.Err() == context.DeadlineExceeded,
	})
}

func run() error {
	listener, err := net.Listen("tcp4", "127.0.0.1:3000")
	if err != nil {
		return err
	}
	go http.Serve(listener, http.HandlerFunc(endpoint))
	if len(os.Args) < 2 {
		select {}
	}
	directory := os.Args[1]
	for {
		data, err := os.ReadFile(filepath.Join(directory, "schedule.json"))
		if err == nil {
			var schedule struct {
				EpochMS int64
				Samples int
			}
			if err := json.Unmarshal(data, &schedule); err != nil {
				return err
			}
			phase, err := strconv.Atoi(os.Args[2])
			if err != nil {
				return err
			}
			epoch := time.UnixMilli(schedule.EpochMS)
			for sample := range schedule.Samples {
				at := epoch.Add(time.Duration(sample)*period + time.Duration(phase)*time.Millisecond)
				time.Sleep(time.Until(at))
				if len(os.Args) > 3 {
					if err := execute(os.Args[3:], epoch, at); err != nil {
						return err
					}
				}
			}
			// Remain alive until the sampler has captured the whole last interval.
			select {}
		}
		if !os.IsNotExist(err) {
			return err
		}
		time.Sleep(50 * time.Millisecond)
	}
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
