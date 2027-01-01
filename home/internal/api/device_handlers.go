package api

import (
	"encoding/json"
	"github.com/hhftechnology/vps-monitor/internal/auth"
	"github.com/hhftechnology/vps-monitor/internal/push"
	"net/http"
	"strings"
)

type deviceRegistrationRequest struct {
	Token    string `json:"token"`
	Platform string `json:"platform"`
}

// RegisterDevice binds a native token to the current administrator session.
// When delivery is disabled, older clients can still finish their setup.
func (ar *APIRouter) RegisterDevice(w http.ResponseWriter, r *http.Request) {
	var req deviceRegistrationRequest
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	if json.NewDecoder(r.Body).Decode(&req) != nil || strings.TrimSpace(req.Token) == "" || (req.Platform != "ios" && req.Platform != "android") {
		http.Error(w, "A device token and platform are required", http.StatusBadRequest)
		return
	}
	enabled := ar.mobile.Enabled(req.Platform)
	if enabled {
		claims, ok := auth.SessionFromContext(r.Context())
		if !ok {
			http.Error(w, "Sign in with an administrator session", http.StatusForbidden)
			return
		}
		if !push.ValidToken(req.Platform, req.Token) {
			http.Error(w, "Invalid device token", http.StatusBadRequest)
			return
		}
		var err error
		if r.Method == http.MethodDelete {
			err = ar.mobile.Remove(req.Token, claims.Username, claims.Stamp)
		} else {
			err = ar.mobile.Register(push.Device{Platform: req.Platform, Token: req.Token, Session: claims})
		}
		if err != nil {
			http.Error(w, "Could not save mobile registration", http.StatusServiceUnavailable)
			return
		}
	}
	WriteJsonResponse(w, http.StatusAccepted, map[string]any{"message": "Device registration accepted", "platform": req.Platform, "enabled": enabled, "delivered": false})
}
