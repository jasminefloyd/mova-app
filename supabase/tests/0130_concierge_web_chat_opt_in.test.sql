begin;
create extension if not exists pgtap;
select plan(3);
select col_not_null('public','mova_concierge_settings','web_chat_opted_in','Chat opt-in cannot be null');
select col_default_is('public','mova_concierge_settings','web_chat_opted_in','false','Existing rows and new settings default to no live opt-in');
select ok(not exists(select 1 from public.mova_concierge_settings where web_chat_opted_in),'The migration does not opt in existing stylists');
select * from finish();
rollback;
