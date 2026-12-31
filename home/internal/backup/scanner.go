package backup

import (
	"context"
	"errors"
	"fmt"
	"github.com/hhftechnology/vps-monitor/internal/scanner"
	"os"
	"path/filepath"
	"regexp"
)

const scannerName = "scanner.db"

var sbomEntry = regexp.MustCompile(`^sbom/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$`)

// WithScanner registers the live database before the scheduler starts.
func (s *Service) WithScanner(db *scanner.ScanDB) { s.scanner = db }

func snapshotScanner(ctx context.Context, db *scanner.ScanDB, dir string, secrets bool) (map[string]string, error) {
	path := filepath.Join(dir, scannerName)
	if err := db.Snapshot(ctx, path, secrets); err != nil {
		return nil, err
	}
	files, err := scanner.SnapshotArtifacts(path)
	if err != nil {
		return nil, err
	}
	result := map[string]string{scannerName: path}
	for name, size := range files {
		path := filepath.Join(scanner.SBOMDirectory(), name)
		info, err := os.Lstat(path)
		if err != nil {
			return nil, err
		}
		if !info.Mode().IsRegular() || info.Size() != size {
			return nil, fmt.Errorf("invalid SBOM %s", name)
		}
		result["sbom/"+name] = path
	}
	return result, nil
}

func checkScanner(dir string, m Manifest) error {
	files := map[string]int64{}
	hasDB := false
	for _, f := range m.Files {
		if f.Name == scannerName {
			hasDB = true
		}
		if sbomEntry.MatchString(f.Name) {
			files[filepath.Base(f.Name)] = f.Size
		}
	}
	if !hasDB {
		if len(files) > 0 {
			return errors.New("SBOM files require scanner database")
		}
		return nil
	}
	expected, err := scanner.SnapshotArtifacts(filepath.Join(dir, scannerName))
	if err != nil {
		return err
	}
	if len(files) != len(expected) {
		return errors.New("scanner snapshot is incomplete")
	}
	for name, size := range expected {
		if files[name] != size {
			return fmt.Errorf("missing or invalid SBOM %s", name)
		}
	}
	return os.MkdirAll(filepath.Join(dir, "sbom"), 0700)
}

func prepareScanner(p paths, prev string) error {
	staged := filepath.Join(p.pending(), scannerName)
	if _, err := os.Stat(staged); errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	live := scanner.DBPath()
	if filepath.Dir(live) != p.dataDir || filepath.Base(live) != scannerName || filepath.Dir(scanner.SBOMDirectory()) != p.dataDir {
		return errors.New("scanner restore requires shared data directory")
	}
	var preview Preview
	if err := readJSON(filepath.Join(p.pending(), "preview.json"), &preview); err != nil {
		return err
	}
	if preview.Manifest.IncludesSecrets {
		return nil
	}
	if _, err := os.Stat(filepath.Join(prev, scannerName)); err == nil {
		return nil
	}
	return scanner.KeepCredentials(staged, live)
}
