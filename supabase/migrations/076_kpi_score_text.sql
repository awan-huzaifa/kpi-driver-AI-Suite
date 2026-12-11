-- Change kpi_events.score from numeric to text to support non-numeric values
ALTER TABLE kpi_events ALTER COLUMN score TYPE text USING score::text;
