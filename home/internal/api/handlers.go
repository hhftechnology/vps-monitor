package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/go-chi/chi/v5"
	"github.com/hhftechnology/vps-monitor/internal/auth"
	"github.com/hhftechnology/vps-monitor/internal/docker"
	"github.com/hhftechnology/vps-monitor/internal/models"
	"github.com/hhftechnology/vps-monitor/internal/system"
)

// containerParams returns the required "host" query param and the "{id}" path
// param shared by all per-container routes. When host is missing it writes a
// 400 response and returns ok=false.
func containerParams(w http.ResponseWriter, r *http.Request) (host, id string, ok bool) {
	host = r.URL.Query().Get("host")
	if host == "" {
		http.Error(w, "host parameter is required", http.StatusBadRequest)
		return "", "", false
	}
	return host, chi.URLParam(r, "id"), true
}

func (ar *APIRouter) GetSystemStats(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	stats, err := system.GetStats(ctx)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	// Inside a container the OS hostname is the container's own. The local
	// engine knows the machine's real name.
	if system.InContainer() {
		ar.machineHostnameMu.Lock()
		if ar.machineHostname == "" {
			// Callers queue on the lock, so a hung engine must not hold it.
			hctx, cancel := context.WithTimeout(ctx, 5*time.Second)
			ar.machineHostname = ar.registry.Docker().LocalEngineHostname(hctx)
			cancel()
		}
		if ar.machineHostname != "" {
			stats.HostInfo.Hostname = ar.machineHostname
		}
		ar.machineHostnameMu.Unlock()
	}

	WriteJsonResponse(w, http.StatusOK, stats)
}

func (ar *APIRouter) GetContainerStats(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()

	stats, err := ar.registry.Docker().GetAllRunningContainerStats(ctx)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	WriteJsonResponse(w, http.StatusOK, models.ContainerStatsResponse{
		Stats: stats,
	})
}

func (ar *APIRouter) GetContainers(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	containersMap, hostErrors, err := ar.registry.Docker().ListContainersAllHosts(ctx)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	// A cold Dokploy inventory is worth a short wait, not the whole listing.
	// Hosts wait side by side, so one slow instance cannot use up the others'.
	ownersCtx, cancelOwners := context.WithTimeout(ctx, 3*time.Second)
	defer cancelOwners()
	var owners sync.WaitGroup
	for _, containers := range containersMap {
		owners.Go(func() {
			for i := range containers {
				if ar.ownedByDokploy(ownersCtx, containers[i].Host, containers[i].Labels) {
					containers[i].Platform = "dokploy"
				}
			}
		})
	}
	owners.Wait()

	allContainers := []models.ContainerInfo{}
	for _, containers := range containersMap {
		allContainers = append(allContainers, containers...)
	}
	// Cached results only; any checks due run in the background.
	ar.registry.Docker().AnnotateImageUpdates(allContainers)
	ar.enrichContainersWithHistoricalStats(allContainers)

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"containers": allContainers,
		"hosts":      ar.registry.Docker().GetHosts(),
		// Also true for a read-only caller, so the UI disables what it would be refused.
		"readOnly":          ar.registry.Config().ReadOnly || auth.IsReadScoped(r),
		"hostErrors":        hostErrorMessages(hostErrors),
		"coolifyConfigured": ar.registry.Coolify() != nil,
	})
}

func (ar *APIRouter) GetContainer(w http.ResponseWriter, r *http.Request) {
	host, id, ok := containerParams(w, r)
	if !ok {
		return
	}

	container, err := ar.registry.Docker().GetContainer(r.Context(), host, id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"container": redactEnv(r, container),
	})
}

// redactEnv drops the env from inspect for read tokens: it holds secrets,
// which they can't read through /env either.
func redactEnv(r *http.Request, inspect container.InspectResponse) container.InspectResponse {
	if auth.IsReadScoped(r) && inspect.Config != nil {
		cfg := *inspect.Config
		cfg.Env = nil
		inspect.Config = &cfg
	}
	return inspect
}

func (ar *APIRouter) StartContainer(w http.ResponseWriter, r *http.Request) {
	host, id, ok := containerParams(w, r)
	if !ok {
		return
	}

	err := ar.registry.Docker().StartContainer(r.Context(), host, id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"message": "Container started",
	})
}

func (ar *APIRouter) StopContainer(w http.ResponseWriter, r *http.Request) {
	host, id, ok := containerParams(w, r)
	if !ok {
		return
	}

	err := ar.registry.Docker().StopContainer(r.Context(), host, id)
	if err != nil {
		http.Error(w, err.Error(), actionErrorStatus(err))
		return
	}
	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"message": "Container stopped",
	})
}

func (ar *APIRouter) RestartContainer(w http.ResponseWriter, r *http.Request) {
	host, id, ok := containerParams(w, r)
	if !ok {
		return
	}

	err := ar.registry.Docker().RestartContainer(r.Context(), host, id)
	if err != nil {
		http.Error(w, err.Error(), actionErrorStatus(err))
		return
	}
	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"message": "Container restarted",
	})
}

func (ar *APIRouter) RemoveContainer(w http.ResponseWriter, r *http.Request) {
	host, id, ok := containerParams(w, r)
	if !ok {
		return
	}

	err := ar.registry.Docker().RemoveContainer(r.Context(), host, id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"message": "Container removed",
	})
}

type runCommandRequest struct {
	Command string `json:"command"`
}

func (ar *APIRouter) RunCommand(w http.ResponseWriter, r *http.Request) {
	host, id, ok := containerParams(w, r)
	if !ok {
		return
	}

	var req runCommandRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.Command) == "" {
		http.Error(w, "command is required", http.StatusBadRequest)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
	defer cancel()

	stdout, stderr, exitCode, truncated, err := ar.registry.Docker().RunExec(ctx, host, id, []string{"/bin/sh", "-c", req.Command})
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"stdout":    stdout,
		"stderr":    stderr,
		"exitCode":  exitCode,
		"truncated": truncated,
	})
}

func (ar *APIRouter) GetContainerLogsParsed(w http.ResponseWriter, r *http.Request) {
	host, id, ok := containerParams(w, r)
	if !ok {
		return
	}

	options := parseLogOptions(r)

	if options.Search != "" {
		if _, err := regexp.Compile(options.Search); err != nil {
			http.Error(w, fmt.Sprintf("invalid search pattern: %v", err), http.StatusBadRequest)
			return
		}
	}
	if _, err := models.ParseFieldFilter(options.Where); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	if options.Follow {
		ar.streamParsedLogs(w, r, host, id, options)
		return
	}

	logs, err := ar.registry.Docker().GetContainerLogsParsed(r.Context(), host, id, options)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"logs":  logs,
		"count": len(logs),
	})
}

func (ar *APIRouter) streamParsedLogs(w http.ResponseWriter, r *http.Request, host, id string, options models.LogOptions) {
	stream, err := ar.registry.Docker().StreamContainerLogsParsed(r.Context(), host, id, options)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer stream.Close()

	writeNDJSONStream(w, stream)
}

func (ar *APIRouter) GetContainerEvents(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming not supported", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()

	ctx := r.Context()
	dc := ar.registry.Docker()
	events := dc.StreamContainerEvents(ctx)

	// Changing hosts swaps the Docker client. End the stream then, so the
	// browser reconnects on the new host list.
	swapCheck := time.NewTicker(5 * time.Second)
	defer swapCheck.Stop()

	encoder := json.NewEncoder(w)
	for {
		select {
		case <-ctx.Done():
			return
		case <-swapCheck.C:
			if ar.registry.Docker() != dc {
				return
			}
		case event, ok := <-events:
			if !ok {
				return
			}
			if err := encoder.Encode(event); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

func parseLogOptions(r *http.Request) models.LogOptions {
	query := r.URL.Query()

	options := models.DefaultLogOptions()

	if follow := query.Get("follow"); follow != "" {
		options.Follow, _ = strconv.ParseBool(follow)
	}

	if timestamps := query.Get("timestamps"); timestamps != "" {
		options.Timestamps, _ = strconv.ParseBool(timestamps)
	}

	if since := query.Get("since"); since != "" {
		options.Since = since
	}

	if until := query.Get("until"); until != "" {
		options.Until = until
	}

	if tail := query.Get("tail"); tail != "" {
		options.Tail = clampTail(tail)
	}

	if details := query.Get("details"); details != "" {
		options.Details, _ = strconv.ParseBool(details)
	}

	if stdout := query.Get("stdout"); stdout != "" {
		options.ShowStdout, _ = strconv.ParseBool(stdout)
	}

	if stderr := query.Get("stderr"); stderr != "" {
		options.ShowStderr, _ = strconv.ParseBool(stderr)
	}

	if search := query.Get("search"); search != "" {
		options.Search = search
	}

	options.Where = strings.Join(query["where"], " ")

	if level := query.Get("level"); level != "" {
		options.Level = level
	}

	return options
}

// maxTailLines bounds how many log lines a single request can pull into
// memory. "all" (and any other non-numeric value) is treated as the max.
const maxTailLines = 10000

func clampTail(tail string) string {
	n, err := strconv.Atoi(tail)
	if err != nil || n < 0 || n > maxTailLines {
		return strconv.Itoa(maxTailLines)
	}
	return tail
}

// actionErrorStatus answers 409 for actions refused on systemd-managed
// containers, so clients can tell them apart from engine failures.
func actionErrorStatus(err error) int {
	var managed *docker.SystemdManagedError
	if errors.As(err, &managed) {
		return http.StatusConflict
	}
	return http.StatusInternalServerError
}
