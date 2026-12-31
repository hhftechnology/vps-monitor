package models

// VolumeInfo represents the minimal volume information exposed by the API
type VolumeInfo struct {
	Name       string            `json:"name"`
	Driver     string            `json:"driver"`
	Mountpoint string            `json:"mountpoint"`
	Created    string            `json:"created"`
	Labels     map[string]string `json:"labels,omitempty"`
	Host       string            `json:"host"`
}
