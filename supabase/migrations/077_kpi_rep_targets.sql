  -- Rep KPI targets: monthly goals per rep type per stage, one row per company+rep_type+stage
  CREATE TABLE IF NOT EXISTS kpi_rep_targets (
    id             uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id     uuid    NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    rep_type       text    NOT NULL CHECK (rep_type IN ('fus', 'acq')),
    stage_key      text    NOT NULL,
    monthly_target integer NOT NULL CHECK (monthly_target > 0),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, rep_type, stage_key)
  );

  ALTER TABLE kpi_rep_targets ENABLE ROW LEVEL SECURITY;

  CREATE POLICY "admin read own company rep targets"
    ON kpi_rep_targets FOR SELECT
    USING (
      EXISTS (
        SELECT 1 FROM users
        WHERE users.id = auth.uid()
          AND users.company_id = kpi_rep_targets.company_id
          AND users.access_role IN ('admin', 'super_admin')
      )
    );

  CREATE POLICY "admin write own company rep targets"
    ON kpi_rep_targets FOR ALL
    USING (
      EXISTS (
        SELECT 1 FROM users
        WHERE users.id = auth.uid()
          AND users.company_id = kpi_rep_targets.company_id
          AND users.access_role IN ('admin', 'super_admin')
      )
    );
