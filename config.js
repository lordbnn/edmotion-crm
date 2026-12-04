/* edMotion CRM configuration.
   Leave both values empty to run in Demo mode (data stays in this browser only).
   To share data with your team, create a free Supabase project, run supabase/schema.sql,
   then paste the Project URL and the anon public key here. See docs/03-admin-setup.md.
   The anon key is designed to be public; row-level security in schema.sql protects the data. */
window.EDM_CONFIG = {
  supabaseUrl: 'https://wjvcadbatmnjmcietsbb.supabase.co',
  supabaseAnonKey: 'sb_publishable_NAr0H9lMmV0V2Zstt_aDyw_9m-oBYfr',
  // Cloudflare Turnstile site key (public). Leave empty to switch the security check off.
  turnstileSiteKey: ''
};
