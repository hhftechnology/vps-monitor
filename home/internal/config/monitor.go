package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// AlertConfig holds configuration for the alerting system
type AlertConfig struct {
	Enabled         bool
	WebhookURL      string
	CPUThreshold    float64       // 0-100, alert when exceeded
	MemoryThreshold float64       // 0-100, alert when exceeded
	CheckInterval   time.Duration // How often to check thresholds
	AlertsFilter    string
}

type StatsConfig struct {
	SampleInterval time.Duration
}

type BotConfig struct {
	Enabled       bool
	Mode          string
	TelegramToken string
	AllowedChatID string
	PollInterval  time.Duration
	Discord       DiscordBotConfig
}

type DiscordBotConfig struct {
	Enabled          bool
	BotToken         string
	ApplicationID    string
	GuildID          string
	AllowedChannelID string
}

const (
	BotModePolling  = "polling"
	BotModeJWTRelay = "jwt-relay"
)

// ScannerConfig holds configuration for vulnerability scanning
type ScannerConfig struct {
	GrypeImage           string
	TrivyImage           string
	SyftImage            string
	DefaultScanner       string
	GrypeArgs            string
	TrivyArgs            string
	DiscordWebhookURL    string
	SlackWebhookURL      string
	NotifyOnComplete     bool
	NotifyOnBulk         bool
	NotifyOnNewCVEs      bool
	NotifyMinSeverity    string
	AutoScanEnabled      bool
	AutoScanPollInterval int // minutes, default 15
	ForceRescan          bool
	ScanTimeoutMinutes   int // default 20
	BulkTimeoutMinutes   int // default 120
	ScannerMemoryMB      int // default 2048
	ScannerPidsLimit     int // default 512
}

func parseAlertConfig() AlertConfig {
	config := AlertConfig{
		Enabled:         os.Getenv("ALERTS_ENABLED") == "true",
		WebhookURL:      os.Getenv("ALERTS_WEBHOOK_URL"),
		CPUThreshold:    80, // Default: 80%
		MemoryThreshold: 90, // Default: 90%
		CheckInterval:   30 * time.Second,
		AlertsFilter:    "all",
	}

	if cpuStr := os.Getenv("ALERTS_CPU_THRESHOLD"); cpuStr != "" {
		if cpu, err := strconv.ParseFloat(cpuStr, 64); err == nil && cpu > 0 && cpu <= 100 {
			config.CPUThreshold = cpu
		}
	}

	if memStr := os.Getenv("ALERTS_MEMORY_THRESHOLD"); memStr != "" {
		if mem, err := strconv.ParseFloat(memStr, 64); err == nil && mem > 0 && mem <= 100 {
			config.MemoryThreshold = mem
		}
	}

	if intervalStr := os.Getenv("ALERTS_CHECK_INTERVAL"); intervalStr != "" {
		if interval, err := time.ParseDuration(intervalStr); err == nil && interval > 0 {
			config.CheckInterval = interval
		}
	}

	switch filter := strings.ToLower(strings.TrimSpace(os.Getenv("ALERTS_FILTER"))); filter {
	case "", "all":
		config.AlertsFilter = "all"
	case "critical":
		config.AlertsFilter = "critical"
	default:
		config.AlertsFilter = "all"
	}

	return config
}

func parseStatsConfig(alertsCheckInterval time.Duration) StatsConfig {
	config := StatsConfig{
		SampleInterval: alertsCheckInterval,
	}

	if intervalStr := strings.TrimSpace(os.Getenv("STATS_SAMPLE_INTERVAL")); intervalStr != "" {
		if interval, err := time.ParseDuration(intervalStr); err == nil && interval > 0 {
			config.SampleInterval = interval
		}
	}

	return config
}

func parseBotConfig() BotConfig {
	cfg := BotConfig{
		Enabled:       os.Getenv("BOT_ENABLED") == "true",
		Mode:          NormalizeBotMode(os.Getenv("BOT_MODE")),
		TelegramToken: strings.TrimSpace(os.Getenv("BOT_TELEGRAM_TOKEN")),
		AllowedChatID: strings.TrimSpace(os.Getenv("BOT_ALLOWED_CHAT_ID")),
		PollInterval:  15 * time.Second,
		Discord: DiscordBotConfig{
			Enabled:          os.Getenv("BOT_DISCORD_ENABLED") == "true",
			BotToken:         strings.TrimSpace(os.Getenv("BOT_DISCORD_TOKEN")),
			ApplicationID:    strings.TrimSpace(os.Getenv("BOT_DISCORD_APPLICATION_ID")),
			GuildID:          strings.TrimSpace(os.Getenv("BOT_DISCORD_GUILD_ID")),
			AllowedChannelID: strings.TrimSpace(os.Getenv("BOT_DISCORD_ALLOWED_CHANNEL_ID")),
		},
	}

	if intervalStr := strings.TrimSpace(os.Getenv("BOT_POLL_INTERVAL")); intervalStr != "" {
		if interval, err := time.ParseDuration(intervalStr); err == nil && interval > 0 {
			cfg.PollInterval = interval
		}
	}

	if cfg.TelegramToken == "" || cfg.AllowedChatID == "" {
		cfg.Enabled = false
	}
	if cfg.Discord.BotToken == "" || cfg.Discord.ApplicationID == "" || cfg.Discord.AllowedChannelID == "" {
		cfg.Discord.Enabled = false
	}

	return cfg
}

func NormalizeBotMode(raw string) string {
	switch strings.TrimSpace(raw) {
	case "", BotModePolling:
		return BotModePolling
	case BotModeJWTRelay:
		return BotModeJWTRelay
	default:
		return BotModePolling
	}
}

func parseScannerConfig() ScannerConfig {
	cfg := ScannerConfig{
		GrypeImage:           "anchore/grype:v0.110.0",
		TrivyImage:           "aquasec/trivy:0.69.3",
		SyftImage:            "anchore/syft:v1.42.3",
		DefaultScanner:       "grype",
		GrypeArgs:            "",
		TrivyArgs:            "",
		DiscordWebhookURL:    os.Getenv("SCANNER_DISCORD_WEBHOOK_URL"),
		SlackWebhookURL:      os.Getenv("SCANNER_SLACK_WEBHOOK_URL"),
		NotifyOnComplete:     true,
		NotifyOnBulk:         true,
		NotifyOnNewCVEs:      true,
		NotifyMinSeverity:    "High",
		AutoScanEnabled:      false,
		AutoScanPollInterval: 15,
		ForceRescan:          false,
		ScanTimeoutMinutes:   20,
		BulkTimeoutMinutes:   120,
		ScannerMemoryMB:      2048,
		ScannerPidsLimit:     512,
	}

	if v := os.Getenv("SCANNER_GRYPE_IMAGE"); v != "" {
		cfg.GrypeImage = v
	}
	if v := os.Getenv("SCANNER_TRIVY_IMAGE"); v != "" {
		cfg.TrivyImage = v
	}
	if v := os.Getenv("SCANNER_SYFT_IMAGE"); v != "" {
		cfg.SyftImage = v
	}
	if v := os.Getenv("SCANNER_DEFAULT"); v != "" {
		cfg.DefaultScanner = v
	}
	if v := os.Getenv("SCANNER_GRYPE_ARGS"); v != "" {
		cfg.GrypeArgs = v
	}
	if v := os.Getenv("SCANNER_TRIVY_ARGS"); v != "" {
		cfg.TrivyArgs = v
	}
	if v := os.Getenv("SCANNER_NOTIFY_ON_COMPLETE"); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			cfg.NotifyOnComplete = b
		}
	}
	if v := os.Getenv("SCANNER_NOTIFY_ON_BULK"); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			cfg.NotifyOnBulk = b
		}
	}
	if v := os.Getenv("SCANNER_NOTIFY_ON_NEW_CVES"); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			cfg.NotifyOnNewCVEs = b
		}
	}
	if v := os.Getenv("SCANNER_AUTO_SCAN"); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			cfg.AutoScanEnabled = b
		}
	}
	if v := os.Getenv("SCANNER_FORCE_RESCAN"); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			cfg.ForceRescan = b
		}
	}
	if v := os.Getenv("SCANNER_NOTIFY_MIN_SEVERITY"); v != "" {
		cfg.NotifyMinSeverity = v
	}
	if v := os.Getenv("SCANNER_AUTO_SCAN_POLL_INTERVAL"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.AutoScanPollInterval = n
		}
	}
	if v := os.Getenv("SCANNER_TIMEOUT_MINUTES"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.ScanTimeoutMinutes = n
		}
	}
	if v := os.Getenv("SCANNER_BULK_TIMEOUT_MINUTES"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.BulkTimeoutMinutes = n
		}
	}
	if v := os.Getenv("SCANNER_MEMORY_MB"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.ScannerMemoryMB = n
		}
	}
	if v := os.Getenv("SCANNER_PIDS_LIMIT"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.ScannerPidsLimit = n
		}
	}

	if cfg.DefaultScanner != "grype" && cfg.DefaultScanner != "trivy" {
		cfg.DefaultScanner = "grype"
	}
	if cfg.NotifyMinSeverity != "Low" && cfg.NotifyMinSeverity != "Medium" &&
		cfg.NotifyMinSeverity != "High" && cfg.NotifyMinSeverity != "Critical" {
		cfg.NotifyMinSeverity = "High"
	}

	return cfg
}

// FileScannerConfig represents scanner settings stored in the config file.
type FileScannerConfig struct {
	GrypeImage         string                  `json:"grypeImage,omitempty"`
	TrivyImage         string                  `json:"trivyImage,omitempty"`
	SyftImage          string                  `json:"syftImage,omitempty"`
	DefaultScanner     string                  `json:"defaultScanner,omitempty"`
	GrypeArgs          string                  `json:"grypeArgs,omitempty"`
	TrivyArgs          string                  `json:"trivyArgs,omitempty"`
	Notifications      *FileNotificationConfig `json:"notifications,omitempty"`
	ScanTimeoutMinutes *int                    `json:"scanTimeoutMinutes,omitempty"`
	BulkTimeoutMinutes *int                    `json:"bulkTimeoutMinutes,omitempty"`
	ScannerMemoryMB    *int                    `json:"scannerMemoryMB,omitempty"`
	ScannerPidsLimit   *int                    `json:"scannerPidsLimit,omitempty"`
}

// FileNotificationConfig represents notification settings stored in the config file.
type FileNotificationConfig struct {
	DiscordWebhookURL string `json:"discordWebhookURL,omitempty"`
	SlackWebhookURL   string `json:"slackWebhookURL,omitempty"`
	OnScanComplete    *bool  `json:"onScanComplete,omitempty"`
	OnBulkComplete    *bool  `json:"onBulkComplete,omitempty"`
	MinSeverity       string `json:"minSeverity,omitempty"`
}

type FileBotConfig struct {
	Enabled       *bool                 `json:"enabled,omitempty"`
	Mode          string                `json:"mode,omitempty"`
	TelegramToken string                `json:"telegramToken,omitempty"`
	AllowedChatID string                `json:"allowedChatId,omitempty"`
	Discord       *FileDiscordBotConfig `json:"discord,omitempty"`
}

type FileDiscordBotConfig struct {
	Enabled          *bool  `json:"enabled,omitempty"`
	BotToken         string `json:"botToken,omitempty"`
	ApplicationID    string `json:"applicationId,omitempty"`
	GuildID          string `json:"guildId,omitempty"`
	AllowedChannelID string `json:"allowedChannelId,omitempty"`
}

var ErrEnvironmentConfigured = errors.New("configured via environment variable")

func (m *Manager) UpdateBotConfig(bot *FileBotConfig) error {
	m.mu.Lock()

	if m.envSnapshot.BotSet {
		m.mu.Unlock()
		return fmt.Errorf("%w: bot is configured via environment variables and cannot be changed from the UI", ErrEnvironmentConfigured)
	}

	oldBot := m.fileConfig.Bot
	m.fileConfig.Bot = bot
	if err := m.persist(); err != nil {
		m.fileConfig.Bot = oldBot
		m.mu.Unlock()
		return err
	}
	m.remerge()
	return nil
}

func (m *Manager) UpdateScannerConfig(scanner *FileScannerConfig) error {
	m.mu.Lock()

	if m.envSnapshot.ScannerSet {
		m.mu.Unlock()
		return fmt.Errorf("%w: scanner is configured via environment variables and cannot be changed from the UI", ErrEnvironmentConfigured)
	}

	oldScanner := m.fileConfig.Scanner
	m.fileConfig.Scanner = scanner
	if err := m.persist(); err != nil {
		m.fileConfig.Scanner = oldScanner
		m.mu.Unlock()
		return err
	}
	m.remerge()
	return nil
}
