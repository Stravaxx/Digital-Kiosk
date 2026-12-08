# Authentication

Digital Kiosk supports the bootstrap account, local login, panel sessions,
OIDC federation, mobile credentials, and Player Device tokens.

## Local login

The first account is created by bootstrap, then `/api/auth/login` establishes
the HttpOnly session cookie and returns a CSRF token. Mutations must send
`X-CSRF-Token` and preserve cookies.

Passwords must meet server validation (12 characters or more). Reset links are
single-use secrets. The logout endpoint removes session cookies.

## OIDC

OIDC configuration belongs in Settings or the protected system configuration.
Public settings never expose secrets. Callback and logout behavior can vary
with provider availability.

## Authorization

Permissions are attached to roles and memberships. Admin navigation is not
authorization. Every protected route validates the active instance and scope.
