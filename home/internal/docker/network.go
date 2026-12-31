package docker

import (
	"context"
	"strings"

	"github.com/docker/docker/api/types/network"
	"github.com/hhftechnology/vps-monitor/internal/models"
)

// GetNetworkDetails returns detailed information about a network
func (c *MultiHostClient) GetNetworkDetails(ctx context.Context, hostName, networkID string) (*models.NetworkDetails, error) {
	apiClient, err := c.GetClient(hostName)
	if err != nil {
		return nil, err
	}

	net, err := apiClient.NetworkInspect(ctx, networkID, network.InspectOptions{Verbose: true})
	if err != nil {
		return nil, err
	}

	// Build IPAM config
	ipam := models.IPAMConfig{
		Driver:  net.IPAM.Driver,
		Options: net.IPAM.Options,
	}
	for _, cfg := range net.IPAM.Config {
		ipam.Config = append(ipam.Config, models.IPAMPool{
			Subnet:  cfg.Subnet,
			Gateway: cfg.Gateway,
			IPRange: cfg.IPRange,
		})
	}

	// Build connected containers list
	containers := make([]models.NetworkContainer, 0, len(net.Containers))
	for id, ctr := range net.Containers {
		containers = append(containers, models.NetworkContainer{
			ContainerID:   id,
			ContainerName: strings.TrimPrefix(ctr.Name, "/"),
			IPv4Address:   ctr.IPv4Address,
			IPv6Address:   ctr.IPv6Address,
			MacAddress:    ctr.MacAddress,
		})
	}

	return &models.NetworkDetails{
		ID:         net.ID,
		Name:       net.Name,
		Driver:     net.Driver,
		Scope:      net.Scope,
		Internal:   net.Internal,
		EnableIPv6: net.EnableIPv6,
		Labels:     net.Labels,
		Host:       hostName,
		IPAM:       ipam,
		Containers: containers,
		Options:    net.Options,
		Created:    net.Created.String(),
	}, nil
}
