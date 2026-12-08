# Media

Upload supported files from **Media**. Multiple-file uploads are allowed. The
server applies MIME, size, and quota checks.

Typical outcomes:

- `FILE_TYPE_REJECTED`: unsupported format;
- `FILE_TOO_LARGE`: upload exceeds the effective limit;
- `STORAGE_QUOTA`: quota is exhausted;
- `ASSET_IN_USE`: an asset is still referenced and cannot be deleted.

Use the standard upload route. Import transformation is currently disabled
(`IMPORT_TRANSFORM_UNAVAILABLE`). Protected blobs are served through the asset
endpoint and require an authorized panel session or Device token.
