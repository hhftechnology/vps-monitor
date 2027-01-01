package scanner

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/google/uuid"
	"github.com/hhftechnology/vps-monitor/internal/config"
)

// DBPath is shared by startup and pre-start restore.
func DBPath() string {
	if path := os.Getenv("SCANNER_DB_PATH"); path != "" {
		return path
	}
	return filepath.Join(filepath.Dir(config.FilePath()), "scanner.db")
}

func SBOMDirectory() string { return filepath.Join(filepath.Dir(DBPath()), "sbom") }

// Scanner arguments can contain credentials in addition to the webhooks.
const sensitiveSettings = "('discord_webhook_url','slack_webhook_url','trivy_args','grype_args')"

// Snapshot includes committed WAL writes and never changes the live database.
func (s *ScanDB) Snapshot(ctx context.Context, path string, secrets bool) error {
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO ?", path); err != nil {
		return err
	}
	if secrets {
		return nil
	}
	db, err := sql.Open("sqlite", "file:"+path+"?mode=rw")
	if err != nil {
		return err
	}
	defer db.Close()
	// Rebuild the snapshot to purge deleted credentials from free pages.
	_, err = db.ExecContext(ctx, "DELETE FROM settings WHERE key IN "+sensitiveSettings+"; VACUUM")
	return err
}

// KeepCredentials merges settings only into the staged snapshot before startup.
func KeepCredentials(staged, live string) error {
	db, err := sql.Open("sqlite", "file:"+staged+"?mode=rw")
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err = db.Exec("DELETE FROM settings WHERE key IN " + sensitiveSettings); err != nil {
		return err
	}
	if _, err = os.Stat(live); errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	if _, err = db.Exec("ATTACH DATABASE ? AS current", "file:"+live+"?mode=ro"); err != nil {
		return err
	}
	_, err = db.Exec("INSERT INTO main.settings SELECT * FROM current.settings WHERE key IN " + sensitiveSettings)
	return err
}

// SnapshotArtifacts checks the database before restore. The scanner only creates
// UUID filenames. Never let paths supplied by a backup select arbitrary files.
func SnapshotArtifacts(path string) (map[string]int64, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?mode=ro&immutable=1&_pragma=trusted_schema(0)")
	if err != nil {
		return nil, err
	}
	defer db.Close()
	var result string
	if err = db.QueryRow("PRAGMA quick_check(1)").Scan(&result); err != nil {
		return nil, fmt.Errorf("invalid scanner database: %w", err)
	}
	if result != "ok" {
		return nil, errors.New("scanner database failed integrity check")
	}
	var count int
	if err = db.QueryRow("SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN ('settings','scan_results','vulnerabilities','image_scan_state','sbom_results','sbom_components','image_sbom_state','container_stats')").Scan(&count); err != nil {
		return nil, err
	}
	if count != 8 {
		return nil, errors.New("incompatible scanner database")
	}
	if err = db.QueryRow("SELECT count(*) FROM sqlite_schema WHERE type IN ('trigger','view')").Scan(&count); err != nil {
		return nil, err
	}
	if count != 0 {
		return nil, errors.New("unexpected scanner database schema")
	}
	rows, err := db.Query("SELECT id,file_path,file_size FROM sbom_results")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	files := map[string]int64{}
	for rows.Next() {
		var id, file string
		var size int64
		if err := rows.Scan(&id, &file, &size); err != nil {
			return nil, err
		}
		parsed, err := uuid.Parse(id)
		if err != nil || parsed.String() != id || file != filepath.Join(SBOMDirectory(), id+".json") || size <= 0 {
			return nil, errors.New("invalid SBOM file reference")
		}
		files[id+".json"] = size
	}
	return files, rows.Err()
}
