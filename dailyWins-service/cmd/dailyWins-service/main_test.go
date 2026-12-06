package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"dailyWins-service/internal/auth"
	"dailyWins-service/internal/conf"
)

func TestRegistrationSettingByEnvironment(t *testing.T) {
	t.Setenv("AUTH_SECRET", strings.Repeat("x", 32))
	t.Setenv("AUTH_TTL_HOURS", "")
	t.Setenv("COOKIE_SECURE", "")
	t.Setenv("ALLOWED_ORIGINS", "")
	for _, tt := range []struct {
		env     string
		enabled bool
	}{
		{env: "local", enabled: false},
		{env: "prod", enabled: true},
	} {
		t.Run(tt.env, func(t *testing.T) {
			cfg, err := loadConfig("../../configs", tt.env)
			if err != nil {
				t.Fatal(err)
			}
			defer cfg.Close()
			var bootstrap conf.Bootstrap
			if err := cfg.Scan(&bootstrap); err != nil {
				t.Fatal(err)
			}
			options, err := auth.NewOptions(bootstrap.Auth)
			if err != nil {
				t.Fatal(err)
			}
			if options.RegistrationEnabled != tt.enabled {
				t.Fatalf("registration enabled = %v, want %v", options.RegistrationEnabled, tt.enabled)
			}
		})
	}
}

func TestLoadConfigResolvesProcessEnvironment(t *testing.T) {
	t.Setenv("DB_PASSWORD", "from-process")
	configDir := t.TempDir()
	content := []byte("data:\n  database:\n    password: \"${DB_PASSWORD}\"\n")
	if err := os.WriteFile(filepath.Join(configDir, "config.yaml"), content, 0o600); err != nil {
		t.Fatalf("write config file: %v", err)
	}

	cfg, err := loadConfig(configDir, "")
	if err != nil {
		t.Fatalf("loadConfig() error = %v", err)
	}
	defer cfg.Close()

	var bootstrap conf.Bootstrap
	if err := cfg.Scan(&bootstrap); err != nil {
		t.Fatalf("Scan() error = %v", err)
	}
	if got := bootstrap.Data.Database.Password; got != "from-process" {
		t.Fatalf("database password = %q, want process environment value", got)
	}
}
