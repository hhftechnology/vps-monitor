package push

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/hhftechnology/vps-monitor/internal/auth"
	"github.com/hhftechnology/vps-monitor/internal/config"
)

func testSession(t *testing.T) (*auth.Service, auth.Claims) {
	t.Helper()
	for _, k := range []string{"JWT_SECRET", "ADMIN_USERNAME", "ADMIN_PASSWORD", "ADMIN_PASSWORD_SALT"} {
		t.Setenv(k, "")
	}
	hash, err := auth.HashPassword("password")
	if err != nil {
		t.Fatal(err)
	}
	svc, err := auth.NewService(&config.FileAuthConfig{Enabled: true, JWTSecret: "local-test-secret", Users: []config.User{{Username: "test", Role: auth.RoleAdmin, PasswordHash: hash}}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	token, err := svc.GenerateToken("test")
	if err != nil {
		t.Fatal(err)
	}
	claims, err := svc.VerifyToken(token)
	if err != nil {
		t.Fatal(err)
	}
	return svc, *claims
}

func TestDeliveryAndRevocation(t *testing.T) {
	for _, platform := range []string{"android", "ios"} {
		t.Run(platform, func(t *testing.T) {
			svc, claims := testSession(t)
			received := make(chan string, 4)
			device := Device{Platform: platform, Token: strings.Repeat("a", 64), Session: claims}
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("Authorization") != "Bearer test" {
					t.Error("authorization header missing")
				}
				var body struct {
					Message struct {
						Token        string
						Data         map[string]string
						Notification map[string]string
					}
					APS   struct{ Alert map[string]string }
					Route string
				}
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
				}
				if platform == "android" {
					if body.Message.Token != device.Token || body.Message.Notification["body"] != "test alert" {
						t.Error("invalid Firebase payload")
					}
					received <- body.Message.Data["route"]
				} else {
					if r.URL.Path != "/"+device.Token || r.Header.Get("apns-topic") != "test.app" || body.APS.Alert["body"] != "test alert" {
						t.Error("invalid APNs payload")
					}
					received <- body.Route
				}
				w.WriteHeader(200)
			}))
			defer server.Close()
			path := filepath.Join(t.TempDir(), "devices.json")
			s := &Service{devices: map[string]Device{}, path: path, authService: func() *auth.Service { return svc }, senders: map[string]provider{platform: {endpoint: server.URL + "/", topic: "test.app", client: server.Client(), bearer: func() (string, error) { return "test", nil }}}}
			if err := s.Register(device); err != nil {
				t.Fatal(err)
			}
			if err := s.Register(device); err != nil {
				t.Fatal(err)
			}
			info, err := os.Stat(path)
			if err != nil || info.Mode().Perm() != 0600 {
				t.Fatal("unexpected registry permissions")
			}
			event := Event{Route: "/alerts", Body: "test alert"}
			s.deliver(context.Background(), event)
			if len(received) != 1 || <-received != "/alerts" {
				t.Fatal("expected one delivery")
			}
			if err := s.Remove(device.Token, "other", claims.Stamp); err != nil {
				t.Fatal(err)
			}
			if len(s.devices) != 1 {
				t.Fatal("unrelated account removed device")
			}
			if err := s.Remove(device.Token, "test", claims.Stamp); err != nil {
				t.Fatal(err)
			}
			s.deliver(context.Background(), event)
			if len(received) != 0 {
				t.Fatal("sent after revocation")
			}
			if err := s.Register(device); err != nil {
				t.Fatal(err)
			}
			svc = nil
			s.deliver(context.Background(), event)
			if len(received) != 0 || len(s.devices) != 0 {
				t.Fatal("inactive session retained")
			}
		})
	}
}

func TestExpiredAndMalformedRegistrations(t *testing.T) {
	svc, claims := testSession(t)
	claims.ExpiresAt = jwt.NewNumericDate(time.Now().Add(-time.Minute))
	s := &Service{authService: func() *auth.Service { return svc }, senders: map[string]provider{"android": {}}}
	if err := s.Register(Device{Platform: "android", Token: strings.Repeat("a", 32), Session: claims}); err == nil {
		t.Fatal("expired session accepted")
	}
	for _, token := range []string{"", "a/b", "../", strings.Repeat("x", 4097)} {
		if ValidToken("android", token) || ValidToken("ios", token) {
			t.Fatal("invalid device token accepted")
		}
	}
}

func TestUnregisteredProviderResponse(t *testing.T) {
	for _, test := range []struct {
		platform string
		status   int
		body     string
		expired  bool
	}{
		{"ios", 410, "", true}, {"ios", 503, "", false},
		{"android", 404, `{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}`, true},
		{"android", 404, `{"error":{"message":"project missing"}}`, false},
	} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(test.status)
			_, _ = w.Write([]byte(test.body))
		}))
		p := provider{endpoint: server.URL + "/", client: server.Client(), bearer: func() (string, error) { return "test", nil }}
		err := p.send(context.Background(), Device{Platform: test.platform, Token: "synthetic"}, Event{})
		server.Close()
		if err == nil || (err == errExpired) != test.expired {
			t.Errorf("unexpected failure handling %v", err)
		}
	}
}
