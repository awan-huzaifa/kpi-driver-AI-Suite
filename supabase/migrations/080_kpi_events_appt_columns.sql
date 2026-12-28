alter table kpi_events
  add column if not exists appt_set_by  text,
  add column if not exists appt_set_for text;
