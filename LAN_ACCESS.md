# ATLAS LAN browser access

ATLAS can be opened from a phone or tablet browser on the same trusted Wi-Fi network. No Android APK is required for this first phase. The `ATLAS LAN browser build` GitHub Actions workflow checks the changed server files, lints and builds the frontend, then publishes a downloadable browser UI bundle.

## 1. Enable LAN listening

Set an explicit listener address in the server environment file used by your installation:

```dotenv
SERVER_HOST=0.0.0.0
SERVER_PORT=3001
```

Use the environment file loaded by the way you launch ATLAS:
- Production server: `server/.env`
- Development server: `server/.env.development`

Restart ATLAS after changing the setting. On startup, the server prints the LAN URLs it detects. To restrict access to the PC only, set `SERVER_HOST=127.0.0.1` and restart. Leaving `SERVER_HOST` unset preserves the previous Node default binding behavior.

## 2. Allow the port through Windows Firewall

On the Windows PC, open PowerShell as Administrator and add a private-network-only rule for the default port:

```powershell
New-NetFirewallRule -DisplayName "ATLAS LAN (TCP 3001)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3001 -Profile Private -RemoteAddress LocalSubnet
```

If ATLAS uses a different server port, replace `3001` in the command. Remove the rule when you no longer need LAN access:

```powershell
Remove-NetFirewallRule -DisplayName "ATLAS LAN (TCP 3001)"
```

Do not enable this rule for the Public firewall profile, and do not forward the port from your router to the internet.

## 3. Connect from Chrome

1. Connect the phone and PC to the same Wi-Fi network. Guest Wi-Fi networks or router client-isolation settings may block device-to-device traffic.
2. On the PC, run `ipconfig` and find the active network adapter's IPv4 address.
3. On the phone, open Chrome and visit `http://<PC-IPv4-address>:3001` (replace the placeholder with the address printed by ATLAS or shown by `ipconfig`).
4. Sign in using your ATLAS account.

This assumes a production/self-hosted build where the server serves the built frontend from `server/public`. In a separate Vite development setup, the frontend is normally on port 3000 and its `VITE_API_BASE` must point to the PC's LAN address, for example `http://<PC-IPv4-address>:3001/api`.

## 4. Phone browser and voice support

The UI already contains mobile-specific layouts. The viewport settings in this branch also account for modern mobile browser safe areas and the changing visible height when the browser controls or on-screen keyboard appear.

Text chat and audio playback can be tested over local HTTP. Browser microphone access is different: Chrome requires a secure context for microphone APIs on a remote LAN address. Full voice input/hands-free testing therefore needs HTTPS with a certificate valid for the LAN hostname or IP address and trusted by the phone. The existing server supports HTTPS through `ENABLE_HTTPS`, `HTTPS_KEY_PATH`, and `HTTPS_CERT_PATH`; this branch makes the host binding apply to HTTPS as well.

## Security notes

- Keep ATLAS authentication enabled and use a strong password.
- Only enable LAN access on a private, trusted network.
- Set `SERVER_HOST=127.0.0.1` for PC-only access. The default Node listener behavior is preserved when `SERVER_HOST` is unset.
- Do not expose the server port to the public internet.
