# Calendar

## Browse and manage events

The **List** view keeps the past and upcoming event lists. **Day**, **Week**, and **Month** show the selected period. Use the arrows to move between periods and **Today** to return to the current date. Event times follow the browser's local time zone.

Search and available filters apply to period views. Select an event to open and edit it. Rooms must exist before they can be assigned to an event. In **Month** view, each block's height reflects its scheduled duration for that day; an event crossing midnight appears on each occupied day. The expanded block shows duration and room.

## Review room-occupancy durations

Open **Room occupancy** from the navigation. Select a date range and an IANA time zone; optionally filter by room ID or room status. Results are paginated and can be exported as CSV.

Duration is calculated from non-cancelled events assigned to each room. Overlaps are merged, and events are split across calendar days in the selected time zone. Actual elapsed time is used across daylight-saving changes. This measures planned occupancy, not physical presence. Deleted rooms remain identifiable through historical snapshots.

## Verify what appears on screen

1. Check the room, start/end times, and date.
2. Compare the time zone in Settings with the one selected for the report.
3. Confirm that the screen's layout can display calendar information.
4. Check the Player after its next synchronization.

If no event appears, check its date range, filters, and room. If times are shifted, compare the system, instance, and device time zones.

> Recurring events can be browsed in the calendar, but their expansion in historical reports has not been fully validated. Do not interpret those metrics as a measure of physical attendance.
