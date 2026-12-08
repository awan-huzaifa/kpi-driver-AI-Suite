CREATE TABLE IF NOT EXISTS public.lead_source_categories (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  category_name   text NOT NULL,
  lead_source     text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, lead_source)
);

ALTER TABLE public.lead_source_categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin_select" ON public.lead_source_categories
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = auth.uid()
        AND users.company_id = lead_source_categories.company_id
        AND users.access_role IN ('admin', 'super_admin')
    )
    OR EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = auth.uid()
        AND users.access_role = 'super_admin'
    )
  );

CREATE POLICY "admin_insert" ON public.lead_source_categories
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = auth.uid()
        AND users.access_role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "admin_delete" ON public.lead_source_categories
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = auth.uid()
        AND users.access_role IN ('admin', 'super_admin')
    )
  );

CREATE INDEX IF NOT EXISTS lead_source_categories_company_idx ON public.lead_source_categories (company_id);
CREATE INDEX IF NOT EXISTS lead_source_categories_name_idx    ON public.lead_source_categories (company_id, category_name);
