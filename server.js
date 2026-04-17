const express = require("express");
const { execFile } = require("child_process");
const path = require("path");

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function runSystemctl(args) {
  return new Promise((resolve, reject) => {
    execFile("systemctl", args, { timeout: 10000 }, (err, stdout, stderr) => {
      if (err && !stdout) {
        reject(new Error(stderr || err.message));
      } else {
        resolve(stdout);
      }
    });
  });
}

function parseServiceList(output) {
  const lines = output.trim().split("\n");
  // skip header line
  const services = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("LOAD") || line.startsWith("Legend:")) break;
    // Format: UNIT LOAD ACTIVE SUB DESCRIPTION
    const parts = line.split(/\s+/);
    if (parts.length < 4) continue;
    const unit = parts[0];
    if (!unit.endsWith(".service")) continue;
    services.push({
      unit,
      name: unit.replace(".service", ""),
      load: parts[1],
      active: parts[2],
      sub: parts[3],
      description: parts.slice(4).join(" "),
    });
  }
  return services;
}

// List all services
app.get("/api/services", async (req, res) => {
  try {
    const output = await runSystemctl([
      "list-units",
      "--type=service",
      "--all",
      "--no-pager",
      "--no-legend",
      "--plain",
    ]);
    const lines = output.trim().split("\n");
    const services = [];
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 4) continue;
      const unit = parts[0];
      // strip the bullet prefix systemctl sometimes adds
      const cleanUnit = unit.replace(/^[●•]\s*/, "");
      if (!cleanUnit.endsWith(".service")) continue;
      services.push({
        unit: cleanUnit,
        name: cleanUnit.replace(".service", ""),
        load: parts[1],
        active: parts[2],
        sub: parts[3],
        description: parts.slice(4).join(" "),
      });
    }

    // get enabled/disabled status
    const enabledOutput = await runSystemctl([
      "list-unit-files",
      "--type=service",
      "--no-pager",
      "--no-legend",
      "--plain",
    ]);
    const enabledMap = {};
    for (const line of enabledOutput.trim().split("\n")) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2) {
        enabledMap[parts[0]] = parts[1];
      }
    }

    for (const svc of services) {
      svc.enabled = enabledMap[svc.unit] || "unknown";
    }

    res.json(services);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Service actions: start, stop, restart, enable, disable
const ALLOWED_ACTIONS = ["start", "stop", "restart", "enable", "disable"];

app.post("/api/services/:name/:action", async (req, res) => {
  const { name, action } = req.params;

  if (!ALLOWED_ACTIONS.includes(action)) {
    return res.status(400).json({ error: `Invalid action: ${action}` });
  }

  // Validate service name to prevent injection
  if (!/^[\w@\-.:]+$/.test(name)) {
    return res.status(400).json({ error: "Invalid service name" });
  }

  const unit = name.endsWith(".service") ? name : `${name}.service`;

  try {
    await new Promise((resolve, reject) => {
      execFile(
        "pkexec",
        ["systemctl", action, unit],
        { timeout: 30000 },
        (err, stdout, stderr) => {
          if (err) reject(new Error(stderr || err.message));
          else resolve(stdout);
        }
      );
    });
    res.json({ ok: true, message: `${action} ${unit} succeeded` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get detailed status of a service
app.get("/api/services/:name/status", async (req, res) => {
  const { name } = req.params;
  if (!/^[\w@\-.:]+$/.test(name)) {
    return res.status(400).json({ error: "Invalid service name" });
  }
  const unit = name.endsWith(".service") ? name : `${name}.service`;
  try {
    const output = await runSystemctl(["status", unit, "--no-pager"]);
    res.json({ status: output });
  } catch (err) {
    // systemctl status returns exit code 3 for inactive services but still outputs
    res.json({ status: err.message });
  }
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`systemctl-webview running at http://127.0.0.1:${PORT}`);
});
