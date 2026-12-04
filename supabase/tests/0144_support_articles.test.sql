begin;
set local time zone 'UTC';
select plan(25);

insert into auth.users(id,email,email_confirmed_at) values
 ('ad440000-0000-4000-8000-000000000011','help-admin@example.invalid',now()),
 ('ad440000-0000-4000-8000-000000000012','help-owner@example.invalid',now()),
 ('ad440000-0000-4000-8000-000000000013','help-stranger@example.invalid',now());
select public.mova_grant_platform_admin('ad440000-0000-4000-8000-000000000011','Help Admin');
insert into public.mova_artist_businesses(id,name) values ('ad440000-0000-4000-8000-000000000001','Help Studio');
insert into public.mova_artist_memberships(artist_business_id,user_id) values ('ad440000-0000-4000-8000-000000000001','ad440000-0000-4000-8000-000000000012');

-- Admin writes.
select set_config('request.jwt.claims','{"sub":"ad440000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal2"}',true);
set local role authenticated;
create temp table t_ids(name text primary key, id uuid) on commit drop;
grant all on t_ids to authenticated;
insert into t_ids select 'deposits', (public.mova_admin_support_article_save(null,
 '{"slug":"test-deposits-howto","title":"How deposits work","summary":"Take a deposit when clients book.","topic":"payments",
   "screens":["services","payments"],"keywords":["Deposit","no-show"],"app_path":"settings/services",
   "body":[{"type":"paragraph","content":[{"text":"Turn on Require a deposit on a service."}]}]}'::jsonb) ->> 'id')::uuid;
select is(public.mova_admin_support_article_get((select id from t_ids where name='deposits')) ->> 'status','draft','A new article starts as a draft');
select is(public.mova_admin_support_article_get((select id from t_ids where name='deposits')) -> 'keywords','["deposit","no-show"]'::jsonb,'Keywords are lower-cased and sorted');
select throws_ok($$select public.mova_admin_support_article_save(null,'{"slug":"test-deposits-howto","title":"Dup","topic":"payments","body":[]}'::jsonb)$$,'23505','SLUG_TAKEN','Slugs are unique');
select throws_ok($$select public.mova_admin_support_article_save(null,'{"slug":"bad-topic","title":"X","topic":"nope","body":[]}'::jsonb)$$,'22023','TOPIC_INVALID','Topics are a fixed list');
select throws_ok($$select public.mova_admin_support_article_save(null,'{"slug":"bad-path","title":"X","topic":"payments","app_path":"https://evil.example","body":[]}'::jsonb)$$,'22023','APP_PATH_INVALID','Take me there must be an app path');
select throws_ok($$select public.mova_admin_support_article_save(null,'{"slug":"bad-screen","title":"X","topic":"payments","screens":["Bad Screen"],"body":[]}'::jsonb)$$,'22023','SCREENS_INVALID','Screen keys are checked');
select throws_ok($$select public.mova_admin_support_article_save(null,'{"slug":"bad-body","title":"X","topic":"payments","body":[{"type":"script"}]}'::jsonb)$$,'22023','BLOCK_TYPE_INVALID','Bodies use the guide validator');
insert into t_ids select 'empty', (public.mova_admin_support_article_save(null,'{"slug":"test-empty-one","title":"Empty","topic":"account","body":[]}'::jsonb) ->> 'id')::uuid;
select throws_ok(format($$select public.mova_admin_support_article_set_status(%L,'published')$$,(select id from t_ids where name='empty')),'22023','BODY_EMPTY','An empty article cannot be published');
select is(public.mova_admin_support_article_set_status((select id from t_ids where name='deposits'),'published') ->> 'status','published','Publishing works');
select throws_ok(format($$select public.mova_admin_support_article_delete(%L)$$,(select id from t_ids where name='deposits')),'55000','UNPUBLISH_BEFORE_DELETE','Published articles are not deleted');
select lives_ok(format($$select public.mova_admin_support_article_delete(%L)$$,(select id from t_ids where name='empty')),'Drafts can be deleted');
insert into t_ids select 'draft', (public.mova_admin_support_article_save(null,'{"slug":"test-secret-draft","title":"Secret draft about deposits","topic":"payments","screens":["payments"],"body":[{"type":"divider"}]}'::jsonb) ->> 'id')::uuid;
select ok(public.mova_admin_support_article_save((select id from t_ids where name='deposits'),
 '{"slug":"test-deposits-howto","title":"How deposits work","summary":"Take a deposit when clients book.","topic":"payments","screens":["services","payments"],"keywords":["deposit"],"app_path":"settings/services","body":[{"type":"paragraph","content":[{"text":"Turn on Require a deposit."}]}]}'::jsonb, true) ->> 'reviewed_at' is not null,'Marking an article checked records the date');

-- Stylist reads.
select set_config('request.jwt.claims','{"sub":"ad440000-0000-4000-8000-000000000012","role":"authenticated","aal":"aal1"}',true);
select throws_ok($$select public.mova_admin_support_articles()$$,'42501','PLATFORM_ADMIN_REQUIRED','Stylists cannot use the admin list');
select is(jsonb_array_length(public.mova_help_home('ad440000-0000-4000-8000-000000000001','payments') -> 'suggested'),1,'Home suggests published articles for the screen only');
select is(public.mova_help_home('ad440000-0000-4000-8000-000000000001','payments') #>> '{topics,0,label}','Payments & payouts','Topics carry labels and counts');
select is(public.mova_help_search('ad440000-0000-4000-8000-000000000001','deposit not showing','payments') #>> '{results,0,slug}','test-deposits-howto','Search matches any word and ignores drafts');
select is(jsonb_array_length(public.mova_help_search('ad440000-0000-4000-8000-000000000001','secret draft','home') -> 'results'),0,'Drafts never show to stylists');
select is(public.mova_help_article('ad440000-0000-4000-8000-000000000001','test-deposits-howto','payments') ->> 'app_path','settings/services','The article carries Take me there');
select throws_ok($$select public.mova_help_article('ad440000-0000-4000-8000-000000000001','test-secret-draft',null)$$,'P0002','ARTICLE_NOT_FOUND','A draft cannot be opened by slug');
select lives_ok(format($$select public.mova_help_track('ad440000-0000-4000-8000-000000000001','article_feedback',%L,true,'payments')$$,(select id from t_ids where name='deposits')),'Feedback is recorded');
select lives_ok(format($$select public.mova_help_track('ad440000-0000-4000-8000-000000000001','article_feedback',%L,false,'payments')$$,(select id from t_ids where name='deposits')),'Changing your mind replaces the vote');

-- Someone else's business.
select set_config('request.jwt.claims','{"sub":"ad440000-0000-4000-8000-000000000013","role":"authenticated","aal":"aal1"}',true);
select throws_ok($$select public.mova_help_home('ad440000-0000-4000-8000-000000000001',null)$$,'42501','NOT_A_MEMBER','Help only answers members of the business');
select throws_ok($$select * from public.mova_support_articles$$,'42501',null,'The table is not readable directly');
reset role;

select is((select count(*)::int from public.mova_help_events where kind='article_feedback'),1,'One vote per person per article per day');
select set_config('request.jwt.claims','{"sub":"ad440000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal2"}',true);
select is((select a ->> 'not_helpful_30d' from jsonb_array_elements(public.mova_admin_support_articles('published') -> 'articles') a where a ->> 'slug' = 'test-deposits-howto'),'1','The admin list counts feedback');

select * from finish();
rollback;
