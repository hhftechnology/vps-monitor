package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestInitStorage(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	if err := InitStorage(path); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := InitStorage(path); err != nil {
		t.Fatal(err)
	}
	old := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(old, []byte("prior settings"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := InitStorage(old); err == nil {
		t.Fatal("accepted prior installation")
	}
	contents, err := os.ReadFile(old)
	if err != nil || string(contents) != "prior settings" {
		t.Fatal("old configuration changed")
	}
}
