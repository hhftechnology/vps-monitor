package auth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hhftechnology/vps-monitor/internal/config"
	"github.com/hhftechnology/vps-monitor/internal/models"
)

func testService(t *testing.T) *Service {
	t.Helper()
	return newFileService(t,
		config.User{Username: "admin", PasswordHash: HashPasswordSHA256("password", "salt"), PasswordSalt: "salt", Role: RoleAdmin},
		config.User{Username: "viewer", PasswordHash: HashPasswordSHA256("password", "salt"), PasswordSalt: "salt", Role: RoleRead},
	)
}

// A read-only user gets exactly the read-scoped token's access.
func TestDynamicMiddlewareReadOnlyUser(t *testing.T) {
	svc := testService(t)
	token, err := svc.GenerateToken("viewer")
	if err != nil {
		t.Fatalf("GenerateToken failed: %v", err)
	}

	for _, tc := range []struct {
		method   string
		wantCode int
	}{
		{"GET", http.StatusOK},
		{"POST", http.StatusForbidden},
		{"DELETE", http.StatusForbidden},
	} {
		var gotUser models.User
		handler := DynamicMiddleware(func() *Service { return svc }, nil)(echoUserHandler(&gotUser))
		w := httptest.NewRecorder()
		r := httptest.NewRequest(tc.method, "/api/v1/containers/abc/restart", nil)
		r.Header.Set("Authorization", "Bearer "+token)
		handler.ServeHTTP(w, r)

		if w.Code != tc.wantCode {
			t.Errorf("%s: expected %d, got %d: %s", tc.method, tc.wantCode, w.Code, w.Body.String())
		}
		if tc.wantCode == http.StatusOK && (gotUser.Username != "viewer" || gotUser.Role != RoleRead) {
			t.Errorf("context user = %+v, want viewer/read", gotUser)
		}
	}
}

// echoUserHandler records the user set on the request context.
func echoUserHandler(gotUser *models.User) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if u, ok := r.Context().Value(UserContextKey).(models.User); ok {
			*gotUser = u
		}
		w.WriteHeader(http.StatusOK)
	})
}

func TestDynamicMiddlewareAcceptsAPIToken(t *testing.T) {
	svc := testService(t)
	token, hash, _, err := GenerateAPIToken()
	if err != nil {
		t.Fatalf("GenerateAPIToken failed: %v", err)
	}

	lookup := func(presented string) (string, string, bool) {
		if HashAPIToken(presented) == hash {
			return "ci", "", true
		}
		return "", "", false
	}

	var gotUser models.User
	handler := DynamicMiddleware(func() *Service { return svc }, lookup)(echoUserHandler(&gotUser))

	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", "/", nil)
	r.Header.Set("Authorization", "Bearer "+token)
	handler.ServeHTTP(w, r)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 with valid API token, got %d: %s", w.Code, w.Body.String())
	}
	if gotUser.Username != "token:ci" {
		t.Errorf("expected context user %q, got %q", "token:ci", gotUser.Username)
	}
	if gotUser.Role != "admin" {
		t.Errorf("expected legacy token (no scope) to get role %q, got %q", "admin", gotUser.Role)
	}
}

func TestDynamicMiddlewareLegacyTokenAllowsMutations(t *testing.T) {
	svc := testService(t)
	// Empty scope simulates a token stored before scopes existed.
	lookup := func(string) (string, string, bool) { return "legacy", "", true }

	var gotUser models.User
	handler := DynamicMiddleware(func() *Service { return svc }, lookup)(echoUserHandler(&gotUser))

	w := httptest.NewRecorder()
	r := httptest.NewRequest("POST", "/api/v1/containers/abc/restart", nil)
	r.Header.Set("Authorization", "Bearer "+APITokenPrefix+"legacy")
	handler.ServeHTTP(w, r)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 for legacy token on mutating route, got %d: %s", w.Code, w.Body.String())
	}
}

func TestDynamicMiddlewareReadScopeToken(t *testing.T) {
	svc := testService(t)
	lookup := func(string) (string, string, bool) { return "agent", APITokenScopeRead, true }

	cases := []struct {
		name     string
		method   string
		path     string
		wantCode int
	}{
		{"GET allowed", "GET", "/api/v1/containers", http.StatusOK},
		{"log streaming websocket allowed", "GET", "/api/v1/containers/abc/logs/parsed", http.StatusOK},
		{"POST denied", "POST", "/api/v1/containers/abc/restart", http.StatusForbidden},
		{"PUT denied", "PUT", "/api/v1/containers/abc/env", http.StatusForbidden},
		{"DELETE denied", "DELETE", "/api/v1/settings/api-tokens/vpm_abcd1234", http.StatusForbidden},
		// Exec denial is route-scoped (DenyReadScope), not path-based, so a
		// container legitimately named "exec" passes the auth middleware.
		{"GET on container named exec allowed", "GET", "/api/v1/containers/exec", http.StatusOK},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var gotUser models.User
			handler := DynamicMiddleware(func() *Service { return svc }, lookup)(echoUserHandler(&gotUser))

			w := httptest.NewRecorder()
			r := httptest.NewRequest(tc.method, tc.path, nil)
			r.Header.Set("Authorization", "Bearer "+APITokenPrefix+"read-token")
			handler.ServeHTTP(w, r)

			if w.Code != tc.wantCode {
				t.Fatalf("expected %d, got %d: %s", tc.wantCode, w.Code, w.Body.String())
			}
			if tc.wantCode == http.StatusOK && gotUser.Role != APITokenScopeRead {
				t.Errorf("expected role %q, got %q", APITokenScopeRead, gotUser.Role)
			}
		})
	}
}

func TestDynamicMiddlewareUnknownScopeFailsClosed(t *testing.T) {
	svc := testService(t)
	// A hand-edited config with an unrecognized scope must not grant admin.
	lookup := func(string) (string, string, bool) { return "typo", "readonly", true }

	var gotUser models.User
	handler := DynamicMiddleware(func() *Service { return svc }, lookup)(echoUserHandler(&gotUser))

	w := httptest.NewRecorder()
	r := httptest.NewRequest("POST", "/api/v1/containers/abc/restart", nil)
	r.Header.Set("Authorization", "Bearer "+APITokenPrefix+"typo-token")
	handler.ServeHTTP(w, r)

	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unknown-scope token on mutating route, got %d: %s", w.Code, w.Body.String())
	}
}

func TestDenyReadScope(t *testing.T) {
	cases := []struct {
		name     string
		user     *models.User
		wantCode int
	}{
		{"read token denied", &models.User{Username: "token:agent", Role: APITokenScopeRead}, http.StatusForbidden},
		{"admin token allowed", &models.User{Username: "token:ci", Role: APITokenScopeAdmin}, http.StatusOK},
		{"jwt session user allowed", &models.User{Username: "admin", Role: "admin"}, http.StatusOK},
		{"read-only user denied", &models.User{Username: "viewer", Role: RoleRead}, http.StatusForbidden},
		{"no user (auth disabled) allowed", nil, http.StatusOK},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			handler := DenyReadScope(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusOK)
			}))

			w := httptest.NewRecorder()
			r := httptest.NewRequest("GET", "/api/v1/containers/abc/exec", nil)
			if tc.user != nil {
				ctx := context.WithValue(r.Context(), UserContextKey, *tc.user)
				r = r.WithContext(ctx)
			}
			handler.ServeHTTP(w, r)

			if w.Code != tc.wantCode {
				t.Fatalf("expected %d, got %d: %s", tc.wantCode, w.Code, w.Body.String())
			}
		})
	}
}

func TestDynamicMiddlewareRejectsUnknownAPIToken(t *testing.T) {
	svc := testService(t)
	lookup := func(string) (string, string, bool) { return "", "", false }

	var gotUser models.User
	handler := DynamicMiddleware(func() *Service { return svc }, lookup)(echoUserHandler(&gotUser))

	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", "/", nil)
	r.Header.Set("Authorization", "Bearer vpm_unknown-token")
	handler.ServeHTTP(w, r)

	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401 for unknown API token, got %d", w.Code)
	}
}

func TestDynamicMiddlewareStillAcceptsJWT(t *testing.T) {
	svc := testService(t)
	lookup := func(string) (string, string, bool) { return "", "", false }

	jwtToken, err := svc.GenerateToken("admin")
	if err != nil {
		t.Fatalf("GenerateToken failed: %v", err)
	}

	var gotUser models.User
	handler := DynamicMiddleware(func() *Service { return svc }, lookup)(echoUserHandler(&gotUser))

	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", "/", nil)
	r.Header.Set("Authorization", "Bearer "+jwtToken)
	handler.ServeHTTP(w, r)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 with valid JWT, got %d: %s", w.Code, w.Body.String())
	}
	if gotUser.Username != "admin" {
		t.Errorf("expected context user %q, got %q", "admin", gotUser.Username)
	}
}

func TestDynamicMiddlewarePassesThroughWhenAuthDisabled(t *testing.T) {
	var gotUser models.User
	handler := DynamicMiddleware(func() *Service { return nil }, nil)(echoUserHandler(&gotUser))

	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", "/", nil)
	handler.ServeHTTP(w, r)

	if w.Code != http.StatusOK {
		t.Errorf("expected 200 with auth disabled, got %d", w.Code)
	}
}
