-- AI credits, Phase 2: the AI INTERVIEW (it runs in Witcher) enters the ledger. Witcher adds up the tokens of the whole interview per model
-- (every answer, the evaluation and any redone evaluation) and sends the TOTAL so far in each signed notice (field interview.usage). This function
-- records only what is NEW since the last notice, so a notice sent again (a retry) or after a redone evaluation never counts twice.
-- Rows: feature 'interview', source = the Pathway interview id, part = "<model>#<n>" (n = 1, 2, ... for each time something new arrived).
-- A lock on the interview serialises two notices that arrive together. Service role only (the ai-interview-webhook function, which has already
-- checked the signature). Numbers only: the usage object is read key by key and anything that is not a count is ignored.
--
-- To undo: drop function if exists public.ai_record_witcher_usage(uuid, uuid, jsonb, timestamptz);

create or replace function public.ai_record_witcher_usage(p_workspace_id uuid, p_interview_id uuid, p_usage jsonb, p_at timestamptz default now())
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r record;
  v_text bigint; v_audio bigint; v_out bigint;
  v_rec_text bigint; v_rec_audio bigint; v_rec_out bigint; v_n integer;
  v_total bigint := 0;
begin
  if jsonb_typeof(p_usage) is distinct from 'object' then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ai_record_witcher_usage:' || p_interview_id::text, 0));
  for r in select key as model, value as vals from jsonb_each(p_usage) where jsonb_typeof(value) = 'object' and char_length(key) between 1 and 60 limit 10 loop
    v_text := case when jsonb_typeof(r.vals -> 'in_text') = 'number' then greatest(0, floor((r.vals ->> 'in_text')::numeric))::bigint else 0 end;
    v_audio := case when jsonb_typeof(r.vals -> 'in_audio') = 'number' then greatest(0, floor((r.vals ->> 'in_audio')::numeric))::bigint else 0 end;
    v_out := case when jsonb_typeof(r.vals -> 'out') = 'number' then greatest(0, floor((r.vals ->> 'out')::numeric))::bigint else 0 end;
    select coalesce(sum(e.input_text_tokens), 0), coalesce(sum(e.input_audio_tokens), 0), coalesce(sum(e.output_tokens), 0), count(*)
      into v_rec_text, v_rec_audio, v_rec_out, v_n
      from public.ai_usage_events e
     where e.feature = 'interview' and e.source_id = p_interview_id::text and e.model = r.model;
    if v_text > v_rec_text or v_audio > v_rec_audio or v_out > v_rec_out then
      v_total := v_total + public.ai_record_usage(
        p_workspace_id, 'interview', p_interview_id::text, r.model || '#' || (v_n + 1)::text, r.model,
        greatest(v_text - v_rec_text, 0), greatest(v_audio - v_rec_audio, 0), greatest(v_out - v_rec_out, 0), p_at);
    end if;
  end loop;
  return v_total;
end;
$function$;
revoke all on function public.ai_record_witcher_usage(uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_record_witcher_usage(uuid, uuid, jsonb, timestamptz) to service_role;
