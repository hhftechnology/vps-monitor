package config

import (
	"log"
	"os"
	"strings"
)

type DockerHost struct {
	Name string `json:"name"`
	Host string `json:"host"`
}

type CoolifyHostConfig struct {
	HostName string `json:"hostName"`
	APIURL   string `json:"apiURL"`
	APIToken string `json:"apiToken"`
}

type DokployHostConfig struct {
	HostName string `json:"hostName"`
	APIURL   string `json:"apiURL"`
	APIToken string `json:"apiToken"`
	ServerID string `json:"serverId"`
}

type Config struct {
	Hostname     string
	Alerts       AlertConfig
	Stats        StatsConfig
	Bot          BotConfig
	Scanner      ScannerConfig
	DokployHosts []DokployHostConfig
	ReadOnly     bool
	DockerHosts  []DockerHost
	CoolifyHosts []CoolifyHostConfig
}

func NewConfig() *Config {
	isReadOnlyMode := os.Getenv("READONLY_MODE") == "true"
	dockerHosts := parseDockerHosts()

	// if we don't have any docker hosts, we should default back to
	// the local Docker or Podman socket on the machine running vps-monitor.
	if len(dockerHosts) == 0 {
		dockerHosts = []DockerHost{DefaultLocalHost()}
	}

	coolifyHosts := parseCoolifyHostConfigs()

	if len(coolifyHosts) > 0 {
		hostSet := make(map[string]bool, len(dockerHosts))
		for _, dh := range dockerHosts {
			hostSet[dh.Name] = true
		}
		for _, ch := range coolifyHosts {
			if !hostSet[ch.HostName] {
				log.Printf("Warning: COOLIFY_CONFIGS references unknown Docker host %q (not found in DOCKER_HOSTS)", ch.HostName)
			}
		}
	}

	alerts := parseAlertConfig()
	return &Config{
		Hostname:     os.Getenv("HOSTNAME_OVERRIDE"),
		Alerts:       alerts,
		Stats:        parseStatsConfig(alerts.CheckInterval),
		Bot:          parseBotConfig(),
		Scanner:      parseScannerConfig(),
		ReadOnly:     isReadOnlyMode,
		DockerHosts:  dockerHosts,
		CoolifyHosts: coolifyHosts,
		DokployHosts: parseDokployHostConfigs(),
	}
}

func parseDockerHosts() []DockerHost {
	// Format: DOCKER_HOSTS=local=unix:///var/run/docker.sock,remote=ssh://root@X.X.X.X
	dockerHosts := os.Getenv("DOCKER_HOSTS")
	if dockerHosts == "" {
		return []DockerHost{}
	}

	dockerHostsList := []DockerHost{}

	dockerHostStrings := strings.SplitSeq(dockerHosts, ",")
	for dockerHostString := range dockerHostStrings {
		parts := strings.SplitN(strings.TrimSpace(dockerHostString), "=", 2)
		if len(parts) != 2 {
			log.Fatalf("Invalid DOCKER_HOSTS format: %s (expected format: name=host)", dockerHostString)
		}

		name := strings.TrimSpace(parts[0])
		host := strings.TrimSpace(parts[1])
		if name == "" || host == "" {
			log.Fatalf("Invalid DOCKER_HOSTS format: %s (name and host cannot be empty)", dockerHostString)
		}

		dockerHostsList = append(dockerHostsList, DockerHost{Name: name, Host: host})
	}

	return dockerHostsList
}

func parseCoolifyHostConfigs() []CoolifyHostConfig {
	// Format: COOLIFY_CONFIGS=hostA|https://coolify-a.com|tokenA,hostB|https://coolify-b.com|tokenB
	raw := os.Getenv("COOLIFY_CONFIGS")
	if raw == "" {
		return []CoolifyHostConfig{}
	}

	var configs []CoolifyHostConfig
	seen := make(map[string]bool)

	entries := strings.SplitSeq(raw, ",")
	for entry := range entries {
		entry = strings.TrimSpace(entry)
		parts := strings.SplitN(entry, "|", 3)
		if len(parts) != 3 {
			log.Fatal("Invalid COOLIFY_CONFIGS format: expected hostName|apiURL|apiToken")
		}

		hostName := strings.TrimSpace(parts[0])
		apiURL := strings.TrimSpace(parts[1])
		apiToken := strings.TrimSpace(parts[2])

		if hostName == "" || apiURL == "" || apiToken == "" {
			log.Fatal("Invalid COOLIFY_CONFIGS format: hostName, apiURL, and apiToken cannot be empty")
		}

		if seen[hostName] {
			log.Fatalf("Duplicate host name in COOLIFY_CONFIGS: %s", hostName)
		}
		seen[hostName] = true

		apiURL = strings.TrimRight(apiURL, "/")
		configs = append(configs, CoolifyHostConfig{HostName: hostName, APIURL: apiURL, APIToken: apiToken})
	}

	return configs
}

// DOKPLOY_CONFIGS uses hostName|apiURL|apiToken|serverId; an empty serverId means the instance's local server.
func parseDokployHostConfigs() []DokployHostConfig {
	raw := os.Getenv("DOKPLOY_CONFIGS")
	var hosts []DokployHostConfig
	if raw == "" {
		return hosts
	}
	seen := map[string]bool{}
	for _, entry := range strings.Split(raw, ",") {
		parts := strings.Split(strings.TrimSpace(entry), "|")
		if len(parts) != 4 {
			log.Fatal("Invalid DOKPLOY_CONFIGS: expected hostName|apiURL|apiToken|serverId")
		}
		for i := range parts {
			parts[i] = strings.TrimSpace(parts[i])
		}
		if parts[0] == "" || parts[1] == "" || parts[2] == "" || seen[parts[0]] {
			log.Fatal("Invalid or duplicate DOKPLOY_CONFIGS host")
		}
		seen[parts[0]] = true
		hosts = append(hosts, DokployHostConfig{HostName: parts[0], APIURL: parts[1], APIToken: parts[2], ServerID: parts[3]})
	}
	return hosts
}
