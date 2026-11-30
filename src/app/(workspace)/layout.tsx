import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import AppShell from '@/components/layout/AppShell';

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const {
    data: { user },
  } = await createClient().auth.getUser();
  if (!user) redirect('/');

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const shopName = typeof meta.shop_name === 'string' ? meta.shop_name : '';
  const displayName = typeof meta.display_name === 'string' ? meta.display_name : '';

  return (
    <AppShell email={user.email ?? ''} shopName={shopName} displayName={displayName}>
      {children}
    </AppShell>
  );
}
