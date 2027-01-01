package main

import (
	"github.com/hhftechnology/vps-monitor/internal/bot"
	"github.com/hhftechnology/vps-monitor/internal/containerstats"
	"github.com/hhftechnology/vps-monitor/internal/models"
	"github.com/hhftechnology/vps-monitor/internal/push"
	"github.com/hhftechnology/vps-monitor/internal/scanner"

	"context"
	"log"
	"net"
	"net/http"
	_ "net/http/pprof"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/hhftechnology/vps-monitor/internal/alerts"
	"github.com/hhftechnology/vps-monitor/internal/api"
	"github.com/hhftechnology/vps-monitor/internal/audit"
	"github.com/hhftechnology/vps-monitor/internal/auth"
	"github.com/hhftechnology/vps-monitor/internal/backup"
	"github.com/hhftechnology/vps-monitor/internal/config"
	"github.com/hhftechnology/vps-monitor/internal/coolify"
	"github.com/hhftechnology/vps-monitor/internal/docker"
	"github.com/hhftechnology/vps-monitor/internal/dokploy"
	"github.com/hhftechnology/vps-monitor/internal/health"
	"github.com/hhftechnology/vps-monitor/internal/logstore"
	"github.com/hhftechnology/vps-monitor/internal/logstream"
	"github.com/hhftechnology/vps-monitor/internal/redact"
	"github.com/hhftechnology/vps-monitor/internal/services"
	"github.com/hhftechnology/vps-monitor/internal/system"
)

// version is injected at build time via
// -ldflags "-X main.version=<version>". Defaults to "dev".
var version = "dev"

func main() {
	system.Init()
	if err := config.InitStorage(config.FilePath()); err != nil {
		log.Fatal(err)
	}

	// A restore confirmed in Settings is applied here, before anything has
	// opened the files it replaces.
	if prev, err := backup.ApplyPending(config.FilePath()); err != nil {
		log.Printf("Restoring the backup FAILED, starting with the existing data: %v", err)
	} else if prev != "" {
		log.Printf("Restored the backup; the previous data was moved to %s", prev)
	}

	manager := config.NewManager()
	cfg := manager.Config()

	multiHostClient, err := docker.NewMultiHostClient(cfg.DockerHosts)
	if err != nil {
		log.Fatalf("Failed to create Docker client: %v", err)
	}

	// Auth: env-based first, then file-based fallback.
	authService, err := auth.NewService(manager.FileConfigSnapshot().Auth, manager.OIDC())
	if err != nil {
		log.Fatalf("Failed to initialize auth service: %v\nPlease ensure ALL auth environment variables are set: JWT_SECRET, ADMIN_USERNAME, and ADMIN_PASSWORD.", err)
	}

	if authService == nil {
		log.Println("Authentication is DISABLED")
		if manager.OIDC() != nil {
			log.Println("OIDC sign-in is configured but has no effect while authentication is disabled")
		}
	} else {
		log.Println("Authentication is ENABLED")
		if authService.OIDCEnabled() {
			log.Println("OIDC sign-in is ENABLED")
		}
	}

	// Losing the data directory loses the config, the stored logs, and the alert
	// history — silently, on the next container recreate. Say so at startup.
	if warning := config.WarnIfDataIsEphemeral(manager.ConfigFilePath()); warning != "" {
		log.Println(warning)
	}

	if cfg.ReadOnly {
		log.Println("READ-ONLY MODE is ENABLED")
	}

	// Redaction is active before any log is read. The settings API rejects
	// invalid rules, so one here was edited into the file by hand; starting
	// without it would store and serve the logs it was meant to hide.
	redaction, err := redact.Compile(manager.Redaction())
	if err != nil {
		log.Fatalf("Invalid log redaction settings in %s: %v", manager.ConfigFilePath(), err)
	}
	redact.Activate(redaction)
	if redaction != nil {
		log.Println("Log redaction is ENABLED")
	}

	coolifyClient := coolify.NewMultiClient(cfg.CoolifyHosts)
	if coolifyClient != nil {
		log.Printf("Coolify integration is ENABLED (%d host configs)", len(cfg.CoolifyHosts))
	} else {
		log.Println("Coolify integration is DISABLED")
	}

	registry := services.NewRegistry(multiHostClient, coolifyClient, authService, cfg)

	mobile, err := push.Open(manager.ConfigFilePath(), registry.Auth)
	if err != nil {
		log.Fatalf("Mobile notifications: %v", err)
	}
	const containerStatsRetention = 30 * 24 * time.Hour
	// Scanner database
	dbPath := scanner.DBPath()
	scanDB, err := scanner.NewScanDB(dbPath)
	if err != nil {
		log.Fatalf("Failed to open scan database: %v", err)
	}
	defer scanDB.Close()
	log.Printf("Scan database opened at %s", dbPath)

	var alertMonitor *alerts.Monitor
	var statsCollector *containerstats.Collector
	if cfg.Alerts.Enabled {
		alertMonitor = alerts.NewMonitor(multiHostClient, &cfg.Alerts, scanDB, containerStatsRetention)
		alertMonitor.Mobile = mobile
		registry.SwapAlerts(alertMonitor)
		alertMonitor.Start()
		defer alertMonitor.Stop()
		log.Println("Alert monitoring is ENABLED")
		log.Printf("   CPU threshold: %.1f%%, Memory threshold: %.1f%%, Check interval: %s",
			cfg.Alerts.CPUThreshold, cfg.Alerts.MemoryThreshold, cfg.Alerts.CheckInterval)
		if cfg.Alerts.WebhookURL != "" {
			log.Println("   Webhook notifications are ENABLED")
		}
	} else {
		statsCollector = containerstats.NewCollector(registry, scanDB, cfg.Stats.SampleInterval, containerStatsRetention)
		statsCollector.Start()
		defer statsCollector.Stop()
		log.Println("Alert monitoring is DISABLED")
		log.Println("   Background container stats collection remains ENABLED")
		log.Println("   To enable alerts, set: ALERTS_ENABLED=true")
	}

	telegramBot := bot.NewService(registry, cfg.Bot)
	telegramBot.Start()
	defer telegramBot.Stop()

	// Build initial scanner config from env, then load/merge with DB settings
	envScannerCfg := configToScannerConfig(cfg.Scanner)
	scannerCfg := scanDB.LoadScannerSettings(envScannerCfg)

	// Scanner service
	scannerService := scanner.NewScannerService(registry, scannerCfg, scanDB)
	log.Printf("Vulnerability scanner ready (default: %s)", scannerCfg.DefaultScanner)

	// Auto-scanner
	scannerService.Mobile = mobile
	autoScanner := scanner.NewAutoScanner(registry, scannerService, scanDB)
	if scannerCfg.AutoScan.Enabled {
		autoScanner.Start()
		log.Println("Auto-scan is ENABLED")
	} else {
		log.Println("Auto-scan is DISABLED")
	}
	defer autoScanner.Stop()

	// collection records what the hub and the store observe, for the health
	// endpoints and collection alerts.
	collection := health.NewTracker()
	logHub := logstream.New(registry, collection)
	alertEngine := alerts.NewEngine(registry, manager, logHub, collection)
	// logStore is nil when persistence is disabled or its database is
	// unusable; every consumer must treat that as "no stored logs".
	logStore := logstore.OpenFromConfig(manager)

	manager.OnChange(func(newCfg *config.Config) {
		registry.UpdateConfig(newCfg)

		newDocker, err := docker.NewMultiHostClient(newCfg.DockerHosts)
		if err != nil {
			log.Printf("Warning: failed to recreate Docker clients after config change: %v", err)
		} else {
			old := registry.SwapDocker(newDocker)
			if alertMonitor != nil {
				alertMonitor.UpdateDockerClient(newDocker)
			}
			// Close the old client after a grace period to let in-flight
			// requests (streaming logs, terminal sessions) drain.
			go func() {
				time.Sleep(30 * time.Second)
				old.Close()
			}()
			// The client set changed; re-evaluate alert watch targets and
			// converge the shared log tails onto the new client.
			alertEngine.Reconcile()
			logHub.Reconcile()
		}

		registry.SwapCoolify(coolify.NewMultiClient(newCfg.CoolifyHosts))
		registry.SwapDokploy(dokploy.NewMultiClient(newCfg.DokployHosts))

		// Recreate the auth service: users and OIDC settings come from the
		// file even when env vars configure auth. The env was valid at
		// startup and cannot change, so building it again cannot fail.
		if svc, err := auth.NewService(manager.FileConfigSnapshot().Auth, manager.OIDC()); err != nil {
			log.Printf("Warning: failed to rebuild auth after config change: %v", err)
		} else {
			registry.SwapAuth(svc)
		}

		// Update scanner configuration from DB (with env overrides)
		newEnvCfg := configToScannerConfig(newCfg.Scanner)
		newScannerCfg := scanDB.LoadScannerSettings(newEnvCfg)
		scannerService.UpdateConfig(newScannerCfg)

		// Toggle auto-scanner
		if newScannerCfg.AutoScan.Enabled {
			autoScanner.SetPollInterval(newScannerCfg.AutoScan.PollInterval)
			if !autoScanner.IsEnabled() {
				autoScanner.Stop()
				autoScanner.Start()
			}
		} else {
			autoScanner.Stop()
		}

		telegramBot.UpdateConfig(newCfg.Bot)

		log.Println("Configuration reloaded successfully")
	})

	auditLog := audit.Open(audit.Path(manager.ConfigFilePath()))
	backups := backup.NewService(manager, alertEngine.AllHistory, auditLog.Entries, logStore, version)
	backups.WithScanner(scanDB)
	alertEngine.Mobile = mobile
	apiRouter := api.NewRouter(registry, manager, alertEngine, logStore, collection, backups, auditLog, version, api.RouterOptions{Mobile: mobile, AlertMonitor: alertMonitor, BotService: telegramBot, ScanDB: scanDB, ScannerService: scannerService, AutoScanner: autoScanner})

	// No WriteTimeout/IdleTimeout: log streaming and terminal WebSockets are
	// long-lived connections and would be killed by them. ReadTimeout only
	// bounds reading the request (headers + body), so hijacked WebSockets
	// (unaffected after upgrade) and streaming responses (write-side) are safe.
	server := &http.Server{
		Addr:              ":6789",
		Handler:           apiRouter,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	// Request contexts end with ctx, so open log and event streams close on
	// shutdown instead of holding it until Docker kills the process.
	server.BaseContext = func(net.Listener) context.Context { return ctx }
	// Once the first signal starts the graceful shutdown, restore default
	// signal handling so a second Ctrl-C terminates the process immediately.
	go func() {
		<-ctx.Done()
		stop()
	}()

	go mobile.Run(ctx)
	go logHub.Run(ctx)
	alertEngine.Start(ctx)
	backups.Start(ctx)
	if logStore != nil {
		logStore.Start(ctx, logHub, registry, collection)
	}

	// PPROF_ADDR=127.0.0.1:6060 exposes Go runtime profiles (heap, goroutines)
	// on a separate listener. Off unless set. The profiles are unauthenticated,
	// so anything but a loopback address is refused.
	if addr := os.Getenv("PPROF_ADDR"); addr != "" {
		if host, _, err := net.SplitHostPort(addr); err != nil || !net.ParseIP(host).IsLoopback() {
			log.Printf("PPROF_ADDR %q ignored: profiles are unauthenticated, bind to a loopback address such as 127.0.0.1:6060", addr)
		} else {
			go func() { log.Printf("pprof: %v", http.ListenAndServe(addr, nil)) }()
		}
	}

	go func() {
		log.Println("Server starting on :6789")
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Server failed to start: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("Shutting down server...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("Graceful shutdown failed: %v", err)
	}

	// Drain the alerting engine, the shared log tails and the audit log after
	// the server has stopped accepting requests. The log store drains last: it feeds off the
	// hub, so its final batch can only be complete once the hub has stopped.
	alertEngine.Wait()
	logHub.Wait()
	auditLog.Close()
	if logStore != nil {
		logStore.Wait()
		if err := logStore.Close(); err != nil {
			log.Printf("Closing the log store failed: %v", err)
		}
	}
}

func configToScannerConfig(sc config.ScannerConfig) *models.ScannerConfig {
	return &models.ScannerConfig{
		GrypeImage:     sc.GrypeImage,
		TrivyImage:     sc.TrivyImage,
		SyftImage:      sc.SyftImage,
		DefaultScanner: models.ScannerType(sc.DefaultScanner),
		GrypeArgs:      sc.GrypeArgs,
		TrivyArgs:      sc.TrivyArgs,
		Notifications: models.NotificationConfig{
			DiscordWebhookURL: sc.DiscordWebhookURL,
			SlackWebhookURL:   sc.SlackWebhookURL,
			OnScanComplete:    sc.NotifyOnComplete,
			OnBulkComplete:    sc.NotifyOnBulk,
			OnNewCVEs:         sc.NotifyOnNewCVEs,
			MinSeverity:       models.SeverityLevel(sc.NotifyMinSeverity),
		},
		AutoScan: models.AutoScanConfig{
			Enabled:      sc.AutoScanEnabled,
			PollInterval: sc.AutoScanPollInterval,
		},
		ForceRescan:        sc.ForceRescan,
		ScanTimeoutMinutes: sc.ScanTimeoutMinutes,
		BulkTimeoutMinutes: sc.BulkTimeoutMinutes,
		ScannerMemoryMB:    sc.ScannerMemoryMB,
		ScannerPidsLimit:   sc.ScannerPidsLimit,
	}
}
