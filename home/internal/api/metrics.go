package api

import (
	"fmt"
	"github.com/go-chi/chi/v5"
	"github.com/hhftechnology/vps-monitor/internal/models"
	"log"
	"net/http"
	"time"
)

const containerStatsBootstrapLimit = 60

func (ar *APIRouter) getContainerHistoricalAverages(host, containerID string) (models.HistoricalAverages, error) {
	if ar.statsDB == nil {
		return models.HistoricalAverages{}, fmt.Errorf("stats database not available")
	}
	return ar.statsDB.GetContainerHistoricalAverages(host, containerID, time.Now())
}

func (ar *APIRouter) getContainerHistoricalSamples(host, containerID string) ([]models.ContainerStats, error) {
	if ar.statsDB == nil {
		return nil, fmt.Errorf("stats database not available")
	}
	return ar.statsDB.GetRecentContainerStats(
		host,
		containerID,
		time.Now().Add(-12*time.Hour),
		containerStatsBootstrapLimit,
	)
}

func (ar *APIRouter) enrichContainersWithHistoricalStats(containers []models.ContainerInfo) {
	if ar.statsDB == nil {
		return
	}

	for i := range containers {
		history, err := ar.getContainerHistoricalAverages(containers[i].Host, containers[i].ID)
		if err != nil {
			log.Printf("failed to load container history for %s on %s: %v", containers[i].ID, containers[i].Host, err)
			continue
		}
		if history.HasData {
			containers[i].HistoricalStats = &models.HistoricalStats{
				CPU1h:     history.CPU1h,
				Memory1h:  history.Memory1h,
				CPU12h:    history.CPU12h,
				Memory12h: history.Memory12h,
			}
		}
	}
}
func (ar *APIRouter) GetContainerHistoricalStats(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	host := r.URL.Query().Get("host")

	if host == "" {
		http.Error(w, "host parameter is required", http.StatusBadRequest)
		return
	}

	if ar.statsDB == nil {
		http.Error(w, "stats history not available", http.StatusServiceUnavailable)
		return
	}

	history, err := ar.getContainerHistoricalAverages(host, id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	samples, err := ar.getContainerHistoricalSamples(host, id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	history.Samples = samples
	WriteJsonResponse(w, http.StatusOK, history)
}
