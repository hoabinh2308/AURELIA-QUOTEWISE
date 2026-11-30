-- Giai đoạn 3.5: Bộ nhớ riêng theo tài khoản shop (AI 12: bảng cước mẫu, thuật ngữ, mẫu hỏi theo nhà cung cấp/thị trường)

CREATE TABLE IF NOT EXISTS public.shop_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  memory_kind TEXT NOT NULL
    CHECK (memory_kind IN ('freight_template', 'glossary_term', 'supplier_question_template', 'market_checklist_note')),
  supplier_name TEXT NULL,
  origin_country_code TEXT NULL,
  title TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  confirmed_by_user BOOLEAN NOT NULL DEFAULT true,
  source_ref TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_memories_user_id
  ON public.shop_memories(user_id);

DROP TRIGGER IF EXISTS trg_shop_memories_updated_at ON public.shop_memories;
CREATE TRIGGER trg_shop_memories_updated_at
  BEFORE UPDATE ON public.shop_memories
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.shop_memories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own shop_memories" ON public.shop_memories;
CREATE POLICY "Users manage own shop_memories"
  ON public.shop_memories
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
