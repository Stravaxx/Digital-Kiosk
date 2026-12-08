# OIDC configuration

OIDC is optional. Configure a provider and callback only after confirming the
identity provider, issuer/discovery endpoint or explicit endpoints, client id,
redirect URI, and role mapping.

The provider callback must return to the Digital Kiosk instance. Public
settings show only non-secret status. Never place client secrets in browser
code or documentation.

Failure modes include disabled OIDC, unavailable provider, and federated login
failure. Retain the provider event and server log context, not secret values.
