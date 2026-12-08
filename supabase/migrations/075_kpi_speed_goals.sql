-- Speed-to-KPI goals: one row per company per step, goal stored in hours
CREATE TABLE IF NOT EXISTS kpi_speed_goals (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid        NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  step_key   text        NOT NULL,          -- e.g. 'lead→lead_assigned'
  goal_hours numeric(10, 2) NOT NULL CHECK (goal_hours > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, step_key)
);

-- RLS: admins read/write own company; super_admin reads all
ALTER TABLE kpi_speed_goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin read own company speed goals"
  ON kpi_speed_goals FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM users
      WHERE users.id = auth.uid()
        AND users.company_id = kpi_speed_goals.company_id
        AND users.access_role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "admin write own company speed goals"
  ON kpi_speed_goals FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM users
      WHERE users.id = auth.uid()
        AND users.company_id = kpi_speed_goals.company_id
        AND users.access_role IN ('admin', 'super_admin')
    )
  );
