package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/hhftechnology/vps-monitor/internal/config"

	"github.com/hhftechnology/vps-monitor/internal/services"
)

func TestSettingsErrorStatusEnvironmentConfigured(t *testing.T) {
	err := fmt.Errorf("update rejected: %w", config.ErrEnvironmentConfigured)
	if got := settingsErrorStatus(err); got != http.StatusConflict {
		t.Fatalf("expected %d, got %d", http.StatusConflict, got)
	}
}

func TestSettingsErrorStatusDefault(t *testing.T) {
	if got := settingsErrorStatus(errors.New("boom")); got != http.StatusInternalServerError {
		t.Fatalf("expected %d, got %d", http.StatusInternalServerError, got)
	}
}

func TestManagedEnvironmentSync(t *testing.T) {
	for _, tc := range []struct {
		name           string
		labels         map[string]string
		connected      bool
		upstreamStatus int
		wantStatus     int
		wantWrites     int
	}{
		{"database", coolifyLabels("database"), true, 200, 409, 0},
		{"missing client", coolifyLabels("application"), false, 200, 409, 0},
		{"missing resource", map[string]string{"coolify.managed": "true", "coolify.type": "application"}, true, 200, 409, 0},
		{"upstream failure", coolifyLabels("application"), true, 500, 502, 1},
		{"application", coolifyLabels("application"), true, 200, 200, 1},
		{"service", coolifyLabels("service"), true, 200, 200, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var writes atomic.Int32
			router, mutations := envTestRouter(t, tc.labels, func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodGet {
					_, _ = w.Write([]byte("[]"))
					return
				}
				writes.Add(1)
				w.WriteHeader(tc.upstreamStatus)
				_, _ = w.Write([]byte("{}"))
			}, tc.connected)
			rec := envRequest(router, http.MethodPut, "", `{"changes":[{"key":"KEY","value":"VALUE"}]}`)
			if rec.Code != tc.wantStatus || int(writes.Load()) != tc.wantWrites || *mutations != 0 {
				t.Fatalf("status %d, writes %d, runtime mutations %d, response %s", rec.Code, writes.Load(), *mutations, rec.Body.String())
			}
		})
	}
}
func TestSettingsErrorStatusDirectErrEnvironmentConfigured(t *testing.T) {
	if got := settingsErrorStatus(config.ErrEnvironmentConfigured); got != http.StatusConflict {
		t.Fatalf("expected %d for direct ErrEnvironmentConfigured, got %d", http.StatusConflict, got)
	}
}

func TestUpdateBotRejectsIncompleteDiscordConfig(t *testing.T) {
	manager := newTestSettingsManager(t)
	router := &APIRouter{
		manager:  manager,
		registry: services.NewRegistry(nil, nil, nil, manager.Config()),
	}

	req := httptest.NewRequest(http.MethodPut, "/api/v1/settings/bot", strings.NewReader(`{
		"enabled": false,
		"mode": "polling",
		"telegramToken": "",
		"allowedChatId": "",
		"discord": {
			"enabled": true,
			"botToken": "discord-token",
			"applicationId": "app-1",
			"allowedChannelId": ""
		}
	}`))
	rec := httptest.NewRecorder()

	router.UpdateBot(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected %d, got %d: %s", http.StatusBadRequest, rec.Code, rec.Body.String())
	}
}

func TestUpdateBotPreservesMaskedDiscordToken(t *testing.T) {
	manager := newTestSettingsManager(t)
	router := &APIRouter{
		manager:  manager,
		registry: services.NewRegistry(nil, nil, nil, manager.Config()),
	}

	req := httptest.NewRequest(http.MethodPut, "/api/v1/settings/bot", strings.NewReader(`{
		"enabled": false,
		"mode": "polling",
		"telegramToken": "",
		"allowedChatId": "",
		"discord": {
			"enabled": true,
			"botToken": "discord-token",
			"applicationId": "app-1",
			"guildId": "guild-1",
			"allowedChannelId": "channel-1"
		}
	}`))
	rec := httptest.NewRecorder()
	router.UpdateBot(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected initial update to succeed, got %d: %s", rec.Code, rec.Body.String())
	}

	router.registry.UpdateConfig(manager.Config())
	req = httptest.NewRequest(http.MethodPut, "/api/v1/settings/bot", strings.NewReader(`{
		"enabled": false,
		"mode": "polling",
		"telegramToken": "",
		"allowedChatId": "",
		"discord": {
			"enabled": true,
			"botToken": "••••••••",
			"applicationId": "app-2",
			"guildId": "",
			"allowedChannelId": "channel-2"
		}
	}`))
	rec = httptest.NewRecorder()
	router.UpdateBot(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected masked update to succeed, got %d: %s", rec.Code, rec.Body.String())
	}

	got := manager.Config().Bot.Discord
	if got.BotToken != "discord-token" {
		t.Fatalf("expected masked update to preserve token, got %q", got.BotToken)
	}
	if got.ApplicationID != "app-2" || got.AllowedChannelID != "channel-2" || got.GuildID != "" {
		t.Fatalf("unexpected discord config after masked update: %+v", got)
	}
}

func TestGetSettingsMasksDiscordToken(t *testing.T) {
	manager := newTestSettingsManager(t)
	enabled := true
	if err := manager.UpdateBotConfig(&config.FileBotConfig{
		TelegramToken: "telegram-token",
		Discord: &config.FileDiscordBotConfig{
			Enabled:          &enabled,
			BotToken:         "discord-token",
			ApplicationID:    "app-1",
			AllowedChannelID: "channel-1",
		},
	}); err != nil {
		t.Fatalf("UpdateBotConfig returned error: %v", err)
	}

	router := &APIRouter{
		manager:  manager,
		registry: services.NewRegistry(nil, nil, nil, manager.Config()),
	}
	req := httptest.NewRequest(http.MethodGet, "/api/v1/settings", nil)
	rec := httptest.NewRecorder()

	router.GetSettings(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected %d, got %d: %s", http.StatusOK, rec.Code, rec.Body.String())
	}

	var body struct {
		Bot struct {
			TelegramToken           string `json:"telegramToken"`
			TelegramTokenConfigured bool   `json:"telegramTokenConfigured"`
			Discord                 struct {
				BotToken string `json:"botToken"`
			} `json:"discord"`
		} `json:"bot"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode settings response: %v", err)
	}
	if body.Bot.TelegramToken != "" {
		t.Fatalf("expected telegram token to be omitted, got %q", body.Bot.TelegramToken)
	}
	if !body.Bot.TelegramTokenConfigured {
		t.Fatal("expected telegramTokenConfigured=true")
	}
	if body.Bot.Discord.BotToken != secretMask {
		t.Fatalf("expected masked discord token, got %q", body.Bot.Discord.BotToken)
	}
}

func TestUpdateBotRejectsMaskedTelegramTokenWithoutStoredToken(t *testing.T) {
	manager := newTestSettingsManager(t)
	router := &APIRouter{
		manager:  manager,
		registry: services.NewRegistry(nil, nil, nil, manager.Config()),
	}

	req := httptest.NewRequest(http.MethodPut, "/api/v1/settings/bot", strings.NewReader(`{
		"enabled": false,
		"mode": "polling",
		"telegramToken": "••••••••",
		"allowedChatId": ""
	}`))
	rec := httptest.NewRecorder()
	router.UpdateBot(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected %d, got %d: %s", http.StatusBadRequest, rec.Code, rec.Body.String())
	}
}

func TestTestBotRejectsMaskedTelegramTokenWithoutStoredToken(t *testing.T) {
	manager := newTestSettingsManager(t)
	router := &APIRouter{
		manager:  manager,
		registry: services.NewRegistry(nil, nil, nil, manager.Config()),
	}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/settings/test/bot", strings.NewReader(`{
		"telegramToken": "••••••••",
		"allowedChatId": "123"
	}`))
	rec := httptest.NewRecorder()
	router.TestBot(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected %d, got %d: %s", http.StatusBadRequest, rec.Code, rec.Body.String())
	}
}

func TestSettingsMutationRoutesRespectReadOnlyMode(t *testing.T) {
	manager := newTestSettingsManager(t)
	registry := services.NewRegistry(nil, nil, nil, &config.Config{
		ReadOnly: true,
		Bot:      config.BotConfig{Mode: config.BotModePolling},
	})
	router := NewRouter(registry, manager, nil, nil, nil, nil, nil, "test")

	for _, route := range []string{
		"/api/v1/settings/api-tokens",
		"/api/v1/settings/users",
		"/api/v1/alerts/rules",
		"/api/v1/alerts/channels",
		"/api/v1/alerts/silences",
	} {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, route, strings.NewReader("{}")))
		if rec.Code != http.StatusForbidden {
			t.Errorf("expected read-only denial for %s, got %d", route, rec.Code)
		}
	}

	for _, route := range []string{
		"/api/v1/settings/docker-hosts",
		"/api/v1/settings/coolify-hosts",
		"/api/v1/settings/auth",
		"/api/v1/settings/bot",
	} {
		req := httptest.NewRequest(http.MethodPut, route, strings.NewReader(`{}`))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)

		if rec.Code != http.StatusForbidden {
			t.Fatalf("expected %d for %s, got %d: %s", http.StatusForbidden, route, rec.Code, rec.Body.String())
		}
	}
}

func newTestSettingsManager(t *testing.T) *config.Manager {
	t.Helper()
	t.Setenv("CONFIG_PATH", t.TempDir()+"/config.json")
	t.Setenv("BOT_ENABLED", "")
	t.Setenv("BOT_MODE", "")
	t.Setenv("BOT_TELEGRAM_TOKEN", "")
	t.Setenv("BOT_ALLOWED_CHAT_ID", "")
	t.Setenv("BOT_POLL_INTERVAL", "")
	t.Setenv("BOT_DISCORD_ENABLED", "")
	t.Setenv("BOT_DISCORD_TOKEN", "")
	t.Setenv("BOT_DISCORD_APPLICATION_ID", "")
	t.Setenv("BOT_DISCORD_GUILD_ID", "")
	t.Setenv("BOT_DISCORD_ALLOWED_CHANNEL_ID", "")
	return config.NewManager()
}

func TestCoolifyMaskedTokenRemainsBoundToSavedAddress(t *testing.T) {
	manager := newTestSettingsManager(t)
	const saved = "https://192.0.2.10"
	if err := manager.UpdateCoolifyHosts([]config.CoolifyHostConfig{{HostName: "local", APIURL: saved, APIToken: "fixture"}}, ""); err != nil {
		t.Fatal(err)
	}
	router := &APIRouter{manager: manager, registry: services.NewRegistry(nil, nil, nil, manager.Config())}
	for _, host := range []string{"https://192.0.2.11", saved + "/other"} {
		entry := fmt.Sprintf(`{"hostName":"local","apiURL":%q,"apiToken":%q}`, host, secretMask)
		for _, tc := range []struct {
			handler http.HandlerFunc
			method  string
			payload string
		}{
			{router.UpdateCoolifyHosts, http.MethodPut, `{"hosts":[` + entry + `]}`},
			{router.TestCoolifyHost, http.MethodPost, entry},
		} {
			rec := httptest.NewRecorder()
			tc.handler(rec, httptest.NewRequest(tc.method, "/", strings.NewReader(tc.payload)))
			if rec.Code != http.StatusBadRequest || strings.Contains(rec.Body.String(), "fixture") {
				t.Fatalf("unexpected %s response for changed address: %d", tc.method, rec.Code)
			}
		}
	}
	if got := manager.Config().CoolifyHosts[0].APIURL; got != saved {
		t.Fatal("invalid update changed stored address")
	}
}

func TestPlatformTestOnlyContactsMatchingSavedConnection(t *testing.T) {
	for _, platform := range []string{"coolify", "dokploy"} {
		t.Run(platform, func(t *testing.T) {
			var hits, redirected atomic.Int32
			other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				redirected.Add(1)
			}))
			defer other.Close()
			var redirect atomic.Bool
			saved := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				hits.Add(1)
				if platform == "coolify" {
					if r.URL.Path != "/api/v1/version" || r.Header.Get("Authorization") != "Bearer fixture" {
						t.Error("unexpected Coolify request")
					}
				} else if r.URL.Path != "/api/project.all" || r.Header.Get("x-api-key") != "fixture" {
					t.Error("unexpected Dokploy request")
				}
				if redirect.Load() {
					http.Redirect(w, r, other.URL, http.StatusFound)
					return
				}
				_, _ = w.Write([]byte("[]"))
			}))
			defer saved.Close()
			cfg := &config.Config{
				CoolifyHosts: []config.CoolifyHostConfig{{HostName: "node", APIURL: saved.URL, APIToken: "fixture"}},
				DokployHosts: []config.DokployHostConfig{{HostName: "node", APIURL: saved.URL, APIToken: "fixture", ServerID: "one"}},
			}
			router := &APIRouter{registry: services.NewRegistry(nil, nil, nil, cfg)}
			testHost := router.TestCoolifyHost
			if platform == "dokploy" {
				testHost = router.TestDokployHost
			}
			check := func(name, address, token, serverID string, status int, success bool) {
				t.Helper()
				body, err := json.Marshal(platformTestRequest{HostName: name, APIURL: address, APIToken: token, ServerID: serverID})
				if err != nil {
					t.Fatal(err)
				}
				w := httptest.NewRecorder()
				testHost(w, httptest.NewRequest(http.MethodPost, "/", strings.NewReader(string(body))))
				if w.Code != status || strings.Contains(w.Body.String(), "fixture") {
					t.Fatalf("unexpected test result, status %d", w.Code)
				}
				if status == http.StatusOK {
					var result struct{ Success bool }
					if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || result.Success != success {
						t.Fatalf("wrong connection result: %v, %v", result.Success, err)
					}
				}
			}
			check("node", other.URL, "", "one", 400, false)
			check("unknown", saved.URL, "", "one", 400, false)
			check("node", saved.URL, "replacement", "one", 400, false)
			if platform == "dokploy" {
				check("node", saved.URL, "", "two", 400, false)
			}
			if hits.Load() != 0 || redirected.Load() != 0 {
				t.Fatal("contacted a host before validating the saved row")
			}
			check("node", saved.URL+"/", "", "one", 200, true)
			redirect.Store(true)
			check("node", saved.URL, secretMask, "one", 200, false)
			if hits.Load() != 2 || redirected.Load() != 0 {
				t.Fatal("unexpected outbound request count")
			}
		})
	}
}
