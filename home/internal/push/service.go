package push

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"time"

	"github.com/hhftechnology/vps-monitor/internal/auth"
)

type Event struct{ Body, Route string }
type Device struct {
	Platform string      `json:"platform"`
	Token    string      `json:"token"`
	Session  auth.Claims `json:"session"`
}

type Service struct {
	mu          sync.Mutex
	path        string
	devices     map[string]Device
	senders     map[string]provider
	authService func() *auth.Service
	queue       chan Event
}

func Open(configPath string, current func() *auth.Service) (*Service, error) {
	senders, err := providers()
	if err != nil {
		return nil, err
	}
	if len(senders) == 0 {
		return nil, nil
	}
	s := &Service{path: filepath.Join(filepath.Dir(configPath), "devices.json"), devices: map[string]Device{}, senders: senders, authService: current, queue: make(chan Event, 128)}
	data, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	if json.Unmarshal(data, &s.devices) != nil || s.devices == nil {
		return nil, errors.New("invalid device registrations")
	}
	for k, d := range s.devices {
		if !ValidToken(d.Platform, d.Token) || k != d.Token {
			return nil, errors.New("invalid stored device")
		}
	}
	return s, nil
}

var appleID = regexp.MustCompile(`^[0-9a-fA-F]{64,256}$`)
var firebaseID = regexp.MustCompile(`^[a-zA-Z0-9_:-]+$`)

func ValidToken(platform, token string) bool {
	switch platform {
	case "ios":
		return appleID.MatchString(token)
	case "android":
		return len(token) >= 16 && len(token) <= 4096 && firebaseID.MatchString(token)
	default:
		return false
	}
}

func (s *Service) Enabled(platform string) bool {
	if s == nil {
		return false
	}
	_, ok := s.senders[platform]
	return ok
}

func (s *Service) active(d Device) bool {
	svc := s.authService()
	if svc == nil || d.Session.ExpiresAt == nil || !time.Now().Before(d.Session.ExpiresAt.Time) {
		return false
	}
	user, ok := svc.SessionUser(&d.Session)
	return ok && user.Role == auth.RoleAdmin
}

func (s *Service) save(devices map[string]Device) error {
	f, err := os.CreateTemp(filepath.Dir(s.path), ".devices-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err := json.NewEncoder(f).Encode(devices); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if err := os.Rename(f.Name(), s.path); err != nil {
		return err
	}
	s.devices = devices
	return nil
}

func (s *Service) Register(d Device) error {
	if !s.Enabled(d.Platform) || !ValidToken(d.Platform, d.Token) || !s.active(d) {
		return errors.New("invalid device session")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	next := maps.Clone(s.devices)
	for k, v := range next {
		if !s.active(v) {
			delete(next, k)
		}
	}
	if _, ok := next[d.Token]; !ok && len(next) >= 256 {
		return errors.New("registration limit reached")
	}
	next[d.Token] = d
	return s.save(next)
}

func (s *Service) Remove(token, username, stamp string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	current, ok := s.devices[token]
	if !ok || current.Session.Username != username || current.Session.Stamp != stamp {
		return nil
	}
	next := maps.Clone(s.devices)
	delete(next, token)
	return s.save(next)
}

func (s *Service) Notify(event Event) {
	if s == nil {
		return
	}
	select {
	case s.queue <- event:
	default:
		log.Print("Mobile notification queue full")
	}
}

func (s *Service) Run(ctx context.Context) {
	if s == nil {
		return
	}
	for {
		select {
		case <-ctx.Done():
			return
		case event := <-s.queue:
			s.deliver(ctx, event)
		}
	}
}

func (s *Service) deliver(ctx context.Context, event Event) {
	s.mu.Lock()
	devices := maps.Clone(s.devices)
	s.mu.Unlock()
	for token, d := range devices {
		if ctx.Err() != nil {
			return
		}
		s.mu.Lock()
		current, ok := s.devices[token]
		s.mu.Unlock()
		if !ok || current.Session.Stamp != d.Session.Stamp || current.Session.Username != d.Session.Username || !s.Enabled(d.Platform) {
			continue
		}
		if !s.active(d) {
			if err := s.Remove(token, d.Session.Username, d.Session.Stamp); err != nil {
				log.Print("Failed to expire mobile registration")
			}
			continue
		}
		err := s.senders[d.Platform].send(ctx, d, event)
		if errors.Is(err, errExpired) {
			if err := s.Remove(token, d.Session.Username, d.Session.Stamp); err != nil {
				log.Print("Failed to remove mobile registration")
			}
		} else if err != nil {
			log.Printf("Mobile delivery failed (%s): %v", d.Platform, err)
		}
	}
}
