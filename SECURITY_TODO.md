# Rento authentication follow-up

## Before enabling production traffic

- Require MFA for admins before issuing tokens. Add enrollment, recovery and login throttling. Restrict initial admin provisioning to an audited operator workflow.
- Configure a production SMS provider and stable, independently managed OTP and JWT keys. Add key rotation with overlapping public keys. Keep the local OTP preview and local admin bootstrap confined to isolated development databases.
- Rotate refresh tokens atomically, detect reuse and revoke the affected token family. Decide how to invalidate access tokens immediately after logout or account suspension. Today logout revokes refresh access and existing access tokens expire after 15 minutes.
- Review resource ownership and role checks across services. Replace delegated bearer forwarding with scoped service credentials where needed. Configure TLS, gateway routing and network restrictions on internal endpoints.
- Audit mobile account recovery, legacy dealer linking, signup enumeration and rate limits across phones, devices and IPs. Require proof of ownership before linking a legacy subject. Never link by matching an unverified contact phone alone.
- Complete the KYC document policy before enabling approval outside local development. Review the manual approval switch, development headers and profile isolation before deployment.
- Use protected Android storage. If a browser client is added, use secure HttpOnly refresh cookies with CSRF protection and explicit CORS origins. The current endpoints accept JSON for the native client.
- Add audit events with credential and personal data redaction. Test replay, role escalation, cross-dealer access, key rotation and provider failures.
