// Sent with requests to Wikipedia and Wikidata. Wikimedia asks apps to say who
// they are and where to find them, so it can get in touch instead of blocking.
export const WIKIMEDIA_HEADERS = { 'Api-User-Agent': 'Historyline/1.0 (https://historyline.net)' };

// Where saved timelines are kept. Both values are public by design: the page
// needs them, so anyone can read them. What each visitor may do is decided by
// the database's rules (supabase/schema.sql), not by keeping these secret.
// Never put Supabase's secret or service_role key here.
export const SUPABASE = {
  url: 'https://qtejbvxzlgbubzuftrwn.supabase.co',
  key: 'sb_publishable_OXhdvs-ZK_7x9GN0Pn-X1w_feJS89co',
};
