alter table kpi_events
  add column if not exists reduction_agent text;
