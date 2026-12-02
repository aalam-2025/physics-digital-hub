const hasImportMetaEnv = typeof import.meta !== 'undefined' && typeof import.meta.env !== 'undefined';

export const env = {
  supabaseUrl: hasImportMetaEnv ? (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '' : '',
  supabasePublishableKey: hasImportMetaEnv ? (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ?? '' : '',
  demoMode: hasImportMetaEnv ? (import.meta.env.VITE_DEMO_MODE as string | undefined) !== 'false' : true,
  initialDownloadUrl: hasImportMetaEnv ? (import.meta.env.VITE_GITHUB_DOWNLOAD_URL as string | undefined)?.trim() ?? '' : '',
};

export const hasSupabaseConfig = Boolean(env.supabaseUrl && env.supabasePublishableKey);
export const isDemoMode = env.demoMode || !hasSupabaseConfig;
