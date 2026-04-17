# systemctl-webview

A minimal web UI for managing `systemd` services on a local Linux machine.

## Run

```bash
npm install
npm start
```

Then open http://127.0.0.1:3000.

Service actions (start/stop/restart/enable/disable) run via `pkexec` and will prompt for authentication.
