-- Name check of the resume (plano-conferencia-curriculo.md): when the name written on the resume clearly is not the candidate's, the resume-match function
-- keeps that name here and the "Resume analysis" tab shows an alert. Null = the names match, or there was nothing to compare. It never changes the
-- level, the score or any workflow rule. Read by whoever can already read the match (same policy); written by the function only.
-- To undo: alter table public.resume_matches drop column resume_name_mismatch;
alter table public.resume_matches
  add column resume_name_mismatch text check (resume_name_mismatch is null or char_length(resume_name_mismatch) between 1 and 120);
grant select (resume_name_mismatch) on public.resume_matches to authenticated;
comment on column public.resume_matches.resume_name_mismatch is 'The name written on the resume, only when it does not match the candidate''s name. An alert for the hiring team, never a decision.';
