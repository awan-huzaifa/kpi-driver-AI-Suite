alter table kpi_events
  add column if not exists tags text[];
