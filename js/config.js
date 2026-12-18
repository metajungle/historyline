// Where saved timelines are kept. Both values are public by design: the page
// needs them, so anyone can read them. What each visitor may do is decided by
// the database's rules (supabase/schema.sql), not by keeping these secret.
// Never put Supabase's secret or service_role key here.
export const SUPABASE = {
  url: 'https://qtejbvxzlgbubzuftrwn.supabase.co',
  key: 'sb_publishable_OXhdvs-ZK_7x9GN0Pn-X1w_feJS89co',
};
