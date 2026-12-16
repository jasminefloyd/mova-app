begin;

create or replace function public.mova_client_import_commit(p_artist_business_id uuid,p_actor_id uuid,p_idempotency_key text,p_payload_hash_hex text,p_rows jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare batch public.mova_client_import_batches%rowtype; item jsonb; new_id uuid; imported integer:=0; merged integer:=0; kept integer:=0; hash_value bytea;
begin
  if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>5000 then raise exception using errcode='22023',message='IMPORT_ROWS_INVALID'; end if;
  hash_value:=decode(p_payload_hash_hex,'hex');
  -- Revalidate new contacts while imports for this business are serialized.
  perform pg_advisory_xact_lock(hashtextextended('mova_client_import:'||p_artist_business_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended(p_artist_business_id::text||':'||p_idempotency_key,0));
  select * into batch from public.mova_client_import_batches where artist_business_id=p_artist_business_id and idempotency_key=p_idempotency_key for update;
  if found then
    if batch.payload_hash<>hash_value then raise exception using errcode='23505',message='IDEMPOTENCY_KEY_REUSED'; end if;
    return jsonb_build_object('batch_id',batch.id,'imported',batch.imported_count,'merged',batch.merged_count,'kept_both',batch.kept_both_count,'replayed',true);
  end if;
  if jsonb_array_length(p_rows)=0 then raise exception using errcode='22023',message='IMPORT_ROWS_INVALID'; end if;
  insert into public.mova_client_import_batches(artist_business_id,idempotency_key,payload_hash,created_by) values(p_artist_business_id,p_idempotency_key,hash_value,p_actor_id) returning * into batch;
  for item in select value from jsonb_array_elements(p_rows) loop
    if item->>'decision'='merge' then
      new_id:=nullif(item->>'target_client_id','')::uuid;
      if new_id is null then raise exception using errcode='22023',message='IMPORT_MERGE_TARGET_REQUIRED'; end if;
      update public.mova_clients c set display_name=case when c.display_name='' then item->>'name' else c.display_name end,
        email=coalesce(c.email,nullif(item->>'email','')),email_normalized=coalesce(c.email_normalized,nullif(item->>'email_normalized','')),
        phone=coalesce(c.phone,nullif(item->>'phone','')),phone_normalized=coalesce(c.phone_normalized,nullif(item->>'phone_normalized','')),
        preferred_locale=coalesce(nullif(item->>'preferred_locale',''),c.preferred_locale)
      where c.id=new_id and c.artist_business_id=p_artist_business_id;
      if not found then raise exception using errcode='P0002',message='IMPORT_TARGET_NOT_FOUND'; end if;
      merged:=merged+1;
    elsif item->>'decision' in ('new','keep_both') then
      if item->>'decision'='new' and exists (
        select 1 from public.mova_clients c where c.artist_business_id=p_artist_business_id
          and (c.email_normalized=nullif(item->>'email_normalized','') or c.phone_normalized=nullif(item->>'phone_normalized',''))
      ) then raise exception using errcode='23505',message='IMPORT_PREVIEW_CHANGED'; end if;
      insert into public.mova_clients(artist_business_id,display_name,email,email_normalized,phone,phone_normalized,preferred_locale,source,created_by)
      values(p_artist_business_id,trim(item->>'name'),nullif(item->>'email',''),nullif(item->>'email_normalized',''),nullif(item->>'phone',''),nullif(item->>'phone_normalized',''),coalesce(nullif(item->>'preferred_locale',''),'en-US'),'import',p_actor_id);
      imported:=imported+1;
      if item->>'decision'='keep_both' then kept:=kept+1; end if;
    else
      raise exception using errcode='22023',message='IMPORT_DECISION_REQUIRED';
    end if;
  end loop;
  update public.mova_client_import_batches set imported_count=imported,merged_count=merged,kept_both_count=kept where id=batch.id;
  return jsonb_build_object('batch_id',batch.id,'imported',imported,'merged',merged,'kept_both',kept,'replayed',false);
end $$;
revoke all on function public.mova_client_import_commit(uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.mova_client_import_commit(uuid,uuid,text,text,jsonb) to service_role;

commit;
