-- Keep previous review/demo settings from starting live portfolio chat.
alter table public.mova_concierge_settings
  add column web_chat_opted_in boolean not null default false;
