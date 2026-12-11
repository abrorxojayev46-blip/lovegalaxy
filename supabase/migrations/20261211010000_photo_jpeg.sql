-- Quick Share: photos are re-encoded in the browser as JPEG (supported by every phone browser,
-- and re-encoding drops EXIF/GPS). Allow the .jpg extension for stored photos.
alter table public.experiences drop constraint experiences_photo_path_check;
alter table public.experiences add constraint experiences_photo_path_check
  check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/v[0-9]{1,4}\.(webp|jpg)$');
