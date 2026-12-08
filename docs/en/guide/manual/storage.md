# Storage

Storage summarizes used bytes, quota, upload limits, categories, and available
disk capacity. A media delete can fail while the asset remains referenced.

Configure storage policy with care:

- quota must not be lower than the maximum upload size;
- cache clearing has operational effects;
- retention does not override explicit references;
- verify database and media folders are backed up.
