-- White-label candidate page (2026-12-03): the public copy of a published job now also carries the company's primary colour
-- (brandColor, '#rrggbb' or null), read live from workspace_companies, so a colour change shows at once and old jobs need no republish.
-- Same definition as 20261118120000_auto_fail_above.sql plus the left join and the new key.
-- Rollback: run the get_published_flow definition of 20261118120000_auto_fail_above.sql again.

create or replace function public.get_published_flow(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select (case
    when jsonb_typeof(pf.snapshot -> 'nodes') = 'array' then
      jsonb_set(
        pf.snapshot,
        '{nodes}',
        coalesce(
          (select jsonb_agg(
             case when jsonb_typeof(n.node) = 'object' then ((n.node - 'autoFailOptions') - 'autoFailBelow') - 'autoFailAbove' else n.node end
             order by n.ord)
           from jsonb_array_elements(pf.snapshot -> 'nodes') with ordinality as n(node, ord)),
          '[]'::jsonb
        )
      )
    else pf.snapshot
  end) || jsonb_build_object('jobLanguage', f.interview_language, 'brandColor', c.primary_color)
  from public.published_flows pf
  join public.application_flows f
    on f.id = pf.flow_id
   and f.workspace_id = pf.workspace_id
  left join public.workspace_companies c
    on c.id = f.company_id
   and c.workspace_id = f.workspace_id
  where pf.id = p_token
    and f.publication_status = 'published'
    and f.active_published_flow_id = pf.id
    and public.flow_data_is_valid(f.flow_data)
    and public.workspace_has_active_subscription(pf.workspace_id)
  limit 1;
$function$;
