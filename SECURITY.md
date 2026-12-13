# Security policy

The v2 alpha is for evaluation. Keep Node, the CLI, build tools and optional drivers patched. Run npm audit against your application's own lockfile and review advisories before every release.

Report sensitive issues privately through GitHub private vulnerability reporting when enabled. Otherwise contact the maintainer privately through their GitHub profile. Do not post secrets, personal data or exploit details on public issues. Provide the affected version, impact and a minimal sanitized reproduction.

## Deployment checklist

- Rotate any real credential used in the legacy configuration, including reused credentials. Earlier commits remain accessible.
- Use TLS at a trusted ingress, request rate limits, header and body limits, network access policies and a private metrics endpoint.
- Require explicit policies for sensitive routes, verify JWT signatures and claims, scope every data access and revoke expired or invalidated sessions. Follow [OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
- If adding cookies, configure Secure, HttpOnly, SameSite and CSRF protections. The built-in sessions use bearer headers.
- Never derive SQL identifiers, module names, model providers, tools or outbound destinations from untrusted input. Bound AI spend and authorize tool calls independently.
- Log request IDs and safe error categories. Do not put secrets into messages, HttpError details or metric names. Treat third-party code and generated npm scripts as trusted executable code.
