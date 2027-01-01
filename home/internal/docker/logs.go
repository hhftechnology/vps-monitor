package docker

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/hhftechnology/vps-monitor/internal/models"
	"github.com/hhftechnology/vps-monitor/internal/redact"
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/client"
	"github.com/docker/docker/pkg/stdcopy"
)

// Follow-mode liveness monitor knobs. A daemon that dies without closing the
// socket leaves StdCopy blocked forever (issue #53); each monitor tick emits a
// heartbeat if nothing was written since the previous tick (so the client can
// tell a quiet stream from a dead one) and pings the daemon so a dead socket
// tears the stream down instead of hanging.
const (
	monitorInterval = 15 * time.Second
	pingTimeout     = 3 * time.Second
	maxPingFailures = 2
)

// parseDockerLogs parses the Docker log stream into structured entries,
// optionally filtering by level, search regex and/or fields.
func parseDockerLogs(reader io.Reader, tty bool, levelFilter string, searchRegex *regexp.Regexp, fieldFilter models.FieldFilter, redactor *redact.Stream) ([]models.LogEntry, error) {
	var entries []models.LogEntry

	stdout := &logWriter{stream: "stdout", entries: &entries, redactor: redactor}
	stderr := &logWriter{stream: "stderr", entries: &entries, redactor: redactor}

	err := copyLogStream(stdout, stderr, reader, tty)
	if err != nil && err != io.EOF {
		return nil, err
	}

	stdout.Flush()
	stderr.Flush()
	entries = models.GroupRelatedLogEntries(entries)

	if levelFilter == "" && searchRegex == nil && len(fieldFilter) == 0 {
		return entries, nil
	}

	filtered := make([]models.LogEntry, 0, len(entries))
	for _, e := range entries {
		if levelFilter != "" && !strings.EqualFold(string(e.Level), levelFilter) {
			continue
		}
		if searchRegex != nil && !searchRegex.MatchString(e.Message) && !searchRegex.MatchString(e.Raw) {
			continue
		}
		if !fieldFilter.Match(e.Message) {
			continue
		}
		filtered = append(filtered, e)
	}
	return filtered, nil
}

// copyLogStream splits a raw log stream into stdout and stderr. A TTY
// container sends one unframed stream, which stdcopy cannot read.
func copyLogStream(stdout, stderr io.Writer, logs io.Reader, tty bool) error {
	if tty {
		_, err := io.Copy(stdout, logs)
		return err
	}
	_, err := stdcopy.StdCopy(stdout, stderr, logs)
	return err
}

// inspectLogSource reports whether the container was created with a TTY and
// returns the redactor for its lines, targeted by the container's name and
// compose project. Every engine log read goes through it, which is what keeps
// unredacted lines out of storage and API responses. Unredacted opts get a
// nil redactor.
func inspectLogSource(ctx context.Context, apiClient *client.Client, host, id string, opts models.LogOptions) (bool, *redact.Stream, error) {
	inspect, err := apiClient.ContainerInspect(ctx, id)
	if err != nil {
		return false, nil, err
	}
	tty := inspect.Config != nil && inspect.Config.Tty
	if opts.Unredacted {
		return tty, nil, nil
	}
	target := redact.Target{Host: host}
	if inspect.ContainerJSONBase != nil {
		target.Name = strings.TrimPrefix(inspect.Name, "/")
	}
	if inspect.Config != nil {
		target.Project = ComposeProject(inspect.Config.Labels)
	}
	return tty, redact.NewStream(target), nil
}

// maxLineBufferSize caps the pending (newline-less) line buffer in the log
// writers. An oversized chunk is flushed as its own log entry so a single
// line without a newline cannot grow without bound.
const maxLineBufferSize = 1 << 20 // 1 MiB

// logWriter implements io.Writer and parses log lines
type logWriter struct {
	stream   string
	entries  *[]models.LogEntry
	buffer   []byte
	redactor *redact.Stream
}

func (w *logWriter) Write(p []byte) (n int, err error) {
	w.buffer = append(w.buffer, p...)

	for {
		idx := bytes.IndexByte(w.buffer, '\n')
		if idx == -1 {
			break
		}

		line := string(w.buffer[:idx])
		w.buffer = w.buffer[idx+1:]

		if line != "" {
			line = strings.TrimSuffix(line, "\r")
			entry := models.ParseLogLine(w.redactor.Line(line), w.stream)
			*w.entries = append(*w.entries, entry)
		}
	}

	if len(w.buffer) > maxLineBufferSize {
		w.Flush()
	}

	return len(p), nil
}

func (w *logWriter) Flush() {
	if len(w.buffer) == 0 {
		return
	}
	line := strings.TrimSuffix(string(w.buffer), "\r")
	if line != "" {
		entry := models.ParseLogLine(w.redactor.Line(line), w.stream)
		*w.entries = append(*w.entries, entry)
	}
	w.buffer = nil
}

// streamHead is the entry that opened the current logical event on a follow
// stream. Grouping happens client-side because lines are emitted as they
// arrive, so each line is flagged as a continuation of the head or becomes the
// new head. The level/search filter decides on the head; its continuation
// lines follow it, which keeps a filtered stack trace whole.
type streamHead struct {
	entry models.LogEntry
	ok    bool // an entry has been seen
	kept  bool // the head passed the filter
}

type streamingLogWriter struct {
	stream      string
	buffer      []byte
	encoder     *json.Encoder
	encoderMu   *sync.Mutex
	pipeWriter  *io.PipeWriter
	levelFilter string
	searchRegex *regexp.Regexp
	fieldFilter models.FieldFilter
	wroteEntry  *atomic.Bool // set on each encoded entry; monitor clears it per tick
	head        *streamHead  // shared by the stdout and stderr writers of one stream
	redactor    *redact.Stream
}

func (w *streamingLogWriter) Write(p []byte) (n int, err error) {
	w.buffer = append(w.buffer, p...)

	for {
		idx := bytes.IndexByte(w.buffer, '\n')
		if idx == -1 {
			break
		}

		line := string(w.buffer[:idx])
		w.buffer = w.buffer[idx+1:]

		if line != "" {
			line = strings.TrimSuffix(line, "\r")
			if encodeErr := w.emit(line); encodeErr != nil {
				return 0, encodeErr
			}
		}
	}

	if len(w.buffer) > maxLineBufferSize {
		line := strings.TrimSuffix(string(w.buffer), "\r")
		w.buffer = nil
		if encodeErr := w.emit(line); encodeErr != nil {
			return 0, encodeErr
		}
	}

	return len(p), nil
}

func (w *streamingLogWriter) Flush() {
	if len(w.buffer) == 0 {
		return
	}
	line := strings.TrimSuffix(string(w.buffer), "\r")
	if line != "" {
		_ = w.emit(line)
	}
	w.buffer = nil
}

func (w *streamingLogWriter) passes(entry models.LogEntry) bool {
	if w.levelFilter != "" && !strings.EqualFold(string(entry.Level), w.levelFilter) {
		return false
	}
	if w.searchRegex != nil && !w.searchRegex.MatchString(entry.Message) && !w.searchRegex.MatchString(entry.Raw) {
		return false
	}
	return w.fieldFilter.Match(entry.Message)
}

func (w *streamingLogWriter) emit(line string) error {
	entry := models.ParseLogLine(w.redactor.Line(line), w.stream)

	var keep bool
	if w.head.ok && models.IsContinuationLogEntry(entry, w.head.entry) {
		// A continuation whose head was filtered out stands on its own if it
		// passes by itself, exactly as it would have before it was recognised.
		entry.Continuation = w.head.kept
		keep = w.head.kept || w.passes(entry)
	} else {
		*w.head = streamHead{entry: entry, ok: true, kept: w.passes(entry)}
		keep = w.head.kept
	}
	if !keep {
		return nil
	}

	w.encoderMu.Lock()
	// Set before Encode (which blocks on the pipe) so a monitor tick during
	// the write already counts it as activity.
	w.wroteEntry.Store(true)
	err := w.encoder.Encode(entry)
	w.encoderMu.Unlock()

	if err != nil {
		w.pipeWriter.CloseWithError(err)
	}

	return err
}

func buildLogsOptions(options models.LogOptions, follow, timestamps bool) container.LogsOptions {
	return container.LogsOptions{
		Follow:     follow,
		Timestamps: timestamps,
		Details:    options.Details,
		Since:      options.Since,
		Until:      options.Until,
		Tail:       options.Tail,
		ShowStdout: options.ShowStdout,
		ShowStderr: options.ShowStderr,
	}
}

func (c *MultiHostClient) GetContainerLogsParsed(ctx context.Context, hostName, id string, options models.LogOptions) ([]models.LogEntry, error) {
	apiClient, err := c.GetClient(hostName)
	if err != nil {
		return nil, err
	}

	tty, redactor, err := inspectLogSource(ctx, apiClient, hostName, id, options)
	if err != nil {
		return nil, err
	}

	logs, err := apiClient.ContainerLogs(ctx, id, buildLogsOptions(options, false, true))
	if err != nil {
		return nil, err
	}
	defer logs.Close()

	var searchRegex *regexp.Regexp
	if options.Search != "" {
		searchRegex, _ = regexp.Compile(options.Search) // already validated by handler
	}
	fieldFilter, _ := models.ParseFieldFilter(options.Where) // already validated by handler

	return parseDockerLogs(logs, tty, options.Level, searchRegex, fieldFilter, redactor)
}

// StreamContainerLogsParsed streams parsed logs. The Docker log stream is tied
// to ctx, so a disconnected client cancels the follow-mode stream.
func (c *MultiHostClient) StreamContainerLogsParsed(ctx context.Context, hostName, id string, options models.LogOptions) (io.ReadCloser, error) {
	apiClient, err := c.GetClient(hostName)
	if err != nil {
		return nil, err
	}

	tty, redactor, err := inspectLogSource(ctx, apiClient, hostName, id, options)
	if err != nil {
		return nil, err
	}

	logs, err := apiClient.ContainerLogs(ctx, id, buildLogsOptions(options, options.Follow, true))
	if err != nil {
		return nil, err
	}

	ping := func(ctx context.Context) error {
		_, err := apiClient.Ping(ctx)
		return err
	}
	return newParsedLogStream(ctx, logs, tty, options, redactor, ping, nil), nil
}

// newParsedLogStream parses the raw Docker log stream into NDJSON on a pipe.
// When following, a monitor goroutine keeps the stream honest: heartbeats on
// quiet intervals and teardown when the daemon stops answering pings. tick
// overrides the monitor cadence in tests; nil means a real time.Ticker at
// monitorInterval.
func newParsedLogStream(ctx context.Context, logs io.ReadCloser, tty bool, options models.LogOptions, redactor *redact.Stream, ping func(context.Context) error, tick <-chan time.Time) io.ReadCloser {
	pipeReader, pipeWriter := io.Pipe()

	var searchRegex *regexp.Regexp
	if options.Search != "" {
		searchRegex, _ = regexp.Compile(options.Search) // already validated by handler
	}
	fieldFilter, _ := models.ParseFieldFilter(options.Where) // already validated by handler

	encoder := json.NewEncoder(pipeWriter)
	var mu sync.Mutex
	var wroteEntry atomic.Bool
	head := &streamHead{}

	stdout := &streamingLogWriter{
		stream:      "stdout",
		encoder:     encoder,
		encoderMu:   &mu,
		pipeWriter:  pipeWriter,
		levelFilter: options.Level,
		searchRegex: searchRegex,
		fieldFilter: fieldFilter,
		wroteEntry:  &wroteEntry,
		head:        head,
		redactor:    redactor,
	}
	stderr := &streamingLogWriter{
		stream:      "stderr",
		encoder:     encoder,
		encoderMu:   &mu,
		pipeWriter:  pipeWriter,
		levelFilter: options.Level,
		searchRegex: searchRegex,
		fieldFilter: fieldFilter,
		wroteEntry:  &wroteEntry,
		head:        head,
		redactor:    redactor,
	}

	done := make(chan struct{})

	if options.Follow {
		go func() {
			if tick == nil {
				ticker := time.NewTicker(monitorInterval)
				defer ticker.Stop()
				tick = ticker.C
			}

			pingFailures := 0
			for {
				select {
				case <-done:
					return
				case <-ctx.Done():
					return
				case <-tick:
				}

				if !wroteEntry.Swap(false) {
					mu.Lock()
					err := encoder.Encode(map[string]string{"type": "heartbeat"})
					mu.Unlock()
					if err != nil {
						return
					}
				}

				pingCtx, cancel := context.WithTimeout(ctx, pingTimeout)
				err := ping(pingCtx)
				cancel()
				if err == nil {
					pingFailures = 0
					continue
				}
				pingFailures++
				if pingFailures >= maxPingFailures {
					pipeWriter.CloseWithError(fmt.Errorf("docker daemon unreachable while streaming logs: %w", err))
					logs.Close() // unblock StdCopy, which is stuck reading the dead socket
					return
				}
			}
		}()
	}

	go func() {
		defer close(done)
		defer logs.Close()
		defer pipeWriter.Close()

		err := copyLogStream(stdout, stderr, logs, tty)
		stdout.Flush()
		stderr.Flush()

		if err != nil && err != io.EOF {
			pipeWriter.CloseWithError(err)
		}
	}()

	return pipeReader
}
