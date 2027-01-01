// Package push delivers generic notifications without sending log lines,
// deployment details or scanner results to external providers.
package push

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/oauth2"
	oauthjwt "golang.org/x/oauth2/jwt"
)

type provider struct {
	endpoint string
	topic    string
	bearer   func() (string, error)
	client   *http.Client
}

func httpClient() *http.Client {
	return &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func providers() (map[string]provider, error) {
	out := map[string]provider{}
	if filename := os.Getenv("FCM_SERVICE_ACCOUNT_FILE"); filename != "" {
		data, err := os.ReadFile(filename)
		if err != nil {
			return nil, err
		}
		var key struct {
			Project    string `json:"project_id"`
			Email      string `json:"client_email"`
			PrivateKey string `json:"private_key"`
			KeyID      string `json:"private_key_id"`
		}
		if json.Unmarshal(data, &key) != nil || !regexp.MustCompile(`^[a-zA-Z0-9-]+$`).MatchString(key.Project) || key.Email == "" || key.PrivateKey == "" {
			return nil, errors.New("invalid Firebase service account")
		}
		if _, err := jwt.ParseRSAPrivateKeyFromPEM([]byte(key.PrivateKey)); err != nil {
			return nil, errors.New("invalid Firebase private key")
		}
		cfg := oauthjwt.Config{Email: key.Email, PrivateKey: []byte(key.PrivateKey), PrivateKeyID: key.KeyID, TokenURL: "https://oauth2.googleapis.com/token", Scopes: []string{"https://www.googleapis.com/auth/firebase.messaging"}}
		ctx := context.WithValue(context.Background(), oauth2.HTTPClient, httpClient())
		source := cfg.TokenSource(ctx)
		out["android"] = provider{endpoint: "https://fcm.googleapis.com/v1/projects/" + key.Project + "/messages:send", client: httpClient(), bearer: func() (string, error) {
			token, err := source.Token()
			if err != nil {
				return "", errors.New("Firebase token request failed")
			}
			return token.AccessToken, nil
		}}
	}
	if filename := os.Getenv("APNS_KEY_FILE"); filename != "" {
		data, err := os.ReadFile(filename)
		if err != nil {
			return nil, err
		}
		key, err := jwt.ParseECPrivateKeyFromPEM(data)
		if err != nil || key.Curve != elliptic.P256() {
			return nil, errors.New("invalid APNs signing key")
		}
		keyID, teamID, topic := os.Getenv("APNS_KEY_ID"), os.Getenv("APNS_TEAM_ID"), os.Getenv("APNS_TOPIC")
		if keyID == "" || teamID == "" || topic == "" {
			return nil, errors.New("APNS_KEY_ID, APNS_TEAM_ID and APNS_TOPIC are required")
		}
		endpoint := "https://api.push.apple.com/3/device/"
		if os.Getenv("APNS_SANDBOX") == "true" {
			endpoint = "https://api.sandbox.push.apple.com/3/device/"
		}
		out["ios"] = provider{endpoint: endpoint, topic: topic, client: httpClient(), bearer: appleToken(key, keyID, teamID)}
	}
	return out, nil
}

func appleToken(key *ecdsa.PrivateKey, keyID, teamID string) func() (string, error) {
	var mu sync.Mutex
	var cached string
	var refresh time.Time
	return func() (string, error) {
		mu.Lock()
		defer mu.Unlock()
		now := time.Now()
		if cached != "" && now.Before(refresh) {
			return cached, nil
		}
		t := jwt.NewWithClaims(jwt.SigningMethodES256, jwt.RegisteredClaims{Issuer: teamID, IssuedAt: jwt.NewNumericDate(now)})
		t.Header["kid"] = keyID
		signed, err := t.SignedString(key)
		if err != nil {
			return "", err
		}
		cached, refresh = signed, now.Add(45*time.Minute)
		return cached, nil
	}
}

var errExpired = errors.New("device no longer registered")

func (p provider) send(ctx context.Context, d Device, event Event) error {
	token, err := p.bearer()
	if err != nil {
		return err
	}
	endpoint := p.endpoint
	alert := map[string]string{"title": "VPS Monitor", "body": event.Body}
	var payload any
	if d.Platform == "ios" {
		endpoint += d.Token
		payload = map[string]any{"aps": map[string]any{"alert": alert, "sound": "default"}, "route": event.Route}
	} else {
		payload = map[string]any{"message": map[string]any{"token": d.Token, "notification": alert, "data": map[string]string{"route": event.Route}}}
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(data))
	if err != nil {
		return errors.New("invalid provider request")
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	if d.Platform == "ios" {
		req.Header.Set("apns-topic", p.topic)
		req.Header.Set("apns-push-type", "alert")
		req.Header.Set("apns-priority", "10")
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return errors.New("provider connection failed")
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 16384))
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return nil
	}
	if d.Platform == "ios" && resp.StatusCode == 410 {
		return errExpired
	}
	if d.Platform == "android" && resp.StatusCode == 404 {
		var result struct {
			Error struct {
				Details []struct {
					ErrorCode string `json:"errorCode"`
				}
			}
		}
		if json.Unmarshal(body, &result) == nil {
			for _, detail := range result.Error.Details {
				if detail.ErrorCode == "UNREGISTERED" {
					return errExpired
				}
			}
		}
	}
	return fmt.Errorf("provider returned HTTP %d", resp.StatusCode)
}
