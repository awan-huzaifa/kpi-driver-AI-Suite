-- Pinned metric cards per company per dashboard page
CREATE TABLE IF NOT EXISTS kpi_pinned_metrics (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  page       text NOT NULL DEFAULT 'acq',
  metric_key text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, page, metric_key)
);

ALTER TABLE kpi_pinned_metrics ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin read own company pinned metrics"
  ON kpi_pinned_metrics FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM users
      WHERE users.id = auth.uid()
        AND users.company_id = kpi_pinned_metrics.company_id
        AND users.access_role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "admin write own company pinned metrics"
  ON kpi_pinned_metrics FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM users
      WHERE users.id = auth.uid()
        AND users.company_id = kpi_pinned_metrics.company_id
        AND users.access_role IN ('admin', 'super_admin')
    )
  );
