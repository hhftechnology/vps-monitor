package api

import (
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"regexp/syntax"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/hhftechnology/vps-monitor/internal/logstore"
	"github.com/hhftechnology/vps-monitor/internal/models"
	"github.com/go-chi/chi/v5"
)

// validHistoryLevels are the level names accepted by the history log filter.
// UNKNOWN is included: unclassified lines are stored under it and a user may
// legitimately want to look at them.
var validHistoryLevels = map[string]bool{
	string(models.LogLevelTrace):   true,
	string(models.LogLevelDebug):   true,
	string(models.LogLevelInfo):    true,
	string(models.LogLevelWarn):    true,
	string(models.LogLevelError):   true,
	string(models.LogLevelFatal):   true,
	string(models.LogLevelPanic):   true,
	string(models.LogLevelUnknown): true,
}

// GetHistoryStatus reports whether log persistence is available, and how much
// disk the stored logs occupy against the configured caps. The frontend hides
// History mode when it is not enabled.
//
// With persistence disabled the response carries "enabled": false and nothing
// else: there is no database to size and the caps are not in force.
func (ar *APIRouter) GetHistoryStatus(w http.ResponseWriter, r *http.Request) {
	if ar.logStore == nil {
		WriteJsonResponse(w, http.StatusOK, map[string]any{"enabled": false})
		return
	}

	// A failed stat is reported as a zero size rather than a 500: the status
	// endpoint gates History mode in the frontend, and the store works whether
	// or not its file can be measured.
	size, err := ar.logStore.DBSize()
	if err != nil {
		log.Printf("history: measuring the log database failed: %v", err)
	}

	limits := ar.manager.LogStore()
	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"enabled":        true,
		"dbSizeBytes":    size,
		"perContainerMB": limits.PerContainerMB,
		"totalMB":        limits.TotalMB,
	})
}

// DeleteHistoryContainer purges every stored generation of one logical
// container. Destructive and irreversible, so the route is denied to
// read-scoped API tokens and blocked in read-only mode (see
// registerHistoryRoutes).
func (ar *APIRouter) DeleteHistoryContainer(w http.ResponseWriter, r *http.Request) {
	if ar.logStore == nil {
		WriteJsonResponse(w, http.StatusServiceUnavailable, map[string]string{
			"error": "log persistence is disabled",
		})
		return
	}

	name := strings.TrimSpace(chi.URLParam(r, "name"))
	if name == "" {
		http.Error(w, "container is required", http.StatusBadRequest)
		return
	}
	// The host is required, not defaulted: the same name can exist on several
	// hosts, and purging one host's history must never touch another's.
	host := strings.TrimSpace(r.URL.Query().Get("host"))
	if host == "" {
		http.Error(w, "host is required", http.StatusBadRequest)
		return
	}

	deleted, err := ar.logStore.DeleteContainer(r.Context(), host, name)
	if err != nil {
		if errors.Is(err, logstore.ErrContainerNotFound) {
			http.Error(w, "no stored logs for this container", http.StatusNotFound)
			return
		}
		log.Printf("history: deleting stored logs failed: %v", err)
		http.Error(w, "failed to delete stored logs", http.StatusInternalServerError)
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"message":      "stored logs deleted",
		"linesDeleted": deleted,
	})
}

// DeleteHistoryRemoved purges the stored logs of every container that no
// longer exists on any host. Guarded like DeleteHistoryContainer.
func (ar *APIRouter) DeleteHistoryRemoved(w http.ResponseWriter, r *http.Request) {
	if ar.logStore == nil {
		WriteJsonResponse(w, http.StatusServiceUnavailable, map[string]string{
			"error": "log persistence is disabled",
		})
		return
	}

	containers, lines, err := ar.logStore.DeleteRemoved(r.Context(), time.Now())
	if err != nil {
		log.Printf("history: deleting removed containers failed: %v", err)
		http.Error(w, "failed to delete stored logs", http.StatusInternalServerError)
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"message":           "stored logs deleted",
		"containersDeleted": containers,
		"linesDeleted":      lines,
	})
}

func (ar *APIRouter) DeleteHistoryAll(w http.ResponseWriter, r *http.Request) {
	if ar.logStore == nil {
		WriteJsonResponse(w, http.StatusServiceUnavailable, map[string]string{
			"error": "log persistence is disabled",
		})
		return
	}

	containers, lines, err := ar.logStore.DeleteAll(r.Context())
	if err != nil {
		log.Printf("history: deleting all stored logs failed: %v", err)
		http.Error(w, "failed to delete stored logs", http.StatusInternalServerError)
		return
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"message":           "stored logs deleted",
		"containersDeleted": containers,
		"linesDeleted":      lines,
	})
}

const maxHistoryContainersLimit = 500

// GetHistoryContainers lists the logical containers the store knows about.
// With no query parameters every container comes back. total counts the
// containers matching search; storedCount and removedCount ignore it.
func (ar *APIRouter) GetHistoryContainers(w http.ResponseWriter, r *http.Request) {
	params := r.URL.Query()

	sortBy := params.Get("sort")
	if sortBy != "" && sortBy != "name" && sortBy != "size" {
		http.Error(w, "invalid sort: expected name or size", http.StatusBadRequest)
		return
	}
	limit, ok := parseNonNegativeInt(w, params, "limit")
	if !ok {
		return
	}
	if limit > maxHistoryContainersLimit {
		http.Error(w, fmt.Sprintf("invalid limit: max is %d", maxHistoryContainersLimit), http.StatusBadRequest)
		return
	}
	offset, ok := parseNonNegativeInt(w, params, "offset")
	if !ok {
		return
	}

	all := []logstore.StoredContainer{}
	if ar.logStore != nil {
		stored, err := ar.logStore.ListContainers(r.Context())
		if err != nil {
			log.Printf("history: listing stored containers failed: %v", err)
			http.Error(w, "failed to list stored containers", http.StatusInternalServerError)
			return
		}
		all = stored
	}

	removed := 0
	for _, c := range all {
		if c.Removed {
			removed++
		}
	}

	containers := filterStoredContainers(all, params.Get("search"))
	if sortBy == "size" {
		sort.SliceStable(containers, func(i, j int) bool {
			if containers[i].StoredBytes != containers[j].StoredBytes {
				return containers[i].StoredBytes > containers[j].StoredBytes
			}
			return containers[i].Name < containers[j].Name
		})
	}
	total := len(containers)
	containers = containers[min(offset, total):]
	if limit > 0 {
		containers = containers[:min(limit, len(containers))]
	}

	WriteJsonResponse(w, http.StatusOK, map[string]any{
		"containers":   containers,
		"total":        total,
		"storedCount":  len(all),
		"removedCount": removed,
	})
}

func filterStoredContainers(all []logstore.StoredContainer, search string) []logstore.StoredContainer {
	needle := strings.ToLower(strings.TrimSpace(search))
	if needle == "" {
		return all
	}
	matched := []logstore.StoredContainer{}
	for _, c := range all {
		if strings.Contains(strings.ToLower(c.Name), needle) ||
			strings.Contains(strings.ToLower(c.Host), needle) ||
			strings.Contains(strings.ToLower(c.ComposeProject), needle) {
			matched = append(matched, c)
		}
	}
	return matched
}

func parseNonNegativeInt(w http.ResponseWriter, params url.Values, name string) (int, bool) {
	value := params.Get(name)
	if value == "" {
		return 0, true
	}
	parsed, err := strconv.Atoi(value)
	if err != nil || parsed < 0 {
		http.Error(w, fmt.Sprintf("invalid %s: expected a non-negative integer", name), http.StatusBadRequest)
		return 0, false
	}
	return parsed, true
}

// GetHistoryLogs returns one page of stored logs: of one logical container,
// one Compose project, or every container. Pages walk backwards through
// history: follow nextCursor for older lines. A page that hit the scan budget
// may hold fewer lines than asked, even none, and carries scannedTo.
func (ar *APIRouter) GetHistoryLogs(w http.ResponseWriter, r *http.Request) {
	if ar.logStore == nil {
		WriteJsonResponse(w, http.StatusServiceUnavailable, map[string]string{
			"error": "log persistence is disabled",
		})
		return
	}

	query, ok := parseHistoryQuery(w, r)
	if !ok {
		return
	}
	page, err := ar.logStore.Query(r.Context(), query)
	if err != nil {
		// A bad cursor or an uncompilable pattern is the caller's to fix, so it is
		// reported verbatim. Anything else is ours: it would leak driver errors and
		// file paths, so it is logged and answered generically.
		if errors.Is(err, logstore.ErrInvalidCursor) || isInvalidSearchPattern(err) {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		log.Printf("history: querying stored logs failed: %v", err)
		http.Error(w, "failed to query stored logs", http.StatusInternalServerError)
		return
	}

	logs := page.Entries
	if logs == nil {
		logs = []models.LogEntry{}
	}

	response := map[string]any{
		"logs":  logs,
		"count": len(logs),
	}
	if page.NextCursor != "" {
		response["nextCursor"] = page.NextCursor
	}
	if !page.ScannedTo.IsZero() {
		response["scannedTo"] = page.ScannedTo
	}
	WriteJsonResponse(w, http.StatusOK, response)
}

// parseHistoryQuery validates the query parameters and writes the 400 itself
// when one is bad, reporting ok=false.
func parseHistoryQuery(w http.ResponseWriter, r *http.Request) (logstore.LogQuery, bool) {
	params := r.URL.Query()

	query := logstore.LogQuery{
		Host:      params.Get("host"),
		Container: strings.TrimSpace(params.Get("container")),
		Project:   strings.TrimSpace(params.Get("project")),
		Search:    params.Get("search"),
		Cursor:    params.Get("cursor"),
	}

	for _, param := range []struct {
		name string
		dest *time.Time
	}{{"since", &query.Since}, {"until", &query.Until}} {
		value := params.Get(param.name)
		if value == "" {
			continue
		}
		parsed, err := time.Parse(time.RFC3339, value)
		if err != nil {
			http.Error(w, fmt.Sprintf("invalid %s: expected an RFC3339 timestamp", param.name), http.StatusBadRequest)
			return logstore.LogQuery{}, false
		}
		*param.dest = parsed
	}

	if levels := params.Get("levels"); levels != "" {
		for _, level := range strings.Split(levels, ",") {
			level = strings.ToUpper(strings.TrimSpace(level))
			if level == "" {
				continue
			}
			if !validHistoryLevels[level] {
				http.Error(w, fmt.Sprintf("invalid level: %s", level), http.StatusBadRequest)
				return logstore.LogQuery{}, false
			}
			query.Levels = append(query.Levels, level)
		}
	}

	fields, err := models.ParseFieldFilter(strings.Join(params["where"], " "))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return logstore.LogQuery{}, false
	}
	query.Fields = fields

	if regex := params.Get("regex"); regex != "" {
		parsed, err := strconv.ParseBool(regex)
		if err != nil {
			http.Error(w, "invalid regex: expected a boolean", http.StatusBadRequest)
			return logstore.LogQuery{}, false
		}
		query.Regex = parsed
	}

	if limit := params.Get("limit"); limit != "" {
		parsed, err := strconv.Atoi(limit)
		if err != nil {
			http.Error(w, "invalid limit: expected an integer", http.StatusBadRequest)
			return logstore.LogQuery{}, false
		}
		query.Limit = parsed
	}

	return query, true
}

// isInvalidSearchPattern reports whether the store rejected the query because
// its regex would not compile — a client error, not a server one. The store
// wraps regexp's own error, so it surfaces as a syntax error.
func isInvalidSearchPattern(err error) bool {
	var syntaxErr *syntax.Error
	return errors.As(err, &syntaxErr)
}
