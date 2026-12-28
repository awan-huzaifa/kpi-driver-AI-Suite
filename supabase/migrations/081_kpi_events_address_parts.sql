alter table kpi_events
  add column if not exists street_address text,
  add column if not exists city           text,
  add column if not exists state          text,
  add column if not exists zip            text;
