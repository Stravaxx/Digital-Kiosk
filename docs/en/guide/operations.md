# Operations

Use Dashboard, Ops, Alerts, Logs, and Storage for daily operation.

## Routine checks

- Screen heartbeat and pending commands;
- unread or unresolved alerts;
- upcoming calendar conflicts;
- storage quota and disk capacity;
- report delivery and SMTP health;
- database/readiness state.

## Incident recovery

1. Reproduce the failing route/page and record request id and timestamp.
2. Check network and authentication.
3. Verify the affected resource and permissions.
4. Inspect logs/audit without exposing secrets.
5. Restore or retry one change at a time.

Managed update installation and rollback are unavailable by default.
