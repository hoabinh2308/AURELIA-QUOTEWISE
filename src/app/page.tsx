import { createClient } from '@/lib/supabase/server';
import LandingPage from '@/components/marketing/LandingPage';

export default async function Home() {
  const {
    data: { user },
  } = await createClient().auth.getUser();

  return <LandingPage isLoggedIn={!!user} />;
}
