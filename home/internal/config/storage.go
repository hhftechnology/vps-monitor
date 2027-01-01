package config

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

const storageFormat = "vps-monitor/3\n"

// InitStorage refuses to open a previous installation before any service can
// modify its files. A new volume may contain a filesystem recovery directory.
func InitStorage(path string) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	marker := filepath.Join(dir, ".vps-monitor-format")
	data, err := os.ReadFile(marker)
	if err == nil && string(data) == storageFormat {
		return nil
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	incompatible := fmt.Errorf("incompatible data directory %s. Redeploy the images with fresh storage", dir)
	if err == nil {
		return incompatible
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.Name() != "lost+found" || !entry.IsDir() {
			return incompatible
		}
	}
	f, err := os.OpenFile(marker, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	if _, err = f.WriteString(storageFormat); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}
