package cli

import (
	"fmt"
	"os"
	"sort"
	"strings"

	"github.com/spf13/cobra"
)

func newLoginCmd(a *app) *cobra.Command {
	var name string

	cmd := &cobra.Command{
		Use:   "login --url <url> [--token <token>] [--name <context>]",
		Short: "Verify a server connection and save it as the current context",
		Long:  "Verify a server connection and save it as a context in the CLI config\nfile, making it the current context for future invocations.",
		Args:  cobra.NoArgs,
		RunE: a.run(func(cmd *cobra.Command, args []string) error {
			ctx := cmd.Context()
			if !cmd.Flags().Changed("url") {
				return fmt.Errorf("--url is required (example: vps-monitor login --url https://vps-monitor.example.com --token vpm_...)")
			}
			if name == "" {
				return fmt.Errorf("--name must not be empty")
			}
			serverURL := strings.TrimRight(a.url, "/")
			token := ""
			if cmd.Flags().Changed("token") {
				token = a.token
			}

			// Verify the connection with exactly what was given, ignoring
			// env vars and existing contexts.
			probe := newClient(serverURL, token)
			var health struct {
				Status string `json:"status"`
			}
			if err := probe.get(ctx, "/healthz", nil, &health); err != nil {
				return err
			}
			// Prove the token works (or that the server needs none): hit an
			// authenticated endpoint. A 401 carries the Settings hint.
			if err := probe.get(ctx, "/containers", nil, nil); err != nil {
				return err
			}

			err := updateConfig(func(cfg *cliConfig) error {
				cfg.setContext(name, contextConfig{URL: serverURL, Token: token})
				return nil
			})
			if err != nil {
				return err
			}

			if a.jsonOutput() {
				return a.printJSON(map[string]any{
					"message": "context saved",
					"context": name,
					"url":     serverURL,
					"token":   tokenPreview(token),
					"current": true,
				})
			}
			fmt.Printf("saved context %q (%s, token %s) and made it current\n", name, serverURL, tokenPreview(token))
			return nil
		}),
	}

	cmd.Flags().StringVar(&name, "name", "default", "name to save the context under")
	return cmd
}

func newLogoutCmd(a *app) *cobra.Command {
	return &cobra.Command{
		Use:   "logout [<context>]",
		Short: "Remove the saved token from a context (keeps its URL)",
		Args:  cobra.MaximumNArgs(1),
		RunE: a.run(func(cmd *cobra.Command, args []string) error {
			var name string
			err := updateConfig(func(cfg *cliConfig) error {
				name = cfg.CurrentContext
				if len(args) == 1 {
					name = args[0]
				}
				if name == "" {
					return fmt.Errorf("no current context; pass a context name (see: vps-monitor context list)")
				}
				return cfg.clearToken(name)
			})
			if err != nil {
				return err
			}

			if a.jsonOutput() {
				return a.printJSON(map[string]string{"message": "token removed", "context": name})
			}
			fmt.Printf("logged out of context %q (token removed, url kept)\n", name)
			return nil
		}),
	}
}

func newContextCmd(a *app) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "context",
		Short: "Manage saved server contexts",
	}
	cmd.AddCommand(newContextListCmd(a), newContextUseCmd(a), newContextRmCmd(a))
	return cmd
}

func newContextListCmd(a *app) *cobra.Command {
	return &cobra.Command{
		Use:   "list",
		Short: "List saved contexts",
		Args:  cobra.NoArgs,
		RunE: a.run(func(cmd *cobra.Command, args []string) error {
			path, err := configPath()
			if err != nil {
				return err
			}
			cfg, err := loadConfig(path)
			if err != nil {
				return err
			}

			names := make([]string, 0, len(cfg.Contexts))
			for name := range cfg.Contexts {
				names = append(names, name)
			}
			sort.Strings(names)

			if a.jsonOutput() {
				contexts := make([]map[string]any, 0, len(names))
				for _, name := range names {
					contexts = append(contexts, map[string]any{
						"name":    name,
						"url":     cfg.Contexts[name].URL,
						"token":   tokenPreview(cfg.Contexts[name].Token),
						"current": name == cfg.CurrentContext,
					})
				}
				return a.printJSON(map[string]any{
					"currentContext": cfg.CurrentContext,
					"contexts":       contexts,
				})
			}

			rows := make([][]string, 0, len(names))
			for _, name := range names {
				marker := ""
				if name == cfg.CurrentContext {
					marker = "*"
				}
				rows = append(rows, []string{marker, name, cfg.Contexts[name].URL, tokenPreview(cfg.Contexts[name].Token)})
			}
			renderTable(os.Stdout, []string{"CURRENT", "NAME", "URL", "TOKEN"}, rows)
			return nil
		}),
	}
}

func newContextUseCmd(a *app) *cobra.Command {
	return &cobra.Command{
		Use:   "use <name>",
		Short: "Make a saved context the current one",
		Args:  cobra.ExactArgs(1),
		RunE: a.run(func(cmd *cobra.Command, args []string) error {
			var contextURL string
			err := updateConfig(func(cfg *cliConfig) error {
				if err := cfg.useContext(args[0]); err != nil {
					return err
				}
				contextURL = cfg.Contexts[args[0]].URL
				return nil
			})
			if err != nil {
				return err
			}

			if a.jsonOutput() {
				return a.printJSON(map[string]string{"message": "context switched", "context": args[0]})
			}
			fmt.Printf("switched to context %q (%s)\n", args[0], contextURL)
			return nil
		}),
	}
}

func newContextRmCmd(a *app) *cobra.Command {
	return &cobra.Command{
		Use:   "rm <name>",
		Short: "Delete a saved context",
		Args:  cobra.ExactArgs(1),
		RunE: a.run(func(cmd *cobra.Command, args []string) error {
			err := updateConfig(func(cfg *cliConfig) error {
				return cfg.removeContext(args[0])
			})
			if err != nil {
				return err
			}

			if a.jsonOutput() {
				return a.printJSON(map[string]string{"message": "context removed", "context": args[0]})
			}
			fmt.Printf("removed context %q\n", args[0])
			return nil
		}),
	}
}
