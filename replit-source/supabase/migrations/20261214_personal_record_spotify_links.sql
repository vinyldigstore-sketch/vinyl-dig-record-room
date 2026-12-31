create table public.personal_record_spotify_links (
  user_id text not null,
  personal_record_id text not null,
  spotify_uri text not null
    check (spotify_uri ~ '^spotify:(album|track|playlist):[A-Za-z0-9]{22}$'),
  spotify_share_url text not null,
  spotify_embed_url text not null,
  spotify_entity_type text not null
    check (spotify_entity_type in ('track', 'album', 'playlist')),
  source_article_url text not null
    check (source_article_url ~ '^https://(www\.)?vinyldigstore\.com/'),
  source_article_slug text not null
    check (length(source_article_slug) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (user_id, personal_record_id),
  check (user_id ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'),
  check (length(personal_record_id) between 1 and 200),
  check (spotify_share_url ~
    ('^https://open\.spotify\.com/' || spotify_entity_type || '/[A-Za-z0-9]{22}$')),
  check (spotify_embed_url ~
    ('^https://open\.spotify\.com/embed/' || spotify_entity_type || '/[A-Za-z0-9]{22}$')),
  check (spotify_uri = 'spotify:' || spotify_entity_type || ':' || right(spotify_share_url, 22))
);

alter table public.personal_record_spotify_links enable row level security;

revoke all on table public.personal_record_spotify_links from PUBLIC, anon, authenticated;
grant select, insert on table public.personal_record_spotify_links to authenticated;

create policy personal_record_spotify_links_select_own
  on public.personal_record_spotify_links
  for select
  to authenticated
  using (
    user_id = auth.uid()::text
    and exists (
      select 1
      from public.personal_records as personal_record
      where personal_record.id::text = personal_record_spotify_links.personal_record_id
        and personal_record.user_id::text = auth.uid()::text
    )
  );

create policy personal_record_spotify_links_insert_own
  on public.personal_record_spotify_links
  for insert
  to authenticated
  with check (
    user_id = auth.uid()::text
    and exists (
      select 1
      from public.personal_records as personal_record
      where personal_record.id::text = personal_record_spotify_links.personal_record_id
        and personal_record.user_id::text = auth.uid()::text
    )
  );
