package api

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/hhftechnology/vps-monitor/internal/auth"
	"github.com/hhftechnology/vps-monitor/internal/config"
	"github.com/hhftechnology/vps-monitor/internal/docker"
	"github.com/hhftechnology/vps-monitor/internal/models"
	"github.com/hhftechnology/vps-monitor/internal/services"
)

func resourceRouter(t *testing.T, handle http.HandlerFunc) *APIRouter {
	t.Helper()
	t.Setenv("DOCKER_API_VERSION", "1.47")
	engine := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/_ping" {
			w.Header().Set("API-Version", "1.47")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		handle(w, r)
	}))
	t.Cleanup(engine.Close)
	dc, err := docker.NewMultiHostClient([]config.DockerHost{{Name: "node", Host: "tcp://" + strings.TrimPrefix(engine.URL, "http://")}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(dc.Close)
	return &APIRouter{registry: services.NewRegistry(dc, nil, nil, &config.Config{})}
}

func TestImagePullSupportsAuditedStreams(t *testing.T) {
	for _, tc := range []struct {
		name, body, want string
		complete         bool
	}{
		{"success", `{"status":"Downloading"}`, "Downloading", true},
		{"daemon failure", `{"error":"not found"}`, "not found", false},
		{"invalid reply", `{"status":`, "unexpected EOF", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ar := resourceRouter(t, func(w http.ResponseWriter, r *http.Request) {
				if !strings.HasSuffix(r.URL.Path, "/images/create") {
					http.NotFound(w, r)
					return
				}
				io.WriteString(w, tc.body)
			})
			rec := httptest.NewRecorder()
			ar.PullImage(&auditWriter{ResponseWriter: rec}, httptest.NewRequest(http.MethodPost, "/images/pull?host=node&image=example:latest", nil))
			if rec.Code != 200 || !strings.Contains(rec.Body.String(), tc.want) || strings.Contains(rec.Body.String(), `"status":"complete"`) != tc.complete {
				t.Fatalf("unexpected response %d: %s", rec.Code, rec.Body.String())
			}
		})
	}
}

func TestResourceListsIncludeMonitoringFieldsForReadUser(t *testing.T) {
	ar := resourceRouter(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/images/json"):
			io.WriteString(w, `[{"Id":"sha256:1234567890abcdef","RepoTags":["example:latest"],"RepoDigests":["example@sha256:1234"],"Labels":{"tier":"web"}}]`)
		case strings.HasSuffix(r.URL.Path, "/networks"):
			io.WriteString(w, `[{"Id":"abcdef","Name":"private","Internal":true,"Containers":{"web":{}},"IPAM":{"Config":[{"Subnet":"10.0.0.0/24"}]}}]`)
		default:
			http.NotFound(w, r)
		}
	})
	for path, handler := range map[string]http.HandlerFunc{"/images": ar.GetImages, "/networks": ar.GetNetworks} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req = req.WithContext(context.WithValue(req.Context(), auth.UserContextKey, models.User{Role: auth.RoleRead}))
		rec := httptest.NewRecorder()
		handler(rec, req)
		var data struct {
			ReadOnly bool
			Images   []models.ImageInfo
			Networks []models.NetworkInfo
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &data); err != nil || !data.ReadOnly {
			t.Fatalf("invalid %s response %s", path, rec.Body.String())
		}
		if path == "/images" && (len(data.Images) != 1 || data.Images[0].Host != "node" || data.Images[0].ID != "sha256:1234567890abcdef" || len(data.Images[0].RepoDigests) != 1 || data.Images[0].Labels["tier"] != "web") {
			t.Fatalf("missing image fields: %+v", data)
		}
		if path == "/networks" && (len(data.Networks) != 1 || !data.Networks[0].Internal || data.Networks[0].Containers != 1 || len(data.Networks[0].Subnets) != 1) {
			t.Fatalf("missing network fields: %+v", data)
		}
	}
}

func TestStatsSwapEndsActiveStream(t *testing.T) {
	ar := resourceRouter(t, func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, `{"read":"2026-01-01T00:00:00Z","memory_stats":{"usage":70,"limit":100,"stats":{"inactive_file":10}},"pids_stats":{"current":4},"networks":{"eth0":{"rx_bytes":2,"tx_bytes":4}},"blkio_stats":{"io_service_bytes_recursive":[{"op":"Read","value":21}]}}`)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	stats, errs, err := ar.registry.StreamContainerStats(ctx, "node", "web")
	if err != nil {
		t.Fatal(err)
	}
	select {
	case sample := <-stats:
		if sample.ContainerID != "web" || sample.ID != "web" || sample.MemoryUsage != 60 || sample.MemoryUsed != 60 || sample.PIDs != 4 || sample.NetworkRx != 2 || sample.NetworkTx != 4 || sample.BlockRead != 21 || sample.Timestamp != 1767225600 {
			t.Fatalf("invalid sample: %+v", sample)
		}
	case err := <-errs:
		t.Fatalf("stream failed: %v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	done := make(chan struct{})
	go func() { ar.registry.SwapDocker(nil); close(done) }()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("client swap blocked by active stream")
	}
	if _, ok := <-stats; ok {
		t.Fatal("stale stream still active")
	}
}
