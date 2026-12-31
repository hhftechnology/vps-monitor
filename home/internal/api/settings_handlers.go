package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/hhftechnology/vps-monitor/internal/auth"
	"github.com/hhftechnology/vps-monitor/internal/bot"
	"github.com/hhftechnology/vps-monitor/internal/config"
	"github.com/hhftechnology/vps-monitor/internal/coolify"
	"github.com/hhftechnology/vps-monitor/internal/docker"
)

const secretMask = "••••••••"

var hostNameRegex = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]*$`)

// GetSettings returns the current configuration with source tracking and masked secrets.
func (ar *APIRouter) GetSettings(w http.ResponseWriter, r *http.Request) {
	sources := ar.manager.Sources()
	cfg := ar.registry.Config()
	fc := ar.manager.FileConfigSnapshot()

	envDockerNames := ar.manager.EnvDockerHostNames()
	dockerHosts := make([]map[string]any, 0, len(cfg.DockerHosts))
	for _, h := range cfg.DockerHosts {
		source := config.SourceFile
		if envDockerNames[h.Name] {
			source = config.SourceEnv
		}
		dockerHosts = append(dockerHosts, map[string]any{
			"name":   h.Name,
			"host":   h.Host,
			"source": source,
		})
	}

	envCoolifyNames := ar.manager.EnvCoolifyHostNames()
	coolifyHosts := make([]map[string]any, 0, len(cfg.CoolifyHosts))
	for _, ch := range cfg.CoolifyHosts {
		source := config.SourceFile
		if envCoolifyNames[ch.HostName] {
			source = config.SourceEnv
		}
		coolifyHosts = append(coolifyHosts, map[string]any{
			"hostName": ch.HostName,
			"apiURL":   ch.APIURL,
			"apiToken": secretMask,
			"source":   source,
		})
	}

	envDokployNames := ar.manager.EnvDokployHostNames()
	dokployHosts := make([]map[string]any, 0, len(cfg.DokployHosts))
	for _, ch := range cfg.DokployHosts {
		source := config.SourceFile
		if envDokployNames[ch.HostName] {
			source = config.SourceEnv
		}
		dokployHosts = append(dokployHosts, map[string]any{
			"hostName": ch.HostName,
			"apiURL":   ch.APIURL,
			"apiToken": secretMask,
			"serverId": ch.ServerID,
			"source":   source,
		})
	}

	authResp := map[string]any{
		"source":  sources.Auth,
		"enabled": false,
	}
	if sources.Auth == config.SourceEnv {
		svc := ar.registry.Auth()
		authResp["enabled"] = svc != nil
	} else if fc.Auth != nil {
		authResp["enabled"] = fc.Auth.Enabled
	}
	authResp["passwordConfigured"] = sources.Auth == config.SourceEnv || (fc.Auth != nil && fc.Auth.AdminPasswordHash != "")
	if sources.Auth != config.SourceEnv && fc.Auth != nil {
		authResp["adminUsername"] = fc.Auth.AdminUsername
	}
	authResp["oidc"] = oidcSettings(ar.manager.OIDC(), sources.OIDC)

	// Log storage: each cap is overridden independently, so each carries its
	// own source rather than one for the section.
	logStore := ar.manager.LogStore()
	logStoreSources := ar.manager.LogStoreSources()
	discordToken := ""
	if cfg.Bot.Discord.BotToken != "" {
		discordToken = secretMask
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"dockerHosts": map[string]any{
			"source":   sources.DockerHosts,
			"hosts":    dockerHosts,
			"revision": config.HostsRevision(cfg.DockerHosts),
		},
		"logStore": map[string]any{
			"enabled":              logStore.Enabled,
			"enabledSource":        logStoreSources.Enabled,
			"perContainerMB":       logStore.PerContainerMB,
			"perContainerMBSource": logStoreSources.PerContainerMB,
			"totalMB":              logStore.TotalMB,
			"totalMBSource":        logStoreSources.TotalMB,
			"removedDays":          logStore.RemovedDays,
			"removedDaysSource":    logStoreSources.RemovedDays,
		},
		"coolifyHosts": map[string]any{
			"source":   sources.CoolifyHosts,
			"hosts":    coolifyHosts,
			"revision": config.HostsRevision(cfg.CoolifyHosts),
		},
		"dokployHosts": map[string]any{
			"source":   sources.DokployHosts,
			"hosts":    dokployHosts,
			"revision": config.HostsRevision(cfg.DokployHosts),
		},
		"readOnly": map[string]any{
			"source": sources.ReadOnly,
			"value":  cfg.ReadOnly,
		},
		"auth": authResp,
		"bot": map[string]any{
			"source":                  sources.Bot,
			"enabled":                 cfg.Bot.Enabled,
			"mode":                    cfg.Bot.Mode,
			"telegramTokenConfigured": cfg.Bot.TelegramToken != "",
			"allowedChatId":           cfg.Bot.AllowedChatID,
			"relayPath":               "/api/v1/bot/relay/command",
			"relayUsesAuth":           true,
			"discord": map[string]any{
				"enabled":          cfg.Bot.Discord.Enabled,
				"botToken":         discordToken,
				"applicationId":    cfg.Bot.Discord.ApplicationID,
				"guildId":          cfg.Bot.Discord.GuildID,
				"allowedChannelId": cfg.Bot.Discord.AllowedChannelID,
			},
		},
	})
}

// UpdateDockerHosts handles PUT /api/v1/settings/docker-hosts.
func (ar *APIRouter) UpdateDockerHosts(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Hosts    []config.DockerHost `json:"hosts"`
		Revision string              `json:"revision"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	// Reject empty list only if there are no env-defined hosts to fall back on.
	if len(req.Hosts) == 0 && len(ar.manager.EnvDockerHostNames()) == 0 {
		http.Error(w, "at least one Docker host is required", http.StatusBadRequest)
		return
	}

	seen := make(map[string]bool)
	for _, h := range req.Hosts {
		if !hostNameRegex.MatchString(h.Name) {
			http.Error(w, fmt.Sprintf("invalid host name: %q", h.Name), http.StatusBadRequest)
			return
		}
		if !isValidDockerHostURL(h.Host) {
			http.Error(w, fmt.Sprintf("invalid host URL: %q (must be a valid unix://, ssh://, or tcp:// URL)", h.Host), http.StatusBadRequest)
			return
		}
		if seen[h.Name] {
			http.Error(w, fmt.Sprintf("duplicate host name: %q", h.Name), http.StatusBadRequest)
			return
		}
		seen[h.Name] = true
	}

	if err := ar.manager.UpdateDockerHosts(req.Hosts, req.Revision); err != nil {
		http.Error(w, err.Error(), settingsErrorStatus(err))
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{"message": "Docker hosts updated"})
}

// UpdateCoolifyHosts handles PUT /api/v1/settings/coolify-hosts.
func (ar *APIRouter) UpdateCoolifyHosts(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Hosts []struct {
			HostName string `json:"hostName"`
			APIURL   string `json:"apiURL"`
			APIToken string `json:"apiToken"`
		} `json:"hosts"`
		Revision string `json:"revision"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	// Resolve masked tokens from existing file config.
	existing := ar.manager.FileConfigSnapshot()
	existingMap := make(map[string]config.CoolifyHostConfig)
	for _, ch := range existing.CoolifyHosts {
		existingMap[ch.HostName] = ch
	}

	hosts := make([]config.CoolifyHostConfig, 0, len(req.Hosts))
	seen := make(map[string]bool)
	for _, h := range req.Hosts {
		if h.HostName == "" || h.APIURL == "" || h.APIToken == "" {
			http.Error(w, "hostName, apiURL, and apiToken are required for each entry", http.StatusBadRequest)
			return
		}
		if !hostNameRegex.MatchString(h.HostName) {
			http.Error(w, fmt.Sprintf("invalid host name: %q", h.HostName), http.StatusBadRequest)
			return
		}
		if !isValidCoolifyURL(h.APIURL) {
			http.Error(w, fmt.Sprintf("invalid API URL: %q (must start with http:// or https://)", h.APIURL), http.StatusBadRequest)
			return
		}
		if seen[h.HostName] {
			http.Error(w, fmt.Sprintf("duplicate host name: %q", h.HostName), http.StatusBadRequest)
			return
		}
		seen[h.HostName] = true

		token := h.APIToken
		if token == secretMask {
			if stored, ok := existingMap[h.HostName]; ok && strings.TrimRight(h.APIURL, "/") == strings.TrimRight(stored.APIURL, "/") {
				token = stored.APIToken
			} else {
				http.Error(w, fmt.Sprintf("no existing token for host %q; provide the actual token", h.HostName), http.StatusBadRequest)
				return
			}
		}

		hosts = append(hosts, config.CoolifyHostConfig{
			HostName: h.HostName,
			APIURL:   strings.TrimRight(h.APIURL, "/"),
			APIToken: token,
		})
	}

	if err := ar.manager.UpdateCoolifyHosts(hosts, req.Revision); err != nil {
		http.Error(w, err.Error(), settingsErrorStatus(err))
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{"message": "Coolify hosts updated"})
}

// UpdateReadOnly handles PUT /api/v1/settings/read-only.
func (ar *APIRouter) UpdateReadOnly(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Value bool `json:"value"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	if err := ar.manager.UpdateReadOnly(req.Value); err != nil {
		http.Error(w, err.Error(), settingsErrorStatus(err))
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{"message": "Read-only mode updated"})
}

// maxLogStoreMB bounds a retention cap at 1 TiB — far past any sensible SQLite
// log database, but enough to keep a typo from requesting a petabyte.
const maxLogStoreMB = 1024 * 1024

// maxLogStoreRemovedDays bounds the removed-container window at ten years.
const maxLogStoreRemovedDays = 3650

// UpdateLogStorage handles PUT /api/v1/settings/log-storage. Every field is
// optional; only the ones provided change. The janitor re-reads the caps on
// each pass, so a new cap takes effect without a restart.
func (ar *APIRouter) UpdateLogStorage(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Enabled        *bool `json:"enabled"`
		PerContainerMB *int  `json:"perContainerMB"`
		TotalMB        *int  `json:"totalMB"`
		RemovedDays    *int  `json:"removedDays"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	// A value pinned by an environment variable cannot be changed from the UI,
	// the same rule the other env-sourced settings follow.
	sources := ar.manager.LogStoreSources()
	pinned := []struct {
		provided bool
		source   config.Source
		message  string
	}{
		{req.Enabled != nil, sources.Enabled, "enabled is set via the LOG_STORE_ENABLED environment variable and cannot be changed from the UI"},
		{req.PerContainerMB != nil, sources.PerContainerMB, "perContainerMB is set via the LOG_STORE_PER_CONTAINER_MB environment variable and cannot be changed from the UI"},
		{req.TotalMB != nil, sources.TotalMB, "totalMB is set via the LOG_STORE_TOTAL_MB environment variable and cannot be changed from the UI"},
		{req.RemovedDays != nil, sources.RemovedDays, "removedDays is set via the LOG_STORE_REMOVED_DAYS environment variable and cannot be changed from the UI"},
	}
	for _, f := range pinned {
		if f.provided && f.source == config.SourceEnv {
			http.Error(w, f.message, http.StatusConflict)
			return
		}
	}

	// Validate the caps the store would end up with: changing one cap still has
	// to stay consistent with the other one's current value.
	effective := ar.manager.LogStore()
	if req.PerContainerMB != nil {
		effective.PerContainerMB = *req.PerContainerMB
	}
	if req.TotalMB != nil {
		effective.TotalMB = *req.TotalMB
	}
	if req.RemovedDays != nil {
		effective.RemovedDays = *req.RemovedDays
	}
	if err := validateLogStoreCaps(effective); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	err := ar.manager.UpdateLogStore(func(current config.LogStoreConfig) (config.LogStoreConfig, error) {
		if req.Enabled != nil {
			current.Enabled = req.Enabled
		}
		if req.PerContainerMB != nil {
			current.PerContainerMB = req.PerContainerMB
		}
		if req.TotalMB != nil {
			current.TotalMB = req.TotalMB
		}
		if req.RemovedDays != nil {
			current.RemovedDays = req.RemovedDays
		}
		return current, nil
	})
	if err != nil {
		http.Error(w, err.Error(), settingsErrorStatus(err))
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{"message": "log storage settings updated"})
}

// validateLogStoreCaps rejects caps that make retention nonsense: a non-positive
// cap would evict the whole store on the next janitor pass, and a per-container
// cap above the total cap can never be reached.
func validateLogStoreCaps(cfg config.ResolvedLogStoreConfig) error {
	if cfg.PerContainerMB < 1 || cfg.PerContainerMB > maxLogStoreMB {
		return fmt.Errorf("perContainerMB must be between 1 and %d", maxLogStoreMB)
	}
	if cfg.TotalMB < 1 || cfg.TotalMB > maxLogStoreMB {
		return fmt.Errorf("totalMB must be between 1 and %d", maxLogStoreMB)
	}
	if cfg.PerContainerMB > cfg.TotalMB {
		return fmt.Errorf("perContainerMB (%d) cannot exceed totalMB (%d)", cfg.PerContainerMB, cfg.TotalMB)
	}
	if cfg.RemovedDays < 0 || cfg.RemovedDays > maxLogStoreRemovedDays {
		return fmt.Errorf("removedDays must be between 0 and %d", maxLogStoreRemovedDays)
	}
	return nil
}

// UpdateAuth handles PUT /api/v1/settings/auth, which turns auth on or off.
// With adminUsername and newPassword, turning it on also makes that user an
// admin with that password, creating it if needed: that is how the first
// admin is set up. Other users are managed under /settings/users.
func (ar *APIRouter) UpdateAuth(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Enabled       bool   `json:"enabled"`
		AdminUsername string `json:"adminUsername"`
		NewPassword   string `json:"newPassword,omitempty"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	var hash string
	if req.Enabled && req.NewPassword != "" {
		if !usernameRegex.MatchString(req.AdminUsername) {
			http.Error(w, "adminUsername must be 1-64 letters, digits, or . _ @ -, starting with a letter or digit", http.StatusBadRequest)
			return
		}
		if err := validatePassword(req.NewPassword); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		// New passwords are stored as bcrypt hashes. Existing SHA256 hashes
		// keep working (ValidateCredentials detects the format by prefix)
		// until the password is next changed.
		var err error
		if hash, err = auth.HashPassword(req.NewPassword); err != nil {
			http.Error(w, "failed to hash password", http.StatusInternalServerError)
			return
		}
	}

	err := ar.manager.UpdateAuth(func(authCfg *config.FileAuthConfig) (*config.FileAuthConfig, error) {
		authCfg.Enabled = req.Enabled
		if !req.Enabled {
			return authCfg, nil
		}

		if authCfg.JWTSecret == "" {
			secret, err := auth.GenerateRandomHex(32)
			if err != nil {
				return nil, fmt.Errorf("failed to generate JWT secret")
			}
			authCfg.JWTSecret = secret
		}

		// Older clients sent a new adminUsername alone to rename the admin.
		// Renaming is gone, so refuse rather than appear to have done it.
		if hash == "" && req.AdminUsername != "" &&
			!slices.ContainsFunc(authCfg.Users, func(u config.User) bool { return u.Username == req.AdminUsername }) {
			return nil, errAdminPasswordRequired
		}

		if hash != "" {
			admin := config.User{Username: req.AdminUsername, PasswordHash: hash, Role: auth.RoleAdmin}
			if i := slices.IndexFunc(authCfg.Users, func(u config.User) bool { return u.Username == req.AdminUsername }); i >= 0 {
				admin.CreatedAt = authCfg.Users[i].CreatedAt
				authCfg.Users[i] = admin
			} else {
				admin.CreatedAt = time.Now().UTC().Format(time.RFC3339)
				authCfg.Users = append(authCfg.Users, admin)
			}
		}

		if !slices.ContainsFunc(authCfg.Users, func(u config.User) bool { return u.Role == auth.RoleAdmin }) {
			return nil, errFirstAdminRequired
		}
		return authCfg, nil
	})

	if err != nil {
		http.Error(w, err.Error(), userErrorStatus(err))
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{"message": "Auth settings updated"})
}

// TestDockerHost handles POST /api/v1/settings/test/docker-host.
func (ar *APIRouter) TestDockerHost(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name string `json:"name"`
		Host string `json:"host"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	if req.Host == "" {
		http.Error(w, "host is required", http.StatusBadRequest)
		return
	}

	if !isValidDockerHostURL(req.Host) {
		http.Error(w, "invalid host URL (must be a valid unix://, ssh://, or tcp:// URL)", http.StatusBadRequest)
		return
	}

	tempClient, err := docker.NewMultiHostClient([]config.DockerHost{
		{Name: "test", Host: req.Host},
	})
	if err != nil {
		WriteJsonResponse(w, http.StatusOK, map[string]any{
			"success": false,
			"message": fmt.Sprintf("Failed to create client: %v", err),
		})
		return
	}
	defer tempClient.Close()

	cl, err := tempClient.GetClient("test")
	if err != nil {
		WriteJsonResponse(w, http.StatusOK, map[string]any{
			"success": false,
			"message": fmt.Sprintf("Internal error: %v", err),
		})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()

	ping, err := cl.Ping(ctx)
	if err != nil {
		WriteJsonResponse(w, http.StatusOK, map[string]any{
			"success": false,
			"message": fmt.Sprintf("Connection failed: %v", err),
		})
		return
	}

	response := map[string]any{
		"success":       true,
		"message":       "Connection successful",
		"dockerVersion": ping.APIVersion,
	}
	// Identify the engine (Docker or Podman) so the UI can say what it
	// actually connected to. Best-effort: the connection test already passed.
	if engine, version, err := tempClient.EngineInfo(ctx, "test"); err == nil {
		response["engine"] = engine
		response["engineVersion"] = version
	}

	WriteJsonResponse(w, http.StatusOK, response)
}

// TestCoolifyHost handles POST /api/v1/settings/test/coolify-host.
func (ar *APIRouter) TestCoolifyHost(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName string `json:"hostName"`
		APIURL   string `json:"apiURL"`
		APIToken string `json:"apiToken"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	if req.APIURL == "" || req.APIToken == "" {
		http.Error(w, "apiURL and apiToken are required", http.StatusBadRequest)
		return
	}

	if config.ValidateCoolifyAPIURL(req.APIURL) != nil {
		http.Error(w, "invalid or disallowed Coolify API URL", http.StatusBadRequest)
		return
	}

	// Resolve masked token.
	token := req.APIToken
	if token == secretMask {
		fc := ar.manager.FileConfigSnapshot()
		for _, ch := range fc.CoolifyHosts {
			if ch.HostName == req.HostName && strings.TrimRight(ch.APIURL, "/") == strings.TrimRight(req.APIURL, "/") {
				token = ch.APIToken
				break
			}
		}
		if token == secretMask {
			http.Error(w, "no stored token found; provide the actual token", http.StatusBadRequest)
			return
		}
	}

	client := coolify.NewSingleClient(strings.TrimRight(req.APIURL, "/"), token)
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()

	if err := client.TestConnection(ctx); err != nil {
		log.Printf("Coolify test connection failed: %v", err)
		WriteJsonResponse(w, http.StatusOK, map[string]any{
			"success": false,
			"message": fmt.Sprintf("Connection failed: %v", err),
		})
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"success": true,
		"message": "Connection successful",
	})
}

// settingsErrorStatus maps manager errors to appropriate HTTP status codes.
// Env-override errors are 409 Conflict, everything else is 500.
func settingsErrorStatus(err error) int {
	if errors.Is(err, config.ErrInvalidCoolifyHost) {
		return http.StatusBadRequest
	}
	if errors.Is(err, config.ErrEnvironmentConfigured) || errors.Is(err, config.ErrStaleRevision) || strings.Contains(err.Error(), "environment variable") {
		return http.StatusConflict
	}
	return http.StatusInternalServerError
}

func isValidDockerHostURL(host string) bool {
	u, err := url.Parse(host)
	if err != nil {
		return false
	}
	switch u.Scheme {
	case "unix":
		return u.Path != "" || u.Opaque != ""
	case "ssh", "tcp":
		return u.Host != ""
	default:
		return false
	}
}

func isValidCoolifyURL(raw string) bool {
	return strings.HasPrefix(raw, "https://") || strings.HasPrefix(raw, "http://")
}

func (ar *APIRouter) UpdateBot(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Enabled       bool   `json:"enabled"`
		Mode          string `json:"mode"`
		TelegramToken string `json:"telegramToken"`
		AllowedChatID string `json:"allowedChatId"`
		Discord       *struct {
			Enabled          bool   `json:"enabled"`
			BotToken         string `json:"botToken"`
			ApplicationID    string `json:"applicationId"`
			GuildID          string `json:"guildId"`
			AllowedChannelID string `json:"allowedChannelId"`
		} `json:"discord,omitempty"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	token := strings.TrimSpace(req.TelegramToken)
	chatID := strings.TrimSpace(req.AllowedChatID)
	mode := config.BotModePolling
	if req.Mode != "" {
		mode = config.NormalizeBotMode(req.Mode)
	}

	if token == secretMask {
		fc := ar.manager.FileConfigSnapshot()
		if fc.Bot == nil || fc.Bot.TelegramToken == "" {
			http.Error(w, "no stored telegram token found; provide the actual token", http.StatusBadRequest)
			return
		}
		token = fc.Bot.TelegramToken
	}

	if req.Enabled && (token == "" || chatID == "") {
		http.Error(w, "telegramToken and allowedChatId are required when enabling bot", http.StatusBadRequest)
		return
	}
	if req.Enabled && mode == config.BotModeJWTRelay {
		authSvc := ar.registry.Auth()
		if authSvc == nil {
			http.Error(w, "auth must be enabled before using jwt-relay bot mode", http.StatusConflict)
			return
		}
	}

	fc := ar.manager.FileConfigSnapshot()
	nextBot := &config.FileBotConfig{
		Enabled:       &req.Enabled,
		Mode:          mode,
		TelegramToken: token,
		AllowedChatID: chatID,
	}
	if fc.Bot != nil && fc.Bot.Discord != nil {
		existingDiscord := *fc.Bot.Discord
		nextBot.Discord = &existingDiscord
	}

	if req.Discord != nil {
		discordToken := strings.TrimSpace(req.Discord.BotToken)
		if discordToken == secretMask {
			if fc.Bot != nil && fc.Bot.Discord != nil && fc.Bot.Discord.BotToken != "" {
				discordToken = fc.Bot.Discord.BotToken
			} else {
				http.Error(w, "no stored discord token found; provide the actual token", http.StatusBadRequest)
				return
			}
		}

		applicationID := strings.TrimSpace(req.Discord.ApplicationID)
		guildID := strings.TrimSpace(req.Discord.GuildID)
		channelID := strings.TrimSpace(req.Discord.AllowedChannelID)
		if req.Discord.Enabled && (discordToken == "" || applicationID == "" || channelID == "") {
			http.Error(w, "discord botToken, applicationId, and allowedChannelId are required when enabling Discord bot", http.StatusBadRequest)
			return
		}

		nextBot.Discord = &config.FileDiscordBotConfig{
			Enabled:          &req.Discord.Enabled,
			BotToken:         discordToken,
			ApplicationID:    applicationID,
			GuildID:          guildID,
			AllowedChannelID: channelID,
		}
	}

	err := ar.manager.UpdateBotConfig(nextBot)
	if err != nil {
		http.Error(w, err.Error(), settingsErrorStatus(err))
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{"message": "Bot settings updated"})
}

func (ar *APIRouter) TestBot(w http.ResponseWriter, r *http.Request) {
	var req struct {
		TelegramToken string `json:"telegramToken"`
		AllowedChatID string `json:"allowedChatId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	token := strings.TrimSpace(req.TelegramToken)
	if token == secretMask {
		fc := ar.manager.FileConfigSnapshot()
		if fc.Bot == nil || fc.Bot.TelegramToken == "" {
			http.Error(w, "no stored telegram token found; provide the actual token", http.StatusBadRequest)
			return
		}
		token = fc.Bot.TelegramToken
	}

	svc := bot.NewService(ar.registry, ar.registry.Config().Bot)
	if err := svc.SendTestMessage(r.Context(), token, strings.TrimSpace(req.AllowedChatID)); err != nil {
		WriteJsonResponse(w, http.StatusOK, map[string]any{
			"success": false,
			"message": err.Error(),
		})
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"success": true,
		"message": "Test message sent",
	})
}

func (ar *APIRouter) TestDiscordBot(w http.ResponseWriter, r *http.Request) {
	var req struct {
		BotToken         string `json:"botToken"`
		AllowedChannelID string `json:"allowedChannelId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	token := strings.TrimSpace(req.BotToken)
	if token == secretMask {
		fc := ar.manager.FileConfigSnapshot()
		if fc.Bot != nil && fc.Bot.Discord != nil && fc.Bot.Discord.BotToken != "" {
			token = fc.Bot.Discord.BotToken
		} else {
			http.Error(w, "no stored discord token found; provide the actual token", http.StatusBadRequest)
			return
		}
	}

	svc := bot.NewService(ar.registry, ar.registry.Config().Bot)
	if err := svc.SendDiscordTestMessage(r.Context(), token, strings.TrimSpace(req.AllowedChannelID)); err != nil {
		WriteJsonResponse(w, http.StatusOK, map[string]any{
			"success": false,
			"message": err.Error(),
		})
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"success": true,
		"message": "Discord test message sent",
	})
}
