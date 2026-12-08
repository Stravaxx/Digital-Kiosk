# Announcements

Announcements are separate from Message express/content replacement, playlists,
operational alerts, and the room calendar. They are saved as drafts in the
active instance and appear on Players only after publication.

## Create and publish

In **Announcements** (`/announcements`), create or edit a title and message,
choose a priority, set start and end dates with timezone offsets, and select
one or more screens in the active instance. The preview shows the message and
priority before publication.

The end date must be strictly later than the start date. Scheduled
announcements remain hidden until their start time and disappear at expiry. A
Player receives only published, enabled announcements within their validity
window that target its screen. Priority messages use a dedicated region and
do not replace the layout or room calendar.

Publishing creates the Player snapshot: later edits remain drafts until
published again. Unpublish an announcement to remove it immediately. Deletion
requires confirmation and is permanent.

## API

`/api/announcements` requires an administrator session and `assets:read` for
reads or `assets:write` for mutations. Target screens are validated against the
active instance.

See the [API reference](/en/reference/api#announcements) for routes and schema.
