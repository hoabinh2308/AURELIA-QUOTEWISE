-- Giai đoạn 3.1: Mở rộng user_profiles.ui_mode hỗ trợ Chế độ Chuyên sâu ('advanced')

ALTER TABLE public.user_profiles
  DROP CONSTRAINT IF EXISTS user_profiles_ui_mode_check;

ALTER TABLE public.user_profiles
  ADD CONSTRAINT user_profiles_ui_mode_check
    CHECK (ui_mode IN ('basic', 'full', 'advanced'));
