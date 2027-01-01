package config

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"sync"
)

// FileConfig represents the JSON config file structure.
type FileConfig struct {
	Bot          *FileBotConfig      `json:"bot,omitempty"`
	Scanner      *FileScannerConfig  `json:"scanner,omitempty"`
	DokployHosts []DokployHostConfig `json:"dokployHosts,omitempty"`
	DockerHosts  []DockerHost        `json:"dockerHosts,omitempty"`
	CoolifyHosts []CoolifyHostConfig `json:"coolifyHosts,omitempty"`
	ReadOnly     *bool               `json:"readOnly,omitempty"`
	Auth         *FileAuthConfig     `json:"auth,omitempty"`
	APITokens    []APIToken          `json:"apiTokens,omitempty"`
	Alerts       *AlertsConfig       `json:"alerts,omitempty"`
	LogStore     *LogStoreConfig     `json:"logStore,omitempty"`
	Backup       *BackupConfig       `json:"backup,omitempty"`
	Redaction    *RedactionConfig    `json:"redaction,omitempty"`
}

// APIToken represents a stored API access token. Only the SHA256 hash of the
// token is persisted; the raw token is shown to the user exactly once.
type APIToken struct {
	Name      string `json:"name"`
	Hash      string `json:"hash"`
	Prefix    string `json:"prefix"`
	CreatedAt string `json:"createdAt"`
	// Scope is "admin" or "read". Tokens created before scopes existed have
	// no scope and are treated as admin.
	Scope string `json:"scope,omitempty"`
}

// FileAuthConfig represents auth settings in the config file.
type FileAuthConfig struct {
	Enabled   bool   `json:"enabled"`
	JWTSecret string `json:"jwtSecret,omitempty"`
	// The single admin older versions read. Migrated into Users once, then
	// kept as a copy of the first admin user so a rollback still needs login.
	AdminUsername     string      `json:"adminUsername,omitempty"`
	AdminPasswordHash string      `json:"adminPasswordHash,omitempty"`
	AdminPasswordSalt string      `json:"adminPasswordSalt,omitempty"`
	Users             []User      `json:"users,omitempty"`
	OIDC              *OIDCConfig `json:"oidc,omitempty"`
}

// Source indicates where a config value came from.
type Source string

const (
	SourceEnv     Source = "env"
	SourceFile    Source = "file"
	SourceDefault Source = "default"
	SourceMixed   Source = "mixed"
)

// EnvSnapshot captures which env vars are set at startup.
type EnvSnapshot struct {
	BotSet         bool
	ScannerSet     bool
	DockerHostsSet bool
	DokploySet     bool
	CoolifySet     bool
	ReadOnlySet    bool
	AuthSet        bool
}

// Manager handles loading, merging, and persisting configuration.
type Manager struct {
	mu          sync.RWMutex
	filePath    string
	envSnapshot EnvSnapshot
	envConfig   *Config // config derived purely from env vars
	envOIDC     *OIDCConfig
	fileConfig  FileConfig
	merged      *Config
	sources     ConfigSources
	onChange    []func(*Config)
	generation  uint64 // incremented on each merge to detect stale callbacks
}

// ConfigSources tracks the source of each config category.
type ConfigSources struct {
	Bot          Source `json:"bot"`
	DokployHosts Source `json:"dokployHosts"`
	DockerHosts  Source `json:"dockerHosts"`
	CoolifyHosts Source `json:"coolifyHosts"`
	ReadOnly     Source `json:"readOnly"`
	Auth         Source `json:"auth"`
	OIDC         Source `json:"oidc"`
}

// FilePath returns the config file path: CONFIG_PATH, or /data/config.json.
// Everything else VPS Monitor keeps on disk lives in the same directory.
func FilePath() string {
	if p := os.Getenv("CONFIG_PATH"); p != "" {
		return p
	}
	return "/data/config.json"
}

// NewManager creates a config manager that loads from env vars and an optional file.
func NewManager() *Manager {
	filePath := FilePath()

	envSnapshot := EnvSnapshot{
		BotSet: os.Getenv("BOT_TELEGRAM_TOKEN") != "" ||
			os.Getenv("BOT_ALLOWED_CHAT_ID") != "" ||
			os.Getenv("BOT_ENABLED") != "" ||
			os.Getenv("BOT_MODE") != "" ||
			os.Getenv("BOT_POLL_INTERVAL") != "" ||
			os.Getenv("BOT_DISCORD_ENABLED") != "" ||
			os.Getenv("BOT_DISCORD_TOKEN") != "" ||
			os.Getenv("BOT_DISCORD_APPLICATION_ID") != "" ||
			os.Getenv("BOT_DISCORD_GUILD_ID") != "" ||
			os.Getenv("BOT_DISCORD_ALLOWED_CHANNEL_ID") != "",
		ScannerSet: os.Getenv("SCANNER_GRYPE_IMAGE") != "" ||
			os.Getenv("SCANNER_TRIVY_IMAGE") != "" ||
			os.Getenv("SCANNER_SYFT_IMAGE") != "" ||
			os.Getenv("SCANNER_SYFT_ARGS") != "" ||
			os.Getenv("SCANNER_DEFAULT") != "" ||
			os.Getenv("SCANNER_GRYPE_ARGS") != "" ||
			os.Getenv("SCANNER_TRIVY_ARGS") != "" ||
			os.Getenv("SCANNER_DISCORD_WEBHOOK_URL") != "" ||
			os.Getenv("SCANNER_SLACK_WEBHOOK_URL") != "" ||
			os.Getenv("SCANNER_NOTIFY_ON_COMPLETE") != "" ||
			os.Getenv("SCANNER_NOTIFY_ON_BULK") != "" ||
			os.Getenv("SCANNER_NOTIFY_ON_NEW_CVES") != "" ||
			os.Getenv("SCANNER_NOTIFY_MIN_SEVERITY") != "" ||
			os.Getenv("SCANNER_AUTO_SCAN") != "" ||
			os.Getenv("SCANNER_AUTO_SCAN_POLL_INTERVAL") != "" ||
			os.Getenv("SCANNER_FORCE_RESCAN") != "" ||
			os.Getenv("SCANNER_TIMEOUT_MINUTES") != "" ||
			os.Getenv("SCANNER_BULK_TIMEOUT_MINUTES") != "" ||
			os.Getenv("SCANNER_MEMORY_MB") != "" ||
			os.Getenv("SCANNER_PIDS_LIMIT") != "",
		DockerHostsSet: os.Getenv("DOCKER_HOSTS") != "",
		DokploySet:     os.Getenv("DOKPLOY_CONFIGS") != "",
		CoolifySet:     os.Getenv("COOLIFY_CONFIGS") != "",
		ReadOnlySet:    os.Getenv("READONLY_MODE") != "",
		AuthSet: os.Getenv("JWT_SECRET") != "" ||
			os.Getenv("ADMIN_USERNAME") != "" ||
			os.Getenv("ADMIN_PASSWORD") != "",
	}

	m := &Manager{
		filePath:    filePath,
		envSnapshot: envSnapshot,
		envConfig:   NewConfig(),
		envOIDC:     oidcFromEnv(),
	}
	m.fileConfig = m.loadFile()
	// Under env auth the file's old admin was ignored, and stays so: moving
	// it into the users would let a replaced login sign in again.
	if !envSnapshot.AuthSet && m.fileConfig.Auth != nil && migrateLegacyAdmin(m.fileConfig.Auth) {
		if err := m.persist(); err != nil {
			log.Printf("config: failed to persist admin user migration (will retry next start): %v", err)
		}
	}
	// Fold a legacy single WebhookURL into a webhook channel once, transparently,
	// so existing configs keep working with zero user action.
	if m.fileConfig.Alerts != nil && migrateAlertChannels(m.fileConfig.Alerts) {
		if err := m.persist(); err != nil {
			log.Printf("config: failed to persist alert channel migration (will retry next start): %v", err)
		}
	}
	m.merged, m.sources = m.merge()

	return m
}

// Config returns the current merged config (thread-safe).
func (m *Manager) Config() *Config {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.merged
}

// Sources returns the source tracking for each category.
func (m *Manager) Sources() ConfigSources {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.sources
}

// ConfigFilePath returns the path of the JSON config file. The path is fixed
// at construction and never changes, so no locking is needed.
func (m *Manager) ConfigFilePath() string {
	return m.filePath
}

// FileConfig returns the current file config (for reading stored secrets).
func (m *Manager) FileConfigSnapshot() FileConfig {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.fileConfig
}

// OnChange registers a callback invoked after any config update.
func (m *Manager) OnChange(fn func(*Config)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.onChange = append(m.onChange, fn)
}

// EnvDockerHostNames returns the set of Docker host names defined via env vars.
func (m *Manager) EnvDockerHostNames() map[string]bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	names := make(map[string]bool)
	if m.envSnapshot.DockerHostsSet {
		for _, h := range m.envConfig.DockerHosts {
			names[h.Name] = true
		}
	}
	return names
}

// EnvCoolifyHostNames returns the set of Coolify host names defined via env vars.
func (m *Manager) EnvCoolifyHostNames() map[string]bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	names := make(map[string]bool)
	if m.envSnapshot.CoolifySet {
		for _, h := range m.envConfig.CoolifyHosts {
			names[h.HostName] = true
		}
	}
	return names
}

// EnvDokployHostNames returns the set of Dokploy host names defined via env vars.
func (m *Manager) EnvDokployHostNames() map[string]bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	names := make(map[string]bool)
	if m.envSnapshot.DokploySet {
		for _, h := range m.envConfig.DokployHosts {
			names[h.HostName] = true
		}
	}
	return names
}

var ErrStaleRevision = errors.New("hosts changed since they were read; fetch settings again and retry")

// HostsRevision is a content hash of a merged host list. Clients echo it back
// on writes so a concurrent edit is rejected instead of silently overwritten.
// Hashing the merged list lets the settings handler derive it from the same
// Config it serves, so the list and revision in one response always agree.
func HostsRevision[T any](hosts []T) string {
	b, _ := json.Marshal(hosts)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:8])
}

// UpdateDockerHosts updates the file-defined Docker hosts.
// Rejects any host names that collide with env-defined hosts, and a non-empty
// ifRevision that no longer matches the stored list.
func (m *Manager) UpdateDockerHosts(hosts []DockerHost, ifRevision string) error {
	m.mu.Lock()

	if ifRevision != "" && ifRevision != HostsRevision(m.merged.DockerHosts) {
		m.mu.Unlock()
		return ErrStaleRevision
	}

	if m.envSnapshot.DockerHostsSet {
		envNames := make(map[string]bool)
		for _, h := range m.envConfig.DockerHosts {
			envNames[h.Name] = true
		}
		for _, h := range hosts {
			if envNames[h.Name] {
				m.mu.Unlock()
				return fmt.Errorf("%w: host %q is defined via environment variable and cannot be managed from the UI", ErrEnvironmentConfigured, h.Name)
			}
		}
	}

	oldDockerHosts := m.fileConfig.DockerHosts
	m.fileConfig.DockerHosts = hosts
	if err := m.persist(); err != nil {
		m.fileConfig.DockerHosts = oldDockerHosts
		m.mu.Unlock()
		return err
	}
	m.remerge() // unlocks m.mu before firing callbacks
	return nil
}

// UpdateCoolifyHosts updates the file-defined Coolify hosts.
// Rejects any host names that collide with env-defined hosts.
func (m *Manager) UpdateCoolifyHosts(hosts []CoolifyHostConfig, ifRevision string) error {
	if err := validateCoolifyHosts(hosts); err != nil {
		return fmt.Errorf("%w: %v", ErrInvalidCoolifyHost, err)
	}
	m.mu.Lock()

	if ifRevision != "" && ifRevision != HostsRevision(m.merged.CoolifyHosts) {
		m.mu.Unlock()
		return ErrStaleRevision
	}

	if m.envSnapshot.CoolifySet {
		envNames := make(map[string]bool)
		for _, h := range m.envConfig.CoolifyHosts {
			envNames[h.HostName] = true
		}
		for _, h := range hosts {
			if envNames[h.HostName] {
				m.mu.Unlock()
				return fmt.Errorf("%w: coolify host %q is defined via environment variable and cannot be managed from the UI", ErrEnvironmentConfigured, h.HostName)
			}
		}
	}

	oldCoolifyHosts := m.fileConfig.CoolifyHosts
	m.fileConfig.CoolifyHosts = hosts
	if err := m.persist(); err != nil {
		m.fileConfig.CoolifyHosts = oldCoolifyHosts
		m.mu.Unlock()
		return err
	}
	m.remerge() // unlocks m.mu before firing callbacks
	return nil
}

// UpdateDokployHosts updates the file-defined Dokploy hosts.
// Rejects any host names that collide with env-defined hosts.
func (m *Manager) UpdateDokployHosts(hosts []DokployHostConfig, ifRevision string) error {
	m.mu.Lock()

	if ifRevision != "" && ifRevision != HostsRevision(m.merged.DokployHosts) {
		m.mu.Unlock()
		return ErrStaleRevision
	}

	if m.envSnapshot.DokploySet {
		envNames := make(map[string]bool)
		for _, h := range m.envConfig.DokployHosts {
			envNames[h.HostName] = true
		}
		for _, h := range hosts {
			if envNames[h.HostName] {
				m.mu.Unlock()
				return fmt.Errorf("%w: dokploy host %q is defined via environment variable and cannot be managed from the UI", ErrEnvironmentConfigured, h.HostName)
			}
		}
	}

	oldDokployHosts := m.fileConfig.DokployHosts
	m.fileConfig.DokployHosts = hosts
	if err := m.persist(); err != nil {
		m.fileConfig.DokployHosts = oldDokployHosts
		m.mu.Unlock()
		return err
	}
	m.remerge() // unlocks m.mu before firing callbacks
	return nil
}

// UpdateReadOnly updates the read-only setting in the file config.
func (m *Manager) UpdateReadOnly(readOnly bool) error {
	m.mu.Lock()

	if m.envSnapshot.ReadOnlySet {
		m.mu.Unlock()
		return fmt.Errorf("%w: read-only mode is configured via environment variable and cannot be changed from the UI", ErrEnvironmentConfigured)
	}

	oldReadOnly := m.fileConfig.ReadOnly
	m.fileConfig.ReadOnly = &readOnly
	if err := m.persist(); err != nil {
		m.fileConfig.ReadOnly = oldReadOnly
		m.mu.Unlock()
		return err
	}
	m.remerge() // unlocks m.mu before firing callbacks
	return nil
}

// UpdateAuth applies a mutation function to the current file auth config atomically.
// The mutate function receives the current auth config (or a new empty one) and
// should return the modified config to persist, or an error to abort.
func (m *Manager) UpdateAuth(mutate func(current *FileAuthConfig) (*FileAuthConfig, error)) error {
	m.mu.Lock()

	if m.envSnapshot.AuthSet {
		m.mu.Unlock()
		return fmt.Errorf("%w: auth is configured via environment variables and cannot be changed from the UI", ErrEnvironmentConfigured)
	}
	return m.updateAuthLocked(mutate)
}

// updateAuthLocked is UpdateAuth without the env check. Callers must hold the
// write lock, which it releases.
func (m *Manager) updateAuthLocked(mutate func(current *FileAuthConfig) (*FileAuthConfig, error)) error {
	oldAuth := m.fileConfig.Auth
	// Clone to prevent mutate from modifying the live config in-place.
	current := &FileAuthConfig{}
	if oldAuth != nil {
		*current = *oldAuth
		current.Users = slices.Clone(oldAuth.Users)
	}

	updated, err := mutate(current)
	if err != nil {
		m.mu.Unlock()
		return err
	}
	// Under env auth the file's admin fields are ignored by every version,
	// so they are left as they are.
	if updated != nil && !m.envSnapshot.AuthSet {
		mirrorLegacyAdmin(updated)
	}

	m.fileConfig.Auth = updated
	if err := m.persist(); err != nil {
		m.fileConfig.Auth = oldAuth
		m.mu.Unlock()
		return err
	}
	m.remerge() // unlocks m.mu before firing callbacks
	return nil
}

// UpdateAPITokens applies a mutation function to the stored API tokens
// atomically. Tokens live only in the file config (never env), so no remerge
// is needed — readers access them through FileConfigSnapshot.
func (m *Manager) UpdateAPITokens(mutate func(current []APIToken) ([]APIToken, error)) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	// Clone to prevent mutate from modifying the live config in-place.
	current := make([]APIToken, len(m.fileConfig.APITokens))
	copy(current, m.fileConfig.APITokens)

	updated, err := mutate(current)
	if err != nil {
		return err
	}

	old := m.fileConfig.APITokens
	m.fileConfig.APITokens = updated
	if err := m.persist(); err != nil {
		m.fileConfig.APITokens = old
		return err
	}
	return nil
}

// merge produces the merged config and source tracking. Must be called with lock held.
func (m *Manager) merge() (*Config, ConfigSources) {
	cfg := &Config{}
	sources := ConfigSources{}

	// Docker hosts: env hosts + file hosts combined. Env hosts win on name collision.
	envDockerNames := make(map[string]bool)
	if m.envSnapshot.DockerHostsSet {
		for _, h := range m.envConfig.DockerHosts {
			cfg.DockerHosts = append(cfg.DockerHosts, h)
			envDockerNames[h.Name] = true
		}
	}
	for _, h := range m.fileConfig.DockerHosts {
		if !envDockerNames[h.Name] {
			cfg.DockerHosts = append(cfg.DockerHosts, h)
		}
	}
	if len(cfg.DockerHosts) == 0 {
		cfg.DockerHosts = []DockerHost{DefaultLocalHost()}
		sources.DockerHosts = SourceDefault
	} else if m.envSnapshot.DockerHostsSet && len(m.fileConfig.DockerHosts) > 0 {
		sources.DockerHosts = SourceMixed
	} else if m.envSnapshot.DockerHostsSet {
		sources.DockerHosts = SourceEnv
	} else {
		sources.DockerHosts = SourceFile
	}

	// Coolify hosts: same merge strategy.
	envCoolifyNames := make(map[string]bool)
	if m.envSnapshot.CoolifySet {
		for _, h := range m.envConfig.CoolifyHosts {
			cfg.CoolifyHosts = append(cfg.CoolifyHosts, h)
			envCoolifyNames[h.HostName] = true
		}
	}
	for _, h := range m.fileConfig.CoolifyHosts {
		if !envCoolifyNames[h.HostName] {
			cfg.CoolifyHosts = append(cfg.CoolifyHosts, h)
		}
	}
	if len(cfg.CoolifyHosts) == 0 {
		sources.CoolifyHosts = SourceDefault
	} else if m.envSnapshot.CoolifySet && len(m.fileConfig.CoolifyHosts) > 0 {
		sources.CoolifyHosts = SourceMixed
	} else if m.envSnapshot.CoolifySet {
		sources.CoolifyHosts = SourceEnv
	} else {
		sources.CoolifyHosts = SourceFile
	}

	// Dokploy hosts: same merge strategy.
	envDokployNames := make(map[string]bool)
	if m.envSnapshot.DokploySet {
		for _, h := range m.envConfig.DokployHosts {
			cfg.DokployHosts = append(cfg.DokployHosts, h)
			envDokployNames[h.HostName] = true
		}
	}
	for _, h := range m.fileConfig.DokployHosts {
		if !envDokployNames[h.HostName] {
			cfg.DokployHosts = append(cfg.DokployHosts, h)
		}
	}
	if len(cfg.DokployHosts) == 0 {
		sources.DokployHosts = SourceDefault
	} else if m.envSnapshot.DokploySet && len(m.fileConfig.DokployHosts) > 0 {
		sources.DokployHosts = SourceMixed
	} else if m.envSnapshot.DokploySet {
		sources.DokployHosts = SourceEnv
	} else {
		sources.DokployHosts = SourceFile
	}

	if m.envSnapshot.ReadOnlySet {
		cfg.ReadOnly = m.envConfig.ReadOnly
		sources.ReadOnly = SourceEnv
	} else if m.fileConfig.ReadOnly != nil {
		cfg.ReadOnly = *m.fileConfig.ReadOnly
		sources.ReadOnly = SourceFile
	} else {
		cfg.ReadOnly = false
		sources.ReadOnly = SourceDefault
	}

	// Auth — stored in file config, env handled by auth.NewService() directly.
	if m.envSnapshot.AuthSet {
		sources.Auth = SourceEnv
	} else if m.fileConfig.Auth != nil {
		sources.Auth = SourceFile
	} else {
		sources.Auth = SourceDefault
	}
	if m.envOIDC != nil {
		sources.OIDC = SourceEnv
	} else if m.fileConfig.Auth != nil && m.fileConfig.Auth.OIDC != nil {
		sources.OIDC = SourceFile
	} else {
		sources.OIDC = SourceDefault
	}

	cfg.Hostname = m.envConfig.Hostname
	cfg.Alerts = m.envConfig.Alerts
	cfg.Stats = m.envConfig.Stats
	cfg.Bot = m.envConfig.Bot
	if fc := m.fileConfig.Bot; fc != nil {
		if fc.Enabled != nil {
			cfg.Bot.Enabled = *fc.Enabled
		}
		if fc.Mode != "" {
			cfg.Bot.Mode = NormalizeBotMode(fc.Mode)
		}
		if fc.TelegramToken != "" {
			cfg.Bot.TelegramToken = fc.TelegramToken
		}
		if fc.AllowedChatID != "" {
			cfg.Bot.AllowedChatID = fc.AllowedChatID
		}
		if fc.Discord != nil {
			if fc.Discord.Enabled != nil {
				cfg.Bot.Discord.Enabled = *fc.Discord.Enabled
			}
			if fc.Discord.BotToken != "" {
				cfg.Bot.Discord.BotToken = fc.Discord.BotToken
			}
			if fc.Discord.ApplicationID != "" {
				cfg.Bot.Discord.ApplicationID = fc.Discord.ApplicationID
			}
			if fc.Discord.GuildID != "" {
				cfg.Bot.Discord.GuildID = fc.Discord.GuildID
			}
			if fc.Discord.AllowedChannelID != "" {
				cfg.Bot.Discord.AllowedChannelID = fc.Discord.AllowedChannelID
			}
		}
	}
	if cfg.Bot.TelegramToken == "" || cfg.Bot.AllowedChatID == "" {
		cfg.Bot.Enabled = false
	}
	if cfg.Bot.Discord.BotToken == "" || cfg.Bot.Discord.ApplicationID == "" || cfg.Bot.Discord.AllowedChannelID == "" {
		cfg.Bot.Discord.Enabled = false
	}
	if m.envSnapshot.BotSet && m.fileConfig.Bot != nil {
		sources.Bot = SourceMixed
	} else if m.envSnapshot.BotSet {
		sources.Bot = SourceEnv
	} else if m.fileConfig.Bot != nil {
		sources.Bot = SourceFile
	} else {
		sources.Bot = SourceDefault
	}

	// Scanner: start with env config, override with file config where set
	cfg.Scanner = m.envConfig.Scanner
	if fc := m.fileConfig.Scanner; fc != nil {
		if fc.GrypeImage != "" {
			cfg.Scanner.GrypeImage = fc.GrypeImage
		}
		if fc.TrivyImage != "" {
			cfg.Scanner.TrivyImage = fc.TrivyImage
		}
		if fc.SyftImage != "" {
			cfg.Scanner.SyftImage = fc.SyftImage
		}
		if fc.DefaultScanner != "" {
			cfg.Scanner.DefaultScanner = fc.DefaultScanner
		}
		if fc.GrypeArgs != "" {
			cfg.Scanner.GrypeArgs = fc.GrypeArgs
		}
		if fc.TrivyArgs != "" {
			cfg.Scanner.TrivyArgs = fc.TrivyArgs
		}
		if fc.Notifications != nil {
			if fc.Notifications.DiscordWebhookURL != "" {
				cfg.Scanner.DiscordWebhookURL = fc.Notifications.DiscordWebhookURL
			}
			if fc.Notifications.SlackWebhookURL != "" {
				cfg.Scanner.SlackWebhookURL = fc.Notifications.SlackWebhookURL
			}
			if fc.Notifications.OnScanComplete != nil {
				cfg.Scanner.NotifyOnComplete = *fc.Notifications.OnScanComplete
			}
			if fc.Notifications.OnBulkComplete != nil {
				cfg.Scanner.NotifyOnBulk = *fc.Notifications.OnBulkComplete
			}
			if fc.Notifications.MinSeverity != "" {
				cfg.Scanner.NotifyMinSeverity = fc.Notifications.MinSeverity
			}
		}
		if fc.ScanTimeoutMinutes != nil && *fc.ScanTimeoutMinutes > 0 {
			cfg.Scanner.ScanTimeoutMinutes = *fc.ScanTimeoutMinutes
		}
		if fc.BulkTimeoutMinutes != nil && *fc.BulkTimeoutMinutes > 0 {
			cfg.Scanner.BulkTimeoutMinutes = *fc.BulkTimeoutMinutes
		}
		if fc.ScannerMemoryMB != nil && *fc.ScannerMemoryMB > 0 {
			cfg.Scanner.ScannerMemoryMB = *fc.ScannerMemoryMB
		}
		if fc.ScannerPidsLimit != nil && *fc.ScannerPidsLimit > 0 {
			cfg.Scanner.ScannerPidsLimit = *fc.ScannerPidsLimit
		}
	}

	return cfg, sources
}

// remerge re-merges config then unlocks the mutex before firing callbacks.
// Callers must hold the write lock. The lock is released by this function;
// callers must NOT use defer m.mu.Unlock().
// Uses a generation counter to drop stale callbacks when a newer update
// has already been applied.
func (m *Manager) remerge() {
	m.generation++
	gen := m.generation
	m.merged, m.sources = m.merge()
	cfg := m.merged
	cbs := make([]func(*Config), len(m.onChange))
	copy(cbs, m.onChange)
	m.mu.Unlock()
	for _, fn := range cbs {
		m.mu.RLock()
		stale := m.generation != gen
		m.mu.RUnlock()
		if stale {
			return
		}
		fn(cfg)
	}
}

// loadFile reads the config file from disk. Returns empty FileConfig if file
// doesn't exist. Fatals on read errors or invalid JSON to prevent silently
// dropping file-based settings (including auth).
func (m *Manager) loadFile() FileConfig {
	data, err := os.ReadFile(m.filePath)
	if err != nil {
		if os.IsNotExist(err) {
			return FileConfig{}
		}
		log.Fatalf("Failed to read config file %s: %v", m.filePath, err)
	}

	var fc FileConfig
	if err := json.Unmarshal(data, &fc); err != nil {
		log.Fatalf("Failed to parse config file %s: %v\nIf the file is corrupted, delete it and restart.", m.filePath, err)
	}
	return fc
}

// persist writes the file config to disk atomically. Must be called with lock held.
func (m *Manager) persist() error {
	data, err := json.MarshalIndent(m.fileConfig, "", "  ")
	if err != nil {
		return fmt.Errorf("failed to marshal config: %w", err)
	}

	dir := filepath.Dir(m.filePath)
	if err := os.MkdirAll(dir, 0750); err != nil {
		return fmt.Errorf("failed to create config directory %s: %w", dir, err)
	}

	// Write to temp file then rename for atomic update.
	tmp := m.filePath + ".tmp"
	if err := os.WriteFile(tmp, data, 0600); err != nil {
		os.Remove(tmp)
		return fmt.Errorf("failed to write temp config file: %w", err)
	}
	if err := os.Rename(tmp, m.filePath); err != nil {
		os.Remove(tmp)
		return fmt.Errorf("failed to rename config file: %w", err)
	}
	return nil
}
