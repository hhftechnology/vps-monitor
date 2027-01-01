package backup

import (
	"archive/tar"
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func restoreArchive(t *testing.T, files []File, entries ...archiveEntry) *bytes.Buffer {
	t.Helper()
	manifest, err := json.Marshal(Manifest{Format: FormatVersion, Files: files})
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	tw := tar.NewWriter(&buf)
	for _, entry := range append([]archiveEntry{{manifestName, manifest}}, entries...) {
		if err := writeEntry(tw, entry.name, int64(len(entry.data)), time.Time{}); err != nil {
			t.Fatal(err)
		}
		if _, err := tw.Write(entry.data); err != nil {
			t.Fatal(err)
		}
	}
	if err := tw.Close(); err != nil {
		t.Fatal(err)
	}
	return &buf
}

func TestStageRejectsNonCanonicalNames(t *testing.T) {
	data := []byte("{}")
	for _, name := range []string{"../config.json", "./config.json", "sbom/../config.json", "sbom/other.json"} {
		for _, listed := range []bool{false, true} {
			parent := t.TempDir()
			dir := filepath.Join(parent, "stage")
			if err := os.Mkdir(dir, 0o700); err != nil {
				t.Fatal(err)
			}
			files := []File{fileOf(configName, data)}
			if listed {
				files = append(files, fileOf(name, data))
			}
			archive := restoreArchive(t, files, archiveEntry{name, data})
			_, _, err := stage(archive, "", dir)
			var invalid *InvalidError
			if !errors.As(err, &invalid) {
				t.Fatalf("name %q, listed=%t: expected an invalid archive, got %v", name, listed, err)
			}
			if entries, err := os.ReadDir(dir); err != nil || len(entries) != 0 {
				t.Fatalf("name %q, listed=%t: unexpected staged files %v, %v", name, listed, entries, err)
			}
			if entries, err := os.ReadDir(parent); err != nil || len(entries) != 1 {
				t.Fatalf("name %q, listed=%t: unexpected files outside staging %v, %v", name, listed, entries, err)
			}
		}
	}
}

func TestStageDoesNotFollowSBOMDirectorySymlink(t *testing.T) {
	dir, outside := t.TempDir(), t.TempDir()
	if err := os.Symlink(outside, filepath.Join(dir, "sbom")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	const artifact = "sbom/d12bb3db-2bbd-44fd-a7da-d09ddcc5cd1c.json"
	data := []byte("{}")
	files := []File{fileOf(configName, data), fileOf(scannerName, data), fileOf(artifact, data)}
	archive := restoreArchive(t, files, archiveEntry{artifact, data})
	if _, _, err := stage(archive, "", dir); err == nil {
		t.Fatal("staging accepted a redirected SBOM directory")
	}
	if entries, err := os.ReadDir(outside); err != nil || len(entries) != 0 {
		t.Fatalf("unexpected files outside staging: %v, %v", entries, err)
	}
}
