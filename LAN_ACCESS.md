# ATLAS LAN browser access

ATLAS includes LAN browser access in its production build. The Windows portable package bundles the web server, document collector, frontend, and Node.js runtime. No Node.js installation, source compilation, or Android APK is needed.

## Start ATLAS on Windows

1. Extract the complete `ATLAS-Windows-LAN-Full-Build.zip` package.
2. Double-click `Start-ATLAS.bat`.
3. On the first run, approve the Windows Firewall prompt. ATLAS adds an inbound TCP rule for port 3001 that applies only to the Private firewall profile and the local subnet.
4. The launcher opens ATLAS on the PC and prints the phone-access URL(s) in its console window.
5. Connect the phone to the same trusted Wi-Fi network and open the printed `http://<PC-IP>:3001` address in Chrome. Sign in with the same ATLAS account.

Double-click `Stop-ATLAS.bat` to stop the server and collector.

The launcher creates a server environment file on first run and generates unique cryptographic secrets. Existing `server/.env` configuration and `server/storage` data are not replaced when the package is extracted over an existing ATLAS folder. Database migrations are applied before the server starts.

## Built-in network behavior

Production ATLAS listens on all network interfaces by default and prints detected LAN addresses. To restrict the server to the PC only, set `SERVER_HOST=127.0.0.1` in `server/.env` and restart. Development mode retains its previous listener behavior.

The document collector is an internal service and binds to `127.0.0.1` by default; it is not exposed to other devices on the network.

## Requirements and limitations

- The phone and PC must be connected to the same non-isolated Wi-Fi network.
- Windows must classify the Wi-Fi network as **Private** for the automatic firewall rule to apply.
- ATLAS authentication remains in place. Use the existing ATLAS password or multi-user account.
- Do not forward port 3001 from the router or expose it to the public internet.
- Text chat and audio playback work over local HTTP. Chrome requires a secure context for microphone access from a remote LAN IP, so mobile voice input/hands-free requires HTTPS with a certificate trusted by the phone.
- Existing settings, models, chats, and documents remain in the existing ATLAS data folder when updating by extracting over the same installation directory. Back up that folder before replacing application files.
