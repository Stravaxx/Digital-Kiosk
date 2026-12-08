import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_timezone/flutter_timezone.dart';

import 'mobile_session.dart';

enum CalendarViewMode { day, week, month }

String _calendarText(BuildContext context, String french, String english) =>
    Localizations.localeOf(context).languageCode == 'fr' ? french : english;

DateTime _dateOnly(DateTime value) =>
    DateTime(value.year, value.month, value.day);

DateTime _addCalendarDays(DateTime value, int days) =>
    DateTime(value.year, value.month, value.day + days);

int _calendarDayOffset(DateTime from, DateTime to) => DateTime.utc(
      to.year,
      to.month,
      to.day,
    ).difference(DateTime.utc(from.year, from.month, from.day)).inDays;

bool _eventOccursOnDate(_CalendarEvent event, DateTime date) {
  final firstDay = _dateOnly(event.startsAt);
  final lastDay = _dateOnly(
    event.endsAt.subtract(const Duration(milliseconds: 1)),
  );
  return !date.isBefore(firstDay) && !date.isAfter(lastDay);
}

Future<String> _deviceTimeZone() async =>
    (await FlutterTimezone.getLocalTimezone()).identifier;

class CalendarPage extends StatefulWidget {
  const CalendarPage({
    super.key,
    required this.session,
    this.timeZoneProvider = _deviceTimeZone,
  });

  final MobileSession session;
  final Future<String> Function() timeZoneProvider;

  @override
  State<CalendarPage> createState() => _CalendarPageState();
}

class _CalendarPageState extends State<CalendarPage> {
  CalendarViewMode _view = CalendarViewMode.week;
  DateTime _selectedDate = _dateOnly(DateTime.now());
  late Future<List<Map<String, dynamic>>> _eventsFuture;
  Map<String, String> _roomNames = {};
  Set<String> _selectedRoomIds = {};
  String? _roomError;
  String _eventSort = 'date';
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _eventsFuture = _loadEvents();
    _loadRoomNames();
    _refreshTimer = Timer.periodic(
      const Duration(seconds: 60),
      (_) {
        if (mounted && widget.session.isConnected) _reload();
      },
    );
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _loadRoomNames() async {
    try {
      final rooms = await widget.session.loadRooms();
      if (!mounted) return;
      setState(() {
        _roomNames = {
          for (final room in rooms)
            if (room['id'] != null) room['id'].toString(): _roomLabel(room),
        };
        _roomError = null;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _roomError = error.toString());
    }
  }

  Future<void> _selectRooms() async {
    final selectedRoomIds = await showDialog<Set<String>>(
      context: context,
      builder: (context) {
        var draftSelection = Set<String>.of(_selectedRoomIds);
        final rooms = _roomNames.entries.toList()
          ..sort((a, b) => a.value.compareTo(b.value));
        return StatefulBuilder(
          builder: (context, setDialogState) => AlertDialog(
            title: Text(_calendarText(
              context,
              'Filtrer par salle',
              'Filter by room',
            )),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(_calendarText(
                    context,
                    'Aucune sélection affiche toutes les salles.',
                    'With no rooms selected, all rooms are shown.',
                  )),
                  const SizedBox(height: 12),
                  TextButton(
                    onPressed: () => setDialogState(draftSelection.clear),
                    child: Text(_calendarText(
                      context,
                      'Toutes les salles',
                      'All rooms',
                    )),
                  ),
                  for (final room in rooms)
                    FilterChip(
                      label: Text(room.value),
                      selected: draftSelection.contains(room.key),
                      onSelected: (selected) => setDialogState(() {
                        if (selected) {
                          draftSelection.add(room.key);
                        } else {
                          draftSelection.remove(room.key);
                        }
                      }),
                    ),
                  if (rooms.isEmpty)
                    Text(_calendarText(
                      context,
                      'Aucune salle disponible.',
                      'No rooms available.',
                    )),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: Text(_calendarText(context, 'Annuler', 'Cancel')),
              ),
              FilledButton(
                onPressed: () =>
                    Navigator.pop(context, Set<String>.of(draftSelection)),
                child: Text(_calendarText(context, 'Terminé', 'Done')),
              ),
            ],
          ),
        );
      },
    );
    if (selectedRoomIds == null || !mounted) return;
    setState(() => _selectedRoomIds = selectedRoomIds);
  }

  (DateTime, DateTime) get _range {
    switch (_view) {
      case CalendarViewMode.day:
        return (_selectedDate, _addCalendarDays(_selectedDate, 1));
      case CalendarViewMode.week:
        final start =
            _addCalendarDays(_selectedDate, -(_selectedDate.weekday - 1));
        return (start, _addCalendarDays(start, 7));
      case CalendarViewMode.month:
        final start = DateTime(_selectedDate.year, _selectedDate.month);
        return (start, DateTime(_selectedDate.year, _selectedDate.month + 1));
    }
  }

  Future<List<Map<String, dynamic>>> _loadEvents() {
    final (from, to) = _range;
    return widget.session.loadMeetings(from: from, to: to);
  }

  void _reload() {
    final events = _loadEvents();
    setState(() {
      _eventsFuture = events;
    });
  }

  void _move(int amount) {
    setState(() {
      _selectedDate = switch (_view) {
        CalendarViewMode.day => _addCalendarDays(_selectedDate, amount),
        CalendarViewMode.week => _addCalendarDays(_selectedDate, 7 * amount),
        CalendarViewMode.month =>
          DateTime(_selectedDate.year, _selectedDate.month + amount, 1),
      };
      _eventsFuture = _loadEvents();
    });
  }

  Future<void> _selectDate() async {
    final selected = await showDatePicker(
      context: context,
      initialDate: _selectedDate,
      firstDate: DateTime(2000),
      lastDate: DateTime(2100),
    );
    if (selected == null || !mounted) return;
    setState(() {
      _selectedDate = _dateOnly(selected);
      _eventsFuture = _loadEvents();
    });
  }

  Future<void> _editEvent(
    List<Map<String, dynamic>> rooms, {
    Map<String, dynamic>? event,
  }) async {
    if (rooms.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(_calendarText(
            context,
            'Aucune salle disponible pour créer un événement.',
            'No rooms are available to create an event.',
          )),
        ),
      );
      return;
    }
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _EventEditor(
        session: widget.session,
        timeZoneProvider: widget.timeZoneProvider,
        rooms: rooms,
        selectedDate: _selectedDate,
        event: event,
        resolveConflict: _resolveMeetingConflict,
      ),
    );
    if (saved == true && mounted) _reload();
  }

  Future<void> _addEvent() async {
    try {
      final rooms = await widget.session.loadRooms();
      if (!mounted) return;
      await _editEvent(rooms);
    } catch (error) {
      if (mounted) _showError(error);
    }
  }

  Future<void> _editExisting(
    Map<String, dynamic> event,
  ) async {
    try {
      final rooms = await widget.session.loadRooms();
      if (!mounted) return;
      await _editEvent(rooms, event: event);
    } catch (error) {
      if (mounted) _showError(error);
    }
  }

  Future<void> _deleteEvent(Map<String, dynamic> event) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(
            _calendarText(context, 'Supprimer l’événement ?', 'Delete event?')),
        content: Text(_calendarText(
          context,
          'Cette action supprimera également toute la série récurrente.',
          'This also deletes the entire recurring series.',
        )),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(_calendarText(context, 'Annuler', 'Cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(_calendarText(context, 'Supprimer', 'Delete')),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    final id = event['id']?.toString();
    if (id == null || id.isEmpty) return;
    try {
      await widget.session.deleteMeeting(id);
      if (mounted) _reload();
    } catch (error) {
      if (mounted) _showError(error);
    }
  }

  void _showError(Object error) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(error.toString())),
    );
  }

  Future<bool?> _resolveMeetingConflict(
    Map<String, dynamic> server,
    Map<String, dynamic> local,
  ) {
    String summary(Map<String, dynamic> event) {
      final title = event['title']?.toString() ?? '';
      final startsAt = DateTime.tryParse(event['startsAt']?.toString() ?? '');
      final endsAt = DateTime.tryParse(event['endsAt']?.toString() ?? '');
      final date = startsAt == null
          ? '—'
          : MaterialLocalizations.of(context)
              .formatFullDate(startsAt.toLocal());
      final time = startsAt == null || endsAt == null
          ? ''
          : '${MaterialLocalizations.of(context).formatTimeOfDay(TimeOfDay.fromDateTime(startsAt.toLocal()))} – ${MaterialLocalizations.of(context).formatTimeOfDay(TimeOfDay.fromDateTime(endsAt.toLocal()))}';
      return [
        title,
        if (date != '—') date,
        if (time.isNotEmpty) time,
        if (event['roomId'] != null) _roomNames[event['roomId'].toString()],
      ].whereType<String>().where((value) => value.isNotEmpty).join('\n');
    }

    return showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(_calendarText(
          context,
          'Événement modifié ailleurs',
          'Event changed elsewhere',
        )),
        content: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(_calendarText(
                context,
                'Une autre version a été enregistrée. Choisissez celle à conserver.',
                'Another version was saved. Choose which version to keep.',
              )),
              const SizedBox(height: 16),
              Text(
                _calendarText(
                  context,
                  'Version serveur · v${server['version'] ?? '?'}',
                  'Server version · v${server['version'] ?? '?'}',
                ),
                style: Theme.of(context).textTheme.titleSmall,
              ),
              const SizedBox(height: 6),
              Text(summary(server)),
              const SizedBox(height: 14),
              Text(
                _calendarText(context, 'Votre version', 'Your version'),
                style: Theme.of(context).textTheme.titleSmall,
              ),
              const SizedBox(height: 6),
              Text(summary(local)),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: Text(_calendarText(context, 'Annuler', 'Cancel')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(_calendarText(
              context,
              'Garder la version serveur',
              'Keep server version',
            )),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child:
                Text(_calendarText(context, 'Garder la mienne', 'Keep mine')),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.session.isConnected) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.cloud_off_outlined, size: 40),
              const SizedBox(height: 12),
              Text(
                _calendarText(
                  context,
                  'Connectez-vous à une instance pour consulter le calendrier.',
                  'Connect to an instance to view its calendar.',
                ),
                textAlign: TextAlign.center,
              ),
            ],
          ),
        ),
      );
    }

    final locale = MaterialLocalizations.of(context);
    final (from, to) = _range;
    final rangeLabel = _view == CalendarViewMode.day
        ? locale.formatFullDate(_selectedDate)
        : _view == CalendarViewMode.month
            ? locale.formatMonthYear(_selectedDate)
            : '${locale.formatShortDate(from)} – ${locale.formatShortDate(_addCalendarDays(to, -1))}';

    return FutureBuilder<List<Map<String, dynamic>>>(
      future: _eventsFuture,
      builder: (context, snapshot) {
        final events = snapshot.data ?? const <Map<String, dynamic>>[];
        final occurrences = events
            .map(_normalizeEvent)
            .where(
              (event) =>
                  _selectedRoomIds.isEmpty ||
                  _selectedRoomIds.contains(event.roomId),
            )
            .toList()
          ..sort((a, b) => a.startsAt.compareTo(b.startsAt));
        final visibleIds = <String>{};
        final normalized = <_CalendarEvent>[
          for (final event in occurrences)
            if (visibleIds.add(
              event.id ?? '${event.title}|${event.startsAt.toIso8601String()}',
            ))
              event,
        ];
        normalized.sort((a, b) {
          if (_eventSort == 'az' || _eventSort == 'za') {
            final titleOrder =
                a.title.toLowerCase().compareTo(b.title.toLowerCase());
            if (titleOrder != 0) {
              return _eventSort == 'az' ? titleOrder : -titleOrder;
            }
          }
          final dayOrder = a.startsAt.compareTo(b.startsAt);
          return dayOrder != 0 ? dayOrder : a.title.compareTo(b.title);
        });
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    _calendarText(context, 'Calendrier', 'Calendar'),
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                ),
                IconButton(
                  tooltip: _selectedRoomIds.isEmpty
                      ? _calendarText(
                          context,
                          'Toutes les salles',
                          'All rooms',
                        )
                      : _calendarText(
                          context,
                          'Salles (${_selectedRoomIds.length})',
                          'Rooms (${_selectedRoomIds.length})',
                        ),
                  onPressed: _selectRooms,
                  icon: const Icon(Icons.meeting_room_outlined),
                ),
                IconButton(
                  tooltip: _calendarText(context, 'Actualiser', 'Refresh'),
                  onPressed: _reload,
                  icon: const Icon(Icons.refresh),
                ),
                FilledButton.icon(
                  onPressed: _addEvent,
                  icon: const Icon(Icons.add),
                  label: Text(_calendarText(context, 'Événement', 'Event')),
                ),
              ],
            ),
            const SizedBox(height: 16),
            SegmentedButton<CalendarViewMode>(
              segments: [
                ButtonSegment(
                  value: CalendarViewMode.day,
                  label: Text(_calendarText(context, 'Jour', 'Day')),
                ),
                ButtonSegment(
                  value: CalendarViewMode.week,
                  label: Text(_calendarText(context, 'Semaine', 'Week')),
                ),
                ButtonSegment(
                  value: CalendarViewMode.month,
                  label: Text(_calendarText(context, 'Mois', 'Month')),
                ),
              ],
              selected: {_view},
              onSelectionChanged: (selected) {
                setState(() {
                  _view = selected.first;
                  _eventsFuture = _loadEvents();
                });
              },
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                IconButton(
                  tooltip: _calendarText(
                      context, 'Période précédente', 'Previous period'),
                  onPressed: () => _move(-1),
                  icon: const Icon(Icons.chevron_left),
                ),
                Expanded(
                  child: TextButton(
                    onPressed: _selectDate,
                    child: Text(
                      rangeLabel,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                ),
                IconButton(
                  tooltip:
                      _calendarText(context, 'Période suivante', 'Next period'),
                  onPressed: () => _move(1),
                  icon: const Icon(Icons.chevron_right),
                ),
              ],
            ),
            if (_roomError != null) ...[
              const SizedBox(height: 8),
              _CalendarMessage(
                icon: Icons.meeting_room_outlined,
                text:
                    '${_calendarText(context, 'Les salles n’ont pas pu être chargées :', 'Rooms could not be loaded:')} $_roomError',
                action: _calendarText(context, 'Réessayer', 'Retry'),
                onPressed: _loadRoomNames,
              ),
            ],
            if (snapshot.hasError)
              _CalendarMessage(
                icon: Icons.cloud_off_outlined,
                text: snapshot.error.toString(),
                action: _calendarText(context, 'Réessayer', 'Retry'),
                onPressed: _reload,
              )
            else if (!snapshot.hasData)
              const Padding(
                padding: EdgeInsets.all(28),
                child: Center(child: CircularProgressIndicator()),
              )
            else ...[
              if (_view == CalendarViewMode.month)
                _MonthGrid(
                  month: _selectedDate,
                  selected: _selectedDate,
                  events: occurrences,
                  onSelect: (date) {
                    setState(() {
                      _selectedDate = date;
                      _eventsFuture = _loadEvents();
                    });
                  },
                ),
              if (_view == CalendarViewMode.week)
                _WeekStrip(
                  selected: _selectedDate,
                  events: occurrences,
                  onSelect: (date) {
                    setState(() => _selectedDate = date);
                  },
                ),
              const SizedBox(height: 18),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      _calendarText(context, 'Événements', 'Events'),
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ),
                  PopupMenuButton<String>(
                    tooltip: _calendarText(
                      context,
                      'Trier les événements',
                      'Sort events',
                    ),
                    initialValue: _eventSort,
                    onSelected: (value) => setState(() => _eventSort = value),
                    itemBuilder: (context) => [
                      PopupMenuItem(
                        value: 'date',
                        child: Text(_calendarText(
                          context,
                          'Par jour et heure',
                          'By day and time',
                        )),
                      ),
                      PopupMenuItem(
                        value: 'az',
                        child: Text(_calendarText(context, 'A → Z', 'A → Z')),
                      ),
                      PopupMenuItem(
                        value: 'za',
                        child: Text(_calendarText(context, 'Z → A', 'Z → A')),
                      ),
                    ],
                    icon: const Icon(Icons.sort),
                  ),
                  Text(
                    '${normalized.length}',
                    style: Theme.of(context).textTheme.labelLarge,
                  ),
                ],
              ),
              const SizedBox(height: 10),
              if (normalized.isEmpty)
                _CalendarMessage(
                  icon: Icons.event_available_outlined,
                  text: _calendarText(
                    context,
                    'Aucun événement sur cette période.',
                    'No events in this period.',
                  ),
                  action: _calendarText(
                      context, 'Ajouter un événement', 'Add event'),
                  onPressed: _addEvent,
                )
              else
                for (final event in normalized)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: _EventTile(
                      event: event,
                      roomName: _roomNames[event.roomId],
                      onEdit: () => _editExisting(event.raw),
                      onDelete: () => _deleteEvent(event.raw),
                    ),
                  ),
            ],
          ],
        );
      },
    );
  }
}

class _CalendarMessage extends StatelessWidget {
  const _CalendarMessage({
    required this.icon,
    required this.text,
    required this.action,
    required this.onPressed,
  });

  final IconData icon;
  final String text;
  final String action;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(
            children: [
              Icon(icon,
                  size: 32, color: Theme.of(context).colorScheme.primary),
              const SizedBox(height: 8),
              Text(text, textAlign: TextAlign.center),
              const SizedBox(height: 8),
              TextButton(onPressed: onPressed, child: Text(action)),
            ],
          ),
        ),
      );
}

class _WeekStrip extends StatelessWidget {
  const _WeekStrip({
    required this.selected,
    required this.events,
    required this.onSelect,
  });

  final DateTime selected;
  final List<_CalendarEvent> events;
  final ValueChanged<DateTime> onSelect;

  @override
  Widget build(BuildContext context) {
    final start = _addCalendarDays(selected, -(selected.weekday - 1));
    final localization = MaterialLocalizations.of(context);
    return SizedBox(
      height: 74,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: 7,
        separatorBuilder: (_, __) => const SizedBox(width: 8),
        itemBuilder: (context, index) {
          final day = _addCalendarDays(start, index);
          final active = day.year == selected.year &&
              day.month == selected.month &&
              day.day == selected.day;
          final hasEvents =
              events.any((event) => _eventOccursOnDate(event, day));
          return ChoiceChip(
            selected: active,
            onSelected: (_) => onSelect(day),
            label: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(localization.narrowWeekdays[day.weekday - 1]),
                Text('${day.day}'),
                Container(
                  width: 4,
                  height: 4,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: hasEvents
                        ? Theme.of(context).colorScheme.primary
                        : Colors.transparent,
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _MonthGrid extends StatelessWidget {
  const _MonthGrid({
    required this.month,
    required this.selected,
    required this.events,
    required this.onSelect,
  });

  final DateTime month;
  final DateTime selected;
  final List<_CalendarEvent> events;
  final ValueChanged<DateTime> onSelect;

  @override
  Widget build(BuildContext context) {
    final first = DateTime(month.year, month.month);
    final offset = first.weekday - 1;
    final localization = MaterialLocalizations.of(context);
    return Card(
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(8),
        child: Column(
          children: [
            Row(
              children: [
                for (var day = 0; day < 7; day++)
                  Expanded(
                    child: Center(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: Text(
                          localization.narrowWeekdays[day],
                          style: Theme.of(context).textTheme.labelMedium,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            for (var row = 0; row < 6; row++)
              _MonthWeekRow(
                first: first,
                offset: offset,
                week: row,
                month: month,
                selected: selected,
                events: events,
                onSelect: onSelect,
              ),
          ],
        ),
      ),
    );
  }
}

class _MonthEventSegment {
  const _MonthEventSegment({
    required this.event,
    required this.startColumn,
    required this.endColumn,
    required this.lane,
  });

  final _CalendarEvent event;
  final int startColumn;
  final int endColumn;
  final int lane;
}

class _MonthWeekRow extends StatelessWidget {
  const _MonthWeekRow({
    required this.first,
    required this.offset,
    required this.week,
    required this.month,
    required this.selected,
    required this.events,
    required this.onSelect,
  });

  final DateTime first;
  final int offset;
  final int week;
  final DateTime month;
  final DateTime selected;
  final List<_CalendarEvent> events;
  final ValueChanged<DateTime> onSelect;

  List<_MonthEventSegment> _segments(DateTime weekStart) {
    final weekEnd = _addCalendarDays(weekStart, 7);
    final candidates = <({_CalendarEvent event, int start, int end})>[];
    for (final event in events) {
      final startDate = _dateOnly(event.startsAt);
      final finalDate = _dateOnly(
        event.endsAt.subtract(const Duration(milliseconds: 1)),
      );
      if (!startDate.isBefore(weekEnd) || finalDate.isBefore(weekStart)) {
        continue;
      }
      final clippedStart =
          startDate.isBefore(weekStart) ? weekStart : startDate;
      final lastDay = _addCalendarDays(weekStart, 6);
      final clippedEnd = finalDate.isAfter(lastDay) ? lastDay : finalDate;
      candidates.add((
        event: event,
        start: _calendarDayOffset(weekStart, clippedStart),
        end: _calendarDayOffset(weekStart, clippedEnd) + 1,
      ));
    }
    candidates.sort((a, b) {
      final startOrder = a.start.compareTo(b.start);
      if (startOrder != 0) return startOrder;
      return b.end.compareTo(a.end);
    });
    final laneEnds = <int>[];
    return [
      for (final candidate in candidates)
        () {
          final lane = laneEnds.indexWhere((end) => end <= candidate.start);
          final assignedLane = lane < 0 ? laneEnds.length : lane;
          if (lane < 0) {
            laneEnds.add(candidate.end);
          } else {
            laneEnds[lane] = candidate.end;
          }
          return _MonthEventSegment(
            event: candidate.event,
            startColumn: candidate.start,
            endColumn: candidate.end,
            lane: assignedLane,
          );
        }(),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final weekStart = _addCalendarDays(first, week * 7 - offset);
    final segments = _segments(weekStart);
    final laneCount = segments.fold<int>(
      0,
      (count, segment) => count > segment.lane ? count : segment.lane + 1,
    );
    final days = [
      for (var column = 0; column < 7; column++)
        _addCalendarDays(weekStart, column),
    ];
    final colors = Theme.of(context).colorScheme;
    return LayoutBuilder(
      builder: (context, constraints) {
        final columnWidth = constraints.maxWidth / 7;
        return Column(
          children: [
            Row(
              children: [
                for (final date in days)
                  Expanded(
                    child: _MonthDay(
                      date: date,
                      month: month,
                      selected: selected,
                      hasEvents: events
                          .any((event) => _eventOccursOnDate(event, date)),
                      onSelect: onSelect,
                    ),
                  ),
              ],
            ),
            if (laneCount > 0)
              SizedBox(
                height: laneCount * 18,
                child: Stack(
                  children: [
                    for (final segment in segments)
                      Positioned(
                        left: segment.startColumn * columnWidth + 2,
                        top: segment.lane * 18,
                        width: (segment.endColumn - segment.startColumn) *
                                columnWidth -
                            4,
                        height: 16,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            color: colors.primaryContainer,
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            child: Align(
                              alignment: Alignment.centerLeft,
                              child: Text(
                                segment.event.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context)
                                    .textTheme
                                    .labelSmall
                                    ?.copyWith(
                                      color: colors.onPrimaryContainer,
                                      fontSize: 9,
                                    ),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }
}

class _MonthDay extends StatelessWidget {
  const _MonthDay({
    required this.date,
    required this.month,
    required this.selected,
    required this.hasEvents,
    required this.onSelect,
  });

  final DateTime date;
  final DateTime month;
  final DateTime selected;
  final bool hasEvents;
  final ValueChanged<DateTime> onSelect;

  @override
  Widget build(BuildContext context) {
    final inMonth = date.year == month.year && date.month == month.month;
    final active = date.year == selected.year &&
        date.month == selected.month &&
        date.day == selected.day;
    final colorScheme = Theme.of(context).colorScheme;
    return InkWell(
      borderRadius: BorderRadius.circular(22),
      onTap: () => onSelect(date),
      child: SizedBox(
        height: 43,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            CircleAvatar(
              radius: 14,
              backgroundColor:
                  active ? colorScheme.primary : Colors.transparent,
              child: Text(
                '${date.day}',
                style: TextStyle(
                  color: active
                      ? colorScheme.onPrimary
                      : inMonth
                          ? colorScheme.onSurface
                          : colorScheme.outline,
                  fontSize: 12,
                ),
              ),
            ),
            const SizedBox(height: 2),
            Container(
              width: 4,
              height: 4,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: hasEvents ? colorScheme.primary : Colors.transparent,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CalendarEvent {
  const _CalendarEvent({
    required this.id,
    required this.title,
    required this.roomId,
    required this.startsAt,
    required this.endsAt,
    required this.recurrence,
    required this.raw,
  });

  final String? id;
  final String title;
  final String roomId;
  final DateTime startsAt;
  final DateTime endsAt;
  final Map<String, dynamic>? recurrence;
  final Map<String, dynamic> raw;
}

String _roomLabel(Map<String, dynamic> room) {
  final data = room['data'] is Map
      ? Map<String, dynamic>.from(room['data'] as Map)
      : const <String, dynamic>{};
  final name = (room['name'] ?? '').toString();
  final number = data['number']?.toString();
  return number == null || number.isEmpty ? name : '$name · $number';
}

_CalendarEvent _normalizeEvent(Map<String, dynamic> record) {
  final data = record['data'] is Map
      ? Map<String, dynamic>.from(record['data'] as Map)
      : record;
  final occurrenceStartsAt = data['startsAt'].toString();
  final occurrenceEndsAt = data['endsAt'].toString();
  final seriesStartsAt = data['seriesStartsAt']?.toString();
  final seriesEndsAt = data['seriesEndsAt']?.toString();
  return _CalendarEvent(
    id: record['id']?.toString() ?? data['id']?.toString(),
    title: (data['title'] ?? record['name'] ?? '').toString(),
    roomId: (data['roomId'] ?? '').toString(),
    startsAt: DateTime.parse(data['startsAt'].toString()).toLocal(),
    endsAt: DateTime.parse(data['endsAt'].toString()).toLocal(),
    recurrence: data['recurrence'] is Map
        ? Map<String, dynamic>.from(data['recurrence'] as Map)
        : null,
    raw: {
      ...record,
      ...data,
      'id': record['id'] ?? data['id'],
      if (seriesStartsAt != null) 'startsAt': seriesStartsAt,
      if (seriesEndsAt != null) 'endsAt': seriesEndsAt,
      if (record['version'] != null) 'expectedVersion': record['version'],
      if (seriesStartsAt == null) 'startsAt': occurrenceStartsAt,
      if (seriesEndsAt == null) 'endsAt': occurrenceEndsAt,
    },
  );
}

class _EventTile extends StatelessWidget {
  const _EventTile({
    required this.event,
    required this.roomName,
    required this.onEdit,
    required this.onDelete,
  });

  final _CalendarEvent event;
  final String? roomName;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final localizations = MaterialLocalizations.of(context);
    final timeRange =
        '${localizations.formatTimeOfDay(TimeOfDay.fromDateTime(event.startsAt))} – ${localizations.formatTimeOfDay(TimeOfDay.fromDateTime(event.endsAt))}';
    return Card(
      child: ListTile(
        leading: Icon(
          event.recurrence == null
              ? Icons.event_outlined
              : Icons.repeat_outlined,
        ),
        title: Text(event.title),
        subtitle: Text([
          timeRange,
          localizations.formatShortDate(event.startsAt),
          if (roomName != null) roomName!,
        ].join(' · ')),
        trailing: PopupMenuButton<String>(
          tooltip: _calendarText(context, 'Actions', 'Actions'),
          onSelected: (value) => value == 'edit' ? onEdit() : onDelete(),
          itemBuilder: (context) => [
            PopupMenuItem(
              value: 'edit',
              child: Text(_calendarText(context, 'Modifier', 'Edit')),
            ),
            PopupMenuItem(
              value: 'delete',
              child: Text(_calendarText(context, 'Supprimer', 'Delete')),
            ),
          ],
        ),
      ),
    );
  }
}

class _EventEditor extends StatefulWidget {
  const _EventEditor({
    required this.session,
    required this.timeZoneProvider,
    required this.rooms,
    required this.selectedDate,
    required this.resolveConflict,
    this.event,
  });

  final MobileSession session;
  final Future<String> Function() timeZoneProvider;
  final List<Map<String, dynamic>> rooms;
  final DateTime selectedDate;
  final Future<bool?> Function(
    Map<String, dynamic> server,
    Map<String, dynamic> local,
  ) resolveConflict;
  final Map<String, dynamic>? event;

  @override
  State<_EventEditor> createState() => _EventEditorState();
}

class _EventEditorState extends State<_EventEditor> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _titleController;
  late final TextEditingController _intervalController;
  late final TextEditingController _countController;
  late DateTime _startsAt;
  late DateTime _endsAt;
  late String? _roomId;
  String _frequency = 'none';
  String _repeatEnd = 'never';
  DateTime? _until;
  final Set<int> _weekdays = {};
  bool _saving = false;

  Map<String, dynamic>? get _recurrence {
    final value = widget.event?['recurrence'];
    return value is Map ? Map<String, dynamic>.from(value) : null;
  }

  @override
  void initState() {
    super.initState();
    final event = widget.event;
    final now = DateTime.now();
    _startsAt = event?['startsAt'] != null
        ? DateTime.parse(event!['startsAt'].toString()).toLocal()
        : DateTime(
            widget.selectedDate.year,
            widget.selectedDate.month,
            widget.selectedDate.day,
            now.hour,
          );
    _endsAt = event?['endsAt'] != null
        ? DateTime.parse(event!['endsAt'].toString()).toLocal()
        : _startsAt.add(const Duration(hours: 1));
    _titleController =
        TextEditingController(text: event?['title']?.toString() ?? '');
    _intervalController =
        TextEditingController(text: (_recurrence?['interval'] ?? 1).toString());
    _countController =
        TextEditingController(text: _recurrence?['count']?.toString() ?? '');
    _roomId = event?['roomId']?.toString();
    if (widget.rooms.every((room) => room['id']?.toString() != _roomId)) {
      _roomId = null;
    }
    _frequency = _recurrence?['frequency']?.toString() ?? 'none';
    final weekdays = _recurrence?['weekdays'];
    if (weekdays is List) {
      _weekdays.addAll(weekdays.whereType<num>().map((day) => day.toInt()));
    }
    if (_recurrence?['count'] != null) {
      _repeatEnd = 'count';
    } else if (_recurrence?['until'] != null) {
      _repeatEnd = 'until';
      _until = DateTime.tryParse(_recurrence!['until'].toString());
    }
  }

  @override
  void dispose() {
    _titleController.dispose();
    _intervalController.dispose();
    _countController.dispose();
    super.dispose();
  }

  Future<void> _chooseDate({required bool start}) async {
    final current = start ? _startsAt : _endsAt;
    final chosen = await showDatePicker(
      context: context,
      initialDate: current,
      firstDate: DateTime(2000),
      lastDate: DateTime(2100),
    );
    if (chosen == null || !mounted) return;
    setState(() {
      final updated = DateTime(
        chosen.year,
        chosen.month,
        chosen.day,
        current.hour,
        current.minute,
      );
      if (start) {
        final duration = _endsAt.difference(_startsAt);
        _startsAt = updated;
        if (_endsAt.isBefore(updated)) _endsAt = updated.add(duration);
      } else {
        _endsAt = updated;
      }
    });
  }

  Future<void> _chooseTime({required bool start}) async {
    final current = start ? _startsAt : _endsAt;
    final chosen = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(current),
    );
    if (chosen == null || !mounted) return;
    setState(() {
      final updated = DateTime(
        current.year,
        current.month,
        current.day,
        chosen.hour,
        chosen.minute,
      );
      if (start) {
        _startsAt = updated;
      } else {
        _endsAt = updated;
      }
    });
  }

  Future<void> _chooseUntil() async {
    final chosen = await showDatePicker(
      context: context,
      initialDate: _until ?? _startsAt,
      firstDate: _startsAt,
      lastDate: DateTime(2100),
    );
    if (chosen != null && mounted) setState(() => _until = chosen);
  }

  Map<String, dynamic>? _buildRecurrence() {
    if (_frequency == 'none') return null;
    final interval = int.tryParse(_intervalController.text.trim());
    if (interval == null || interval < 1 || interval > 999) {
      throw FormatException(_calendarText(
        context,
        'L’intervalle doit être compris entre 1 et 999.',
        'Interval must be between 1 and 999.',
      ));
    }
    if (_frequency == 'weekly' && _weekdays.isEmpty) {
      throw FormatException(_calendarText(
        context,
        'Sélectionnez au moins un jour de la semaine.',
        'Choose at least one weekday.',
      ));
    }
    final recurrence = <String, dynamic>{
      'frequency': _frequency,
      'interval': interval,
      if (_frequency == 'weekly') 'weekdays': (_weekdays.toList()..sort()),
    };
    if (_repeatEnd == 'count') {
      final count = int.tryParse(_countController.text.trim());
      if (count == null || count < 1) {
        throw FormatException(_calendarText(
          context,
          'Indiquez un nombre d’occurrences valide.',
          'Enter a valid occurrence count.',
        ));
      }
      recurrence['count'] = count;
    } else if (_repeatEnd == 'until') {
      if (_until == null) {
        throw FormatException(_calendarText(
          context,
          'Choisissez une date de fin.',
          'Choose an end date.',
        ));
      }
      recurrence['until'] =
          '${_until!.year.toString().padLeft(4, '0')}-${_until!.month.toString().padLeft(2, '0')}-${_until!.day.toString().padLeft(2, '0')}';
    }
    return recurrence;
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    if (_roomId == null) return;
    if (!_endsAt.isAfter(_startsAt)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(_calendarText(
            context,
            'La fin doit être après le début.',
            'The end time must be after the start.',
          )),
        ),
      );
      return;
    }
    setState(() => _saving = true);
    try {
      final recurrence = _buildRecurrence();
      final savedTimeZone = widget.event?['timeZone']?.toString();
      final timeZone = savedTimeZone != null && savedTimeZone.isNotEmpty
          ? savedTimeZone
          : await widget.timeZoneProvider();
      if (timeZone.trim().isEmpty) {
        throw StateError('The device did not provide an IANA time zone.');
      }
      final raw = <String, dynamic>{
        'title': _titleController.text.trim(),
        'roomId': _roomId,
        'startsAt': _startsAt.toUtc().toIso8601String(),
        'endsAt': _endsAt.toUtc().toIso8601String(),
        'timeZone': timeZone,
        'status': widget.event?['status'] ?? 'scheduled',
        if (widget.event?['id'] != null) 'id': widget.event!['id'],
        if (widget.event?['expectedVersion'] != null)
          'expectedVersion': widget.event!['expectedVersion'],
        if (widget.event?['layoutId'] != null)
          'layoutId': widget.event!['layoutId'],
        if (recurrence != null) 'recurrence': recurrence,
      };
      try {
        await widget.session.saveMeeting(raw);
      } on MobileApiException catch (error) {
        final current = error.details?['current'];
        final submitted = error.details?['submitted'];
        if ((error.serverCode != 'MEETING_VERSION_CONFLICT' &&
                error.serverCode != 'MEETING_VERSION_REQUIRED') ||
            current is! Map ||
            submitted is! Map) {
          rethrow;
        }
        final server = Map<String, dynamic>.from(current);
        final local = Map<String, dynamic>.from(submitted);
        if (mounted) setState(() => _saving = false);
        final keepMine = await widget.resolveConflict(server, local);
        if (!mounted || keepMine == null) return;
        if (!keepMine) {
          Navigator.pop(context, true);
          return;
        }
        final serverVersion = server['version'];
        if (serverVersion is! num) {
          throw const MobileApiException(
            'Le serveur n’a pas renvoyé la version actuelle de l’événement.',
          );
        }
        setState(() => _saving = true);
        await widget.session.saveMeeting({
          ...raw,
          'expectedVersion': serverVersion,
        });
      }
      if (mounted) Navigator.pop(context, true);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  String _dateLabel(DateTime value) =>
      MaterialLocalizations.of(context).formatMediumDate(value);

  String _timeLabel(DateTime value) => MaterialLocalizations.of(context)
      .formatTimeOfDay(TimeOfDay.fromDateTime(value));

  @override
  Widget build(BuildContext context) {
    final locale = MaterialLocalizations.of(context);
    final roomItems = widget.rooms.map((room) {
      final data = room['data'] is Map ? room['data'] as Map : const {};
      final name = (room['name'] ?? data['name'] ?? '').toString();
      final number = data['number']?.toString();
      return DropdownMenuItem<String>(
        value: room['id']?.toString(),
        child:
            Text(number == null || number.isEmpty ? name : '$name · $number'),
      );
    }).toList();
    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 16,
        bottom: MediaQuery.viewInsetsOf(context).bottom + 20,
      ),
      child: Form(
        key: _formKey,
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      widget.event == null
                          ? _calendarText(
                              context, 'Nouvel événement', 'New event')
                          : _calendarText(
                              context, 'Modifier l’événement', 'Edit event'),
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ),
                  IconButton(
                    tooltip: _calendarText(context, 'Fermer', 'Close'),
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              TextFormField(
                controller: _titleController,
                autofocus: true,
                maxLength: 220,
                decoration: InputDecoration(
                  labelText: _calendarText(context, 'Titre', 'Title'),
                ),
                validator: (value) => value == null || value.trim().isEmpty
                    ? _calendarText(
                        context, 'Saisissez un titre.', 'Enter a title.')
                    : null,
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _roomId,
                decoration: InputDecoration(
                  labelText: _calendarText(context, 'Salle', 'Room'),
                ),
                items: roomItems,
                onChanged: (value) => setState(() => _roomId = value),
                validator: (value) => value == null
                    ? _calendarText(
                        context, 'Choisissez une salle.', 'Choose a room.')
                    : null,
              ),
              const SizedBox(height: 12),
              Text(_calendarText(context, 'Début', 'Starts')),
              Wrap(
                spacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: () => _chooseDate(start: true),
                    icon: const Icon(Icons.calendar_today_outlined),
                    label: Text(_dateLabel(_startsAt)),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => _chooseTime(start: true),
                    icon: const Icon(Icons.schedule_outlined),
                    label: Text(_timeLabel(_startsAt)),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(_calendarText(context, 'Fin', 'Ends')),
              Wrap(
                spacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: () => _chooseDate(start: false),
                    icon: const Icon(Icons.calendar_today_outlined),
                    label: Text(_dateLabel(_endsAt)),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => _chooseTime(start: false),
                    icon: const Icon(Icons.schedule_outlined),
                    label: Text(_timeLabel(_endsAt)),
                  ),
                ],
              ),
              const SizedBox(height: 18),
              Text(
                _calendarText(context, 'Répétition', 'Repeat'),
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: _frequency,
                decoration: InputDecoration(
                  labelText: _calendarText(context, 'Fréquence', 'Frequency'),
                ),
                items: [
                  DropdownMenuItem(
                    value: 'none',
                    child: Text(
                        _calendarText(context, 'Aucune', 'Does not repeat')),
                  ),
                  DropdownMenuItem(
                      value: 'daily',
                      child:
                          Text(_calendarText(context, 'Quotidienne', 'Daily'))),
                  DropdownMenuItem(
                      value: 'weekly',
                      child: Text(
                          _calendarText(context, 'Hebdomadaire', 'Weekly'))),
                  DropdownMenuItem(
                      value: 'monthly',
                      child:
                          Text(_calendarText(context, 'Mensuelle', 'Monthly'))),
                  DropdownMenuItem(
                      value: 'yearly',
                      child:
                          Text(_calendarText(context, 'Annuelle', 'Yearly'))),
                ],
                onChanged: (value) =>
                    setState(() => _frequency = value ?? 'none'),
              ),
              if (_frequency != 'none') ...[
                const SizedBox(height: 12),
                TextFormField(
                  controller: _intervalController,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: _calendarText(
                        context, 'Répéter tous les', 'Repeat every'),
                    suffixText:
                        _calendarText(context, 'intervalle(s)', 'interval(s)'),
                  ),
                  validator: (value) {
                    if (_frequency == 'none') return null;
                    final interval = int.tryParse(value ?? '');
                    return interval == null || interval < 1 || interval > 999
                        ? _calendarText(context, 'Valeur de 1 à 999 requise.',
                            'Enter a value from 1 to 999.')
                        : null;
                  },
                ),
                if (_frequency == 'weekly') ...[
                  const SizedBox(height: 10),
                  Text(_calendarText(context, 'Jours', 'Weekdays')),
                  Wrap(
                    spacing: 4,
                    children: [
                      for (var day = 0; day < 7; day++)
                        // The API numbers weekdays Sunday-first; the UI is
                        // presented Monday-first like the calendar grid.
                        FilterChip(
                          label: Text(locale.narrowWeekdays[day]),
                          selected: _weekdays.contains(day == 6 ? 0 : day + 1),
                          onSelected: (selected) => setState(() {
                            final apiDay = day == 6 ? 0 : day + 1;
                            selected
                                ? _weekdays.add(apiDay)
                                : _weekdays.remove(apiDay);
                          }),
                        ),
                    ],
                  ),
                ],
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: _repeatEnd,
                  decoration: InputDecoration(
                    labelText: _calendarText(
                        context, 'Fin de répétition', 'Repeat ends'),
                  ),
                  items: [
                    DropdownMenuItem(
                        value: 'never',
                        child: Text(_calendarText(context, 'Jamais', 'Never'))),
                    DropdownMenuItem(
                        value: 'count',
                        child: Text(_calendarText(context, 'Après un nombre',
                            'After a number of occurrences'))),
                    DropdownMenuItem(
                        value: 'until',
                        child: Text(
                            _calendarText(context, 'À une date', 'On a date'))),
                  ],
                  onChanged: (value) =>
                      setState(() => _repeatEnd = value ?? 'never'),
                ),
                if (_repeatEnd == 'count')
                  TextFormField(
                    controller: _countController,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                      labelText: _calendarText(context, 'Nombre d’occurrences',
                          'Number of occurrences'),
                    ),
                    validator: (value) {
                      if (_frequency == 'none' || _repeatEnd != 'count') {
                        return null;
                      }
                      final count = int.tryParse(value ?? '');
                      return count == null || count < 1
                          ? _calendarText(
                              context,
                              'Saisissez un nombre positif.',
                              'Enter a positive number.')
                          : null;
                    },
                  ),
                if (_repeatEnd == 'until')
                  Align(
                    alignment: Alignment.centerLeft,
                    child: OutlinedButton.icon(
                      onPressed: _chooseUntil,
                      icon: const Icon(Icons.event_outlined),
                      label: Text(
                        _until == null
                            ? _calendarText(context, 'Choisir la date de fin',
                                'Choose end date')
                            : _dateLabel(_until!),
                      ),
                    ),
                  ),
              ],
              const SizedBox(height: 18),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: _saving ? null : _save,
                  child: _saving
                      ? const SizedBox.square(
                          dimension: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : Text(_calendarText(context, 'Enregistrer', 'Save')),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
