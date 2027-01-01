# ATLAS phone browser access

The Windows desktop application includes phone/tablet browser access. No Android APK or separate browser frontend installation is required.

## First launch

1. Install and launch ATLAS normally on the Windows PC.
2. On first launch with LAN access enabled, Windows may show a User Account Control prompt so ATLAS can add a firewall rule. Approving it allows TCP port 3001 only on the **Private** firewall profile and only from the **local subnet**.
3. When ATLAS is ready, it displays the available phone URLs. It can copy the first URL to the PC clipboard.
4. Connect the phone to the same trusted Wi-Fi network and open the displayed address in Chrome. Sign in with the same ATLAS account.

The Atlas desktop window continues to use its loopback address on the PC; the phone uses the PC's LAN IPv4 address. The document collector, Ollama, and local TTS services remain bound to loopback and are not exposed to the network.

## Disable LAN access

In the Atlas user configuration file, set:

```dotenv
LAN_ACCESS_ENABLED=false
```

Restart Atlas. To re-enable, change it to `true` or remove the setting.

## Browser voice permissions

Text chat and audio playback work over local HTTP. Mobile Chrome requires HTTPS with a certificate trusted by the phone before a remote LAN page can use microphone APIs. Until trusted HTTPS is configured, microphone-based voice input and hands-free listening may not be available from the phone browser. The native desktop app remains available locally.

## Security

- Keep Windows' network profile set to **Private** on the trusted home Wi-Fi.
- The automatic firewall rule is limited to the Private profile and local subnet.
- Keep ATLAS authentication enabled and use a strong password.
- Do not create router port-forwarding rules or expose port 3001 to the public internet.
