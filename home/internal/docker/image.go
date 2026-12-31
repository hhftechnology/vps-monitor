package docker

import (
	"context"
	"io"
	"time"

	"github.com/docker/docker/api/types/image"
	"github.com/hhftechnology/vps-monitor/internal/models"
)

// GetImage returns details of a specific image
func (c *MultiHostClient) GetImage(ctx context.Context, hostName, imageID string) (*models.ImageInfo, error) {
	apiClient, err := c.GetClient(hostName)
	if err != nil {
		return nil, err
	}

	inspect, _, err := apiClient.ImageInspectWithRaw(ctx, imageID)
	if err != nil {
		return nil, err
	}

	// Parse created time from string
	var createdUnix int64
	if t, err := time.Parse(time.RFC3339, inspect.Created); err == nil {
		createdUnix = t.Unix()
	}

	var labels map[string]string
	if inspect.Config != nil {
		labels = inspect.Config.Labels
	}

	return &models.ImageInfo{
		ID:          inspect.ID,
		RepoTags:    inspect.RepoTags,
		RepoDigests: inspect.RepoDigests,
		Size:        inspect.Size,
		VirtualSize: inspect.VirtualSize,
		Created:     createdUnix,
		Labels:      labels,
		Host:        hostName,
	}, nil
}

// RemoveImage removes an image from a host
func (c *MultiHostClient) RemoveImage(ctx context.Context, hostName, imageID string, force bool) (*models.ImageRemoveResult, error) {
	apiClient, err := c.GetClient(hostName)
	if err != nil {
		return nil, err
	}

	responses, err := apiClient.ImageRemove(ctx, imageID, image.RemoveOptions{
		Force:         force,
		PruneChildren: true,
	})
	if err != nil {
		return nil, err
	}

	result := &models.ImageRemoveResult{}
	for _, resp := range responses {
		if resp.Untagged != "" {
			result.Untagged = append(result.Untagged, resp.Untagged)
		}
		if resp.Deleted != "" {
			result.Deleted = append(result.Deleted, resp.Deleted)
		}
	}

	return result, nil
}

// PullImage pulls an image and returns a reader for progress
func (c *MultiHostClient) PullImage(ctx context.Context, hostName, imageName string) (io.ReadCloser, error) {
	apiClient, err := c.GetClient(hostName)
	if err != nil {
		return nil, err
	}

	reader, err := apiClient.ImagePull(ctx, imageName, image.PullOptions{})
	if err != nil {
		return nil, err
	}

	return reader, nil
}
