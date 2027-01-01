package api

import (
	"context"
	"encoding/json"
	"github.com/hhftechnology/vps-monitor/internal/models"
	"github.com/hhftechnology/vps-monitor/internal/push"
	"github.com/hhftechnology/vps-monitor/internal/scanner"
	"log"
	"net/http"
	"sync"

	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/hhftechnology/vps-monitor/internal/alerts"
	"github.com/hhftechnology/vps-monitor/internal/api/middleware"
	"github.com/hhftechnology/vps-monitor/internal/audit"
	"github.com/hhftechnology/vps-monitor/internal/auth"
	"github.com/hhftechnology/vps-monitor/internal/backup"
	"github.com/hhftechnology/vps-monitor/internal/config"
	"github.com/hhftechnology/vps-monitor/internal/health"
	"github.com/hhftechnology/vps-monitor/internal/logstore"
	"github.com/hhftechnology/vps-monitor/internal/services"
	"github.com/hhftechnology/vps-monitor/internal/static"
)

type botRelayService interface {
	RelayCommand(ctx context.Context, chatID, text string) (string, error)
}

// RouterOptions contains optional dependencies for the router
type RouterOptions struct {
	Mobile         *push.Service
	AlertMonitor   *alerts.Monitor
	ScannerService *scanner.ScannerService
	AutoScanner    *scanner.AutoScanner
	BotService     botRelayService
	ScanDB         *scanner.ScanDB
}

type APIRouter struct {
	mobile        *push.Service
	alertHandlers *AlertHandlers
	scanHandlers  *ScanHandlers
	botService    botRelayService
	statsDB       *scanner.ScanDB

	router   *chi.Mux
	registry *services.Registry
	manager  *config.Manager
	engine   *alerts.Engine
	// logStore is nil when log persistence is disabled or unusable.
	logStore *logstore.Store
	health   *health.Tracker
	// backups is nil when the router is built without backup support (tests).
	backups *backup.Service
	// audit is nil when the router is built without an audit log (tests).
	audit   *audit.Store
	version string

	// machineHostname caches the engine-reported hostname; see GetSystemStats.
	machineHostnameMu sync.Mutex
	machineHostname   string

	// redactionMu keeps saving and activating one redaction update together,
	// so two concurrent saves cannot leave the file and the live rules apart.
	redactionMu sync.Mutex
}

func NewRouter(registry *services.Registry, manager *config.Manager, engine *alerts.Engine, logStore *logstore.Store, tracker *health.Tracker, backups *backup.Service, auditLog *audit.Store, version string, options ...RouterOptions) *chi.Mux {
	r := &APIRouter{
		router:   chi.NewRouter(),
		registry: registry,
		manager:  manager,
		engine:   engine,
		logStore: logStore,
		health:   tracker,
		backups:  backups,
		audit:    auditLog,
		version:  version,
	}

	var opts RouterOptions
	if len(options) > 0 {
		opts = options[0]
	}
	r.mobile = opts.Mobile
	r.botService = opts.BotService
	r.statsDB = opts.ScanDB
	if opts.ScannerService != nil {
		r.scanHandlers = NewScanHandlers(opts.ScannerService, manager)
		if opts.AutoScanner != nil {
			r.scanHandlers.SetAutoScanner(opts.AutoScanner)
		}
	}
	cfg := registry.Config()
	r.alertHandlers = NewAlertHandlers(opts.AlertMonitor, &models.AlertConfigResponse{
		Enabled: opts.AlertMonitor != nil, CPUThreshold: cfg.Alerts.CPUThreshold,
		MemoryThreshold: cfg.Alerts.MemoryThreshold, CheckInterval: cfg.Alerts.CheckInterval.String(),
		WebhookEnabled: cfg.Alerts.WebhookURL != "", AlertsFilter: cfg.Alerts.AlertsFilter,
	})
	return r.Routes()
}

func WriteJsonResponse(w http.ResponseWriter, status int, data any) {
	payload, err := json.Marshal(data)
	if err != nil {
		http.Error(w, "failed to encode response", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)

	_, _ = w.Write(payload)
}

func (ar *APIRouter) Routes() *chi.Mux {
	ar.router.Use(chimiddleware.RequestID)
	ar.router.Use(chimiddleware.Recoverer)
	ar.router.Use(cors.Handler(cors.Options{
		AllowedOrigins: corsAllowedOrigins(),
		AllowedMethods: []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders: []string{"*"},
	}))

	ar.router.Route("/api/v1", func(r chi.Router) {
		// Access logging only for API routes (static SPA routes stay quiet)
		r.Use(middleware.AccessLog)

		// Health and version - publicly available
		r.Get("/healthz", ar.handleHealthz)
		r.Get("/version", ar.handleVersion)

		// System stats - publicly available
		r.Get("/system/stats", ar.GetSystemStats)

		// Auth config - publicly available so the frontend can tell whether
		// auth is enabled without probing the login endpoint
		r.Get("/auth/config", ar.handleAuthConfig)

		// Auth endpoints (always registered, dynamic behavior)
		r.With(loginRateLimiter.middleware).Post("/auth/login", ar.handleLogin)
		r.With(loginRateLimiter.middleware).Get("/auth/oidc/login", ar.handleOIDCLogin)
		r.With(loginRateLimiter.middleware).Get("/auth/oidc/callback", ar.handleOIDCCallback)

		// Settings endpoints (follow same auth pattern as other routes)
		ar.registerSettingsRoutes(r)

		// Alert endpoints (follow same auth pattern as settings routes)
		ar.registerAlertRoutes(r)

		// All other routes go through dynamic auth middleware
		r.Group(func(protected chi.Router) {
			protected.Use(auth.DynamicMiddleware(ar.registry.Auth, ar.lookupAPIToken))
			// Changes are recorded after auth, which places the identity on
			// the request; reads pass the audit log by.
			protected.Use(ar.auditMutations)

			protected.Get("/auth/me", ar.handleGetMe)
			protected.Get("/events", ar.GetContainerEvents)
			protected.Post("/devices/register", ar.RegisterDevice)
			protected.Delete("/devices/register", ar.RegisterDevice)
			protected.Get("/images", ar.GetImages)
			protected.Get("/images/{id}", ar.GetImage)
			protected.Get("/networks/{id}", ar.GetNetwork)
			changes := protected.With(auth.DenyReadScope, middleware.ReadOnly(func() bool { return ar.registry.Config().ReadOnly }))
			changes.Delete("/images/{id}", ar.RemoveImage)
			changes.Post("/images/pull", ar.PullImage)
			if ar.botService != nil {
				changes.Post("/bot/relay/command", ar.RelayBotCommand)
			}
			ar.registerScanRoutes(protected)
			protected.Get("/volumes", ar.GetVolumes)
			protected.Get("/networks", ar.GetNetworks)
			protected.Get("/hosts/stats", ar.GetHostsStats)
			protected.Get("/health/collection", ar.GetCollectionHealth)
			// Read users cannot deploy, and the status carries Dokploy's build errors.
			protected.With(auth.DenyReadScope).Get("/dokploy/rollout", ar.GetDokployRollout)
			ar.registerContainerRoutes(protected)
			ar.registerComposeRoutes(protected)
			ar.registerHistoryRoutes(protected)
		})
	})

	staticFS, err := static.GetFileSystem()
	if err != nil {
		log.Printf("Warning: Could not load embedded frontend files: %v", err)
		log.Println("The frontend will not be available. API routes will still work.")
	} else {
		spaHandler := static.NewSPAHandler(staticFS)
		ar.router.Handle("/*", spaHandler)
	}

	return ar.router
}

func (ar *APIRouter) registerContainerRoutes(r chi.Router) {
	r.Get("/containers", ar.GetContainers)
	r.Get("/containers/stats", ar.GetContainerStats)
	r.Get("/logs/aggregate", ar.GetAggregatedLogs)
	r.Route("/containers/{id}", func(r chi.Router) {
		// Read-only routes (always available)
		r.Get("/", ar.GetContainer)
		r.Get("/logs/parsed", ar.GetContainerLogsParsed)
		r.Get("/stats", ar.HandleContainerStats)
		r.Get("/stats/once", ar.GetContainerStatsOnce)
		r.Get("/stats/history", ar.GetContainerHistoricalStats)

		// Env vars expose secrets, so read-scoped tokens are denied
		r.With(auth.DenyReadScope).Get("/env", ar.GetEnvVariables)
		r.Get("/resources", ar.GetContainerResources)
		// Asks the registry, not the container; allowed in read-only mode
		r.Post("/image/check", ar.CheckImageUpdate)

		// Mutating routes (blocked in read-only mode)
		r.Group(func(mutating chi.Router) {
			mutating.Use(middleware.ReadOnly(func() bool {
				return ar.registry.Config().ReadOnly
			}))
			mutating.Post("/start", ar.StartContainer)
			mutating.Post("/stop", ar.StopContainer)
			mutating.Post("/restart", ar.RestartContainer)
			mutating.Post("/remove", ar.RemoveContainer)
			mutating.Put("/env", ar.UpdateEnvVariables)
			mutating.Post("/env/deploy", ar.DeployEnvironment)
			mutating.Put("/resources", ar.UpdateContainerResources)
			mutating.Post("/resources/deploy", ar.DeployContainerResources)
			mutating.Post("/image/update", ar.UpdateContainerImage)
			// Exec is GET (websocket upgrade) but spawns a shell, so
			// read-scoped tokens are denied explicitly, and it is recorded in
			// the audit log although it is a GET
			mutating.With(auth.DenyReadScope, ar.audited).Get("/exec", ar.HandleTerminal)
			// exec/run is the non-interactive counterpart: run one command and
			// return its output. Same shell-spawning risk, so same denial.
			mutating.With(auth.DenyReadScope).Post("/exec/run", ar.RunCommand)
		})
	})
}

// registerHistoryRoutes exposes the stored-log API: the queries are reads and
// sit in the plain protected group alongside the live log routes, while purging
// a container's stored logs is destructive and irreversible, so it is treated
// exactly like container removal — blocked in read-only mode and denied to
// read-scoped API tokens.
func (ar *APIRouter) registerHistoryRoutes(r chi.Router) {
	r.Get("/history/status", ar.GetHistoryStatus)
	r.Get("/history/containers", ar.GetHistoryContainers)
	r.Get("/history/logs", ar.GetHistoryLogs)

	destructive := r.With(
		middleware.ReadOnly(func() bool { return ar.registry.Config().ReadOnly }),
		auth.DenyReadScope,
	)
	destructive.Delete("/history/containers", ar.DeleteHistoryAll)
	destructive.Delete("/history/containers/{name}", ar.DeleteHistoryContainer)
	destructive.Delete("/history/removed", ar.DeleteHistoryRemoved)
}

func (ar *APIRouter) registerSettingsRoutes(r chi.Router) {
	r.Route("/settings", func(r chi.Router) {
		// Settings follow the same auth pattern — protected when auth is enabled
		r.Use(auth.DynamicMiddleware(ar.registry.Auth, ar.lookupAPIToken))
		r.Use(ar.auditMutations)
		// Settings expose host topology and token inventory, so read-scoped
		// tokens are denied for the whole group
		r.Use(auth.DenyReadScope)

		r.Get("/", ar.GetSettings)
		change := r.With(middleware.ReadOnly(func() bool { return ar.registry.Config().ReadOnly }))
		change.Post("/test/bot", ar.TestBot)
		change.Post("/test/discord-bot", ar.TestDiscordBot)
		change.Put("/bot", ar.UpdateBot)
		if ar.scanHandlers != nil {
			r.Get("/scan", ar.scanHandlers.GetScannerConfig)
			change.Put("/scan", ar.scanHandlers.UpdateScannerConfig)
			change.Post("/scan/test-notification", ar.scanHandlers.TestScanNotification)
		}
		change.Put("/docker-hosts", ar.UpdateDockerHosts)
		change.Put("/coolify-hosts", ar.UpdateCoolifyHosts)
		change.Put("/dokploy-hosts", ar.UpdateDokployHosts)
		r.Put("/read-only", ar.UpdateReadOnly)
		change.Put("/auth", ar.UpdateAuth)
		change.Put("/oidc", ar.UpdateOIDC)
		r.Get("/users", ar.ListUsers)
		change.Post("/users", ar.CreateUser)
		change.Put("/users/{username}", ar.UpdateUser)
		change.Delete("/users/{username}", ar.DeleteUser)
		// Lowering a retention cap makes the next janitor pass evict stored
		// logs, so this route is blocked in read-only mode like the purge route
		// to prevent unintended data loss.
		r.With(
			middleware.ReadOnly(func() bool { return ar.registry.Config().ReadOnly }),
		).Put("/log-storage", ar.UpdateLogStorage)
		r.Get("/redaction", ar.GetRedaction)
		change.Put("/redaction", ar.UpdateRedaction)
		r.Post("/redaction/preview", ar.PreviewRedaction)
		r.Get("/api-tokens", ar.ListAPITokens)
		change.Post("/api-tokens", ar.CreateAPIToken)
		change.Delete("/api-tokens/{prefix}", ar.DeleteAPIToken)
		change.Post("/test/docker-host", ar.TestDockerHost)
		change.Post("/test/coolify-host", ar.TestCoolifyHost)
		change.Post("/test/dokploy-host", ar.TestDokployHost)
		r.Get("/audit", ar.GetAuditLog)
		ar.registerBackupRoutes(r)
	})
}

func (ar *APIRouter) registerAlertRoutes(r chi.Router) {
	r.Route("/alerts", func(r chi.Router) {
		// Alerts follow the same auth pattern — protected when auth is enabled
		r.Use(auth.DynamicMiddleware(ar.registry.Auth, ar.lookupAPIToken))
		r.Use(ar.auditMutations)
		// Channel URLs and tokens are secrets (a Slack or Discord webhook, or a
		// bot token, lets its holder post to the channel), so alerts are denied
		// to read-scoped tokens for the whole group, as settings are.
		r.Use(auth.DenyReadScope)

		change := r.With(middleware.ReadOnly(func() bool { return ar.registry.Config().ReadOnly }))
		r.Get("/", ar.alertHandlers.GetAlerts)
		r.Get("/config", ar.alertHandlers.GetAlertConfig)
		change.Post("/{id}/acknowledge", ar.alertHandlers.AcknowledgeAlert)
		change.Post("/acknowledge-all", ar.alertHandlers.AcknowledgeAllAlerts)
		r.Get("/rules", ar.ListAlertRules)

		change.Post("/rules", ar.CreateAlertRule)
		change.Put("/rules/{id}", ar.UpdateAlertRule)
		change.Delete("/rules/{id}", ar.DeleteAlertRule)
		r.Get("/channels", ar.ListAlertChannels)
		change.Post("/channels", ar.CreateAlertChannel)
		change.Put("/channels/{id}", ar.UpdateAlertChannel)
		change.Delete("/channels/{id}", ar.DeleteAlertChannel)
		change.Post("/channels/{id}/test", ar.TestAlertChannel)
		r.Get("/silences", ar.ListAlertSilences)
		change.Post("/silences", ar.CreateAlertSilence)
		change.Delete("/silences/{id}", ar.DeleteAlertSilence)
		r.Get("/history", ar.GetAlertHistory)
		change.Delete("/history", ar.ClearAlertHistory)
	})
}

// handleAuthConfig reports whether authentication and OIDC sign-in are
// enabled. Public, no auth.
func (ar *APIRouter) handleAuthConfig(w http.ResponseWriter, r *http.Request) {
	svc := ar.registry.Auth()
	WriteJsonResponse(w, http.StatusOK, map[string]bool{
		"authEnabled": svc != nil,
		"oidcEnabled": svc != nil && svc.OIDCEnabled(),
	})
}

// handleLogin delegates to the dynamic auth service.
func (ar *APIRouter) handleLogin(w http.ResponseWriter, r *http.Request) {
	svc := ar.registry.Auth()
	if svc == nil {
		http.Error(w, "Authentication is not enabled", http.StatusNotFound)
		return
	}

	var loginReq struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	// The route is public, so cap what an anonymous client can make us read.
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	if err := json.NewDecoder(r.Body).Decode(&loginReq); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	if loginReq.Username == "" || loginReq.Password == "" {
		http.Error(w, "Username and password are required", http.StatusBadRequest)
		return
	}

	user, err := svc.ValidateCredentials(loginReq.Username, loginReq.Password)
	if err != nil {
		http.Error(w, "Invalid username or password", http.StatusUnauthorized)
		return
	}

	token, err := svc.GenerateToken(user.Username)
	if err != nil {
		http.Error(w, "Failed to generate token", http.StatusInternalServerError)
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"token": token,
		"user":  user,
	})
}

// handleGetMe returns the current authenticated user's information.
func (ar *APIRouter) handleGetMe(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "User not found in context", http.StatusUnauthorized)
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"user": user,
	})
}

func (ar *APIRouter) registerScanRoutes(r chi.Router) {
	if ar.scanHandlers == nil {
		return
	}

	// Read-only routes
	r.Get("/scan/jobs", ar.scanHandlers.GetScanJobs)
	r.Get("/scan/jobs/{id}", ar.scanHandlers.GetScanJob)
	r.Get("/scan/results", ar.scanHandlers.GetScanResults)
	r.Get("/scan/results/latest", ar.scanHandlers.GetLatestScanResult)
	r.Get("/scan/sbom/{id}", ar.scanHandlers.GetSBOMJob)

	// History routes
	r.Get("/scan/history", ar.scanHandlers.GetScanHistory)
	r.Get("/scan/history/images", ar.scanHandlers.GetScannedImages)
	r.Get("/scan/history/{id}", ar.scanHandlers.GetScanHistoryDetail)
	r.Get("/scan/history/{id}/export", ar.scanHandlers.ExportScanHistory)
	r.Get("/scan/sbom/history", ar.scanHandlers.GetSBOMHistory)
	r.Get("/scan/sbom/history/images", ar.scanHandlers.GetSBOMedImages)
	r.Get("/scan/sbom/history/{id}", ar.scanHandlers.GetSBOMHistoryDetail)
	r.Get("/scan/sbom/history/{id}/download", ar.scanHandlers.DownloadSBOMHistory)

	// Auto-scan status
	r.Get("/scan/autoscan/status", ar.scanHandlers.GetAutoScanStatus)

	// Mutating routes (blocked in read-only mode)
	r.Group(func(mutating chi.Router) {
		mutating.Use(auth.DenyReadScope, middleware.ReadOnly(func() bool {
			return ar.registry.Config().ReadOnly
		}))
		mutating.Post("/scan", ar.scanHandlers.StartScan)
		mutating.Post("/scan/bulk", ar.scanHandlers.StartBulkScan)
		mutating.Delete("/scan/jobs/{id}", ar.scanHandlers.CancelScanJob)
		mutating.Delete("/scan/history/{id}", ar.scanHandlers.DeleteScanHistory)
		mutating.Delete("/scan/sbom/history/{id}", ar.scanHandlers.DeleteSBOMHistory)
		mutating.Post("/scan/sbom", ar.scanHandlers.StartSBOMGeneration)
	})
}
