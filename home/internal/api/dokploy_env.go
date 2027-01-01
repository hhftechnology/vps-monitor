package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/hhftechnology/vps-monitor/internal/coolify"
	"github.com/hhftechnology/vps-monitor/internal/deployment"
	"github.com/hhftechnology/vps-monitor/internal/dokploy"
	"github.com/docker/docker/api/types/container"
)

// dokployMessage capitalizes a Dokploy client error for display. Go error
// strings start lowercase, and these reach the UI verbatim.
func dokployMessage(err error) string {
	message := err.Error()
	if message == "" {
		return message
	}
	return strings.ToUpper(message[:1]) + message[1:]
}

// handleDokployEnvironment returns false only for containers whose environment
// should follow the existing Docker or Coolify path.
func (ar *APIRouter) handleDokployEnvironment(w http.ResponseWriter, r *http.Request, host, id string, inspect container.InspectResponse) bool {
	labels := inspect.Config.Labels
	if labels[coolify.LabelManaged] == "true" {
		return false
	}
	client := ar.registry.Dokploy().GetClient(host)
	hinted := deployment.DokployHint(labels)
	swarm := deployment.SwarmManaged(labels)
	compose := labels["com.docker.compose.project"] != ""
	selected := r.URL.Query().Get("resource")
	direct := r.URL.Query().Get("platform") == "docker" && r.URL.Query().Get("confirmed") == "true"
	if direct && !hinted && !swarm {
		return false
	}
	if client == nil {
		if hinted {
			http.Error(w, "This container is managed by Dokploy. Connect its instance and server in Settings to edit the saved environment", http.StatusConflict)
			return true
		}
		if swarm {
			http.Error(w, "This container belongs to a Swarm service. Connect its deployment platform to edit the saved environment", http.StatusConflict)
			return true
		}
		if selected != "" {
			http.Error(w, "No Dokploy integration is configured for this host", http.StatusConflict)
			return true
		}
		return false
	}
	// Standalone containers on a connected host retain direct editing. Known
	// Compose/Swarm workloads require an explicit platform mapping instead.
	if !hinted && !swarm && !compose && selected == "" {
		return false
	}
	for _, entry := range inspect.Config.Env {
		if strings.HasPrefix(entry, "DOKPLOY_DEPLOY_URL=") {
			http.Error(w, "Dokploy preview environments must be edited and deployed in Dokploy", http.StatusConflict)
			return true
		}
	}
	inventory, err := client.Inventory(r.Context())
	if err != nil {
		if hinted || swarm {
			http.Error(w, dokployMessage(err)+". Direct container recreation is unavailable for this workload", http.StatusBadGateway)
			return true
		}
		// Ownership cannot be checked, but nothing marks this Compose workload
		// as Dokploy's, so the caller may still choose the runtime editor.
		if selected == "" && r.Method == http.MethodGet {
			WriteJsonResponse(w, 200, map[string]any{"source": "dokploy", "env": map[string]string{}, "resources": []dokploy.Resource{}, "mapping_required": true, "plain_compose_allowed": true, "inventory_error": dokployMessage(err), "instance_url": ar.dokployInstanceURL(host), "workload": inspect.Name})
			return true
		}
		http.Error(w, dokployMessage(err), http.StatusBadGateway)
		return true
	}
	resources := inventory.Resources
	for _, res := range resources {
		for _, preview := range res.PreviewNames {
			if preview != "" && (preview == labels["com.docker.swarm.service.name"] || preview == labels["com.docker.compose.project"]) {
				http.Error(w, "Dokploy preview environments are unsupported here. Edit and deploy the preview in Dokploy; production configuration will not be changed", http.StatusConflict)
				return true
			}
		}
	}
	dokployID := deployment.DokployResourceID(labels)
	if inventory.Databases[dokployID] {
		http.Error(w, "Dokploy databases are unsupported here. Edit this database's environment in Dokploy", http.StatusConflict)
		return true
	}
	if selected == "" {
		if r.Method != http.MethodGet {
			http.Error(w, "Confirm the owning Dokploy application or Compose deployment before editing", http.StatusConflict)
			return true
		}
		// Dokploy's own label names the resource outright. Containers deployed
		// before Dokploy added it are matched by deployment name.
		suggested := make([]string, 0)
		for _, res := range resources {
			byID := dokployID != "" && res.ID == dokployID
			byName := dokployID == "" && res.AppName != "" && (res.AppName == labels["com.docker.compose.project"] || res.AppName == labels["com.docker.swarm.service.name"] || res.AppName == labels["com.docker.stack.namespace"])
			if byID || byName {
				suggested = append(suggested, string(res.Type)+"/"+res.ID)
			}
		}
		WriteJsonResponse(w, 200, map[string]any{"source": "dokploy", "env": map[string]string{}, "suggested_resources": suggested, "resources": resources, "mapping_required": true, "plain_compose_allowed": !hinted && !swarm, "instance_url": ar.dokployInstanceURL(host), "workload": inspect.Name, "mapping_key": dokployMappingKey(labels), "workload_service": workloadService(labels)})
		return true
	}
	var owner *dokploy.Resource
	for i := range resources {
		if resources[i].ID == selected && string(resources[i].Type) == r.URL.Query().Get("resource_type") {
			owner = &resources[i]
			break
		}
	}
	if owner == nil {
		http.Error(w, "The selected Dokploy resource is unavailable on this server. Choose the deployment again", http.StatusConflict)
		return true
	}
	if dokployID != "" && owner.ID != dokployID {
		http.Error(w, "Dokploy deployed this container from a different resource. Choose the deployment again", http.StatusConflict)
		return true
	}
	if r.URL.Query().Get("mapping_revision") != owner.MappingRevision {
		http.Error(w, "The Dokploy connection or deployment name changed. Choose the deployment again", http.StatusConflict)
		return true
	}
	if r.URL.Query().Get("confirmed") != "true" {
		http.Error(w, "Explicit confirmation of this container's Dokploy mapping is required", http.StatusConflict)
		return true
	}
	var store dokploy.EnvironmentStore = client
	if r.Method == http.MethodGet {
		env, err := store.ReadEnvironment(r.Context(), *owner)
		if err != nil {
			http.Error(w, dokployMessage(err), http.StatusBadGateway)
			return true
		}
		WriteJsonResponse(w, 200, map[string]any{"source": "dokploy", "env": map[string]string{}, "resource": owner, "configuration": env, "instance_url": ar.dokployInstanceURL(host)})
		return true
	}
	if r.Method == http.MethodPut {
		var req struct {
			Text     *string `json:"text"`
			Revision string  `json:"revision"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Text == nil {
			http.Error(w, "Saved environment text and revision are required", 400)
			return true
		}
		env, err := store.SaveEnvironment(r.Context(), *owner, *req.Text, req.Revision)
		if err != nil {
			status := http.StatusBadGateway
			if errors.Is(err, dokploy.ErrStaleEnvironment) {
				status = http.StatusConflict
			}
			WriteJsonResponse(w, status, map[string]any{"message": dokployMessage(err), "saved": nil, "applied": false, "reload_required": true})
			return true
		}
		WriteJsonResponse(w, 200, map[string]any{"saved": true, "applied": false, "configuration": env, "message": "Environment saved in Dokploy. Deploy separately to apply it"})
		return true
	}
	if r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/deploy") {
		// The deployment this queues starts after the newest one now, by
		// Dokploy's own clock.
		after, err := client.LastDeploymentStart(r.Context(), *owner)
		if err != nil {
			http.Error(w, dokployMessage(err)+". No deployment was requested", http.StatusBadGateway)
			return true
		}
		if err := store.Deploy(r.Context(), *owner); err != nil {
			http.Error(w, dokployMessage(err)+". Saved configuration remains in Dokploy; check deployment progress before retrying", http.StatusBadGateway)
			return true
		}
		WriteJsonResponse(w, http.StatusAccepted, map[string]any{"message": "Dokploy deployment requested", "applied": false, "after_deployment": formatDeploymentStart(after)})
		return true
	}
	http.Error(w, "Unsupported Dokploy environment operation", http.StatusMethodNotAllowed)
	return true
}

// ownedByDokploy reports whether Dokploy deployed a container. Dokploy up to
// v0.30.8 leaves nothing of its own on a Swarm task, so its service or stack
// name is checked against the deployments of the host's Dokploy connection.
func (ar *APIRouter) ownedByDokploy(ctx context.Context, host string, labels map[string]string) bool {
	if deployment.DokployHint(labels) {
		return true
	}
	client := ar.registry.Dokploy().GetClient(host)
	if client == nil {
		return false
	}
	for _, name := range deployment.SwarmDeploymentNames(labels) {
		if client.OwnsAppName(ctx, name) {
			return true
		}
	}
	return false
}

// dokployMappingKey names the workload a confirmed mapping is remembered for.
// Swarm replaces task containers on every deployment, and Compose recreates
// its containers, so the container ID would forget the mapping each time.
func dokployMappingKey(labels map[string]string) string {
	for _, key := range []string{"com.docker.stack.namespace", "com.docker.swarm.service.name", "com.docker.compose.project"} {
		if labels[key] != "" {
			return key + "=" + labels[key]
		}
	}
	return ""
}

// formatDeploymentStart is "" when the resource had never been deployed.
func formatDeploymentStart(start time.Time) string {
	if start.IsZero() {
		return ""
	}
	return start.Format(time.RFC3339Nano)
}

// workloadService names the Compose or Swarm service a container runs for,
// which finds its replacement after a deployment.
func workloadService(labels map[string]string) string {
	if service := labels["com.docker.compose.service"]; service != "" {
		return service
	}
	return labels["com.docker.swarm.service.name"]
}

func (ar *APIRouter) dokployInstanceURL(host string) string {
	for _, h := range ar.registry.Config().DokployHosts {
		if h.HostName == host {
			return dokploy.InstanceURL(h.APIURL)
		}
	}
	return ""
}
