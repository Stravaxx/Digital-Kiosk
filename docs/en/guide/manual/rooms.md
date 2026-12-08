# Rooms

Rooms identify the locations used by calendar events and screen/event views.

## Create and edit rooms

The **Rooms** page lists rooms in a table. Create a room or edit its name, number, location, and capacity using the page controls. Room numbers must be unique.

A room referenced by an event cannot be deleted. The UI reports the conflict and the API also rejects the deletion. Remove or reassign the affected events first.

Room snapshots and usage records retain the known room ID and name so historical data remains interpretable after a room is deleted. These historical records do not replace active references; resolve those before attempting deletion.

## If a room is missing

Confirm that it was saved, check the active filters, and verify that the screen's assigned layout displays room events. Player data may take time to refresh.

## Historical room data

Room snapshots and daily usage records preserve historical room information after a room is deleted. Back up the database before running a migration or maintenance operation. A rollback script that removes these records also removes their history; only run it after explicitly accepting that data loss.
